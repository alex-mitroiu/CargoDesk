import { useState, useEffect } from "react";
import { todayIso } from "../../tokens";
import { useAuth } from "../../AuthContext";
import Btn from "../../components/primitives/Btn";
import { Modal, ConfirmModal } from "../../components/primitives/Modal";
import TrackedDocPreviewModal from "../../components/shared/TrackedDocPreviewModal";
import CreditHoldModal from "../../components/shared/CreditHoldModal";
import { CostLineForm, CostLineHistoryModal, CostLineRow, CostLineActualizeModal } from "./ShipmentDetailPage";
import { generateInvoices, resolveInvoiceCurrency, resolveCreditGate, buildCreditDebitNoteHtml, resolveInvoiceTaxInfo, shipmentBilledAs } from "../../utils/invoiceGenerator";
import { api } from "../../api";
import { emitLegsScheduleChanged } from "../../legsScheduleBus";
import { toast } from "../../toast";
import { Textarea, Inp } from "../../components/primitives/Form";
import DatePicker from "../../components/primitives/DatePicker";
import { IconCheck, IconWarning, IconClipboard, IconReceipt, IconPackage, IconEye } from "../../components/primitives/Icon";
import { HZ, HZ_MONO, HZ_BODY, HZ_DISPLAY, useHorizonFonts, makeDashedBtn } from "./shipmentDetailTheme";

const fmtUsd = v => v == null ? "—" : `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtDate = s => s ? new Date(s).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" }) : "—";

// ─── Shipment Invoice Entry Page ──────────────────────────────────────────
// Dedicated sub-page for SELL-side revenue lines, split out of the old flat
// CostControl component (see ARCHITECTURE.md / TKT-6QT30S). Sibling to Cost
// Entry (BUY lines) — contract-rate regeneration (Reset/Update Carrier Costs)
// lives on that page since it's a carrier-cost concept; SELL lines here are
// added/edited manually or arrive via the Mirror action from Cost Entry.

// Confirm-with-reason modal for the Reverse action (TKT-DUADU3) — same shape as
// CostLineActualizeModal/ConfirmModal, a reason textarea instead of a numeric field, and an
// explicit warning since this is a one-way action (creates locked cost lines + a new document).
const ReverseInvoiceModal = ({ doc, busy, onClose, onConfirm }) => {
  const [reason, setReason] = useState("");
  return (
    <Modal title="Reverse Invoice" onClose={onClose} width={460}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted, lineHeight: 1.5 }}>
          This creates locked, negative-amount adjusting charge lines and a new Credit / Debit
          Note reversing <strong style={{ color: HZ.text }}>{doc.filename}</strong>. The original
          invoice will be marked <strong style={{ color: HZ.text }}>Voided</strong>. This cannot be undone.
        </div>
        <div>
          <div style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted, marginBottom: 6 }}>Reason (optional)</div>
          <Textarea value={reason} onChange={setReason} rows={3} placeholder="e.g. Duplicate charge, rate correction…" />
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Btn variant="secondary" onClick={onClose} disabled={busy}>Cancel</Btn>
          <Btn onClick={() => onConfirm(reason)} disabled={busy}>{busy ? "Reversing…" : "Reverse Invoice"}</Btn>
        </div>
      </div>
    </Modal>
  );
};

// Mark as Paid (TKT-NQ87D3, Epic TKT-KR6ZBT) — the app's first real payment-receipt record.
// Both paidAt and paidAmount are required, per direct instruction: the financial controller
// enters the actual payment date (never auto-defaulted to today — a payment recorded a few
// days after reconciling against a bank statement should still age from when the money really
// arrived, so the date field starts blank, not pre-filled), and the amount must be explicit so
// a partial payment can never silently read as fully settled. transactionId is optional
// reference data only (bank/wire reference) — never validated or acted on downstream.
const MarkPaidModal = ({ doc, defaultAmount, currency, busy, onClose, onConfirm }) => {
  const [paidAt, setPaidAt] = useState("");
  const [paidAmount, setPaidAmount] = useState(defaultAmount != null ? String(defaultAmount) : "");
  const [transactionId, setTransactionId] = useState("");
  // FX Revaluation's realized-gain/loss half — optional, and only offered when the invoice was
  // actually denominated in something other than USD (a USD invoice has no FX exposure to
  // capture). Filling both fields locks Amount Paid to their product instead of letting the two
  // silently disagree — see routes/shipment-ops.js's own comment on why paid_amount and
  // paid_amount_original*paid_exchange_rate aren't cross-validated server-side (a controller
  // entering a bank-fee-adjusted rate is the real case this is for), but the modal itself should
  // never invite that mismatch by accident.
  const [showFx, setShowFx] = useState(false);
  const [paidAmountOriginal, setPaidAmountOriginal] = useState("");
  const [paidExchangeRate, setPaidExchangeRate] = useState("");
  const fxOriginalNum = Number(paidAmountOriginal), fxRateNum = Number(paidExchangeRate);
  const fxValid = showFx && paidAmountOriginal !== "" && paidExchangeRate !== ""
    && !Number.isNaN(fxOriginalNum) && fxOriginalNum > 0 && !Number.isNaN(fxRateNum) && fxRateNum > 0;
  useEffect(() => {
    if (fxValid) setPaidAmount(String(Math.round(fxOriginalNum * fxRateNum * 100) / 100));
  }, [showFx, paidAmountOriginal, paidExchangeRate]); // eslint-disable-line react-hooks/exhaustive-deps

  const amountNum = Number(paidAmount);
  const valid = !!paidAt && paidAmount !== "" && !Number.isNaN(amountNum) && amountNum > 0 && (!showFx || fxValid);
  const isPartial = defaultAmount != null && valid && amountNum < defaultAmount;
  return (
    <Modal title="Mark as Paid" onClose={() => !busy && onClose()} width={420}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted, lineHeight: 1.5 }}>
          Records payment receipt for <strong style={{ color: HZ.text }}>{doc.filename}</strong>
          {defaultAmount != null && <> — invoiced total {fmtUsd(defaultAmount)}</>}.
        </div>
        <DatePicker label="Paid On" required value={paidAt} onChange={setPaidAt} maxDate={todayIso()} />
        <Inp label="Amount Paid (USD)" required type="number" value={paidAmount} onChange={setPaidAmount}
          disabled={fxValid}
          hint={fxValid ? `Computed from the ${currency} amount and rate below` : "A partial payment is fine — the remainder stays in outstanding AR"} />
        <Inp label="Transaction ID (optional)" value={transactionId} onChange={setTransactionId}
          placeholder="e.g. wire reference, bank confirmation #" />
        {currency && currency !== "USD" && (
          !showFx ? (
            <button type="button" onClick={() => setShowFx(true)}
              style={{ alignSelf: "flex-start", background: "none", border: "none", padding: 0,
                fontFamily: HZ_BODY, fontSize: 12, color: HZ.cyan, cursor: "pointer", textDecoration: "underline" }}>
              + Record what was actually received in {currency} (for FX gain/loss tracking)
            </button>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 12, borderRadius: 8,
              border: `1px dashed ${HZ.cyan}55`, background: HZ.bg }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontFamily: HZ_BODY, fontSize: 11, fontWeight: 700, color: HZ.textMuted, textTransform: "uppercase", letterSpacing: ".05em" }}>
                  Actually Received (optional)
                </span>
                <button type="button" onClick={() => { setShowFx(false); setPaidAmountOriginal(""); setPaidExchangeRate(""); }}
                  style={{ background: "none", border: "none", padding: 0, fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted, cursor: "pointer" }}>
                  Remove
                </button>
              </div>
              <Inp label={`Amount Received (${currency})`} type="number" value={paidAmountOriginal} onChange={setPaidAmountOriginal} />
              <Inp label={`Exchange Rate (USD per ${currency})`} type="number" value={paidExchangeRate} onChange={setPaidExchangeRate} />
            </div>
          )
        )}
        {isPartial && (
          <div style={{ padding: "8px 12px", borderRadius: 6, background: HZ.warnBg,
            border: `1px solid ${HZ.warn}44`, fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.text }}>
            Partial payment — {fmtUsd(defaultAmount - amountNum)} will remain outstanding.
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Btn variant="secondary" onClick={onClose} disabled={busy}>Cancel</Btn>
          <Btn onClick={() => onConfirm({
            paidAt, paidAmount: amountNum, transactionId,
            ...(fxValid ? { paidAmountOriginal: fxOriginalNum, paidCurrency: currency, paidExchangeRate: fxRateNum } : {}),
          })} disabled={!valid || busy}>
            {busy ? "Saving…" : "Mark as Paid"}
          </Btn>
        </div>
      </div>
    </Modal>
  );
};

// Over-limit — a real, server-enforced block since v0.73.1 (TKT-GLWMFP), not the soft warning
// this used to be through v0.73.0 (that scope decision explicitly said a hard block needed a
// real AR-aging view this app didn't have yet — v0.73.0 shipped exactly that). No "Generate
// Anyway" anymore — the only way past this is the shipment's own lane trade_manager approving
// an override from the Credit Overrides queue, an exclusive authority (never admin/operator/an
// out-of-lane trade_manager), matching CreditHoldModal's own no-bypass shape.
const OverLimitBlockModal = ({ responsibleParty, onClose }) => (
  <Modal title="Blocked — Over Credit Limit" onClose={onClose} width={460}>
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ padding: "10px 14px", borderRadius: 8, background: HZ.critBg,
        border: `1px solid ${HZ.crit}44`, display: "flex", gap: 10, alignItems: "flex-start" }}>
        <span style={{ color: HZ.crit, flexShrink: 0, marginTop: 1 }}><IconWarning size={15} /></span>
        <div style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text, lineHeight: 1.5 }}>
          <strong>{responsibleParty.companyName}</strong> already has {fmtUsd(responsibleParty.outstandingAr)} in
          confirmed, unpaid invoices{responsibleParty.committedExposure > 0
            ? <> plus {fmtUsd(responsibleParty.committedExposure)} accrued but not yet invoiced</> : null}.
          This new invoice would bring their total to {fmtUsd(responsibleParty.projectedAr)}, over
          their {responsibleParty.creditLimitCurrency === "USD" || !responsibleParty.creditLimitCurrency
            ? fmtUsd(responsibleParty.creditLimit)
            : `${responsibleParty.creditLimit.toLocaleString()} ${responsibleParty.creditLimitCurrency} (${fmtUsd(responsibleParty.creditLimitUsd)})`} credit
          limit. Generating can't proceed until this shipment's own trade lane manager approves an
          override in the Credit Overrides queue.
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <Btn onClick={onClose}>Close</Btn>
      </div>
    </div>
  </Modal>
);

const ShipmentAccountingInvoicesPage = ({ shipment, containers, onBack }) => {
  const { canEditShipments: canEdit } = useAuth();
  const ctrs = containers.filter(c => c.shipmentId === shipment.id);

  const [lines,     setLines]     = useState([]);
  // The office split (§8.52): each charge's responsible office, shown beside it.
  const [termsView, setTermsView] = useState(null);
  useEffect(() => { api.paymentTerms.get(shipment.id).then(setTermsView).catch(() => setTermsView(null)); }, [shipment.id, lines.length]);
  const officeOf = l => (l.split ? { key: l.split.officeKey, code: termsView?.offices?.find(o => o.key === l.split.officeKey)?.code || "" } : null);
  const [loading,   setLoading]   = useState(true);
  const [fxRates,   setFxRates]   = useState({});
  const [lineModal, setLineModal] = useState(null); // null | "add" | line object
  const [confirm,   setConfirm]   = useState(null);
  const [histOpen,  setHistOpen]  = useState(false);

  const [docs,        setDocs]        = useState([]);
  const [docsLoading,  setDocsLoading] = useState(true);
  const [previewDoc,   setPreviewDoc]  = useState(null);
  const [genBusy,       setGenBusy]     = useState(false);
  const [splitConfirm,  setSplitConfirm] = useState(false);
  const [splitBusy,     setSplitBusy]    = useState(false);
  const [currencyModal, setCurrencyModal] = useState(null); // { splitPerContainer, distinctCurrencies, currency, isFallback, principalName }
  const [creditHoldModal, setCreditHoldModal] = useState(null); // { holds } — hard block, no continuation
  const [creditWarnModal, setCreditWarnModal] = useState(null); // { responsibleParty } — hard block since v0.73.1 (TKT-GLWMFP), no bypass
  const [actualizeLine, setActualizeLine] = useState(null); // line pending actualization
  const [confirmPost,   setConfirmPost]   = useState(null); // line pending Post confirmation
  const [reverseDoc,    setReverseDoc]    = useState(null); // invoice doc pending Reverse confirmation
  const [reverseBusy,   setReverseBusy]   = useState(false);
  const [markPaidDoc,   setMarkPaidDoc]   = useState(null); // invoice doc pending Mark as Paid
  const [markPaidBusy,  setMarkPaidBusy]  = useState(false);

  const load = () => {
    setLoading(true);
    return api.costLines.list(shipment.id)
      .then(setLines).catch(() => setLines([])).finally(() => setLoading(false));
  };

  const loadDocs = () => {
    setDocsLoading(true);
    return api.documents.list(shipment.id)
      .then(rows => setDocs(rows.filter(d => d.docType === "FR01" || d.docType === "FR02" || d.docType === "CN01")))
      .catch(() => setDocs([]))
      .finally(() => setDocsLoading(false));
  };

  useEffect(() => {
    load();
    loadDocs();
    api.fx.rates().then(d => setFxRates(d.rates || {})).catch(() => {});
  }, [shipment.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const sellLines   = lines.filter(l => l.type === "SELL");
  const totalSell   = sellLines.reduce((s, l) => s + l.amountUsd, 0);
  const totalVat    = sellLines.reduce((s, l) => s + (l.vatAmountUsd || 0), 0);
  const hasVat      = totalVat > 0;
  const hasChargeLines = sellLines.length > 0;
  const untaggedSellLines = sellLines.filter(l => !l.containerId);
  // K1: sell lines whose name isn't on the Charge Codes list, corrected on the line (answer 14 B); no invoice takes them before.
  const flagged = sellLines.filter(l => l.chargeOffList);
  const flaggedNames = [...new Set(flagged.map(l => l.chargeCode))];
  const handleCorrect = async (line, name) => {
    try {
      await api.costLines.correctCharge(shipment.id, line.id, name);
      toast.success(`${line.chargeCode} is now ${name}`);
      await load();
      emitLegsScheduleChanged(shipment.id); // the shipment's check under the header asks again
    } catch (e) { toast.error(e.message); }
  };
  const canSplit = untaggedSellLines.length > 0 && ctrs.length > 0;

  // Lines actually in scope for a given generation action — mirrors generateInvoices()'s own
  // per-container targeting, so both the credit gate and the currency check below agree with
  // what will really be invoiced.
  // A line already on another billing document is left out (TKT-2F19XD); one on a draft invoice
  // stays in, since a regenerate replaces that draft.
  const scopedLinesFor = splitPerContainer => (splitPerContainer
    ? sellLines.filter(l => l.containerId && ctrs.some(c => c.id === l.containerId))
    : sellLines).filter(l => !l.billedOn || (l.billedOn.kind === "invoice" && l.billedOn.status === "draft"));

  // Generation is blocked with no charge lines present — not just a courtesy message,
  // this is the actual gate: the buttons are disabled AND this guard runs before any
  // upload call fires, so there's no path to producing a blank/empty invoice document.
  const handleGenerate = async splitPerContainer => {
    if (!hasChargeLines) {
      toast.error("At least one valid charge line needs to be present to generate an invoice.");
      return;
    }
    // The server refuses an invoice with a line off the Charge Codes list (K1); said here before anything is built.
    const offList = [...new Set(scopedLinesFor(splitPerContainer).filter(l => l.chargeOffList).map(l => l.chargeCode))];
    if (offList.length) {
      toast.error(`${offList.join(", ")} ${offList.length === 1 ? "isn't" : "aren't"} on the Charge Codes list: pick a name from the list on the line first`);
      return;
    }
    // Credit gate (Organization Model Enhancement Epic 2) runs before the currency check below
    // — a credit hold or over-limit block is about whether to invoice at all, which should be
    // resolved before asking which currency to invoice in. No need to compute this invoice's own
    // amount separately — resolveCreditGate's committedExposure already reflects it (the cost
    // lines being invoiced already exist in the DB by the time Generate is clicked).
    setGenBusy(true);
    const gate = await resolveCreditGate(shipment);
    setGenBusy(false);
    if (gate.blocked) { setCreditHoldModal({ holds: gate.holds }); return; }
    if (gate.overLimit && !gate.overLimitApproved) { setCreditWarnModal({ responsibleParty: gate.responsibleParty }); return; }
    if (gate.overLimit && gate.overLimitApproved) {
      toast.info(`Over-limit override approved by ${gate.override.approvedBy || "the trade lane manager"} — generating`);
    }
    await checkCurrencyAndGenerate(splitPerContainer);
  };

  // Split out so both the normal path and "Generate Anyway" (after a credit warning is
  // dismissed) reach the same currency check without duplicating it.
  const checkCurrencyAndGenerate = async splitPerContainer => {
    const scopedLines = scopedLinesFor(splitPerContainer);
    const distinctCurrencies = [...new Set(scopedLines.map(l => l.currency))];
    if (distinctCurrencies.length > 1) {
      setGenBusy(true);
      const resolved = await resolveInvoiceCurrency(shipment);
      setGenBusy(false);
      setCurrencyModal({ splitPerContainer, distinctCurrencies, ...resolved });
      return;
    }
    await runGenerate(splitPerContainer, "USD");
  };

  const runGenerate = async (splitPerContainer, targetCurrency) => {
    setGenBusy(true);
    try {
      const created = await generateInvoices(shipment, { containers: ctrs, costLines: lines, splitPerContainer, targetCurrency, fxRates });
      toast.success(`${created.length} invoice${created.length !== 1 ? "s" : ""} generated`);
      // generateInvoices() may have auto-injected new automated charge-code cost lines
      // (TKT-OK5H34) — reload lines too, not just docs, so a second Generate click on
      // this same page instance sees them and doesn't inject duplicates.
      load();
      loadDocs();
    } catch (e) { toast.error(e.message); }
    setGenBusy(false);
  };

  // Divides amount evenly across n containers, rounded to 2dp, with the last container
  // absorbing any rounding remainder so the sum always equals the original amount exactly.
  const splitAmount = (total, n) => {
    const base = Math.floor((total / n) * 100) / 100;
    const amounts = Array(n).fill(base);
    const remainder = Math.round((total - base * n) * 100) / 100;
    amounts[n - 1] = Math.round((amounts[n - 1] + remainder) * 100) / 100;
    return amounts;
  };

  // Replaces each shipment-level (untagged) SELL line with one line per container, amount
  // divided evenly — preserves the original total rather than multiplying it by container
  // count. Creates the replacements first, then removes the original, so a failure partway
  // through never leaves the shipment with less revenue recorded than before.
  const handleSplitPerContainer = async () => {
    setSplitBusy(true);
    try {
      for (const line of untaggedSellLines) {
        const amounts = splitAmount(line.amount, ctrs.length);
        for (let i = 0; i < ctrs.length; i++) {
          await api.costLines.create(shipment.id, {
            type: "SELL", chargeCode: line.chargeCode, currency: line.currency,
            amount: amounts[i], exchangeRate: line.exchangeRate,
            vatRate: line.vatRate, notes: line.notes, containerId: ctrs[i].id,
            source: line.source,
          });
        }
        await api.costLines.remove(shipment.id, line.id);
      }
      toast.success(`Split ${untaggedSellLines.length} line${untaggedSellLines.length !== 1 ? "s" : ""} across ${ctrs.length} containers`);
      setSplitConfirm(false);
      load();
    } catch (e) { toast.error(e.message); }
    setSplitBusy(false);
  };

  const handleConfirmDoc = async docId => {
    try {
      const updated = await api.documents.patch(shipment.id, docId, { status: "confirmed" });
      setDocs(p => p.map(d => d.id === docId ? updated : d));
      setPreviewDoc(updated);
      toast.success("Invoice confirmed");
    } catch (e) { toast.error(e.message); }
  };

  const invoiceLabel = doc => {
    if (!doc.containerId) return "Consolidated";
    const ctr = ctrs.find(c => c.id === doc.containerId);
    return ctr ? `Container ${ctr.containerNumber || `(${ctr.size || ""}${ctr.type || ""})`}` : "Container";
  };

  // Mirrors the server's own computeArExposure math (docTotal = the gross, amountUsd + VAT, of this
  // doc's sourceCostLineIds) — used only as the Mark as Paid modal's starting default and the
  // outstanding figure, never persisted; the server is the actual source of truth.
  const docTotalFor = doc => {
    if (!doc.sourceCostLineIds?.length) return null;
    const matched = lines.filter(l => doc.sourceCostLineIds.includes(l.id));
    if (!matched.length) return null;
    return matched.reduce((s, l) => s + l.amountUsd + (l.vatAmountUsd || 0), 0);
  };

  // Mark as Paid's own FX-capture section only makes sense when the invoice was actually
  // denominated in something other than USD — this resolves that from the doc's own matched
  // lines the same way docTotalFor does. Assumes one currency per doc (true by construction:
  // generateInvoices always builds from lines that share resolveInvoiceCurrency's own resolved
  // currency); a doc whose lines have drifted to mixed currencies just shows the first one found.
  const docCurrencyFor = doc => {
    if (!doc?.sourceCostLineIds?.length) return null;
    const matched = lines.filter(l => doc.sourceCostLineIds.includes(l.id));
    return matched[0]?.currency || null;
  };

  const statusPill = doc => {
    const isConfirmed = doc.status === "confirmed";
    const isVoided    = doc.status === "voided";
    const label = isVoided ? "Voided" : isConfirmed ? <><IconCheck size={9} />Confirmed</> : doc.isStale ? <><IconWarning size={9} />Outdated</> : "Draft";
    const color = isVoided ? HZ.textMuted : isConfirmed ? HZ.good : doc.isStale ? HZ.warn : HZ.textMuted;
    return <span style={{ fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, color,
      background: color + "22", borderRadius: 6, padding: "2px 7px", whiteSpace: "nowrap",
      display: "inline-flex", alignItems: "center", gap: 3 }}>{label}</span>;
  };

  const handleSave = async (data, mirror = false) => {
    try {
      if (lineModal === "add") {
        await api.costLines.create(shipment.id, data);
        if (mirror) {
          // Tagged 'mirror', not inherited from `data`/source — this line didn't come
          // from a contract import, so Reset/Update Carrier Costs must never touch it.
          await api.costLines.create(shipment.id, { ...data, type: "BUY", source: "mirror" });
          toast.success("Invoice line added + mirrored to Cost Entry as BUY");
        } else {
          toast.success("Invoice line added");
        }
      } else {
        await api.costLines.update(shipment.id, lineModal.id, data);
        if (mirror) {
          await api.costLines.create(shipment.id, { ...data, type: "BUY", source: "mirror" });
          toast.success("Changes saved + mirrored to Cost Entry as BUY");
        } else {
          toast.success("Invoice line updated");
        }
      }
      setLineModal(null);
      load();
      return true;
    } catch (e) { toast.error(e.message); return false; }
  };

  const handleDelete = async id => {
    try {
      await api.costLines.remove(shipment.id, id);
      toast.success("Invoice line removed");
      setConfirm(null);
      load();
    } catch (e) { toast.error(e.message); }
  };

  const handleActualize = async data => {
    try {
      await api.costLines.actualize(shipment.id, actualizeLine.id, data);
      toast.success("Invoice line actualized");
      setActualizeLine(null);
      load();
    } catch (e) { toast.error(e.message); }
  };

  const handlePost = async () => {
    const line = confirmPost;
    setConfirmPost(null);
    try {
      await api.costLines.post(shipment.id, line.id);
      toast.success("Invoice line posted — now locked");
      load();
    } catch (e) { toast.error(e.message); }
  };

  // TKT-DUADU3 — reversing a confirmed invoice: (1) backend creates negative-amount, already-
  // posted adjusting SELL lines and voids the original doc; (2) client builds the Credit/Debit
  // Note HTML from those exact returned lines (same client-builds-HTML/server-signs split every
  // generated document already follows) and uploads it as a new, auto-confirmed CN01 doc;
  // (3) the two docs are linked symmetrically via relatedDocId. Any failure after step 1 leaves
  // the original voided with reversal lines recorded but no CN01 yet — recoverable by reloading
  // and reversing again is deliberately NOT offered (the route 409s on an already-voided doc);
  // this is a rare, narrow window and the reversal lines/void are themselves the source of truth.
  const handleReverse = async reason => {
    const doc = reverseDoc;
    setReverseBusy(true);
    try {
      const { reversalLines } = await api.documents.reverse(shipment.id, doc.id, { reason });
      const container = doc.containerId ? ctrs.find(c => c.id === doc.containerId) : null;
      const now     = new Date();
      const invDate = now.toISOString().slice(0, 10);
      const invNumber = `${doc.filename.replace(/\.pdf$/i, "")}-CN`;
      // Owed by the party the invoice billed, whoever the principal is now (audit D2, 2026-11-13).
      const billed = shipmentBilledAs(shipment, doc.responsibleParty);
      // …and issued by the entity that issued the invoice (the office split, §8.52).
      const taxInfo = await resolveInvoiceTaxInfo(billed, { issuerOfficeId: doc.issuingOfficeId || null });
      const html = buildCreditDebitNoteHtml({ shipment: billed, invNumber, invDate, notes: reason, costLines: reversalLines, container, originalDoc: doc, taxInfo });
      const filename = `CN01-${invNumber}-${invDate}.pdf`;
      // The CN01 records the reversal lines it's built from, like an invoice records its lines:
      // GL Export and the VAT Liability report net the reversed invoice through them, and it's
      // what holds those lines so a later invoice doesn't bill them again (TKT-2F19XD).
      const newDoc = await api.documents.generate(shipment.id, {
        html, filename, docType: "CN01", containerId: doc.containerId, responsibleParty: doc.responsibleParty,
        sourceCostLineIds: reversalLines.map(l => l.id),
        // The server issues it from the invoice's office to the party the invoice billed (audit S1, TKT-2Y5Z8M).
        relatedDocId: doc.id,
      });
      await api.documents.patch(shipment.id, newDoc.id, { status: "confirmed", relatedDocId: doc.id });
      await api.documents.patch(shipment.id, doc.id, { relatedDocId: newDoc.id });
      toast.success("Invoice reversed — Credit/Debit Note generated");
      setReverseDoc(null);
      load();
      loadDocs();
    } catch (e) { toast.error(e.message); }
    setReverseBusy(false);
  };

  const handleMarkPaid = async ({ paidAt, paidAmount, transactionId, paidAmountOriginal, paidCurrency, paidExchangeRate }) => {
    const doc = markPaidDoc;
    setMarkPaidBusy(true);
    try {
      await api.documents.markPaid(shipment.id, doc.id, { paidAt, paidAmount, transactionId, paidAmountOriginal, paidCurrency, paidExchangeRate });
      toast.success("Marked as paid");
      setMarkPaidDoc(null);
      loadDocs();
    } catch (e) { toast.error(e.message); }
    setMarkPaidBusy(false);
  };

  // Outstanding AR — confirmed invoices minus whatever's already been received against them
  // (partial payments included), for the New Style stat strip's own "Outstanding" tile.
  const outstandingUsd = docs
    .filter(d => d.status === "confirmed")
    .reduce((sum, d) => sum + Math.max(0, (docTotalFor(d) || 0) - (d.paidAmount || 0)), 0);
  const confirmedDocsCount = docs.filter(d => d.status === "confirmed").length;

  const dashedBtn = makeDashedBtn(HZ.cyan);

  useHorizonFonts();

  return (
    <div id="shpacct-invoices-page" style={{ maxWidth: 1100, margin: "0 auto" }}>
      {/* Cargo-style stat strip — real totals, same treatment as the Cargo tab's New Style
          (approved mockup: https://claude.ai/artifact/25ygL745mmMfvYWBXZWoAE). */}
      <div id="shpacct-invoices-stat-strip" style={{ display: "grid",
        gridTemplateColumns: `repeat(${hasVat ? 6 : 5}, 1fr)`, gap: 10, marginBottom: 16 }}>
        {[
          ["Lines", `${sellLines.length}`],
          ["Total Sell", fmtUsd(totalSell)],
          ...(hasVat ? [["VAT", `${fmtUsd(totalVat)}`]] : []),
          ["Invoices", `${docs.length}`],
          ["Confirmed", `${confirmedDocsCount}`],
          ["Outstanding", fmtUsd(outstandingUsd)],
        ].map(([label, value]) => (
          <div key={label} style={{ background: HZ.bg, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow,
            borderRadius: 8, padding: "10px 12px" }}>
            <div style={{ fontFamily: HZ_BODY, fontSize: 10, color: HZ.textMuted, textTransform: "uppercase", letterSpacing: 0.4 }}>{label}</div>
            <div id={label === "Total Sell" ? "shpacct-invoices-total-sell" : undefined}
              style={{ fontFamily: HZ_MONO, fontSize: 16, fontWeight: 700, color: HZ.text, marginTop: 2 }}>{value}</div>
          </div>
        ))}
      </div>

      {flagged.length > 0 && (
        <div data-testid="invoice-entry-off-list-callout" role="status" style={{ display: "flex", gap: 10, alignItems: "flex-start", marginBottom: 14,
          padding: "10px 14px", borderRadius: 10, border: `1px solid color-mix(in srgb, ${HZ.warn} 45%, ${HZ.border})`, background: HZ.warnBg,
          fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.textMuted, lineHeight: 1.5 }}>
          <span style={{ color: HZ.warn, display: "inline-flex", paddingTop: 2 }}><IconWarning size={14} /></span>
          <span><b style={{ color: HZ.text }}>{flagged.length} charge{flagged.length === 1 ? " needs" : "s need"} a name from the Charge Codes list</b>{" "}
            ({flaggedNames.join(", ")}). Pick one on the line below; until then {flagged.length === 1 ? "it can't" : "they can't"} be invoiced, posted or put on a statement.</span>
        </div>
      )}

      {/* Invoice lines — the charge lines an invoice is generated from */}
      {loading ? (
        <div style={{ padding: 40, textAlign: "center", fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted, marginBottom: 22 }}>Loading…</div>
      ) : sellLines.length === 0 && !canEdit ? (
        <div id="shpacct-invoices-lines-empty" style={{ padding: 48, textAlign: "center", fontFamily: HZ_BODY,
          fontSize: 13, color: HZ.textMuted, fontStyle: "italic", marginBottom: 22,
          background: HZ.surface, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 10 }}>
          No invoice lines yet.
        </div>
      ) : (
        <div id="shpacct-invoices-lines-table" data-check-field="invoiceLines" tabIndex={-1} style={{ background: HZ.surface, backdropFilter: "blur(20px)",
          border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 10, overflow: "hidden", marginBottom: 22 }}>
          {sellLines.length === 0 ? (
            <div style={{ padding: "18px 16px", fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted, fontStyle: "italic" }}>
              No invoice lines yet — add one below.
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ background: HZ.bg, borderBottom: `1px solid ${HZ.border}` }}>
                  {["Type", "Charge", "Container", "Source", "Currency", "Exch. Rate", "Amount (USD)", "Status", ""].map((h, i) => (
                    <th key={h || i} style={{ textAlign: [5, 6].includes(i) ? "right" : "left", padding: "9px 14px",
                      fontFamily: HZ_BODY, fontSize: 10, fontWeight: 700, color: HZ.textMuted,
                      textTransform: "uppercase", letterSpacing: ".06em" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sellLines.map(l => (
                  <CostLineRow key={l.id} line={l} containers={ctrs} showActions office={officeOf(l)}
                    onEdit={() => setLineModal(l)} onDelete={() => setConfirm(l.id)}
                    onActualize={() => setActualizeLine(l)} onPost={() => setConfirmPost(l)}
                    onCorrect={canEdit ? name => handleCorrect(l, name) : undefined} />
                ))}
              </tbody>
            </table>
          )}
          {canEdit && (
            <div style={{ display: "flex", gap: 8, padding: "10px 14px", borderTop: `1px solid ${HZ.border}` }}>
              <button id="shpacct-invoices-split-btn" type="button" disabled={!canSplit}
                title={!canSplit ? "No shipment-level lines to split — either none exist or all are already container-tagged" : undefined}
                onClick={() => setSplitConfirm(true)} style={dashedBtn(false, !canSplit)}>◫ Split per Container</button>
              <button id="shpacct-invoices-history-btn" type="button" onClick={() => setHistOpen(true)} style={dashedBtn(false)}>
                <IconClipboard size={12} />History
              </button>
              <button id="shpacct-invoices-add-btn" type="button" onClick={() => setLineModal("add")} style={dashedBtn(true)}>＋ Add Line</button>
            </div>
          )}
        </div>
      )}

      {/* Invoices — generated FR01/FR02 documents, one consolidated or one per container.
          Generation is disabled entirely while there are no charge lines above. */}
      <div id="shpacct-invoices-docs-header" style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted, fontWeight: 700,
        textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 8, display: "flex",
        alignItems: "center", justifyContent: "space-between" }}>
        <span>Invoices</span>
        {canEdit && (
          <div style={{ display: "flex", gap: 8, textTransform: "none", letterSpacing: 0 }}>
            <button id="shpacct-invoices-generate-btn" type="button" disabled={genBusy || loading || !hasChargeLines}
              title={!hasChargeLines ? "Add at least one charge line first" : undefined}
              onClick={() => handleGenerate(false)} style={dashedBtn(false, genBusy || loading || !hasChargeLines)}>
              <IconReceipt size={12} />Generate Invoice
            </button>
            <button id="shpacct-invoices-generate-percontainer-btn" type="button"
              disabled={genBusy || loading || !hasChargeLines || ctrs.length === 0}
              title={!hasChargeLines ? "Add at least one charge line first" : undefined}
              onClick={() => handleGenerate(true)} style={dashedBtn(false, genBusy || loading || !hasChargeLines || ctrs.length === 0)}>
              <IconPackage size={12} />Generate Per-Container Invoices
            </button>
          </div>
        )}
      </div>
      {docsLoading ? (
        <div style={{ padding: 24, textAlign: "center", fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted }}>Loading…</div>
      ) : docs.length === 0 ? (
        <div id="shpacct-invoices-docs-empty" style={{ padding: 32, textAlign: "center", fontFamily: HZ_BODY,
          fontSize: 13, color: HZ.textMuted, fontStyle: "italic",
          background: HZ.surface, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 10 }}>
          No invoices generated yet.
        </div>
      ) : (
        <div id="shpacct-invoices-docs-table" style={{ background: HZ.surface, backdropFilter: "blur(20px)",
          border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 10, overflow: "hidden" }}>
          {docs.map((doc, i) => {
            const isVoided = doc.status === "voided";
            const relatedDoc = doc.relatedDocId ? docs.find(d => d.id === doc.relatedDocId) : null;
            const canReverse = canEdit && doc.docType !== "CN01" && doc.status === "confirmed" && !doc.relatedDocId;
            const canMarkPaid = canEdit && doc.docType !== "CN01" && doc.status === "confirmed" && !doc.paidAt;
            return (
            <div key={doc.id} id={`shpacct-invoices-doc-${doc.id}`}
              onDoubleClick={() => setPreviewDoc(doc)}
              style={{ display: "flex", alignItems: "center", padding: "10px 16px", gap: 12,
                borderTop: i === 0 ? "none" : `1px solid ${HZ.border}`, cursor: "pointer", opacity: isVoided ? 0.6 : 1 }}>
              <span style={{ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, color: HZ.good,
                background: HZ.goodBg, borderRadius: 4, padding: "2px 7px", flexShrink: 0 }}>{doc.docType}</span>
              <div style={{ flex: 1, minWidth: 0, fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text, textDecoration: isVoided ? "line-through" : "none" }}>
                {invoiceLabel(doc)}
                {doc.docType === "CN01" && (
                  <span style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted, textDecoration: "none" }}> — Reverses {relatedDoc?.filename || "an invoice"}</span>
                )}
                <span style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted, textDecoration: "none" }}> — {doc.responsibleParty || "no responsible party set"}</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                {statusPill(doc)}
                {doc.firstSentAt && (
                  <span title={`First sent ${fmtDate(doc.firstSentAt)}`}
                    style={{ fontFamily: HZ_MONO, fontSize: 9, fontWeight: 700, color: HZ.info,
                      background: HZ.infoBg, borderRadius: 4, padding: "2px 6px", whiteSpace: "nowrap" }}>
                    Sent
                  </span>
                )}
                {doc.paidAt && (
                  <span title={`Paid ${fmtDate(doc.paidAt)}${doc.transactionId ? ` · ${doc.transactionId}` : ""}`}
                    style={{ fontFamily: HZ_MONO, fontSize: 9, fontWeight: 700, color: HZ.good,
                      background: HZ.goodBg, borderRadius: 4, padding: "2px 6px", whiteSpace: "nowrap",
                      display: "inline-flex", alignItems: "center", gap: 3 }}>
                    <IconCheck size={9} />{fmtUsd(doc.paidAmount)} paid
                  </span>
                )}
              </div>
              <span style={{ fontFamily: HZ_MONO, fontSize: 10.5, color: HZ.textFaint, flexShrink: 0 }}>{fmtDate(doc.createdAt)}</span>
              <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                {canMarkPaid && (
                  <button type="button" onClick={() => setMarkPaidDoc(doc)} style={{ ...dashedBtn(false), padding: "5px 10px" }}><IconCheck size={11} />Mark Paid</button>
                )}
                {canReverse && (
                  <button type="button" onClick={() => setReverseDoc(doc)} style={{ ...dashedBtn(false), padding: "5px 10px" }}>↩ Reverse</button>
                )}
                <button type="button" onClick={() => setPreviewDoc(doc)} style={{ ...dashedBtn(false), padding: "5px 10px" }}><IconEye size={11} />Preview</button>
              </div>
            </div>
            );
          })}
        </div>
      )}

      {lineModal && (
        <Modal title={lineModal === "add" ? "Add Invoice Line" : "Edit Invoice Line"} onClose={() => setLineModal(null)}>
          <CostLineForm init={lineModal === "add" ? {} : lineModal} fxRates={fxRates} containers={ctrs} lockType="SELL" shipment={shipment}
            onSave={data => handleSave(data, false)}
            onSaveAndMirror={data => handleSave(data, true)}
            onCancel={() => setLineModal(null)} />
        </Modal>
      )}

      {histOpen && <CostLineHistoryModal shipmentId={shipment.id} onClose={() => setHistOpen(false)} />}

      {splitConfirm && (
        <Modal title="Split per Container" onClose={() => !splitBusy && setSplitConfirm(false)} width={440}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted, lineHeight: 1.5 }}>
              Split {untaggedSellLines.length} shipment-level line{untaggedSellLines.length !== 1 ? "s" : ""} evenly
              across {ctrs.length} container{ctrs.length !== 1 ? "s" : ""}. Each line's amount is divided across the
              containers and replaced with one line per container — the original line{untaggedSellLines.length !== 1 ? "s are" : " is"} removed.
              Lines already tagged to a container are left untouched.
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Btn variant="secondary" onClick={() => setSplitConfirm(false)} disabled={splitBusy}>Cancel</Btn>
              <Btn onClick={handleSplitPerContainer} disabled={splitBusy}>{splitBusy ? "Splitting…" : "Split"}</Btn>
            </div>
          </div>
        </Modal>
      )}

      {creditHoldModal && (
        <CreditHoldModal holds={creditHoldModal.holds} action="generating a new invoice" onClose={() => setCreditHoldModal(null)} />
      )}

      {creditWarnModal && (
        <OverLimitBlockModal responsibleParty={creditWarnModal.responsibleParty}
          onClose={() => setCreditWarnModal(null)} />
      )}

      {currencyModal && (
        <Modal title="Multiple Currencies" onClose={() => !genBusy && setCurrencyModal(null)} width={460}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted, lineHeight: 1.5 }}>
              These charge lines are in multiple currencies ({currencyModal.distinctCurrencies.join(", ")}).
              {currencyModal.isFallback ? (
                <> No currency is configured on this shipment's Principal — the grand total will default
                  to <strong style={{ color: HZ.text }}>{currencyModal.currency}</strong>. Set a Principal
                  (with a currency on their customer profile) on Parties &amp; Offices to change this.</>
              ) : (
                <> The grand total will be converted to and shown
                  in <strong style={{ color: HZ.text }}>{currencyModal.currency}</strong> —
                  {" "}{currencyModal.principalName || "the Principal"}'s configured currency on their customer profile.</>
              )}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Btn variant="secondary" onClick={() => setCurrencyModal(null)} disabled={genBusy}>Cancel</Btn>
              <Btn onClick={async () => {
                const { splitPerContainer, currency } = currencyModal;
                setCurrencyModal(null);
                await runGenerate(splitPerContainer, currency);
              }} disabled={genBusy}>{genBusy ? "Generating…" : "Continue"}</Btn>
            </div>
          </div>
        </Modal>
      )}

      {actualizeLine && (
        <CostLineActualizeModal line={actualizeLine} onClose={() => setActualizeLine(null)} onSave={handleActualize} />
      )}

      {reverseDoc && (
        <ReverseInvoiceModal doc={reverseDoc} busy={reverseBusy}
          onClose={() => !reverseBusy && setReverseDoc(null)} onConfirm={handleReverse} />
      )}

      {markPaidDoc && (
        <MarkPaidModal doc={markPaidDoc} defaultAmount={docTotalFor(markPaidDoc)} currency={docCurrencyFor(markPaidDoc)} busy={markPaidBusy}
          onClose={() => !markPaidBusy && setMarkPaidDoc(null)} onConfirm={handleMarkPaid} />
      )}

      {confirmPost && (
        <ConfirmModal
          message={`Post this ${confirmPost.chargeCode} line? Posted lines are locked — any correction after this needs a new adjusting line, not an edit.`}
          onConfirm={handlePost}
          onCancel={() => setConfirmPost(null)} />
      )}

      {confirm && (
        <ConfirmModal
          message="Remove this invoice line?"
          onConfirm={() => handleDelete(confirm)}
          onCancel={() => setConfirm(null)} />
      )}

      {previewDoc && (
        <TrackedDocPreviewModal
          shipmentId={shipment.id}
          doc={previewDoc}
          onClose={() => setPreviewDoc(null)}
          onConfirm={canEdit ? () => handleConfirmDoc(previewDoc.id) : null}
        />
      )}
    </div>
  );
};

export default ShipmentAccountingInvoicesPage;
