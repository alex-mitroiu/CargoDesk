import { useState, useEffect, useCallback, useRef } from "react";
import { api } from "../../api";
import useUnsavedChanges, { revealElement } from "../../hooks/useUnsavedChanges";
import { toast } from "../../toast";
import { Modal } from "../primitives/Modal";
import Btn from "../primitives/Btn";
import { useAuth } from "../../AuthContext";
import { HZ, HZ_MONO, HZ_BODY, useHorizonFonts } from "../../pages/shipments/shipmentDetailTheme";
import { buildHouseBlHtml, houseBlStatement, houseBlNumber, houseBlTermsOf } from "../../utils/houseBlDocument";

// ─── House B/L panel (Epic TKT-C7EBU3) ────────────────────────────────────────
// Top of the shipment's Documents page (approved mockups https://claude.ai/artifact/Tr9cyqXe31HqYTxy63ap7Z
// and https://claude.ai/artifact/CnuymDL2eUEnxnD8oDtj57). Reads GET /api/shipments/:id/house-bl
// (lib/house-bl.js) and drives the House B/L through its states: what blocks issue and where to fix it;
// what the copy says (on board or received for shipment, originals, copies, freight); issue, which takes
// the number from the office series first and prints the copy with it; then paper (the originals log,
// surrendered, release, the telex release notice) or eBL; corrections (surrender for amendment, then the
// next version under the same number); void with a reason. The documents list below shares `docs`: any
// change there reloads this panel, and this panel's changes call onChanged.

const fmtDay = d => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "");
const todayIso = () => new Date().toISOString().slice(0, 10);

// Where each readiness item (lib/house-bl.js readiness wording) is fixed.
export const fixPlaceOf = (item, shipmentId) => {
  const go = suffix => `#shipments/${shipmentId}/${suffix}`;
  if (/^(Shipper|Consignee)/.test(item)) return /address/.test(item) ? { label: "Customers", href: "#mdm-customers" } : { label: "Parties & Offices", href: go("parties") };
  if (/^Notify party/.test(item)) return { label: "Parties & Offices", href: go("parties") };
  if (/^Port of loading|^Vessel/.test(item)) return { label: "Contracts & Schedules", href: go("schedules") };
  if (/carrier booking/.test(item)) return { label: "Carrier Booking", href: go("booking/details") };
  if (/^Release type|^B\/L number|^A Sea Waybill can't be issued to order/.test(item)) return { label: "Conditions", href: go("conditions") };
  if (/AES/.test(item)) return { label: "Customs Filing", href: go("customs-filing/details") };
  if (/^Container|^At least one container/.test(item)) return { label: "Cargo", href: go("containers") };
  if (/^Loading/.test(item)) return { label: "Milestones & Events", href: go("milestones") };
  return null;
};

// 0 Draft · 1 Issued · 2 Surrendered · 3 Released
export const stageOf = td => (!td || td.status === "DRAFT" ? 0 : td.releasedAt ? 3 : td.status === "SURRENDERED_FOR_DELIVERY" ? 2 : 1);

const EVENT_TEXT = {
  MIGRATED: () => "Moved into the House B/L record",
  DRAFTED: d => (d.version > 1 ? `Version ${d.version} drafted` : "Draft generated"),
  REDRAFTED: () => "Draft regenerated",
  ISSUED: d => `${d.version > 1 ? `Version ${d.version} issued` : "Issued"}${d.shippedOnBoard === false ? ", received for shipment" : ", shipped on board"}${d.date ? ` ${fmtDay(d.date)}` : ""}`
    + (d.originals !== undefined ? ` · ${d.originals} original${d.originals === 1 ? "" : "s"}, ${d.copies || 0} cop${d.copies === 1 ? "y" : "ies"}` : ""),
  VOIDED: d => `Voided${d.reason ? `: ${d.reason}` : ""}`,
  SURRENDERED_FOR_DELIVERY: d => (d.kind === "destination" ? `Originals presented at destination${d.presentedBy ? ` by ${d.presentedBy}` : ""}`
    : d.kind === "platform" ? `eBL surrendered for delivery (SURR)${d.presentedBy ? ` by ${d.presentedBy}` : ""}` : "Surrendered at origin"),
  RELEASED: () => "Cargo released",
  RELEASED_WITH_OVERRIDE: d => `Released with an override${d.reason ? `: ${d.reason}` : ""}`,
  EBL_ISSUANCE_REQUESTED: d => `Sent to ${d.platform} as an eBL`,
  EBL_ISSUED: d => `${d.platform} issued the eBL (ISSU)`,
  EBL_ISSUANCE_REFUSED: d => `${d.platform} refused it (${d.code})${d.reason ? `: ${d.reason}` : ""}`,
  EBL_SURRENDER_FOR_DELIVERY_REQUESTED: () => "Surrender for delivery requested (SREQ)",
  EBL_SURRENDER_FOR_AMENDMENT_REQUESTED: () => "Surrender for amendment requested (AREQ)",
  EBL_SURRENDER_REJECTED: d => `Surrender rejected (SREJ)${d.comments ? `: ${d.comments}` : ""}`,
  SURRENDERED_FOR_AMENDMENT: d => `Surrendered for amendment${d.reason ? `: ${d.reason}` : ""}`,
  ORIGINALS_HANDED_OVER: d => `Originals handed over: ${d.count} of ${d.total} ${d.method === "In person" ? "in person" : `by ${String(d.method || "").toLowerCase()}`} to ${d.to}${d.trackingRef ? ` (${d.trackingRef})` : ""}`,
  ORIGINALS_RETURNED: d => `Originals returned: ${d.count} by ${d.from || "the holder"}${d.method === "In person" ? " in person" : d.method ? ` by ${String(d.method).toLowerCase()}` : ""}`,
  ON_BOARD_NOTATION: d => `On-board notation added: shipped on board ${d.date || ""}${d.source ? ` (${d.source})` : ""}`,
  APPROVAL_REQUESTED: d => `Draft sent to the shipper for approval: ${d.to}${d.emailed ? "" : " (recorded; not emailed)"}`,
  APPROVED_BY_SHIPPER: () => "The shipper approved the draft",
  CHANGES_REQUESTED_BY_SHIPPER: d => `The shipper asked for changes${d.comment ? `: “${d.comment}”` : ""}`,
  TELEX_RELEASE_NOTICE: d => (d.sent ? `Telex release notice to ${d.office} (Kanban task)` : "Telex release: no import office on the shipment, nobody was told"),
};
export const eventText = e => (EVENT_TEXT[e.eventType] ? EVENT_TEXT[e.eventType](e.detail || {}) : e.eventType);

const card = () => ({ padding: "16px 18px", borderRadius: 10, background: HZ.surface, border: `1px solid ${HZ.border}`, display: "flex", flexDirection: "column", gap: 12 });
const box = () => ({ display: "flex", flexDirection: "column", gap: 8, padding: "11px 13px", borderRadius: 8, border: `1px solid ${HZ.borderStrong}` });
const inputStyle = () => ({ padding: "6px 8px", borderRadius: 6, border: `1px solid ${HZ.borderStrong}`, background: HZ.bg, color: HZ.text, fontFamily: HZ_BODY, fontSize: 12.5 });
const fieldLabel = () => ({ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: HZ.textMuted });
const chipStyle = (bg, fg, border) => ({ fontFamily: HZ_MONO, fontSize: 10.5, fontWeight: 700, letterSpacing: ".06em", padding: "3px 9px",
  borderRadius: 999, background: bg, color: fg, border: `1px solid ${border}`, whiteSpace: "nowrap" });

const statusChipOf = (td, amends) => {
  if (!td && amends) return { text: `AMENDING · v${amends.version + 1}`, style: chipStyle(HZ.warnBg, HZ.warn, HZ.warn + "66") };
  if (!td) return { text: "NONE YET", style: chipStyle(HZ.surface2, HZ.textMuted, HZ.borderStrong) };
  if (td.releasedAt) return { text: td.isElectronic ? "RELEASED · eBL" : "RELEASED", style: chipStyle(HZ.cyanBg, HZ.cyan, HZ.cyan + "66") };
  if (td.status === "DRAFT") return { text: amends ? `DRAFT · v${td.version}` : "DRAFT", style: chipStyle(HZ.surface2, HZ.textMuted, HZ.borderStrong) };
  if (td.status.startsWith("PENDING")) return { text: "SURRENDER ASKED", style: chipStyle(HZ.warnBg, HZ.warn, HZ.warn + "66") };
  if (td.status === "SURRENDERED_FOR_DELIVERY") return { text: "SURRENDERED", style: chipStyle(HZ.infoBg, HZ.info, HZ.info + "66") };
  return { text: td.isElectronic ? (td.eblIssuanceStatus === "PENDING" ? "eBL PENDING" : "ISSUED · eBL") : "ISSUED", style: chipStyle(HZ.goodBg, HZ.good, HZ.good + "66") };
};

const TO_ORDER_TEXT = { "": "Named", CONSIGNEE: "To order of the consignee", SHIPPER: "To order (of the shipper)" };

const Row = ({ label, children }) => (
  <>
    <dt style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.textMuted }}>{label}</dt>
    <dd style={{ margin: 0, fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text }}>{children}</dd>
  </>
);

// ─── Release dialog (gap G19) ─────────────────────────────────────────────────
const CHECKS = [
  { key: "originals", name: "Originals surrendered", ok: "Surrendered, or none to surrender" },
  { key: "collect_charges", name: "Collect charges paid", ok: "None open" },
  { key: "credit_hold", name: "Consignee not on credit hold", ok: "No hold" },
];
export const ReleaseCargoModal = ({ blocks = [], warnings = [], canOverride, onRelease, onClose }) => {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const blocked = blocks.length > 0;
  const go = async override => { setBusy(true); try { await onRelease(override ? { override: true, overrideReason: reason.trim() } : {}); } finally { setBusy(false); } };
  return (
    <Modal title="Release cargo" onClose={onClose} width={560} data-testid="house-bl-release-modal">
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 8 }}>
          {CHECKS.map(c => {
            const b = blocks.find(x => x.key === c.key);
            return (
              <li key={c.key} data-testid={`house-bl-release-check-${c.key}`}
                style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "10px 12px", borderRadius: 8,
                  background: b ? HZ.critBg : HZ.goodBg, border: `1px solid ${(b ? HZ.crit : HZ.good) + "55"}` }}>
                <span style={chipStyle("transparent", b ? HZ.crit : HZ.good, (b ? HZ.crit : HZ.good) + "66")}>{b ? "BLOCKS" : "OK"}</span>
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <b style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text }}>{c.name}</b>
                  <span style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.textMuted }}>{b ? b.message : c.ok}</span>
                </div>
              </li>
            );
          })}
        </ul>
        {/* The carrier's release of the Master B/L (2026-11-10): told, never a block. */}
        {warnings.map(w => (
          <div key={w.key} data-testid={`house-bl-release-warning-${w.key}`}
            style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "10px 12px", borderRadius: 8, background: HZ.warnBg, border: `1px solid ${HZ.warn}55` }}>
            <span style={chipStyle("transparent", HZ.warn, HZ.warn + "66")}>NOTE</span>
            <span style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text }}>{w.message}. You can still release to your consignee.</span>
          </div>
        ))}
        {blocked && canOverride && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "12px 14px", borderRadius: 8, background: HZ.warnBg, border: `1px solid ${HZ.warn}55` }}>
            <b style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text }}>Override, finance only</b>
            <span style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.textMuted }}>The reason and the checks it overrode go on the House B/L's history.</span>
            <label htmlFor="house-bl-override-reason" style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted }}>Reason</label>
            <textarea id="house-bl-override-reason" rows={3} value={reason} onChange={e => setReason(e.target.value)}
              placeholder="e.g. Consignee paid by wire, confirmed with the bank"
              style={{ padding: "8px 10px", borderRadius: 7, border: `1px solid ${HZ.borderStrong}`, background: HZ.bg, color: HZ.text, fontFamily: HZ_BODY, fontSize: 13, resize: "vertical" }} />
          </div>
        )}
        {blocked && !canOverride && (
          <span style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.textMuted }}>An admin or a user with finance access can override these checks.</span>
        )}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Btn variant="secondary" onClick={onClose}>Cancel</Btn>
          {blocked && canOverride && (
            <Btn variant="danger" data-testid="house-bl-release-override" disabled={busy || !reason.trim()} onClick={() => go(true)}>Release with override</Btn>
          )}
          <Btn data-testid="house-bl-release-confirm" disabled={busy || blocked} onClick={() => go(false)}>Release cargo</Btn>
        </div>
        <span style={{ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textMuted }}>Releasing completes Cargo Released and unlocks the Delivery Order.</span>
      </div>
    </Modal>
  );
};

const VoidModal = ({ onVoid, onClose }) => {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Void the House B/L" onClose={onClose} width={480} data-testid="house-bl-void-modal">
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <span style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted }}>It stays on record, marked Voided, and a new House B/L can then be issued. A number from the office series is not used again.</span>
        <label htmlFor="house-bl-void-reason" style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted }}>Reason</label>
        <textarea id="house-bl-void-reason" rows={3} value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. Consignee address wrong"
          style={{ padding: "8px 10px", borderRadius: 7, border: `1px solid ${HZ.borderStrong}`, background: HZ.bg, color: HZ.text, fontFamily: HZ_BODY, fontSize: 13, resize: "vertical" }} />
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Btn variant="secondary" onClick={onClose}>Cancel</Btn>
          <Btn variant="danger" data-testid="house-bl-void-confirm" disabled={busy || !reason.trim()}
            onClick={async () => { setBusy(true); try { await onVoid(reason.trim()); } finally { setBusy(false); } }}>Void</Btn>
        </div>
      </div>
    </Modal>
  );
};

// ─── The panel ────────────────────────────────────────────────────────────────
// onTermsChange(key|null): the terms picked here, for the Documents list, which issues an UPLOADED BL01 with them
// (the pre-release audit, C2, 2026-11-12); null = the export office's default, or an amendment's own.
const HouseBlPanel = ({ shipment, canEdit, docs = [], onChanged, onTermsChange }) => {
  useHorizonFonts();
  const { user, isAdmin } = useAuth();
  const [summary, setSummary] = useState(null);
  const [events,  setEvents]  = useState([]);
  const [choice,  setChoice]  = useState(null);
  const [typed,   setTyped]   = useState("");
  const [counts,  setCounts]  = useState(null);
  const [busy,    setBusy]    = useState(null);
  const [eblOpen, setEblOpen] = useState(false);
  const [platform, setPlatform] = useState("WAVE");
  const [partyCode, setPartyCode] = useState("");
  const [voidOpen, setVoidOpen] = useState(false);
  const [releaseOpen, setReleaseOpen] = useState(false);
  const [amendOpen, setAmendOpen] = useState(false);
  const [amendReason, setAmendReason] = useState("");
  const [handover, setHandover] = useState(null);
  const [presentedBy, setPresentedBy] = useState("");
  // The terms and conditions picked (2026-11-10); null = the export office's default.
  const [termsKey, setTermsKey] = useState(null);
  // The House B/L audit's screens (mockup 12f412e9, built 2026-11-23): originals coming back (1), the clauses added and the
  // shipper's approval of the draft (4), the confirmation before issuing an unapproved draft.
  const [returning, setReturning] = useState(null);
  const [clausesText, setClausesText] = useState("");
  const [approvalTo, setApprovalTo] = useState("");
  const [changesText, setChangesText] = useState(null);
  const [issueAsk, setIssueAsk] = useState(false);
  const startRef = useRef(null); // the draft's settings as they started (the statement, originals, copies, charges, terms, clauses)
  const docsKey = docs.filter(d => d.docType === "BL01").map(d => `${d.id}:${d.status}:${d.blSurrenderedAt || ""}:${d.blReleasedAt || ""}`).join("|");

  const load = useCallback(async () => {
    const s = await api.houseBl.get(shipment.id).catch(() => null);
    setSummary(s);
    // While an amendment is pending, the history shown is the version it replaces.
    const td = s?.live || s?.draft || s?.amends || null;
    setEvents(td ? await api.houseBl.events(shipment.id, td.id).catch(() => []) : []);
    // The statement follows the loading facts, set from the first summary that arrives (a failed fetch
    // must not pin it); after that it's the user's choice.
    if (s) setChoice(c => c ?? (s.onBoard?.shippedOnBoard ? "onboard" : "received"));
  }, [shipment.id]);
  useEffect(() => { load(); }, [load, docsKey]);
  // Originals, copies and charges start from the draft, else the version an amendment replaces, else the
  // release type's usual; they start again when that changes (a new draft, a surrender for amendment).
  const basis = summary ? (summary.draft || summary.amends || null) : null;
  const basisKey = summary ? (basis?.id || "new") : null;
  useEffect(() => {
    if (basisKey === null) return;
    const start = { counts: { originals: basis?.originals ?? (shipment.blReleaseType === "Seaway Bill" ? 0 : 3), copies: basis?.copies ?? 0, withCharges: !!basis?.withCharges },
      termsKey: summary?.terms?.draft?.key || null, clausesText: (basis?.extraClauses || []).join("\n") };
    startRef.current = JSON.stringify({ ...start, choice: choice ?? (summary?.onBoard?.shippedOnBoard ? "onboard" : "received"), typed }); // load() sets the choice just after
    setCounts(start.counts);
    setTermsKey(start.termsKey);
    setClausesText(start.clausesText);
  }, [basisKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving the page (validation phase 3) with the draft's settings changed generates the draft, as "Generate draft" does: it
  // has no other save, and a draft can always be generated again. Issuing, surrendering, releasing and voiding are
  // decisions: leaving never does them. Filled in below, once the panel has loaded.
  const leave = useRef({ dirty: false, save: async () => ({ ok: true }) });
  useUnsavedChanges({
    id: "house-bl-draft", label: "House B/L draft",
    isDirty: () => leave.current.dirty,
    save: () => leave.current.save(),
    reveal: () => revealElement(document.querySelector('[data-testid="house-bl-panel"]')),
  });
  // The shipper's email for the draft's approval: its customer profile's, until someone types another.
  useEffect(() => {
    if (!shipment.shipperId) return;
    api.customers.get(shipment.shipperId).then(c => setApprovalTo(a => a || c?.email || "")).catch(() => {});
  }, [shipment.shipperId]);
  const sharedTermsKey = summary?.terms?.locked ? null : termsKey;
  useEffect(() => { onTermsChange?.(sharedTermsKey); }, [sharedTermsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const live = summary?.live || null, draft = summary?.draft || null, amends = summary?.amends || null;
  const td = live || draft;
  // The platform answers in its own time (Test Tools plays it): look again while something waits on it.
  const waiting = !!live && (live.eblIssuanceStatus === "PENDING" || live.status.startsWith("PENDING_SURRENDER"));
  useEffect(() => {
    if (!waiting) return undefined;
    const t = setInterval(() => { load(); onChanged?.(); }, 4000);
    return () => clearInterval(t);
  }, [waiting, load]);

  if (!summary || !counts) return null;

  const stage = stageOf(live || draft);
  const chip = statusChipOf(live || draft, amends);
  const facts = summary.onBoard || {};
  const swb = shipment.blReleaseType === "Seaway Bill";
  const terms = summary.terms || null;
  // An uploaded BL01 waiting to be confirmed: a draft document with no draft record of its own (C2).
  const uploadedDraft = docs.find(d => d.docType === "BL01" && d.status === "draft" && d.id !== draft?.documentId) || null;
  const termsOpt = houseBlTermsOf(terms, termsKey);
  // Clauses added (audit L4): one per line, up to 10; the copy and the DCSA document carry what's typed here.
  const clauseLines = clausesText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const clausesOk = clauseLines.length <= 10 && clauseLines.every(l => l.length <= 300);
  const statement = houseBlStatement(choice, facts, typed, { ...counts, originals: swb ? 0 : counts.originals, ...(termsKey && !terms?.locked && { termsKey }),
    clauses: clauseLines.slice(0, 10) });
  const statementOk = choice === "received" || !!typed || !!facts.shippedOnBoard;
  // The server's loading item judges the current draft; the copy about to be made follows `choice`. Its terms
  // item judges the draft or the office's default; the copy about to be made carries the terms picked here.
  const termsMissing = !termsOpt ? "Terms and conditions: none on file. An admin loads them under Organisation → B/L Terms"
    : termsOpt.isStarter ? "Terms and conditions: CargoDesk's starter text can't be issued. Pick your own terms, or an admin loads them (Organisation → B/L Terms)" : null;
  const missing = [...(summary.readiness?.missing || []).filter(m => !(statementOk && /^Loading/.test(m)) && !/^Terms and conditions:/.test(m)),
    ...(termsMissing ? [termsMissing] : [])];
  const countsOk = swb ? true : Number.isInteger(Number(counts.originals)) && counts.originals >= 1 && counts.originals <= 9;
  const ready = !live && missing.length === 0 && statementOk && countsOk && clausesOk;
  // The originals both ways (screen 1): { out, back, outstanding, holder }, and what came back.
  const originals = summary.originals || null;
  const returns = events.filter(e => e.eventType === "ORIGINALS_RETURNED");
  // The shipper's approval of the draft (screen 4): null = not asked; STALE = a newer draft than the one sent.
  const approval = draft?.approval || null;
  const approvalStatus = approval?.status || "";
  const canOverride = isAdmin || !!user?.canViewFinance;
  const releaseType = live?.releaseType || shipment.blReleaseType || "";
  const eblShipperId = summary.ebl?.shipperPlatformIds?.find(i => i.platform === platform)?.code || "";
  const number = summary.readiness?.number || null;
  const nextVersion = amends ? amends.version + 1 : null;
  const handovers = events.filter(e => e.eventType === "ORIGINALS_HANDED_OVER");
  const telex = events.filter(e => e.eventType === "TELEX_RELEASE_NOTICE").slice(-1)[0] || null;
  const changed = summary.changedSinceIssue || [];
  const versions = (summary.documents || []).filter(d => (live || amends || draft) && d.reference && d.reference === (live || amends || draft).reference && d.status !== "VOIDED")
    .sort((a, b) => a.version - b.version);

  // → true when it went through; a refusal is toasted here.
  const act = async (key, fn, done) => {
    setBusy(key);
    try { await fn(); if (done) toast.success(done); await load(); onChanged?.(); return true; }
    catch (ex) { toast.error(ex.message); await load(); onChanged?.(); return false; }
    finally { setBusy(null); }
  };
  const build = async docNum => {
    const built = await buildHouseBlHtml(shipment, { docNum, docDate: todayIso(), statement, summary, signatory: user?.name || user?.email || "" });
    if (built.missing) throw new Error(`Missing: ${built.missing.join(", ")}`);
    return api.documents.generate(shipment.id, { html: built.html, filename: built.filename, docType: "BL01", houseBl: built.houseBl });
  };
  const generateDraft = () => act("draft", () => build(houseBlNumber(shipment, summary)), "House B/L draft saved to Documents");
  const draftDirty = !live && !!canEdit && !!startRef.current && JSON.stringify({ counts, termsKey, clausesText, choice, typed }) !== startRef.current;
  leave.current = {
    dirty: draftDirty,
    save: async () => {
      if (!countsOk) return { ok: false, error: "the originals must be 1 to 9 before the draft can be generated" };
      if (!clausesOk) return { ok: false, error: "at most 10 clauses, each up to 300 characters, before the draft can be generated" };
      return (await generateDraft()) ? { ok: true } : { ok: false, shown: true, error: "the draft wasn't generated" };
    },
  };
  // Issue takes the number first (the office series, gap G5) so the copy it prints carries it.
  const issue = () => act("issue", async () => {
    const { number: n } = await api.houseBl.number(shipment.id);
    const doc = await build(n);
    await api.documents.patch(shipment.id, doc.id, { status: "confirmed" });
  }, nextVersion ? `Version ${nextVersion} issued` : "House B/L issued");
  const surrender = () => act("surrender", () => api.documents.blSurrender(shipment.id, live.documentId,
    releaseType === "Original" && presentedBy.trim() ? { presentedBy: presentedBy.trim() } : {}),
    releaseType === "Original" ? "Originals recorded as presented" : "Recorded as surrendered at origin");
  const release = data => act("release", async () => {
    await api.documents.blRelease(shipment.id, live.documentId, data);
    setReleaseOpen(false);
  }, "Cargo released");
  const voidIt = reason => act("void", async () => {
    await api.documents.patch(shipment.id, live.documentId, { status: "voided", voidReason: reason });
    setVoidOpen(false);
  }, "House B/L voided");
  const sendEbl = () => act("ebl", async () => {
    await api.houseBl.issueEbl(shipment.id, { platform, ...(partyCode.trim() && { partyCode: partyCode.trim() }) });
    setEblOpen(false);
  }, `Sent to ${platform}`);
  const surrenderForAmendment = () => act("amend", async () => {
    await api.houseBl.surrenderForAmendment(shipment.id, amendReason.trim());
    setAmendOpen(false); setAmendReason("");
  }, "Surrendered for amendment: issue the next version when it's corrected");
  const openHandover = () => setHandover({ to: shipment.shipperName || "", method: "Courier", trackingRef: "", count: live?.originals ?? 3, handedOverOn: todayIso() });
  const logHandover = () => act("handover", async () => {
    await api.houseBl.originalsHandover(shipment.id, { ...handover, count: Number(handover.count) });
    setHandover(null);
  }, "Handover logged");
  // Screen 1: originals coming back. Screen 2: the on-board notation. Screen 4: the shipper's approval, and the
  // confirmation before issuing a draft the shipper hasn't approved (it warns; it doesn't block).
  const openReturning = () => setReturning({ count: originals?.outstanding || 1, from: originals?.holder || shipment.shipperName || "", method: "In person", returnedOn: todayIso() });
  const recordReturned = () => act("returned", async () => {
    await api.houseBl.originalsReturned(shipment.id, { ...returning, count: Number(returning.count) });
    setReturning(null);
  }, `${returning?.count || ""} original${Number(returning?.count) === 1 ? "" : "s"} recorded as returned`);
  const addNotation = () => act("notation", () => api.houseBl.onBoardNotation(shipment.id), "On-board notation added");
  const sendForApproval = () => act("approval", async () => {
    const r = await api.houseBl.approvalSend(shipment.id, { to: approvalTo.trim() });
    if (r?.note) toast.info(r.note);
  }, "Draft sent to the shipper for approval");
  const answerApproval = (approved, comment = "") => act("approval", async () => {
    await api.houseBl.approvalAnswer(shipment.id, { approved, comment });
    setChangesText(null);
  }, approved ? "Recorded: the shipper approved the draft" : "Recorded: the shipper asked for changes");
  const issueOrAsk = () => (draft && approvalStatus !== "APPROVED" ? setIssueAsk(true) : issue());

  const steps = [["Draft", "regenerating replaces it"], ["Issued", "number and date fixed"], ["Surrendered", "originals back, or the eBL"], ["Released", "Delivery Order unlocks"]];
  const onBoardText = t => (t.isShippedOnBoardType
    ? `Shipped on board${t.shippedOnBoardDate ? ` ${fmtDay(t.shippedOnBoardDate)}` : ", no date yet"}`
    : `Received for shipment${t.receivedForShipmentDate ? ` ${fmtDay(t.receivedForShipmentDate)}` : ""}${t.onBoardNotationDate ? ` · Shipped on board ${fmtDay(t.onBoardNotationDate)} (notation)` : ""}`);
  const numberSourceText = src => (src === "SERIES" ? "office series" : "typed on Conditions");
  const toOrderMode = td?.status !== "DRAFT" && td ? td.toOrderMode : (shipment.blToOrder || "");
  const countsText = t => (t?.originals !== null && t?.originals !== undefined
    ? `${t.originals} original${t.originals === 1 ? "" : "s"}, ${t.copies || 0} cop${t.copies === 1 ? "y" : "ies"} · ${t.withCharges ? "with charges" : "freight as arranged"}`
    : "—");

  return (
    <section data-testid="house-bl-panel" aria-label="House Bill of Lading"
      style={{ display: "flex", flexDirection: "column", gap: 14, marginBottom: 18, fontFamily: HZ_BODY, color: HZ.text }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>House Bill of Lading</h2>
        <span data-testid="house-bl-status" style={chip.style}>{chip.text}</span>
      </div>

      <ol aria-label="House B/L progress" style={{ margin: 0, padding: "12px 16px", listStyle: "none", display: "flex", gap: 8, borderRadius: 10, background: HZ.surfaceSolid, border: `1px solid ${HZ.border}` }}>
        {steps.map(([name, sub], i) => {
          const done = i < stage || (i === 3 && stage === 3), current = i === stage && stage !== 3;
          const ring = done ? HZ.good : current ? HZ.cyan : HZ.borderStrong;
          return (
            <li key={name} aria-current={current ? "step" : undefined} style={{ display: "flex", alignItems: "center", gap: 10, flex: 1 }}>
              <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 24, height: 24, borderRadius: "50%",
                border: `2px solid ${ring}`, color: done ? HZ.good : current ? HZ.cyan : HZ.textMuted, fontFamily: HZ_MONO, fontSize: 11, fontWeight: 700 }}>
                {done ? "✓" : i + 1}
              </span>
              <span style={{ display: "flex", flexDirection: "column" }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: done || current ? HZ.text : HZ.textMuted }}>{name}</span>
                <span style={{ fontSize: 11, color: HZ.textMuted }}>{sub}</span>
              </span>
            </li>
          );
        })}
      </ol>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.25fr)", gap: 14 }}>
        <div style={card()}>
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>The record</h3>
          <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "130px minmax(0, 1fr)", gap: "8px 12px" }}>
            <Row label="B/L number"><span data-testid="house-bl-record-number" style={{ fontFamily: HZ_MONO }}>{live?.reference
              ? `${live.reference} · ${numberSourceText(live.numberSource)}`
              : number?.value ? `${number.value} · ${numberSourceText(number.source)}`
                : number?.next ? `Taken at issue: ${number.next} next` : "Taken at issue"}</span></Row>
            <Row label="Version">{live ? `${live.version}${live.supersedesId ? ", amends the previous version" : ""}` : nextVersion ? `${nextVersion}, amends v${amends.version} (surrendered for amendment)` : "—"}</Row>
            <Row label="Kind">{td ? (td.typeCode === "SWB" ? "Sea Waybill (SWB)" : `Bill of Lading (BOL)${td.isElectronic ? ", electronic" : ""}`) : swb ? "Sea Waybill (SWB)" : "Bill of Lading (BOL)"}</Row>
            <Row label="Release type">{releaseType || "Not set yet"}</Row>
            <Row label="Consignee">{TO_ORDER_TEXT[toOrderMode] || "Named"}{toOrderMode !== "SHIPPER" && shipment.consigneeName ? `: ${shipment.consigneeName}` : ""}</Row>
            <Row label="Originals, copies">{td ? countsText(td) : "—"}</Row>
            <Row label="Says">{td ? onBoardText(td) : "—"}</Row>
            <Row label="Issued">{live?.issueDate ? `${fmtDay(live.issueDate)}${live.placeOfIssue ? ` · ${live.placeOfIssue}` : ""}` : "Not yet"}</Row>
            <Row label="DCSA document">{live?.hasPayload ? (live.payloadErrors ? "Kept; not valid for an eBL yet" : "Kept as issued, passes eBL 3.0") : "Built at issue"}</Row>
          </dl>
          {/* Screen 2 (audit M4): a received-for-shipment B/L gets a dated on-board notation once every container is aboard,
              on the same B/L (UCP 600 art. 20). An eBL's notation is made on its platform. */}
          {live && live.status === "ISSUED" && !live.isShippedOnBoardType && !(live.isElectronic && ["PENDING", "ISSU"].includes(live.eblIssuanceStatus)) && (
            <div data-testid="house-bl-notation" style={{ ...box(), background: live.onBoardNotationDate ? HZ.goodBg : HZ.cyanBg,
              border: `1px solid ${(live.onBoardNotationDate ? HZ.good : HZ.cyan)}55`, fontSize: 12.5 }}>
              {live.onBoardNotationDate ? (
                <span>On-board notation added {fmtDay(live.onBoardNotationDate)} (the last container's loading). The B/L now reads: Received for
                  shipment{live.receivedForShipmentDate ? ` ${fmtDay(live.receivedForShipmentDate)}` : ""} · Shipped on board {fmtDay(live.onBoardNotationDate)}.</span>
              ) : (
                <>
                  <span>{facts.shippedOnBoard
                    ? `${facts.containers === 1 ? "The container is" : `All ${facts.containers} containers are`} aboard. Add the on-board notation to make this a shipped-on-board B/L.`
                    : `${facts.loaded || 0} of ${facts.containers || 0} container${facts.containers === 1 ? "" : "s"} loaded. The notation can be added once every container is aboard.`}</span>
                  {!facts.shippedOnBoard && facts.notLoaded?.length > 0 && <span style={{ color: HZ.textMuted }}>Waiting for {facts.notLoaded.join(", ")}.</span>}
                  {canEdit && (
                    <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, alignItems: "center" }}>
                      {facts.shippedOnBoard && <span style={{ fontSize: 12, color: HZ.textMuted, marginRight: "auto" }}>Logged in History; the next print shows it.</span>}
                      <Btn size="sm" data-testid="house-bl-notation-add" disabled={!!busy || !facts.shippedOnBoard} onClick={addNotation}>
                        {facts.shippedOnBoard ? `Add on-board notation (${fmtDay(facts.onBoardDate)})` : "Add on-board notation"}</Btn>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
          {(versions.length > 1 || amends) && versions.length > 0 && (
            <div data-testid="house-bl-versions" style={{ ...box(), fontSize: 12.5 }}>
              <b>Versions under {versions[0].reference}</b>
              {versions.map(v => (
                <span key={v.id}><span style={{ fontFamily: HZ_MONO, color: HZ.textMuted }}>v{v.version}</span> {v.status === "SURRENDERED_FOR_AMENDMENT"
                  ? `Issued ${fmtDay(v.issueDate)} · surrendered for amendment${v.amendmentReason ? `: ${v.amendmentReason}` : ""}`
                  : v.status === "DRAFT" ? "Draft" : `Issued ${fmtDay(v.issueDate)}`}</span>
              ))}
              {amends && !draft && (
                <span><span style={{ fontFamily: HZ_MONO, color: HZ.textMuted }}>v{nextVersion}</span> Not issued yet: issue it under the same number</span>
              )}
            </div>
          )}
          {events.length > 0 && (
            <>
              <div style={{ height: 1, background: HZ.border }} />
              <h4 style={{ margin: 0, fontSize: 12.5, fontWeight: 700, color: HZ.textMuted }}>History</h4>
              <ol data-testid="house-bl-history" style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 5, fontSize: 12.5 }}>
                {events.map(e => (
                  <li key={e.id}><span style={{ fontFamily: HZ_MONO, color: HZ.textMuted }}>{fmtDay(e.createdAt)}</span> {eventText(e)}</li>
                ))}
              </ol>
            </>
          )}
        </div>

        <div style={{ ...card(), background: HZ.surfaceSolid, border: `1px solid ${HZ.cyan}44` }}>
          {!live && (
            <>
              {amends && (
                <div data-testid="house-bl-amending" style={{ ...box(), background: HZ.warnBg, border: `1px solid ${HZ.warn}55`, fontSize: 12.5 }}>
                  <b style={{ fontSize: 13.5 }}>Version {nextVersion} replaces version {amends.version}</b>
                  <span style={{ color: HZ.textMuted }}>{amends.reference} v{amends.version} was surrendered for amendment on {fmtDay(amends.surrenderedAt)}{amends.amendmentReason ? `: ${amends.amendmentReason}` : ""}. Correct the shipment, then issue version {nextVersion} under the same number.</span>
                </div>
              )}
              {missing.length > 0 ? (
                <>
                  <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                    <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>Before it can be issued</h3>
                    <span style={{ fontSize: 12.5, color: HZ.textMuted }}>{missing.length} thing{missing.length === 1 ? " is" : "s are"} missing.</span>
                  </div>
                  <ul data-testid="house-bl-readiness" style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 7 }}>
                    {missing.map(m => {
                      const fix = fixPlaceOf(m, shipment.id);
                      return (
                        <li key={m} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "8px 11px", borderRadius: 8, background: HZ.critBg, border: `1px solid ${HZ.crit}44`, fontSize: 12.5 }}>
                          <span aria-hidden="true" style={{ color: HZ.crit, fontWeight: 800 }}>✕</span>
                          <span style={{ flex: 1 }}>{m}</span>
                          {fix && <a href={fix.href} style={{ fontSize: 12, color: HZ.cyan, whiteSpace: "nowrap" }}>{fix.label}</a>}
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : (
                <div data-testid="house-bl-ready" style={{ display: "flex", gap: 10, alignItems: "center", padding: "10px 12px", borderRadius: 8, background: HZ.goodBg, border: `1px solid ${HZ.good}55`, fontSize: 13 }}>
                  <span aria-hidden="true" style={{ color: HZ.good, fontWeight: 800 }}>✓</span>
                  <span><b>Ready to issue.</b> Parties, containers, the carrier booking and loading all check out.</span>
                </div>
              )}
              {number && (
                <div data-testid="house-bl-number" style={{ display: "flex", flexDirection: "column", gap: 3, padding: "10px 12px", borderRadius: 8, border: `1px solid ${HZ.cyan}55`, background: HZ.cyanBg, fontSize: 13 }}>
                  <span><span style={{ color: HZ.textMuted }}>B/L number </span><b style={{ fontFamily: HZ_MONO }}>{number.value || (number.next ? `${number.next} (next)` : "taken at issue")}</b></span>
                  <span style={{ fontSize: 12, color: HZ.textMuted }}>{amends ? `Kept from version ${amends.version}: an amendment never takes a new number.`
                    : number.value ? (number.source === "SERIES" ? `Taken from the ${number.officeName || "office"} series.` : "Typed on Conditions: used as it is.")
                      : `Taken from the ${number.officeName || "export office's"} series when you press Issue. A number typed on Conditions (a B/L already issued on paper) is used instead.`}</span>
                </div>
              )}
              <fieldset style={{ margin: 0, padding: "10px 12px", borderRadius: 8, border: `1px solid ${HZ.borderStrong}`, display: "flex", flexDirection: "column", gap: 8 }}>
                <legend style={{ padding: "0 6px", fontSize: 12, fontWeight: 700, color: HZ.textMuted }}>What the B/L says</legend>
                <label style={{ display: "flex", gap: 9, alignItems: "flex-start", fontSize: 13, cursor: "pointer" }}>
                  <input type="radio" name={`house-bl-statement-${shipment.id}`} data-testid="house-bl-statement-onboard" checked={choice === "onboard"} onChange={() => setChoice("onboard")} style={{ marginTop: 3 }} />
                  <span><b>Shipped on board</b> <span style={{ color: HZ.textMuted }}>· {facts.shippedOnBoard ? `${fmtDay(facts.onBoardDate)}, from the ${facts.onBoardSource}` : "no loading recorded yet: type the date, or wait for the Loaded event"}</span></span>
                </label>
                <label style={{ display: "flex", gap: 9, alignItems: "flex-start", fontSize: 13, cursor: "pointer" }}>
                  <input type="radio" name={`house-bl-statement-${shipment.id}`} data-testid="house-bl-statement-received" checked={choice === "received"} onChange={() => setChoice("received")} style={{ marginTop: 3 }} />
                  <span><b>Received for shipment</b> <span style={{ color: HZ.textMuted }}>· once the carrier has confirmed the booking</span></span>
                </label>
                {choice === "onboard" && (
                  <label style={{ display: "flex", gap: 9, alignItems: "center", fontSize: 12, color: HZ.textMuted, paddingLeft: 24 }}>
                    On-board date, typed
                    <input type="date" data-testid="house-bl-onboard-date" value={typed} max={todayIso()} onChange={e => setTyped(e.target.value)}
                      style={{ padding: "4px 8px", borderRadius: 6, border: `1px solid ${HZ.borderStrong}`, background: HZ.bg, color: HZ.text, fontFamily: HZ_MONO, fontSize: 12 }} />
                  </label>
                )}
                <div style={{ height: 1, background: HZ.border }} />
                <div style={{ display: "flex", gap: 14, alignItems: "flex-end", flexWrap: "wrap" }}>
                  <label style={fieldLabel()}>Originals
                    <input type="number" data-testid="house-bl-originals" min={swb ? 0 : 1} max={9} value={swb ? 0 : counts.originals} disabled={swb}
                      onChange={e => setCounts(c => ({ ...c, originals: e.target.value === "" ? "" : Number(e.target.value) }))}
                      style={{ ...inputStyle(), width: 70, fontFamily: HZ_MONO }} /></label>
                  <label style={fieldLabel()}>Copies, not negotiable
                    <input type="number" data-testid="house-bl-copies" min={0} max={20} value={counts.copies}
                      onChange={e => setCounts(c => ({ ...c, copies: e.target.value === "" ? "" : Number(e.target.value) }))}
                      style={{ ...inputStyle(), width: 70, fontFamily: HZ_MONO }} /></label>
                  <span style={{ fontSize: 12, color: HZ.textMuted, paddingBottom: 7 }}>{swb ? "A Sea Waybill has no originals." : countsOk ? "A Sea Waybill has no originals; an eBL is one." : "1 to 9 originals."}</span>
                </div>
                <div role="radiogroup" aria-label="Freight on the B/L" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <span style={{ fontSize: 12, color: HZ.textMuted }}>Freight on the B/L</span>
                  <label style={{ display: "flex", gap: 9, alignItems: "flex-start", fontSize: 13, cursor: "pointer" }}>
                    <input type="radio" name={`house-bl-freight-${shipment.id}`} data-testid="house-bl-freight-arranged" checked={!counts.withCharges}
                      onChange={() => setCounts(c => ({ ...c, withCharges: false }))} style={{ marginTop: 3 }} />
                    <span><b>Freight {(shipment.freightTerms || "Prepaid").toLowerCase()} as arranged</b> <span style={{ color: HZ.textMuted }}>· no amounts printed</span></span>
                  </label>
                  <label style={{ display: "flex", gap: 9, alignItems: "flex-start", fontSize: 13, cursor: "pointer" }}>
                    <input type="radio" name={`house-bl-freight-${shipment.id}`} data-testid="house-bl-freight-charges" checked={!!counts.withCharges}
                      onChange={() => setCounts(c => ({ ...c, withCharges: true }))} style={{ marginTop: 3 }} />
                    <span><b>With the charges</b> <span style={{ color: HZ.textMuted }}>· {summary.charges?.length
                      ? `the shipment's ${summary.charges.length} selling charge${summary.charges.length === 1 ? "" : "s"}, prepaid and collect`
                      : "the shipment has no selling charges yet"}</span></span>
                  </label>
                </div>
                <div style={{ height: 1, background: HZ.border }} />
                <div data-testid="house-bl-terms" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <label htmlFor={`house-bl-terms-${shipment.id}`} style={{ fontSize: 13, fontWeight: 700 }}>Terms and conditions</label>
                    {terms?.locked ? (
                      <span data-testid="house-bl-terms-locked" style={{ fontSize: 13 }}>{terms.locked.languageName} · {terms.locked.ownerName}, version {terms.locked.version}</span>
                    ) : (
                      <select id={`house-bl-terms-${shipment.id}`} data-testid="house-bl-terms-select" value={termsOpt?.key || ""} disabled={!terms?.options?.length}
                        onChange={e => setTermsKey(e.target.value)}
                        style={{ padding: "5px 8px", borderRadius: 7, border: `1px solid ${HZ.borderStrong}`, background: HZ.bg, color: HZ.text, fontFamily: HZ_BODY, fontSize: 13 }}>
                        {!terms?.options?.length && <option value="">None on file</option>}
                        {(terms?.options || []).map(o => (
                          <option key={o.key} value={o.key}>{o.languageName} · {o.ownerName}{o.isStarter ? " (starter text)" : ""}</option>
                        ))}
                      </select>
                    )}
                    <span style={{ fontSize: 12, color: HZ.textMuted }}>
                      {terms?.locked ? "kept from the B/L this amendment replaces"
                        : termsOpt && termsOpt.key === terms?.defaultKey ? `the ${terms?.officeCode || "export office"} default` : termsOpt ? "changed from the office's default" : ""}
                    </span>
                  </div>
                  {termsOpt && (
                    <span data-testid="house-bl-terms-source" style={{ fontSize: 12, color: termsOpt.isStarter ? HZ.crit : HZ.textMuted }}>
                      {termsOpt.isStarter
                        ? "CargoDesk's starter text, not your terms: drafts print it marked as such, and it can't be issued."
                        : `${termsOpt.ownerName}, version ${termsOpt.version} · ${termsOpt.hasPdf ? `${termsOpt.pdfFilename}, ${termsOpt.pdfPages} page${termsOpt.pdfPages === 1 ? "" : "s"}` : "printed from its text"} · from a new page after the B/L; an eBL carries the text.`}
                    </span>
                  )}
                  {termsOpt && !terms?.locked && uploadedDraft && (
                    <span data-testid="house-bl-terms-uploaded" style={{ fontSize: 12, color: HZ.textMuted }}>
                      Your uploaded House B/L ({uploadedDraft.filename}) is issued with these terms too, when you confirm it in the documents below: its eBL carries this text.
                      CargoDesk doesn't add pages to an uploaded file, so the file must print the same terms.
                    </span>
                  )}
                </div>
              </fieldset>

              {/* Screen 4 (audit L4): clauses the shipper or a letter of credit asks for, under the fixed ones. */}
              <div data-testid="house-bl-clauses" style={box()}>
                <b style={{ fontSize: 13.5 }}>Clauses</b>
                {shipment.movementType !== "LCL" && (
                  <span style={{ fontSize: 12.5, display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                    <span style={{ color: HZ.textMuted }}>Always (FCL)</span><span style={{ fontFamily: HZ_MONO, fontSize: 11.5 }}>SHIPPER'S LOAD, STOW AND COUNT · SAID TO CONTAIN</span>
                  </span>
                )}
                <label htmlFor={`house-bl-clauses-${shipment.id}`} style={fieldLabel()}>Additional clauses, one per line</label>
                <textarea id={`house-bl-clauses-${shipment.id}`} data-testid="house-bl-clauses-text" rows={3} value={clausesText} disabled={!canEdit}
                  onChange={e => setClausesText(e.target.value)} placeholder={"e.g. FREIGHT PREPAID AS ARRANGED\nL/C NO. 4471-2026 ISSUED BY ABN AMRO BANK N.V."}
                  style={{ ...inputStyle(), fontFamily: HZ_MONO, fontSize: 12, resize: "vertical" }} />
                <span style={{ fontSize: 11.5, color: clausesOk ? HZ.textMuted : HZ.crit }}>
                  {clausesOk ? "Printed on the B/L under the fixed ones and sent in the DCSA document (carrierClauses). Up to 10 lines; they go with the next draft or issue."
                    : "Up to 10 lines of 300 characters each."}</span>
              </div>

              {/* Screen 4 (audit L3): the shipper's approval of the draft. Issuing without it asks to confirm. */}
              {(canEdit || approval) && (
                <div data-testid="house-bl-approval" style={box()}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <b style={{ fontSize: 13.5 }}>Shipper's approval of the draft</b>
                    {approvalStatus && approvalStatus !== "STALE" && (
                      <span data-testid="house-bl-approval-status" style={{ marginLeft: "auto", ...(approvalStatus === "APPROVED" ? chipStyle(HZ.goodBg, HZ.good, HZ.good + "66")
                        : approvalStatus === "CHANGES_REQUESTED" ? chipStyle(HZ.warnBg, HZ.warn, HZ.warn + "66") : chipStyle(HZ.cyanBg, HZ.cyan, HZ.cyan + "66")) }}>
                        {approvalStatus === "APPROVED" ? "✓ APPROVED" : approvalStatus === "CHANGES_REQUESTED" ? "CHANGES ASKED" : `SENT ${fmtDay(approval.sentAt).toUpperCase()}`}</span>
                    )}
                  </div>
                  {!draft?.documentId ? (
                    <span style={{ fontSize: 12.5, color: HZ.textMuted }}>Generate the draft, then email it to the shipper for approval and record their answer here. Issuing without it asks you to confirm.</span>
                  ) : (approvalStatus === "" || approvalStatus === "STALE") ? (
                    <>
                      <span style={{ fontSize: 12.5, color: approvalStatus === "STALE" ? HZ.warn : HZ.textMuted }}>{approvalStatus === "STALE"
                        ? `The draft changed since it was sent to ${approval.sentTo}: send this one.`
                        : "Email the draft PDF to the shipper and record their answer here. Issuing without it asks you to confirm."}</span>
                      {canEdit && (
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          <input aria-label="Shipper's email" data-testid="house-bl-approval-to" value={approvalTo} onChange={e => setApprovalTo(e.target.value)}
                            placeholder="the shipper's email" style={{ ...inputStyle(), flex: "1 1 240px" }} />
                          <Btn size="sm" data-testid="house-bl-approval-send" disabled={!!busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(approvalTo.trim())} onClick={sendForApproval}>Send draft for approval</Btn>
                        </div>
                      )}
                    </>
                  ) : approvalStatus === "SENT" ? (
                    <>
                      <span style={{ fontSize: 12.5, display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                        <span style={{ color: HZ.textMuted }}>Sent {fmtDay(approval.sentAt)}{approval.sentBy ? ` · ${approval.sentBy}` : ""}{approval.emailed ? "" : " · recorded, not emailed"}</span>
                        <span>to {approval.sentTo} (draft {draft.version})</span>
                      </span>
                      {canEdit && changesText === null && (
                        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                          <Btn variant="secondary" size="sm" data-testid="house-bl-approval-changes" disabled={!!busy} onClick={() => setChangesText("")}>Changes asked…</Btn>
                          <Btn size="sm" data-testid="house-bl-approval-ok" disabled={!!busy} onClick={() => answerApproval(true)}>Approved by the shipper</Btn>
                        </div>
                      )}
                      {canEdit && changesText !== null && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          <label htmlFor="house-bl-approval-comment" style={fieldLabel()}>What the shipper asked to change</label>
                          <textarea id="house-bl-approval-comment" rows={2} value={changesText} onChange={e => setChangesText(e.target.value)} style={{ ...inputStyle(), resize: "vertical" }} />
                          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                            <Btn variant="secondary" size="sm" onClick={() => setChangesText(null)}>Cancel</Btn>
                            <Btn size="sm" data-testid="house-bl-approval-changes-save" disabled={!!busy || !changesText.trim()} onClick={() => answerApproval(false, changesText.trim())}>Record the changes asked</Btn>
                          </div>
                        </div>
                      )}
                    </>
                  ) : approvalStatus === "CHANGES_REQUESTED" ? (
                    <>
                      <span style={{ fontSize: 12.5, display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                        <span style={{ color: HZ.textMuted }}>{fmtDay(approval.answeredAt)}{approval.answeredBy ? ` · recorded by ${approval.answeredBy}` : ""}</span>
                        <span>“{approval.comment}”</span>
                      </span>
                      <span style={{ fontSize: 12.5, color: HZ.textMuted }}>Correct the shipment, generate the draft again and send it.</span>
                    </>
                  ) : (
                    <span style={{ fontSize: 12.5, display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                      <span style={{ color: HZ.textMuted }}>{fmtDay(approval.answeredAt)}{approval.answeredBy ? ` · recorded by ${approval.answeredBy}` : ""}</span>
                      <span>approved draft {draft.version} (by email)</span>
                    </span>
                  )}
                </div>
              )}

              {canEdit && (
                <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  {draft?.documentId && approvalStatus !== "APPROVED" && (
                    <span data-testid="house-bl-issue-note" style={{ fontSize: 12, color: HZ.textMuted, marginRight: "auto" }}>
                      {approvalStatus === "SENT" ? "Waiting for the shipper's approval: issuing asks you to confirm."
                        : approvalStatus === "CHANGES_REQUESTED" ? "The shipper asked for changes: issuing asks you to confirm."
                        : "The shipper hasn't approved this draft: issuing asks you to confirm."}</span>
                  )}
                  <Btn variant="secondary" data-testid="house-bl-generate-draft" disabled={!!busy || !countsOk || !clausesOk} onClick={generateDraft}>{busy === "draft" ? "Building…" : "Generate draft"}</Btn>
                  <Btn data-testid="house-bl-issue" disabled={!!busy || !ready} onClick={issueOrAsk}>{busy === "issue" ? "Issuing…" : nextVersion ? `Issue version ${nextVersion}` : "Issue House B/L"}</Btn>
                </div>
              )}
              {!number?.value && !amends && <span style={{ fontSize: 12, color: HZ.textMuted }}>A draft generated before issue prints “B/L number: assigned at issue”.</span>}
            </>
          )}

          {live && !live.releasedAt && live.status === "ISSUED" && changed.length > 0 && !live.isElectronic && (
            <div data-testid="house-bl-changed" style={{ ...box(), background: HZ.warnBg, border: `1px solid ${HZ.warn}66` }}>
              <b style={{ fontSize: 13.5, color: HZ.warn }}>Changed since issue: {changed.join(", ")}</b>
              <span style={{ fontSize: 12.5, color: HZ.textMuted }}>The shipment no longer matches the issued B/L. To correct the B/L, the originals come back: surrender it for amendment, then issue version {live.version + 1} under the same number.</span>
            </div>
          )}

          {live && !live.releasedAt && live.status === "ISSUED" && !live.isElectronic && (
            <>
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>Issued. What next</h3>
              {live.typeCode === "SWB" ? (
                <div style={box()}><span style={{ fontSize: 13 }}><b>Sea Waybill:</b> no originals. The named consignee takes delivery.</span></div>
              ) : (
                <div data-testid="house-bl-originals-log" style={box()}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                    <b style={{ fontSize: 13.5 }}>Originals</b>
                    {/* Screen 1 (audit M5/H1): the log counts both ways, what went out and what came back. */}
                    {originals?.out > 0 && (
                      <span data-testid="house-bl-originals-count" style={{ marginLeft: "auto", ...(originals.outstanding
                        ? chipStyle(HZ.warnBg, HZ.warn, HZ.warn + "66") : chipStyle(HZ.goodBg, HZ.good, HZ.good + "66")) }}>{originals.out} OUT · {originals.back} BACK</span>
                    )}
                    {canEdit && !handover && <Btn variant="secondary" size="sm" data-testid="house-bl-handover-open" disabled={!!busy} onClick={openHandover}>＋ Record handover</Btn>}
                  </div>
                  <span style={{ fontSize: 12.5, color: HZ.textMuted }}>{live.originals ?? 3} original{live.originals === 1 ? " was" : "s were"} issued. {releaseType === "Original"
                    ? `Log who they went to; the consignee presents one at ${shipment.podName || shipment.pod}.`
                    : "Log who they went to; the shipper hands them back at origin for the telex release."}</span>
                  {(handovers.length > 0 || returns.length > 0) && (
                    <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 6 }}>
                      {handovers.map(h => (
                        <li key={h.id} style={{ display: "flex", gap: 10, alignItems: "baseline", padding: "7px 10px", borderRadius: 7, background: HZ.surface, fontSize: 12.5 }}>
                          <span style={{ fontFamily: HZ_MONO, color: HZ.textMuted }}>{fmtDay(h.detail.on)}</span>
                          <span style={{ flex: 1 }}>{h.detail.count} of {h.detail.total} {h.detail.method === "In person" ? "in person" : `by ${String(h.detail.method).toLowerCase()}`} to {h.detail.to}</span>
                          {h.detail.trackingRef && <span style={{ fontFamily: HZ_MONO, color: HZ.textMuted }}>{h.detail.trackingRef}</span>}
                        </li>
                      ))}
                      {returns.map(r => (
                        <li key={r.id} data-testid="house-bl-returned-row" style={{ display: "flex", gap: 10, alignItems: "baseline", padding: "7px 10px", borderRadius: 7, background: HZ.goodBg, fontSize: 12.5 }}>
                          <span style={{ fontFamily: HZ_MONO, color: HZ.textMuted }}>{fmtDay(r.detail.on)}</span>
                          <span style={{ flex: 1 }}>{r.detail.count} returned by {r.detail.from}{r.detail.method === "In person" ? " in person" : ` by ${String(r.detail.method || "").toLowerCase()}`}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {canEdit && !returning && originals?.outstanding > 0 && (
                    <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                      <Btn variant="secondary" size="sm" data-testid="house-bl-returned-open" disabled={!!busy} onClick={openReturning}>＋ Record originals returned</Btn>
                      <span style={{ fontSize: 12, color: HZ.textMuted }}>{originals.outstanding} still with {originals.holder || "the holder"}.</span>
                    </div>
                  )}
                  {returning && (
                    <div data-testid="house-bl-returned-form" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "8px 10px" }}>
                      <label style={fieldLabel()}>How many came back
                        <input id="house-bl-returned-count" type="number" min={1} max={originals?.outstanding || 1} value={returning.count}
                          onChange={e => setReturning(r => ({ ...r, count: e.target.value }))} style={{ ...inputStyle(), fontFamily: HZ_MONO }} />
                        <span style={{ fontSize: 11 }}>Of the {originals?.outstanding} still out.</span></label>
                      <label style={fieldLabel()}>From
                        <input id="house-bl-returned-from" value={returning.from} onChange={e => setReturning(r => ({ ...r, from: e.target.value }))} style={inputStyle()} /></label>
                      <label style={fieldLabel()}>Date
                        <input id="house-bl-returned-date" type="date" max={todayIso()} value={returning.returnedOn}
                          onChange={e => setReturning(r => ({ ...r, returnedOn: e.target.value }))} style={{ ...inputStyle(), fontFamily: HZ_MONO }} /></label>
                      <label style={fieldLabel()}>How
                        <select id="house-bl-returned-method" value={returning.method} onChange={e => setReturning(r => ({ ...r, method: e.target.value }))} style={{ ...inputStyle(), background: HZ.surfaceSolid }}>
                          {(summary.handoverMethods || ["In person", "Courier", "Mail"]).map(m => <option key={m} value={m}>{m}</option>)}
                        </select></label>
                      <div style={{ gridColumn: "span 2", display: "flex", justifyContent: "flex-end", gap: 8 }}>
                        <Btn variant="secondary" size="sm" onClick={() => setReturning(null)}>Cancel</Btn>
                        <Btn size="sm" data-testid="house-bl-returned-save" disabled={!!busy || !(Number(returning.count) >= 1 && Number(returning.count) <= (originals?.outstanding || 0))}
                          onClick={recordReturned}>Record returned</Btn>
                      </div>
                    </div>
                  )}
                  {handover && (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "8px 10px" }}>
                      <label style={{ ...fieldLabel(), gridColumn: "span 2" }}>To
                        <input id="house-bl-handover-to" value={handover.to} onChange={e => setHandover(h => ({ ...h, to: e.target.value }))} style={inputStyle()} /></label>
                      <label style={fieldLabel()}>How
                        <select id="house-bl-handover-method" value={handover.method} onChange={e => setHandover(h => ({ ...h, method: e.target.value }))} style={{ ...inputStyle(), background: HZ.surfaceSolid }}>
                          {(summary.handoverMethods || ["In person", "Courier", "Mail"]).map(m => <option key={m} value={m}>{m}</option>)}
                        </select></label>
                      <label style={fieldLabel()}>Tracking number{handover.method === "Courier" ? "" : " (optional)"}
                        <input id="house-bl-handover-tracking" value={handover.trackingRef} onChange={e => setHandover(h => ({ ...h, trackingRef: e.target.value }))} style={{ ...inputStyle(), fontFamily: HZ_MONO }} /></label>
                      <label style={fieldLabel()}>Originals
                        <input id="house-bl-handover-count" type="number" min={1} max={live.originals ?? 3} value={handover.count}
                          onChange={e => setHandover(h => ({ ...h, count: e.target.value }))} style={{ ...inputStyle(), fontFamily: HZ_MONO }} /></label>
                      <label style={fieldLabel()}>Date
                        <input id="house-bl-handover-date" type="date" max={todayIso()} value={handover.handedOverOn}
                          onChange={e => setHandover(h => ({ ...h, handedOverOn: e.target.value }))} style={{ ...inputStyle(), fontFamily: HZ_MONO }} /></label>
                      <div style={{ gridColumn: "span 2", display: "flex", justifyContent: "flex-end", gap: 8 }}>
                        <Btn variant="secondary" size="sm" onClick={() => setHandover(null)}>Cancel</Btn>
                        <Btn size="sm" data-testid="house-bl-handover-save" disabled={!!busy || !handover.to.trim() || (handover.method === "Courier" && !handover.trackingRef.trim())}
                          onClick={logHandover}>Log handover</Btn>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {canEdit && live.typeCode !== "SWB" && (
                <div style={box()}>
                  <b style={{ fontSize: 13.5 }}>{releaseType === "Original" ? "At destination" : "At origin"}</b>
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
                    {releaseType === "Original" && (
                      <label style={{ ...fieldLabel(), flex: 1, minWidth: 220 }}>Presented by (the holder; for a to-order B/L, the last endorsee)
                        <input id="house-bl-presented-by" value={presentedBy} onChange={e => setPresentedBy(e.target.value)}
                          placeholder={toOrderMode ? "e.g. the bank the B/L was endorsed to" : shipment.consigneeName || ""} style={inputStyle()} /></label>
                    )}
                    {/* A telex release waits for every original to come back first (audit M5): the server refuses it too. */}
                    {(() => {
                      const held = releaseType !== "Original" && originals?.outstanding > 0;
                      return (
                        <>
                          {held && <span data-testid="house-bl-surrender-why" style={{ fontSize: 12, color: HZ.warn, flex: "1 1 220px" }}>
                            {originals.outstanding} original{originals.outstanding === 1 ? " is" : "s are"} still with {originals.holder || "the holder"}: record them returned first.</span>}
                          <Btn variant="secondary" size="sm" data-testid="house-bl-surrender" disabled={!!busy || held} onClick={surrender}>
                            {releaseType === "Original" ? "Originals presented at destination" : "Surrendered at origin"}
                          </Btn>
                        </>
                      );
                    })()}
                    <Btn variant="secondary" size="sm" data-testid="house-bl-open-release" disabled={!!busy} onClick={() => setReleaseOpen(true)}>Release cargo…</Btn>
                  </div>
                </div>
              )}
              {canEdit && live.typeCode === "SWB" && (
                <div><Btn variant="secondary" size="sm" data-testid="house-bl-open-release" disabled={!!busy} onClick={() => setReleaseOpen(true)}>Release cargo…</Btn></div>
              )}
              {live.typeCode === "BOL" && canEdit && (
                <div data-testid="house-bl-ebl-box" style={{ display: "flex", flexDirection: "column", gap: 8, padding: "11px 13px", borderRadius: 8, border: `1px solid ${HZ.cyan}55`, background: HZ.cyanBg }}>
                  <span style={{ fontSize: 13 }}><b>Or electronic:</b> send it to an eBL platform instead of printing originals.
                    {live.eblIssuanceStatus && live.eblIssuanceStatus !== "ISSU" && (
                      <span style={{ display: "block", color: HZ.warn, marginTop: 4 }}>Last attempt: {live.eblPlatform} answered {live.eblIssuanceStatus}{live.eblIssuanceReason ? ` (${live.eblIssuanceReason})` : ""}.</span>
                    )}
                  </span>
                  {eblOpen && (
                    <div style={{ display: "grid", gridTemplateColumns: "110px minmax(0, 1fr)", gap: "8px 10px", alignItems: "center", fontSize: 12.5 }}>
                      <label htmlFor="house-bl-platform" style={{ color: HZ.textMuted }}>Platform</label>
                      <select id="house-bl-platform" value={platform} onChange={e => setPlatform(e.target.value)}
                        style={{ padding: "6px 8px", borderRadius: 6, border: `1px solid ${HZ.borderStrong}`, background: HZ.surfaceSolid, color: HZ.text, fontFamily: HZ_BODY, fontSize: 12.5 }}>
                        {(summary.ebl?.platforms || []).map(p => <option key={p} value={p}>{p}{summary.ebl?.available ? " · built-in, DEMO" : " · not connected"}</option>)}
                      </select>
                      <label htmlFor="house-bl-issue-to" style={{ color: HZ.textMuted }}>Issue to</label>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <span>{shipment.shipperName || "The shipper"}{eblShipperId ? <> · <span style={{ fontFamily: HZ_MONO }}>{eblShipperId}</span></> : ""}</span>
                        {!eblShipperId && (
                          <input id="house-bl-issue-to" value={partyCode} onChange={e => setPartyCode(e.target.value)} placeholder={`The shipper's ${platform} id (or add it under Customers → Identifiers)`}
                            style={{ padding: "6px 8px", borderRadius: 6, border: `1px solid ${HZ.borderStrong}`, background: HZ.bg, color: HZ.text, fontFamily: HZ_MONO, fontSize: 12 }} />
                        )}
                      </div>
                      {summary.ebl?.entityGaps?.length > 0 && (
                        <span data-testid="house-bl-entity-gaps" style={{ gridColumn: "span 2", color: HZ.warn, fontSize: 12 }}>
                          {summary.ebl.entityName || "The legal entity"} needs {summary.ebl.entityGaps.join(", ")} (Organisation → Branches) first.
                        </span>
                      )}
                    </div>
                  )}
                  <div style={{ display: "flex", gap: 8 }}>
                    {eblOpen && <Btn variant="secondary" size="sm" onClick={() => setEblOpen(false)}>Cancel</Btn>}
                    <Btn size="sm" data-testid={eblOpen ? "house-bl-ebl-send" : "house-bl-ebl-open"} disabled={!!busy || (eblOpen && !summary.ebl?.available)}
                      onClick={eblOpen ? sendEbl : () => setEblOpen(true)}>{eblOpen ? `Send to ${platform}` : "Issue as eBL…"}</Btn>
                  </div>
                </div>
              )}
              {amendOpen && (
                <div data-testid="house-bl-amend-form" style={box()}>
                  <b style={{ fontSize: 13.5 }}>Surrender for amendment</b>
                  <span style={{ fontSize: 12.5, color: HZ.textMuted }}>{live.typeCode === "SWB"
                    ? `Version ${live.version} stays on record; version ${live.version + 1} is issued under ${live.reference}.`
                    : `Record that the originals came back. Version ${live.version} stays on record; version ${live.version + 1} is issued under ${live.reference}.`}</span>
                  <label htmlFor="house-bl-amend-reason" style={{ fontSize: 12, color: HZ.textMuted }}>Reason</label>
                  <textarea id="house-bl-amend-reason" rows={2} value={amendReason} onChange={e => setAmendReason(e.target.value)} placeholder="e.g. Consignee moved to a new address"
                    style={{ padding: "8px 10px", borderRadius: 7, border: `1px solid ${HZ.borderStrong}`, background: HZ.bg, color: HZ.text, fontFamily: HZ_BODY, fontSize: 13, resize: "vertical" }} />
                  <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                    <Btn variant="secondary" size="sm" onClick={() => setAmendOpen(false)}>Cancel</Btn>
                    <Btn variant="danger" size="sm" data-testid="house-bl-amend-confirm" disabled={!!busy || !amendReason.trim()} onClick={surrenderForAmendment}>
                      {live.typeCode === "SWB" ? "Surrender for amendment" : "Originals returned: surrender for amendment"}
                    </Btn>
                  </div>
                </div>
              )}
              {canEdit && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end" }}>
                  {/* Why it can't be voided now (audit H1, M6): originals still out, an eBL, not an admin… — the server's reason. */}
                  {summary.voidBlock && <span data-testid="house-bl-void-why" style={{ fontSize: 12, color: HZ.warn, marginRight: "auto" }}>Can't void: {summary.voidBlock.error}.</span>}
                  {!amendOpen && (
                    <Btn variant="secondary" size="sm" data-testid="house-bl-amend" disabled={!!busy} onClick={() => setAmendOpen(true)}>Surrender for amendment…</Btn>
                  )}
                  <Btn variant="danger" size="sm" data-testid="house-bl-void" disabled={!!busy || !!summary.voidBlock} onClick={() => setVoidOpen(true)}>Void, with a reason…</Btn>
                </div>
              )}
            </>
          )}

          {live && !live.releasedAt && live.isElectronic && (
            <>
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>On {live.eblPlatform}{summary.ebl?.available ? " (DEMO platform)" : ""}</h3>
              <span data-testid="house-bl-ebl-state" style={{ fontSize: 13, color: HZ.textMuted }}>
                {live.eblIssuanceStatus === "PENDING" ? `Waiting for ${live.eblPlatform} to issue it.`
                  : live.status === "PENDING_SURRENDER_FOR_DELIVERY" ? "A surrender for delivery was asked; CargoDesk is checking it."
                  : live.status === "PENDING_SURRENDER_FOR_AMENDMENT" ? "A surrender for amendment was asked on the platform."
                  : live.status === "SURRENDERED_FOR_DELIVERY" ? "Surrendered for delivery."
                  : `Issued on ${live.eblPlatform}. The holder endorses it there, and asks to surrender it for delivery, or for an amendment (AREQ).`}
              </span>
              <span style={{ fontSize: 12, color: HZ.textMuted }}>A rejected surrender (SREJ) names why, and the eBL stays with its holder. The History shows each step.</span>
            </>
          )}

          {live && !live.releasedAt && live.status === "SURRENDERED_FOR_DELIVERY" && !live.isElectronic && (
            <>
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>{live.surrenderKind === "origin" ? "Surrendered at origin. Ready to release" : "Surrendered. Ready to release"}</h3>
              {telex && (
                <div data-testid="house-bl-telex-notice" style={{ ...box(), background: telex.detail.sent ? HZ.cyanBg : HZ.warnBg, border: `1px solid ${(telex.detail.sent ? HZ.cyan : HZ.warn)}55`, fontSize: 13 }}>
                  <b>{telex.detail.sent ? `Telex release notice sent to ${telex.detail.office}` : "Telex release: nobody was told"}</b>
                  <span style={{ color: HZ.textMuted }}>{telex.detail.sent
                    ? `A Kanban task for the import office's manager${telex.detail.ticketId ? ` (${telex.detail.ticketId})` : ""}: it releases without originals once the checks pass.`
                    : "The shipment has no import office. Set one on Parties & Offices, and tell the destination yourself."}</span>
                  {telex.detail.sent && <a href="#kanban" style={{ fontSize: 12.5, color: HZ.cyan }}>Integration Board</a>}
                </div>
              )}
              {canEdit && <div><Btn data-testid="house-bl-open-release" disabled={!!busy} onClick={() => setReleaseOpen(true)}>Release cargo…</Btn></div>}
            </>
          )}

          {live?.releasedAt && (
            <div data-testid="house-bl-released" style={{ display: "flex", flexDirection: "column", gap: 6, padding: "11px 13px", borderRadius: 8, background: HZ.cyanBg, border: `1px solid ${HZ.cyan}55`, fontSize: 13 }}>
              <b>Cargo released {fmtDay(live.releasedAt)}{live.releasedBy ? ` by ${live.releasedBy}` : ""}.</b>
              {live.releaseOverrideReason && <span style={{ color: HZ.warn }}>With an override: {live.releaseOverrideReason}</span>}
              <span style={{ color: HZ.textMuted }}>The Delivery Order (DO01) can be generated now.</span>
            </div>
          )}
        </div>
      </div>

      {/* Screen 3 (audit M3): the House against the carrier's Master B/L, once the carrier has drafted it. It warns; it doesn't block. */}
      {summary.houseVsMaster && (
        <div data-testid="house-bl-vs-master" style={card()}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>House vs Master</h3>
            <span style={{ fontSize: 12, color: HZ.textMuted }}>the carrier's Master B/L <span style={{ fontFamily: HZ_MONO }}>{summary.houseVsMaster.masterReference}</span> ({String(summary.houseVsMaster.masterStatus || "").toLowerCase().replace(/_/g, " ")})</span>
            <span data-testid="house-bl-vs-master-status" style={{ marginLeft: "auto", ...(summary.houseVsMaster.differences.length
              ? chipStyle(HZ.warnBg, HZ.warn, HZ.warn + "66") : chipStyle(HZ.goodBg, HZ.good, HZ.good + "66")) }}>
              {summary.houseVsMaster.differences.length ? `${summary.houseVsMaster.differences.length} DIFFERENCE${summary.houseVsMaster.differences.length === 1 ? "" : "S"}` : "✓ MATCHES"}</span>
          </div>
          {summary.houseVsMaster.differences.length > 0 ? summary.houseVsMaster.differences.map(d => (
            <div key={d.key} data-testid="house-bl-vs-master-row" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1fr)", gap: "4px 12px",
              alignItems: "baseline", padding: "9px 12px", borderRadius: 8, background: HZ.warnBg, fontSize: 12.5 }}>
              <span style={{ fontWeight: 600 }}>{d.label}</span>
              <span><span style={{ fontSize: 11, color: HZ.textMuted }}>House </span>{d.house}</span>
              <span style={{ color: HZ.warn, fontWeight: 700 }}><span style={{ fontSize: 11, color: HZ.textMuted, fontWeight: 400 }}>Master </span>{d.master}</span>
            </div>
          )) : (
            <span style={{ fontSize: 12.5 }}>Containers, seals, weights and packages: the same on both ✓</span>
          )}
          <span style={{ fontSize: 11.5, color: HZ.textMuted }}>Compared once the carrier has drafted its Master B/L{summary.houseVsMaster.houseIssued ? "" : ", against this House B/L as it would issue now"}.
            A difference is a classic reason for an ICS2 or AMS hold at destination: correct the shipment, then amend whichever B/L is wrong. It warns; it doesn't block.</span>
        </div>
      )}

      {/* Screen 4: issuing a draft the shipper hasn't approved asks first (the default stated with the mockup: warn, don't block). */}
      {issueAsk && (
        <Modal title="Issue without the shipper's approval?" onClose={() => setIssueAsk(false)} width={480} data-testid="house-bl-issue-ask">
          <div style={{ display: "flex", flexDirection: "column", gap: 10, fontFamily: HZ_BODY }}>
            <span style={{ fontSize: 13, color: HZ.textMuted }}>{approvalStatus === "SENT" ? `The draft went to ${approval.sentTo} on ${fmtDay(approval.sentAt)}, with no answer recorded yet.`
              : approvalStatus === "CHANGES_REQUESTED" ? `The shipper asked for changes: “${approval.comment}”.`
              : "The shipper hasn't seen this draft."} Once issued, the B/L number and date are fixed; correcting it means getting the originals back.</span>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Btn variant="secondary" onClick={() => setIssueAsk(false)}>Cancel</Btn>
              <Btn data-testid="house-bl-issue-anyway" disabled={!!busy} onClick={() => { setIssueAsk(false); issue(); }}>Issue anyway</Btn>
            </div>
          </div>
        </Modal>
      )}

      {releaseOpen && live && (
        <ReleaseCargoModal blocks={summary.release?.blocks || []} warnings={summary.release?.warnings || []} canOverride={canOverride} onRelease={release} onClose={() => setReleaseOpen(false)} />
      )}
      {voidOpen && live && <VoidModal onVoid={voidIt} onClose={() => setVoidOpen(false)} />}
    </section>
  );
};

export default HouseBlPanel;
