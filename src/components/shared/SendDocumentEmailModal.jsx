import { useState, useEffect } from "react";
import { T } from "../../tokens";
import { api } from "../../api";
import { toast } from "../../toast";
import { Modal } from "../primitives/Modal";
import Btn from "../primitives/Btn";
import { docTypeLabel } from "../../utils/documentBuilders";
import { SEND_DESK, deskFor } from "../../utils/lineAgentDesks";

// ─── Send Document Email Modal ─────────────────────────────────────────────────
// Always sends from the shipment's EMO (Export Managing Office) — a direct scope decision,
// not a user-facing office picker (see the shipped plan). Recipient candidates mirror
// GenerateDocumentModal.handlePreview's existing party-resolution pattern just below.
// The shipment's line agent comes first for a document the carrier side reads (2026-12-23, §8.77): BR01 goes to the booking agent's
// Bookings desk, MB01 and DG01 to its Documentation desk (General when that desk has no e-mail), with the desk's Cc. A person can
// still pick another address or type one.

const SendDocumentEmailModal = ({ shipment, doc, onClose }) => {
  const [candidates, setCandidates] = useState([]);
  const [loadingCandidates, setLoadingCandidates] = useState(true);
  const [to,          setTo]          = useState("");
  const [cc,          setCc]          = useState("");
  const [customMode,  setCustomMode]  = useState(false);
  const [subject,     setSubject]     = useState(`${docTypeLabel(doc.docType)} — ${shipment.id}`);
  const [message,     setMessage]     = useState(`Please find attached the ${docTypeLabel(doc.docType)} for shipment ${shipment.id}.`);
  const [sending,     setSending]     = useState(false);

  useEffect(() => {
    (async () => {
      const fixedRoles = [
        ["Shipper", shipment.shipperId, shipment.shipperName],
        ["Consignee", shipment.consigneeId, shipment.consigneeName],
        ["Notify Party", shipment.notifyId, shipment.notifyName],
        ["Principal", shipment.principalId, shipment.principalName],
      ].filter(([, id]) => id);
      const parties = await api.shipmentParties.list(shipment.id).catch(() => []);
      const allRefs = [...fixedRoles, ...parties.map(p => [p.role, p.customerId, p.customerName])];
      const resolved = await Promise.all(allRefs.map(async ([role, customerId, name]) => {
        const cust = await api.customers.get(customerId).catch(() => null);
        return cust?.email ? { role, name: name || cust.companyName, email: cust.email } : null;
      }));
      // The booking agent's desk for this document (or its General desk for any other), first when the document is the carrier's.
      const want = SEND_DESK[doc.docType];
      const offices = await api.shipments.carrierOffices.get(shipment.id).catch(() => null);
      const agent = offices?.roles?.[want?.role === "import" ? "import" : "booking"]?.office;
      const desk = agent?.desks ? deskFor(agent.desks, want?.desk || "general") : null;
      const deskCandidate = desk ? { role: `${desk.label} desk`, name: agent.name, email: desk.email, cc: desk.cc || "", desk: true, fallback: !!want && desk.fallback, wanted: want?.desk } : null;
      const list = [...(deskCandidate && want ? [deskCandidate] : []), ...resolved.filter(Boolean), ...(deskCandidate && !want ? [deskCandidate] : [])];
      setCandidates(list);
      if (list.length) { setTo(list[0].email); setCc(list[0].cc || ""); } else setCustomMode(true);
      setLoadingCandidates(false);
    })();
  }, [shipment.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSend = async () => {
    if (!to.trim()) return toast.error("A recipient email address is required");
    setSending(true);
    try {
      await api.documents.sendEmail(shipment.id, doc.id, { to: to.trim(), cc: cc.trim(), subject, message });
      toast.success(`Sent to ${to.trim()}${cc.trim() ? ` (Cc ${cc.trim()})` : ""}`);
      onClose();
    } catch (ex) { toast.error(ex.message); } finally { setSending(false); }
  };

  return (
    <Modal title={`Send — ${doc.filename}`} onClose={onClose} width={480}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ fontFamily: T.body, fontSize: 11.5, color: T.textMuted,
          background: T.bg, border: `1px solid ${T.border}`, borderRadius: 6, padding: "6px 10px" }}>
          Sends from <strong>{shipment.emoOfficeName || "the shipment's Export Managing Office"}</strong>
          {shipment.emoOfficeName ? "" : " — configure it under Parties & Offices if unset"}.
        </div>
        <div>
          <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 6 }}>To</div>
          {!customMode && candidates.length > 0 ? (
            <select data-testid="send-email-to" value={to} onChange={e => { if (e.target.value === "__custom__") { setCustomMode(true); setTo(""); setCc(""); }
              else { setTo(e.target.value); setCc(candidates.find(c => c.email === e.target.value)?.cc || ""); } }}
              style={{ width: "100%", fontFamily: T.body, fontSize: 13, background: T.surface, color: T.text,
                border: `1px solid ${T.border}`, borderRadius: 6, padding: "8px 10px", cursor: "pointer" }}>
              {candidates.map(c => <option key={`${c.role}-${c.email}`} value={c.email}>{c.role}: {c.name} &lt;{c.email}&gt;</option>)}
              <option value="__custom__">Other (enter manually)…</option>
            </select>
          ) : (
            <input type="email" data-testid="send-email-to-input" value={to} onChange={e => setTo(e.target.value)} placeholder="recipient@example.com"
              style={{ width: "100%", fontFamily: T.body, fontSize: 13, background: T.surface, color: T.text,
                border: `1px solid ${T.border}`, borderRadius: 6, padding: "7px 10px", boxSizing: "border-box" }} />
          )}
          {(() => { const d = !customMode && candidates.find(c => c.email === to && c.desk); return d ? (
            <div data-testid="send-email-desk-note" style={{ fontFamily: T.body, fontSize: 11, color: d.fallback ? (T.warning || T.textMuted) : T.textMuted, marginTop: 4 }}>
              {d.fallback ? `${d.name} has no e-mail on that desk: its General desk is filled in.` : `The ${d.role} of ${d.name}, the shipment's line agent.`} You can pick or type another address.
            </div>) : null; })()}
          {!loadingCandidates && candidates.length === 0 && (
            <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginTop: 4 }}>
              No party on this shipment has an email on file — enter one manually.
            </div>
          )}
        </div>
        <div>
          <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>Cc</div>
          <input data-testid="send-email-cc" value={cc} onChange={e => setCc(e.target.value)} placeholder="Optional, comma-separated"
            style={{ width: "100%", fontFamily: T.body, fontSize: 13, background: T.surface, color: T.text,
              border: `1px solid ${T.border}`, borderRadius: 6, padding: "7px 10px", boxSizing: "border-box" }} />
        </div>
        <div>
          <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>Subject</div>
          <input value={subject} onChange={e => setSubject(e.target.value)}
            style={{ width: "100%", fontFamily: T.body, fontSize: 13, background: T.surface, color: T.text,
              border: `1px solid ${T.border}`, borderRadius: 6, padding: "7px 10px", boxSizing: "border-box" }} />
        </div>
        <div>
          <div style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>Message</div>
          <textarea value={message} onChange={e => setMessage(e.target.value)} rows={4}
            style={{ width: "100%", fontFamily: T.body, fontSize: 13, background: T.surface, color: T.text,
              border: `1px solid ${T.border}`, borderRadius: 6, padding: "8px 10px", resize: "vertical", boxSizing: "border-box" }} />
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", borderTop: `1px solid ${T.border}`, paddingTop: 14 }}>
          <Btn variant="secondary" onClick={onClose}>Cancel</Btn>
          <Btn onClick={handleSend} disabled={sending || !to.trim()}>{sending ? "Sending…" : "Send →"}</Btn>
        </div>
      </div>
    </Modal>
  );
};

export default SendDocumentEmailModal;
