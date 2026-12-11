import { useState, useEffect, useCallback } from "react";
import { api } from "../../api";
import { T } from "../../tokens";
import { toast } from "../../toast";
import { useAuth } from "../../AuthContext";
import OfficeBookingNotices from "../../components/shared/OfficeBookingNotices";

const DEPT_COLOR  = { SE: { bg: "#3b82f618", text: "#3b82f6" }, SI: { bg: "#10b98118", text: "#10b981" } };
const DEPT_LABELS = { SE: "Sea Export", SI: "Sea Import" };

function OfficeStats({ officeId, onClose }) {
  const [data,    setData]    = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.offices.stats(officeId)
      .then(setData)
      .catch(() => toast.error("Failed to load office stats"))
      .finally(() => setLoading(false));
  }, [officeId]);

  if (!data && loading) return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", zIndex: 800,
      display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ background: T.surface, borderRadius: 14, padding: "40px 50px",
        fontFamily: T.body, fontSize: 13, color: T.textMuted }}>Loading…</div>
    </div>
  );

  const { office, users, shipmentStats: s } = data || {};

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", zIndex: 800,
      display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ background: T.surface, borderRadius: 14, border: `1px solid ${T.border}`,
        padding: "28px 30px", width: 580, maxHeight: "82vh", overflow: "auto",
        boxShadow: "0 20px 60px rgba(0,0,0,.3)" }}>

        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 18 }}>
          <div>
            <div style={{ fontFamily: T.mono, fontSize: 10, color: T.textMuted, textTransform: "uppercase",
              letterSpacing: ".08em", marginBottom: 4 }}>Office</div>
            <div style={{ fontFamily: T.mono, fontSize: 20, fontWeight: 800, color: T.text }}>{office?.code}</div>
            <div style={{ fontFamily: T.body, fontSize: 13, color: T.textMuted }}>{office?.name}</div>
          </div>
          <button type="button" onClick={onClose}
            style={{ background: "none", border: "none", cursor: "pointer", fontSize: 18, color: T.textMuted }}>✕</button>
        </div>

        {/* Shipment stats */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 8, marginBottom: 22 }}>
          {[
            { label: "EMO Total",  value: s?.emoTotal,  color: T.accent },
            { label: "IMO Total",  value: s?.imoTotal,  color: T.accent },
            { label: "Ctrl Total", value: s?.ctrlTotal, color: T.textMuted },
            { label: "EMO Active", value: s?.emoActive, color: T.success },
            { label: "IMO Active", value: s?.imoActive, color: T.success },
          ].map(({ label, value, color }) => (
            <div key={label} style={{ display: "flex", flexDirection: "column", alignItems: "center",
              padding: "10px 6px", borderRadius: 8, background: T.bg, border: `1px solid ${T.border}` }}>
              <div style={{ fontFamily: T.mono, fontSize: 20, fontWeight: 800, color }}>{value ?? 0}</div>
              <div style={{ fontFamily: T.body, fontSize: 10, color: T.textMuted, textTransform: "uppercase",
                letterSpacing: ".05em", marginTop: 2, textAlign: "center" }}>{label}</div>
            </div>
          ))}
        </div>

        {/* Assigned users */}
        <div style={{ fontFamily: T.body, fontSize: 12, fontWeight: 700, color: T.textMuted,
          textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 10 }}>
          Assigned Users ({users?.length || 0})
        </div>
        {!users?.length ? (
          <div style={{ fontFamily: T.body, fontSize: 13, color: T.textMuted, marginBottom: 16 }}>
            No users assigned to this office yet.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 16 }}>
            {users.map(u => (
              <div key={u.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px",
                borderRadius: 8, background: T.bg, border: `1px solid ${T.border}` }}>
                <div style={{ width: 30, height: 30, borderRadius: "50%", background: T.accent + "22",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontFamily: T.head, fontSize: 12, fontWeight: 700, color: T.accent, flexShrink: 0 }}>
                  {u.name?.[0]?.toUpperCase() || "?"}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: T.body, fontSize: 13, fontWeight: 600, color: T.text }}>
                    {u.name}
                    {u.isDefault && <span style={{ marginLeft: 6, fontSize: 10, color: T.accent,
                      background: T.accent + "18", borderRadius: 4, padding: "1px 5px" }}>default</span>}
                  </div>
                  <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted }}>{u.email}</div>
                </div>
                <div style={{ fontFamily: T.mono, fontSize: 11, color: T.textMuted,
                  background: T.bg, border: `1px solid ${T.border}`, borderRadius: 4, padding: "2px 6px" }}>
                  {u.role}
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="button" onClick={onClose}
            style={{ padding: "6px 18px", borderRadius: 7, border: "none", background: T.accent,
              color: "#fff", cursor: "pointer", fontFamily: T.body, fontSize: 13 }}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

const SECURE_MODE_LABELS = { none: "None (port 25)", starttls: "STARTTLS (port 587)", tls: "TLS/SSL (port 465)" };

// Mirrors OfficeStats' exact shape (fixed-overlay backdrop, fetch-on-open, ~580px panel) —
// see OfficeStats above for the pattern this copies.
function OfficeMailSettingsModal({ officeId, onClose }) {
  const { user } = useAuth();
  const [data,    setData]    = useState(null);
  const [form,    setForm]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving,  setSaving]  = useState(false);
  const [testing, setTesting] = useState(false);
  const [testOpen,setTestOpen]= useState(false);
  const [testTo,  setTestTo]  = useState("");

  useEffect(() => {
    api.officeMail.get(officeId)
      .then(d => {
        setData(d);
        setForm({ smtpHost: d.smtpHost, smtpPort: d.smtpPort, secureMode: d.secureMode,
          smtpUsername: d.smtpUsername, smtpPassword: "", fromAddress: d.fromAddress,
          fromName: d.fromName, isActive: d.isActive });
        setTestTo(user?.email || "");
      })
      .catch(() => toast.error("Failed to load mail settings"))
      .finally(() => setLoading(false));
  }, [officeId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!form && loading) return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", zIndex: 800,
      display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ background: T.surface, borderRadius: 14, padding: "40px 50px",
        fontFamily: T.body, fontSize: 13, color: T.textMuted }}>Loading…</div>
    </div>
  );

  const inp = { width: "100%", padding: "7px 10px", borderRadius: 7, border: `1px solid ${T.border}`,
    background: T.bg, fontFamily: T.body, fontSize: 13, color: T.text, outline: "none", boxSizing: "border-box" };
  const set = k => e => setForm(p => ({ ...p, [k]: e.target.value }));

  const handleSave = async () => {
    if (!form.smtpHost.trim()) return toast.error("SMTP host is required");
    if (!form.fromAddress.trim()) return toast.error("From address is required");
    setSaving(true);
    try {
      const updated = await api.officeMail.update(officeId, form);
      setData(updated);
      setForm(p => ({ ...p, smtpPassword: "" }));
      toast.success("Mail settings saved");
    } catch (e) { toast.error(e.message); } finally { setSaving(false); }
  };

  const handleTest = async () => {
    if (!testTo.trim()) return toast.error("Enter a test-recipient address");
    setTesting(true);
    try {
      await api.officeMail.sendTest(officeId, { to: testTo, ...form });
      toast.success(`Test email sent to ${testTo}`);
    } catch (e) { toast.error(e.message); } finally { setTesting(false); }
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", zIndex: 800,
      display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ background: T.surface, borderRadius: 14, border: `1px solid ${T.border}`,
        padding: "28px 30px", width: 520, maxHeight: "82vh", overflow: "auto",
        boxShadow: "0 20px 60px rgba(0,0,0,.3)" }}>

        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 18 }}>
          <div>
            <div style={{ fontFamily: T.mono, fontSize: 10, color: T.textMuted, textTransform: "uppercase",
              letterSpacing: ".08em", marginBottom: 4 }}>Email Settings</div>
            <div style={{ fontFamily: T.body, fontSize: 13, color: T.textMuted }}>
              Outgoing SMTP for documents sent from this office.
            </div>
          </div>
          <button type="button" onClick={onClose}
            style={{ background: "none", border: "none", cursor: "pointer", fontSize: 18, color: T.textMuted }}>✕</button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 10, marginBottom: 10 }}>
          <div>
            <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>SMTP Host <span style={{ color: T.danger }}>*</span></div>
            <input value={form.smtpHost} onChange={set("smtpHost")} placeholder="smtp.example.com" style={{ ...inp, fontFamily: T.mono }} />
          </div>
          <div>
            <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>Port</div>
            <input type="number" value={form.smtpPort} onChange={e => setForm(p => ({ ...p, smtpPort: parseInt(e.target.value, 10) || 0 }))} style={{ ...inp, fontFamily: T.mono }} />
          </div>
        </div>
        <div style={{ marginBottom: 10 }}>
          <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>Encryption</div>
          <select value={form.secureMode} onChange={set("secureMode")} style={{ ...inp, cursor: "pointer" }}>
            {Object.entries(SECURE_MODE_LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
          <div>
            <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>Username</div>
            <input value={form.smtpUsername} onChange={set("smtpUsername")} style={inp} />
          </div>
          <div>
            <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>Password</div>
            <input type="password" value={form.smtpPassword} onChange={set("smtpPassword")}
              placeholder={data?.hasPassword ? "Leave blank to keep current" : ""} style={inp} />
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14 }}>
          <div>
            <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>From Address <span style={{ color: T.danger }}>*</span></div>
            <input value={form.fromAddress} onChange={set("fromAddress")} placeholder="noreply@example.com" style={inp} />
          </div>
          <div>
            <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>From Name</div>
            <input value={form.fromName} onChange={set("fromName")} placeholder="e.g. CargoDesk Rotterdam" style={inp} />
          </div>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", marginBottom: 18 }}>
          <input type="checkbox" checked={form.isActive}
            onChange={e => setForm(p => ({ ...p, isActive: e.target.checked }))}
            style={{ accentColor: T.accent, width: 16, height: 16 }} />
          <span style={{ fontFamily: T.body, fontSize: 13, color: T.text }}>Active</span>
        </label>

        {/* C2: e-mails to each shipment's addresses when the carrier answers its booking (off until switched on here). */}
        <OfficeBookingNotices officeId={officeId} accountSaved={!!data?.id} accountActive={!!data?.isActive} />

        {testOpen && (
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 14,
            padding: "10px 12px", borderRadius: 8, background: T.bg, border: `1px solid ${T.border}` }}>
            <input value={testTo} onChange={e => setTestTo(e.target.value)} placeholder="test-recipient@example.com"
              style={{ ...inp, flex: 1 }} />
            <button type="button" onClick={handleTest} disabled={testing}
              style={{ padding: "7px 14px", borderRadius: 7, border: "none", background: T.accent,
                color: "#fff", cursor: "pointer", fontFamily: T.body, fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap" }}>
              {testing ? "Sending…" : "Send"}
            </button>
          </div>
        )}

        <div style={{ display: "flex", gap: 8, justifyContent: "space-between", borderTop: `1px solid ${T.border}`, paddingTop: 14 }}>
          <button type="button" onClick={() => setTestOpen(o => !o)}
            style={{ padding: "6px 14px", borderRadius: 7, border: `1px solid ${T.border}`,
              background: "none", cursor: "pointer", fontFamily: T.body, fontSize: 13, color: T.text }}>
            {testOpen ? "Cancel Test" : "Send Test Email"}
          </button>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={onClose}
              style={{ padding: "6px 14px", borderRadius: 7, border: `1px solid ${T.border}`,
                background: "none", cursor: "pointer", fontFamily: T.body, fontSize: 13, color: T.textMuted }}>
              Close
            </button>
            <button type="button" onClick={handleSave} disabled={saving}
              style={{ padding: "6px 18px", borderRadius: 7, border: "none", background: T.accent,
                color: "#fff", cursor: "pointer", fontFamily: T.body, fontSize: 13, fontWeight: 600 }}>
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Mirrors OfficeMailSettingsModal above almost field-for-field — same fixed-overlay/fetch-on-open
// shape, same "blank secret on save means keep the current one" idiom. Backed by the Document
// Distribution Service (services/document-distribution/), not a monolith table — this modal has
// no idea it's talking to a separate process, same as the rest of this app's office settings.
function OfficeWebhookSettingsModal({ officeId, onClose }) {
  const [data,    setData]    = useState(null);
  const [form,    setForm]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving,  setSaving]  = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    api.officeWebhook.get(officeId)
      .then(d => { setData(d); setForm({ webhookUrl: d.webhookUrl, secret: "", isActive: d.isActive }); })
      .catch(() => toast.error("Failed to load webhook settings"))
      .finally(() => setLoading(false));
  }, [officeId]);

  if (!form && loading) return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", zIndex: 800,
      display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ background: T.surface, borderRadius: 14, padding: "40px 50px",
        fontFamily: T.body, fontSize: 13, color: T.textMuted }}>Loading…</div>
    </div>
  );

  const inp = { width: "100%", padding: "7px 10px", borderRadius: 7, border: `1px solid ${T.border}`,
    background: T.bg, fontFamily: T.body, fontSize: 13, color: T.text, outline: "none", boxSizing: "border-box" };
  const set = k => e => setForm(p => ({ ...p, [k]: e.target.value }));

  const handleSave = async () => {
    if (!form.webhookUrl.trim()) return toast.error("Webhook URL is required");
    setSaving(true);
    try {
      const updated = await api.officeWebhook.update(officeId, form);
      setData(updated);
      setForm(p => ({ ...p, secret: "" }));
      toast.success("Webhook settings saved");
    } catch (e) { toast.error(e.message); } finally { setSaving(false); }
  };

  const handleTest = async () => {
    if (!form.webhookUrl.trim()) return toast.error("Enter a webhook URL first");
    setTesting(true);
    try {
      await api.officeWebhook.sendTest(officeId, form);
      toast.success("Test webhook delivered");
    } catch (e) { toast.error(e.message); } finally { setTesting(false); }
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", zIndex: 800,
      display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ background: T.surface, borderRadius: 14, border: `1px solid ${T.border}`,
        padding: "28px 30px", width: 520, maxHeight: "82vh", overflow: "auto",
        boxShadow: "0 20px 60px rgba(0,0,0,.3)" }}>

        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 18 }}>
          <div>
            <div style={{ fontFamily: T.mono, fontSize: 10, color: T.textMuted, textTransform: "uppercase",
              letterSpacing: ".08em", marginBottom: 4 }}>Webhook Settings</div>
            <div style={{ fontFamily: T.body, fontSize: 13, color: T.textMuted }}>
              Outbound document-distribution endpoint for this office. Must be https and not point
              at a private/internal address.
            </div>
          </div>
          <button type="button" onClick={onClose}
            style={{ background: "none", border: "none", cursor: "pointer", fontSize: 18, color: T.textMuted }}>✕</button>
        </div>

        <div style={{ marginBottom: 10 }}>
          <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>Webhook URL <span style={{ color: T.danger }}>*</span></div>
          <input value={form.webhookUrl} onChange={set("webhookUrl")} placeholder="https://partner.example.com/cargodesk-hook" style={{ ...inp, fontFamily: T.mono }} />
        </div>
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>Signing Secret</div>
          <input type="password" value={form.secret} onChange={set("secret")}
            placeholder={data?.hasSecret ? "Leave blank to keep current" : "Used to sign the X-CargoDesk-Signature header"} style={inp} />
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", marginBottom: 18 }}>
          <input type="checkbox" checked={form.isActive}
            onChange={e => setForm(p => ({ ...p, isActive: e.target.checked }))}
            style={{ accentColor: T.accent, width: 16, height: 16 }} />
          <span style={{ fontFamily: T.body, fontSize: 13, color: T.text }}>Active</span>
        </label>

        <div style={{ display: "flex", gap: 8, justifyContent: "space-between", borderTop: `1px solid ${T.border}`, paddingTop: 14 }}>
          <button type="button" onClick={handleTest} disabled={testing}
            style={{ padding: "6px 14px", borderRadius: 7, border: `1px solid ${T.border}`,
              background: "none", cursor: "pointer", fontFamily: T.body, fontSize: 13, color: T.text }}>
            {testing ? "Sending…" : "Send Test Webhook"}
          </button>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={onClose}
              style={{ padding: "6px 14px", borderRadius: 7, border: `1px solid ${T.border}`,
                background: "none", cursor: "pointer", fontFamily: T.body, fontSize: 13, color: T.textMuted }}>
              Close
            </button>
            <button type="button" onClick={handleSave} disabled={saving}
              style={{ padding: "6px 18px", borderRadius: 7, border: "none", background: T.accent,
                color: "#fff", cursor: "pointer", fontFamily: T.body, fontSize: 13, fontWeight: 600 }}>
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function OfficeForm({ office, branches, offices = [], onSave, onCancel }) {
  const isEdit = !!office;
  const [form, setForm] = useState({
    unlocode:   office?.unlocode   || "",
    department: office?.department || "SE",
    name:       office?.name       || "",
    branchId:   office?.branchId   || "",
    managerUserId: office?.managerUserId || "",
    invoiceAlertBusinessDays: office?.invoiceAlertBusinessDays != null ? String(office.invoiceAlertBusinessDays) : "",
    invoiceEscalationBusinessDays: office?.invoiceEscalationBusinessDays != null ? String(office.invoiceEscalationBusinessDays) : "",
    hblPrefix: office?.hblPrefix || "",
    blTermsDefault: office?.blTermsDefault || "",
    billingOfficeId: office?.billingOfficeId || "",
  });
  // The terms its House B/Ls start with (2026-11-10): its legal entity's or the organisation's (GET /api/bl-terms/options).
  const [termsOptions, setTermsOptions] = useState(null);
  useEffect(() => {
    if (!isEdit || office.department !== "SE") return;
    api.blTerms.options(office.id).then(setTermsOptions).catch(() => setTermsOptions({ options: [] }));
  }, [isEdit, office?.id, office?.department]);
  const branchChanged = isEdit && (form.branchId || "") !== (office.branchId || "");
  // The House B/L number series (TKT-C7EBU3 gap G5): prefix + 2-digit year + 5-digit sequence. The
  // preview keeps the year and sequence the server reported and swaps in the prefix being typed.
  const hblPrefix = form.hblPrefix.trim().toUpperCase();
  const prefixOk = !hblPrefix || /^[A-Z0-9]{2,10}$/.test(hblPrefix);
  const hblPreview = office?.hblNextNumber ? `${hblPrefix || office.hblDefaultPrefix}${office.hblNextNumber.slice(-7)}` : "";
  const [saving,     setSaving]     = useState(false);
  const [resolving,  setResolving]  = useState(false);
  const [codePreview,setCodePreview]= useState(
    office ? "" : ""
  );
  const [users, setUsers] = useState([]);
  useEffect(() => { api.users.list().then(setUsers).catch(() => setUsers([])); }, []);

  const inp = { width: "100%", padding: "7px 10px", borderRadius: 7, border: `1px solid ${T.border}`,
    background: T.bg, fontFamily: T.body, fontSize: 13, color: T.text, outline: "none", boxSizing: "border-box" };

  const resolveLocode = async (raw) => {
    const locode = raw.toUpperCase().trim();
    const country = locode.length >= 2 ? locode.slice(0, 2) : "";
    setCodePreview(locode.length >= 3 ? `${country}-${locode}-${form.department}` : "");
    setForm(p => ({ ...p, unlocode: locode }));
    if (locode.length < 5) return;
    setResolving(true);
    try {
      const port = await api.portLocations.get(locode);
      if (port) {
        const deptLabel = { SE: "Sea Export", SI: "Sea Import" };
        setForm(p => ({ ...p, name: p.name || `${port.name} ${deptLabel[p.department] || p.department}` }));
      }
    } catch { /* ignore */ } finally { setResolving(false); }
  };

  const handleSave = async () => {
    if (!form.unlocode || !form.name) return toast.error("LOCODE and name are required");
    if (!prefixOk) return toast.error("B/L number prefix: 2 to 10 capital letters or digits");
    setSaving(true);
    try {
      if (isEdit) {
        await api.offices.update(office.id, {
          name: form.name, branchId: form.branchId || null, isActive: true,
          managerUserId: form.managerUserId || null,
          invoiceAlertBusinessDays: form.invoiceAlertBusinessDays === "" ? null : form.invoiceAlertBusinessDays,
          invoiceEscalationBusinessDays: form.invoiceEscalationBusinessDays === "" ? null : form.invoiceEscalationBusinessDays,
          hblPrefix,
          // A changed legal entity offers other terms: the server keeps the default only if the new entity has it.
          ...(!branchChanged && { blTermsDefault: form.blTermsDefault }),
          billingOfficeId: form.billingOfficeId || null,
        });
        toast.success("Office updated");
      } else {
        const country = form.unlocode.slice(0, 2);
        await api.offices.create({ unlocode: form.unlocode, department: form.department, name: form.name, countryCode: country, branchId: form.branchId || null });
        toast.success("Office created");
      }
      onSave();
    } catch (e) { toast.error(e.message); } finally { setSaving(false); }
  };

  return (
    <div style={{ background: T.surface, border: `1px solid ${T.accent}44`, borderRadius: 10,
      padding: "20px 22px", marginBottom: 20 }}>
      <div style={{ fontFamily: T.head, fontSize: 15, fontWeight: 700, color: T.text, marginBottom: 16 }}>
        {isEdit ? `Edit Office — ${office.code}` : "New Office"}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 2fr", gap: 10, marginBottom: 4 }}>
        <div>
          <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>UN/LOCODE <span style={{ color: T.danger }}>*</span></div>
          <input value={form.unlocode} disabled={isEdit}
            onChange={e => resolveLocode(e.target.value)} placeholder="e.g. NLRTM"
            style={{ ...inp, fontFamily: T.mono, opacity: isEdit ? 0.6 : 1 }} />
        </div>
        <div>
          <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>Department</div>
          <select value={form.department} disabled={isEdit}
            onChange={e => { const dept=e.target.value; setForm(p=>({...p,department:dept})); if(form.unlocode.length>=3) setCodePreview(`${form.unlocode.slice(0,2)}-${form.unlocode}-${dept}`); }}
            style={{ ...inp, cursor: "pointer", opacity: isEdit ? 0.6 : 1 }}>
            <option value="SE">SE — Sea Export</option>
            <option value="SI">SI — Sea Import</option>
          </select>
        </div>
        <div>
          <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>
            Office Name <span style={{ color: T.danger }}>*</span>{resolving && <span style={{ color: T.accent }}> resolving…</span>}
          </div>
          <input value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))}
            placeholder="e.g. Rotterdam Sea Export" style={inp} />
        </div>
      </div>
      {!isEdit && codePreview && (
        <div style={{ marginBottom: 10, fontFamily: T.mono, fontSize: 12, color: T.accent,
          padding: "4px 8px", background: T.accent + "10", borderRadius: 5, display: "inline-block" }}>
          Code: <strong>{codePreview}</strong>
        </div>
      )}
      <div style={{ marginBottom: 14 }}>
        <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>Branch (optional)</div>
        <select value={form.branchId}
          onChange={e => setForm(p => ({ ...p, branchId: e.target.value }))}
          style={{ ...inp, maxWidth: 320, cursor: "pointer" }}>
          <option value="">— No branch —</option>
          {branches.filter(b => b.isActive).map(b => (
            <option key={b.id} value={b.id}>{b.code} — {b.name}</option>
          ))}
        </select>
      </div>
      {isEdit && (
        <div style={{ marginBottom: 14, padding: "14px 16px", background: T.bg, borderRadius: 8, border: `1px solid ${T.border}` }}>
          <div style={{ fontFamily: T.body, fontSize: 11, fontWeight: 700, color: T.textMuted,
            textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 10 }}>
            Invoice Collections (Epic TKT-G11AHW)
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
            <div>
              <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>Branch Manager (optional)</div>
              <select value={form.managerUserId}
                onChange={e => setForm(p => ({ ...p, managerUserId: e.target.value }))}
                style={{ ...inp, cursor: "pointer" }}>
                <option value="">— None —</option>
                {users.map(u => <option key={u.id} value={u.id}>{u.name || u.email}</option>)}
              </select>
            </div>
            <div>
              <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>Alert (business days, optional)</div>
              <input type="number" value={form.invoiceAlertBusinessDays}
                onChange={e => setForm(p => ({ ...p, invoiceAlertBusinessDays: e.target.value }))}
                placeholder="Default: 5" style={{ ...inp, fontFamily: T.mono }} />
            </div>
            <div>
              <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>Escalation (business days, optional)</div>
              <input type="number" value={form.invoiceEscalationBusinessDays}
                onChange={e => setForm(p => ({ ...p, invoiceEscalationBusinessDays: e.target.value }))}
                placeholder="Default: 8" style={{ ...inp, fontFamily: T.mono }} />
            </div>
          </div>
          <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginTop: 8, lineHeight: 1.5 }}>
            Overrides the global default for shipments run through this office — useful where local
            invoicing-deadline law is stricter (e.g. Spain). Leave blank to inherit the country's own
            setting, or the global default if that's blank too.
          </div>
        </div>
      )}
      {isEdit && (
        // The office split (2026-11-14, ARCHITECTURE.md §8.52): the office that issues this office's invoices; a new
        // shipment of this export office takes it as its billing office.
        <div data-testid="office-billing-office" style={{ marginBottom: 14, padding: "14px 16px", background: T.bg, borderRadius: 8, border: `1px solid ${T.border}` }}>
          <label htmlFor="office-billing-office-select" style={{ display: "flex", flexDirection: "column", gap: 4, fontFamily: T.body, fontSize: 11, fontWeight: 700,
            color: T.textMuted, textTransform: "uppercase", letterSpacing: ".05em" }}>
            Billing office
            <select id="office-billing-office-select" data-testid="office-billing-office-select" value={form.billingOfficeId}
              onChange={e => setForm(p => ({ ...p, billingOfficeId: e.target.value }))}
              style={{ ...inp, maxWidth: 380, cursor: "pointer", textTransform: "none", fontWeight: 400, letterSpacing: 0 }}>
              <option value="">None: this office issues its own invoices</option>
              {offices.filter(o => o.id !== office.id && (o.isActive || o.id === form.billingOfficeId))
                .sort((a, b) => String(a.code).localeCompare(String(b.code)))
                .map(o => <option key={o.id} value={o.id}>{o.code} — {o.name}</option>)}
            </select>
          </label>
          <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginTop: 8, lineHeight: 1.5 }}>
            The office that issues every invoice on this office's shipments. A new shipment whose export office is this one takes it as
            its billing office; the OCC/BK can change it on the shipment's Parties &amp; Offices.
          </div>
        </div>
      )}
      {isEdit && office.department === "SE" && (
        <div data-testid="office-hbl-series" style={{ marginBottom: 14, padding: "14px 16px", background: T.bg, borderRadius: 8, border: `1px solid ${T.border}` }}>
          <div style={{ fontFamily: T.body, fontSize: 11, fontWeight: 700, color: T.textMuted,
            textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 10 }}>
            House B/L numbers
          </div>
          <div style={{ display: "flex", gap: 16, alignItems: "flex-end", flexWrap: "wrap" }}>
            <label htmlFor="office-hbl-prefix" style={{ display: "flex", flexDirection: "column", gap: 4, fontFamily: T.body, fontSize: 11, color: T.textMuted }}>
              Prefix
              <input id="office-hbl-prefix" value={form.hblPrefix} placeholder={office.hblDefaultPrefix || ""} maxLength={10}
                onChange={e => setForm(p => ({ ...p, hblPrefix: e.target.value.toUpperCase() }))}
                style={{ ...inp, width: 160, fontFamily: T.mono, textTransform: "uppercase", borderColor: prefixOk ? T.border : T.danger || "#ef4444" }} />
            </label>
            {hblPreview && (
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted }}>Next number</span>
                <span data-testid="office-hbl-next" style={{ fontFamily: T.mono, fontSize: 14, fontWeight: 700, color: T.accent,
                  padding: "6px 10px", background: T.accent + "12", borderRadius: 6 }}>{hblPreview}</span>
              </div>
            )}
          </div>
          <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginTop: 8, lineHeight: 1.5 }}>
            Empty means the default, {office.hblDefaultPrefix || "the UN/LOCODE's place letters and HBL"}. The number is taken when a House B/L is
            issued from this office, never before, and the sequence starts again at 00001 each January. A number used anywhere,
            voided ones included, is skipped; no two offices can share a prefix you set.
          </div>
          <label htmlFor="office-bl-terms-default" style={{ display: "flex", flexDirection: "column", gap: 4, fontFamily: T.body, fontSize: 11, color: T.textMuted, marginTop: 14 }}>
            Default terms and conditions
            <select id="office-bl-terms-default" data-testid="office-bl-terms-default" value={form.blTermsDefault} disabled={branchChanged || !termsOptions}
              onChange={e => setForm(p => ({ ...p, blTermsDefault: e.target.value }))}
              style={{ ...inp, maxWidth: 380, cursor: "pointer" }}>
              <option value="">English (no default set)</option>
              {(termsOptions?.options || []).map(o => (
                <option key={o.key} value={o.key}>{o.languageName} · {o.ownerName}{o.isStarter ? " (starter text)" : ""}</option>
              ))}
            </select>
          </label>
          <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginTop: 8, lineHeight: 1.5 }}>
            {branchChanged
              ? "Save the branch change first: the choices are that branch's terms and the organisation's."
              : "The terms this office's House B/Ls start with; the export desk can pick others at issue. With none set, English: the branch's, else the organisation's. Terms are kept under Organisation → B/L Terms."}
          </div>
        </div>
      )}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button type="button" onClick={onCancel} disabled={saving}
          style={{ padding: "6px 14px", borderRadius: 7, border: `1px solid ${T.border}`,
            background: "none", cursor: "pointer", fontFamily: T.body, fontSize: 13, color: T.textMuted }}>
          Cancel
        </button>
        <button type="button" onClick={handleSave} disabled={saving}
          style={{ padding: "6px 18px", borderRadius: 7, border: "none", background: T.accent,
            color: "#fff", cursor: "pointer", fontFamily: T.body, fontSize: 13, fontWeight: 600 }}>
          {saving ? "Saving…" : "Save Office"}
        </button>
      </div>
    </div>
  );
}

export default function OfficePage() {
  const [offices,   setOffices]   = useState([]);
  const [branches,  setBranches]  = useState([]);
  const [settings,  setSettings]  = useState({});
  const [loading,   setLoading]   = useState(true);
  const [formOpen,  setFormOpen]  = useState(false);
  const [editing,   setEditing]   = useState(null);
  const [statsId,   setStatsId]   = useState(null);
  const [mailId,    setMailId]    = useState(null);
  const [webhookId, setWebhookId] = useState(null);
  const [defaultId, setDefaultId] = useState("");
  const [allowAll,  setAllowAll]  = useState(false);
  const [savingGlobal, setSavingGlobal] = useState(false);
  const [search,    setSearch]    = useState("");

  const load = useCallback(() => {
    setLoading(true);
    Promise.all([api.offices.list(), api.branches.list(), api.settings.get()])
      .then(([off, br, s]) => {
        setOffices(off);
        setBranches(br);
        setSettings(s);
        setDefaultId(s.default_office_id || "");
        setAllowAll(s.offices_allow_all === "1");
      })
      .catch(() => toast.error("Failed to load"))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  const toggleActive = async (o) => {
    try { await api.offices.update(o.id, { name: o.name, isActive: !o.isActive }); load(); }
    catch (e) { toast.error(e.message); }
  };

  const handleDelete = async (o) => {
    if (!window.confirm(`Delete office ${o.code}?`)) return;
    try { await api.offices.remove(o.id); toast.success("Office deleted"); load(); }
    catch (e) { toast.error(e.message); }
  };

  const setAsDefault = async (id) => {
    const next = defaultId === String(id) ? "" : String(id);
    try { await api.settings.update({ default_office_id: next }); setDefaultId(next); } catch (e) { toast.error(e.message); }
  };

  const toggleAllowAll = async () => {
    setSavingGlobal(true);
    const next = !allowAll;
    try {
      await api.settings.update({ offices_allow_all: next ? "1" : "0" });
      setAllowAll(next);
      toast.success(next ? "Global access enabled" : "Global access disabled");
    } catch (e) { toast.error(e.message); } finally { setSavingGlobal(false); }
  };

  // Group offices by branch
  const branchMap = Object.fromEntries(branches.map(b => [b.id, b]));
  const grouped = {};
  for (const o of offices) {
    const key = o.branchId || "__none__";
    (grouped[key] = grouped[key] || []).push(o);
  }
  const groupOrder = [...branches.map(b => b.id), "__none__"];

  const filtered = offices.filter(o =>
    !search || o.code.toLowerCase().includes(search.toLowerCase()) ||
    o.name.toLowerCase().includes(search.toLowerCase())
  );
  const filteredGrouped = {};
  for (const o of filtered) {
    const key = o.branchId || "__none__";
    (filteredGrouped[key] = filteredGrouped[key] || []).push(o);
  }

  return (
    <div style={{ maxWidth: 920 }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 20 }}>
        <div>
          <div style={{ fontFamily: T.head, fontSize: 22, fontWeight: 800, color: T.text }}>Offices</div>
          <div style={{ fontFamily: T.body, fontSize: 13, color: T.textMuted, marginTop: 3 }}>
            Operational offices stamped on shipments as EMO, IMO and Controlling Office.
          </div>
        </div>
        <button type="button" onClick={() => { setEditing(null); setFormOpen(true); }}
          style={{ padding: "8px 18px", borderRadius: 9, border: "none", background: T.accent,
            color: "#fff", fontFamily: T.body, fontSize: 13, fontWeight: 600, cursor: "pointer", flexShrink: 0 }}>
          ＋ New Office
        </button>
      </div>

      {/* Global access toggle */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "12px 16px", borderRadius: 10, marginBottom: 16,
        background: allowAll ? T.accent + "12" : T.surface, border: `1px solid ${allowAll ? T.accent + "55" : T.border}` }}>
        <div>
          <div style={{ fontFamily: T.body, fontSize: 13, fontWeight: 600, color: T.text }}>Allow all orgs (global access)</div>
          <div style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted, marginTop: 2 }}>
            All users see shipments from every office regardless of individual assignments.
          </div>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", flexShrink: 0, marginLeft: 20 }}>
          <input type="checkbox" checked={allowAll} disabled={savingGlobal}
            onChange={toggleAllowAll} style={{ accentColor: T.accent, width: 16, height: 16 }} />
          <span style={{ fontFamily: T.body, fontSize: 13, color: allowAll ? T.accent : T.textMuted, fontWeight: 600 }}>
            {allowAll ? "Enabled" : "Disabled"}
          </span>
        </label>
      </div>

      {/* Search */}
      <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search offices…"
        style={{ width: "100%", padding: "8px 12px", borderRadius: 8, border: `1px solid ${T.border}`,
          background: T.bg, fontFamily: T.body, fontSize: 13, color: T.text, outline: "none",
          marginBottom: 16, boxSizing: "border-box" }} />

      {formOpen && (
        <OfficeForm office={editing} branches={branches} offices={offices}
          onSave={() => { setFormOpen(false); setEditing(null); load(); }}
          onCancel={() => { setFormOpen(false); setEditing(null); }} />
      )}

      {loading ? (
        <div style={{ padding: "48px 0", textAlign: "center", fontFamily: T.body, fontSize: 13, color: T.textMuted }}>Loading…</div>
      ) : filtered.length === 0 ? (
        <div style={{ padding: "48px 0", textAlign: "center", fontFamily: T.body, fontSize: 13, color: T.textMuted }}>
          {search ? "No offices match." : "No offices yet — create one above."}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {groupOrder.filter(k => filteredGrouped[k]).map(key => {
            const branch = key !== "__none__" ? branchMap[key] : null;
            return (
              <div key={key}>
                {/* Branch group header */}
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                  <div style={{ fontFamily: T.mono, fontSize: 10, fontWeight: 700, color: T.textMuted,
                    textTransform: "uppercase", letterSpacing: ".1em" }}>
                    {branch ? `${branch.code} — ${branch.name}` : "Unassigned"}
                  </div>
                  <div style={{ flex: 1, height: 1, background: T.border }} />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                  {filteredGrouped[key].map(o => {
                    const dc = DEPT_COLOR[o.department] || {};
                    const isDefault = defaultId === String(o.id);
                    return (
                      <div key={o.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 14px",
                        background: T.surface, border: `1px solid ${isDefault ? T.accent + "66" : T.border}`,
                        borderRadius: 9, opacity: o.isActive ? 1 : 0.55 }}>
                        <label title="Set as org default" style={{ cursor: "pointer", flexShrink: 0 }}>
                          <input type="checkbox" checked={isDefault} onChange={() => setAsDefault(o.id)}
                            style={{ accentColor: T.accent }} />
                        </label>
                        <div style={{ fontFamily: T.mono, fontSize: 13, fontWeight: 700,
                          color: isDefault ? T.accent : T.text, minWidth: 150 }}>
                          {o.code}
                          {isDefault && <span style={{ marginLeft: 6, fontSize: 10, fontFamily: T.body,
                            color: T.accent, background: T.accent + "18", borderRadius: 4, padding: "1px 5px" }}>default</span>}
                        </div>
                        <span style={{ fontSize: 11, fontWeight: 700, borderRadius: 4, padding: "2px 8px",
                          background: dc.bg || T.border + "20", color: dc.text || T.textMuted, flexShrink: 0 }}>
                          {DEPT_LABELS[o.department] || o.department}
                        </span>
                        <div style={{ flex: 1, fontFamily: T.body, fontSize: 13, color: T.textMuted }}>{o.name}</div>
                        {!o.isActive && <span style={{ fontSize: 11, color: T.warning, background: T.warning + "18",
                          borderRadius: 4, padding: "2px 6px", fontWeight: 600 }}>Inactive</span>}
                        <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                          <button type="button" onClick={() => setStatsId(o.id)}
                            style={{ padding: "4px 10px", borderRadius: 6, border: `1px solid ${T.accent}44`,
                              background: "none", cursor: "pointer", fontFamily: T.body, fontSize: 12, color: T.accent }}>
                            Stats
                          </button>
                          <button type="button" onClick={() => setMailId(o.id)}
                            style={{ padding: "4px 10px", borderRadius: 6, border: `1px solid ${T.border}`,
                              background: "none", cursor: "pointer", fontFamily: T.body, fontSize: 12, color: T.text }}>
                            Email Settings
                          </button>
                          <button type="button" onClick={() => setWebhookId(o.id)}
                            style={{ padding: "4px 10px", borderRadius: 6, border: `1px solid ${T.border}`,
                              background: "none", cursor: "pointer", fontFamily: T.body, fontSize: 12, color: T.text }}>
                            Webhook Settings
                          </button>
                          <button type="button" onClick={() => { setEditing(o); setFormOpen(true); }}
                            style={{ padding: "4px 10px", borderRadius: 6, border: `1px solid ${T.border}`,
                              background: "none", cursor: "pointer", fontFamily: T.body, fontSize: 12, color: T.text }}>
                            Edit
                          </button>
                          <button type="button" onClick={() => toggleActive(o)}
                            style={{ padding: "4px 10px", borderRadius: 6, border: `1px solid ${T.border}`,
                              background: "none", cursor: "pointer", fontFamily: T.body, fontSize: 12,
                              color: o.isActive ? T.warning : T.success }}>
                            {o.isActive ? "Deactivate" : "Activate"}
                          </button>
                          <button type="button" onClick={() => handleDelete(o)}
                            style={{ padding: "4px 10px", borderRadius: 6, border: `1px solid ${T.danger}44`,
                              background: "none", cursor: "pointer", fontFamily: T.body, fontSize: 12, color: T.danger }}>
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {statsId && <OfficeStats officeId={statsId} onClose={() => { setStatsId(null); load(); }} />}
      {mailId && <OfficeMailSettingsModal officeId={mailId} onClose={() => setMailId(null)} />}
      {webhookId && <OfficeWebhookSettingsModal officeId={webhookId} onClose={() => setWebhookId(null)} />}
    </div>
  );
}
