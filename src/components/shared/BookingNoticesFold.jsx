import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";
import useUnsavedChanges, { revealElement } from "../../hooks/useUnsavedChanges";
import { trackSave } from "../../navigationGuard";
import { toast } from "../../toast";
import { HZ, HZ_MONO, HZ_BODY } from "../../pages/shipments/shipmentDetailTheme";
import { pillBtnStyle, DotPill } from "../../pages/shipments/schedules/SchedulesParts";
import { FoldSection, FactsPills } from "./FoldSection";

// ─── Carrier Booking → Details → Told when the carrier answers (C2, 2026-12-08) ───────────────────────────────────────
// Mockup "Charge Codes, Retries, E-mails and Copy" (XV6vQpWD…, C2), the user's answers 8 A, 9 B, 10 A: the addresses typed
// here are e-mailed when the carrier answers this shipment's booking, from the export office's mail account, once that office
// has it switched on (Organization → Offices → Email Settings); a confirmation carries the Booking Confirmation (BC01). A shipment with
// no address sends nothing. Rules: lib/booking-notices.js; the list: GET/POST/DELETE /api/shipments/:id/notify-recipients.

const label = () => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted });
const hint = () => ({ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textMuted, lineHeight: 1.45 });
const input = () => ({ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text, background: HZ.surface2, border: `1px solid ${HZ.border}`, borderRadius: 10,
  padding: "7px 12px", boxSizing: "border-box", minWidth: 0 });
const row = () => ({ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 10, background: HZ.tint, border: `1px solid ${HZ.border}`, minWidth: 0 });
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
const when = at => (at ? new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
const SENT_COLOR = { sent: () => HZ.good, failed: () => HZ.crit, sending: () => HZ.info };

// The office's switch in words: whether these addresses are e-mailed at all, and on which answers.
export function officeLine(office, choices = []) {
  if (!office?.id) return { on: false, text: "The shipment has no export office yet: the e-mails go out from its mail account." };
  const name = office.name || office.code || "The export office";
  if (!office.hasMailAccount) return { on: false, text: `${name} has no active mail account, so nothing is sent. An admin sets it up in Organization → Offices → ${office.code || name} → Email Settings.` };
  if (!office.enabled) return { on: false, text: `Off for ${name}: nothing is sent until an admin switches it on in Organization → Offices → ${office.code || name} → Email Settings.` };
  // "Every answer" is the usual ones; an opt-in answer (a change after confirming) is named when it is ticked.
  const events = office.events || [], usual = choices.filter(c => !c.optIn), extra = choices.filter(c => c.optIn && events.includes(c.key));
  const all = usual.length > 0 && usual.every(c => events.includes(c.key));
  const names = events.filter(k => !choices.find(c => c.key === k)?.optIn).map(k => (choices.find(c => c.key === k)?.label || k).toLowerCase());
  const text = `${all ? "every answer" : names.join(", ")}${extra.length ? `${all || names.length ? ", and " : ""}${extra.map(c => c.label.toLowerCase()).join(", ")}` : ""}`;
  return { on: true, text: `${name} sends them from its mail account when the carrier answers: ${text}.` };
}

export function BookingNoticesFold({ shipment, canEdit, requestedBy, open, onToggle }) {
  const [data, setData] = useState(null);
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.shipments.notifyRecipients(shipment.id).then(setData).catch(() => setData(null)), [shipment.id]);
  useEffect(() => { load(); }, [load]);

  // → true when added; a refusal is toasted. Tracked: leaving the page waits for it.
  const add = () => trackSave((async () => {
    const e = email.trim();
    if (!EMAIL.test(e)) { toast.error(`${e || "That"} isn't an e-mail address`); return false; }
    setBusy(true);
    try {
      setData(await api.shipments.addNotifyRecipient(shipment.id, { email: e, name: name.trim() }));
      setEmail(""); setName(""); setAdding(false);
      toast.success(`${e} is told when the carrier answers`);
      return true;
    } catch (err) { toast.error(err.message); return false; }
    finally { setBusy(false); }
  })());
  const remove = async r => {
    setBusy(true);
    try { setData(await api.shipments.removeNotifyRecipient(shipment.id, r.id)); toast.success(`${r.email} is off the list`); }
    catch (err) { toast.error(err.message); }
    finally { setBusy(false); }
  };
  // An address typed and not added yet is added on the way out; one that isn't an address keeps the page here.
  useUnsavedChanges({
    id: "booking-notices", label: "Told when the carrier answers", enabled: adding,
    isDirty: () => !!email.trim(),
    save: async () => {
      if (!EMAIL.test(email.trim())) return { ok: false, error: `${email.trim()} isn't an e-mail address` };
      return (await add()) ? { ok: true } : { ok: false, error: "The address wasn't added", shown: true };
    },
    reveal: () => setTimeout(() => revealElement(document.querySelector('[data-testid="booking-notices-add-form"]')), 0),
  });

  if (!data) return null;
  const list = data.recipients || [];
  const office = officeLine(data.office, data.choices);
  const choiceLabel = k => data.choices?.find(c => c.key === k)?.label || k;
  const summary = [
    { label: "To", value: list.length ? `${list.length} address${list.length === 1 ? "" : "es"}` : "nobody", warn: !list.length },
    { label: "Office", value: office.on ? "on" : "off", warn: !office.on },
    ...(data.sent?.[0] ? [{ label: "Last", value: `${choiceLabel(data.sent[0].event).toLowerCase()}, ${data.sent[0].status}`, warn: data.sent[0].status === "failed" }] : []),
  ];
  const status = !list.length ? <DotPill color={HZ.textFaint} testId="booking-notices-status">No addresses</DotPill>
    : office.on ? <DotPill color={HZ.good} testId="booking-notices-status">{`${list.length} told`}</DotPill>
    : <DotPill color={HZ.warn} testId="booking-notices-status">Office off</DotPill>;

  return (
    <FoldSection id="shpbooking-notices-section" testId="booking-notices" label="Told when the carrier answers" open={open} onToggle={onToggle}
      status={status} summary={<FactsPills testId="booking-notices-summary" items={summary} />}
      actions={canEdit && !adding ? <button type="button" data-testid="booking-notices-add" style={pillBtnStyle({ accent: true })} onClick={() => setAdding(true)}>＋ Add</button> : null}>
      <div data-testid="booking-notices-office" style={{ ...hint(), color: office.on ? HZ.textMuted : HZ.warn }}>{office.text}</div>

      <div style={{ display: "grid", gap: 6 }}>
        {list.length === 0 && !adding && (
          <div data-testid="booking-notices-empty" style={hint()}>Nobody on this shipment yet, so no e-mail goes out.{canEdit ? " ＋ Add puts an address on the list." : ""}</div>
        )}
        {list.map(r => (
          <div key={r.id} data-testid={`booking-notices-row-${r.email}`} style={row()}>
            <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
              <b style={{ fontFamily: HZ_MONO, fontSize: 12.5, color: HZ.text }}>{r.email}</b>
              {r.name && <span style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.textMuted }}> · {r.name}</span>}
            </span>
            {r.addedBy && <span style={{ ...hint(), whiteSpace: "nowrap" }}>added by {r.addedBy}</span>}
            {canEdit && (
              <button type="button" aria-label={`Take ${r.email} off the list`} data-testid={`booking-notices-remove-${r.email}`} disabled={busy} onClick={() => remove(r)}
                style={{ background: "none", border: 0, color: HZ.textMuted, cursor: busy ? "wait" : "pointer", fontSize: 15, padding: "0 4px" }}>×</button>
            )}
          </div>
        ))}
        {adding && (
          <form data-testid="booking-notices-add-form" onSubmit={e => { e.preventDefault(); add(); }} style={{ ...row(), flexWrap: "wrap" }}>
            <input type="email" autoFocus aria-label="E-mail address" data-testid="booking-notices-email" placeholder="bookings@shipper.com" value={email}
              aria-invalid={email.trim() && !EMAIL.test(email.trim()) ? "true" : undefined}
              onChange={e => setEmail(e.target.value)} style={{ ...input(), flex: "2 1 220px", fontFamily: HZ_MONO }} />
            <input aria-label="Name" data-testid="booking-notices-name" placeholder="Name (optional)" value={name} onChange={e => setName(e.target.value)}
              style={{ ...input(), flex: "1 1 160px" }} />
            <button type="submit" data-testid="booking-notices-save" disabled={busy || !email.trim()} style={pillBtnStyle({ accent: true, disabled: busy || !email.trim() })}>Add</button>
            <button type="button" data-testid="booking-notices-cancel" onClick={() => { setAdding(false); setEmail(""); setName(""); }} style={pillBtnStyle()}>Cancel</button>
          </form>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: "8px 16px" }}>
        <div><span style={label()}>Copy</span><div style={{ ...hint(), color: HZ.text }}>{requestedBy ? `${requestedBy}, who sent the booking request` : "Whoever sends the booking request"}</div></div>
        <div><span style={label()}>Attached</span><div style={{ ...hint(), color: HZ.text }}>The Booking Confirmation (BC01), when the carrier confirms; it is saved on Documents too</div></div>
      </div>

      {data.sent?.length > 0 && (
        <div style={{ display: "grid", gap: 6 }}>
          <span style={label()}>Sent</span>
          {data.sent.map(n => (
            <div key={n.id} data-testid={`booking-notices-sent-${n.id}`} style={{ ...row(), alignItems: "flex-start", flexWrap: "wrap" }}>
              <DotPill color={(SENT_COLOR[n.status] || (() => HZ.textMuted))()}>{n.status === "sent" ? "Sent" : n.status === "failed" ? "Not sent" : "Sending"}</DotPill>
              <span style={{ flex: 1, minWidth: 200, fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text }}>
                {choiceLabel(n.event)} · to {n.recipients.join(", ")}{n.cc ? `, copy ${n.cc}` : ""}
                {n.error && <span style={{ display: "block", ...hint(), color: n.status === "failed" ? HZ.crit : HZ.textMuted }}>{n.status === "failed" ? n.error : n.error.replace(/^no BC01: /, "No BC01 attached: ")}</span>}
              </span>
              <span style={{ ...hint(), whiteSpace: "nowrap" }}>{when(n.sentAt || n.createdAt)}</span>
            </div>
          ))}
        </div>
      )}
    </FoldSection>
  );
}
