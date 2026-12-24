import { useEffect, useState } from "react";
import { toast } from "../../toast";
import { Modal } from "../primitives/Modal";
import { HZ, HZ_MONO, HZ_BODY } from "../../pages/shipments/shipmentDetailTheme";
import { ctaStyle, pillBtnStyle } from "../../pages/shipments/schedules/SchedulesParts";

// An e-mail to a line agent's desk (2026-12-23, ARCHITECTURE.md §8.77): Freight Audit's "E-mail the dispute" (the issuing agent's
// Accounts desk, Equipment for a D&D line) and the Arrival Notice page's "Ask for release" (the import agent's Import desk). The server
// proposes the address and the words (load()); the person sees where it goes, can change any of it, and presses Send (send(body)).
// General is used when the desk wanted has no e-mail, and the dialog says so. Trade Horizon Next inside the shared Modal.

const inp = (mono = false) => ({ fontFamily: mono ? HZ_MONO : HZ_BODY, fontSize: 13, color: HZ.text, background: HZ.surface2, border: `1px solid ${HZ.border}`,
  borderRadius: 10, padding: "7px 10px", width: "100%", minWidth: 0, boxSizing: "border-box" });
const lbl = () => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted, marginBottom: 4, display: "block" });
const DESK_WORDS = { accounts: "Accounts", equipment: "Equipment & D&D", import: "Import & release", bookings: "Bookings", documentation: "Documentation & B/L" };

export default function AgentEmailModal({ title, fromText, load, send, onClose, onSent, testId = "agent-email" }) {
  const [proposal, setProposal] = useState(null);
  const [f, setF] = useState({ to: "", cc: "", subject: "", message: "" });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    load().then(p => { setProposal(p); setF({ to: p.to || "", cc: p.cc || "", subject: p.subject || "", message: p.message || "" }); })
      .catch(e => { setProposal({}); setProblem(e.message); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = patch => { setF(x => ({ ...x, ...patch })); setProblem(""); };
  const deskEmail = proposal?.to || "";
  const wanted = DESK_WORDS[proposal?.wanted] || "";
  const ready = f.to.trim() && f.subject.trim();
  const go = async () => {
    if (!ready || busy) return;
    setBusy(true); setProblem("");
    try { const r = await send({ to: f.to.trim(), cc: f.cc.trim(), subject: f.subject.trim(), message: f.message }); toast.success(`Sent to ${r?.to || f.to.trim()}`); onSent?.(r); onClose(); }
    catch (e) { setProblem(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal title={title} onClose={onClose} width={640}>
      {!proposal ? <div style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted }}>Loading…</div> : (
        <div data-testid={testId} style={{ display: "grid", gap: 12, fontFamily: HZ_BODY, color: HZ.text }}>
          <label><span style={lbl()}>To</span>
            <input data-testid={`${testId}-to`} type="email" value={f.to} onChange={e => set({ to: e.target.value })} style={inp(true)} placeholder="the agent's e-mail" /></label>
          <div data-testid={`${testId}-to-note`} style={{ fontSize: 12, color: proposal.desk?.fallback || !deskEmail ? HZ.warn : HZ.textMuted, marginTop: -6, lineHeight: 1.5 }}>
            {f.to.trim() && deskEmail && f.to.trim() !== deskEmail
              ? <>Changed. <button type="button" onClick={() => set({ to: deskEmail, cc: proposal.cc || "" })} style={{ background: "none", border: 0, padding: 0, color: HZ.cyan, cursor: "pointer", font: "inherit" }}>Back to {deskEmail}</button></>
              : proposal.desk ? `The ${proposal.desk.label} desk of ${proposal.agent?.name}${proposal.desk.fallback ? `: it has no ${wanted} desk e-mail` : ""}.`
              : proposal.agent ? `${proposal.agent.name} has no e-mail on its ${wanted} or General desk: type the address, or add it under Master Data → Suppliers → Line Agents.`
              : "No line agent is set for this: type the address."}
          </div>
          <label><span style={lbl()}>Cc</span><input data-testid={`${testId}-cc`} value={f.cc} onChange={e => set({ cc: e.target.value })} style={inp()} placeholder="Optional, comma-separated" /></label>
          <label><span style={lbl()}>Subject</span><input data-testid={`${testId}-subject`} value={f.subject} onChange={e => set({ subject: e.target.value })} style={inp()} /></label>
          <label><span style={lbl()}>Message</span><textarea data-testid={`${testId}-message`} value={f.message} onChange={e => set({ message: e.target.value })} rows={9}
            style={{ ...inp(), resize: "vertical", lineHeight: 1.5 }} /></label>
          {fromText && <div style={{ fontSize: 12, color: HZ.textMuted }}>{fromText}</div>}
          {problem && <div role="alert" data-testid={`${testId}-problem`} style={{ fontSize: 12.5, color: HZ.crit }}>{problem}</div>}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button type="button" style={pillBtnStyle()} onClick={onClose}>Cancel</button>
            <button type="button" data-testid={`${testId}-send`} onClick={go} disabled={!ready || busy} style={ready ? ctaStyle({ disabled: busy }) : pillBtnStyle({ disabled: true })}>{busy ? "Sending…" : "Send"}</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
