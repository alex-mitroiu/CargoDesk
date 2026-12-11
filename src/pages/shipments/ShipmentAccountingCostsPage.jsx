import { useState, useEffect } from "react";
import { useAuth } from "../../AuthContext";
import Btn from "../../components/primitives/Btn";
import { Modal, ConfirmModal } from "../../components/primitives/Modal";
import { CostLineForm, CostLineHistoryModal, CostLineRow, CostLineActualizeModal, CostLineAdjustModal, ReconcileCarrierCostsModal } from "./ShipmentDetailPage";
import { api } from "../../api";
import { toast } from "../../toast";
import { IconClipboard, IconArrowDown, IconArrowUp, IconRefresh } from "../../components/primitives/Icon";
import { HZ, HZ_MONO, HZ_BODY, useHorizonFonts } from "./shipmentDetailTheme";
import { PillNav, ctaStyle, pillBtnStyle, DotPill, frameStyle } from "./schedules/SchedulesParts";
import { NextFrame, Fact, GroundWash, factGridStyle } from "../../components/shared/NextFacts";
import { emitLegsScheduleChanged } from "../../legsScheduleBus";
import { CostsAndChargesModal } from "../../components/shared/PaymentTerms";

const fmtUsd = v => v == null ? "—" : `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ─── Shipment Cost Entry Page ─────────────────────────────────────────────
// Dedicated sub-page for BUY-side cost lines, split out of the old flat
// CostControl component (see ARCHITECTURE.md / TKT-6QT30S). Reset to Contract
// and Update Carrier Costs replay/regenerate from rate snapshots — frozen
// copies of contract_rates — so a reset never silently picks up a live
// carrier rate change after a client has already been quoted.

const ShipmentAccountingCostsPage = ({ shipment, containers, onBack }) => {
  const { canEditShipments: canEdit } = useAuth();
  const ctrs = containers.filter(c => c.shipmentId === shipment.id);

  const [lines,      setLines]      = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [fxRates,    setFxRates]    = useState({});
  const [snapshots,  setSnapshots]  = useState([]);
  const [lineModal,  setLineModal]  = useState(null); // null | "add" | line object
  const [confirm,    setConfirm]    = useState(null);
  const [histOpen,   setHistOpen]   = useState(false);
  const [actionModal, setActionModal] = useState(null); // null | "reset" — "import"/"update" go through reconcileMode instead
  const [reconcileMode, setReconcileMode] = useState(null); // null | "import" | "update"
  const [splitPerCtr, setSplitPerCtr] = useState(false);
  const [busy,        setBusy]        = useState(false);
  const [actualizeLine, setActualizeLine] = useState(null); // line pending actualization
  const [confirmPost,   setConfirmPost]   = useState(null); // line pending Post confirmation
  const [adjustLine,    setAdjustLine]    = useState(null); // posted line pending an Adjust entry
  // The office split (§8.52): the shipment's offices (each line's chip) and the Costs and charges pop-up.
  const [termsView,     setTermsView]     = useState(null);
  const [officesOpen,   setOfficesOpen]   = useState(false);
  useEffect(() => { api.paymentTerms.get(shipment.id).then(setTermsView).catch(() => setTermsView(null)); }, [shipment.id, lines.length]);
  const officeOf = l => (l.split ? { key: l.split.officeKey, code: termsView?.offices?.find(o => o.key === l.split.officeKey)?.code || "" } : null);

  const isCentral = shipment.contractType === "Central" && !!shipment.contractId;

  const load = () => {
    setLoading(true);
    return api.costLines.list(shipment.id)
      .then(setLines).catch(() => setLines([])).finally(() => setLoading(false));
  };
  const loadSnapshots = () => {
    if (!isCentral) return Promise.resolve([]);
    return api.costLines.rateSnapshots(shipment.id).then(s => { setSnapshots(s); return s; }).catch(() => { setSnapshots([]); return null; });
  };

  // Reading the cost lines auto-imports the contract once when nothing clashes (server-side), so
  // snapshots are read AFTER it. No snapshot for the current contract afterwards means the import
  // was held back for a decision — a contract switch, or charges that already exist — so ask.
  useEffect(() => {
    load().then(loadSnapshots).then(async s => {
      if (!s || !isCentral || !canEdit || s.some(x => x.contractId === shipment.contractId)) return;
      const preview = await api.costLines.reconcilePreview(shipment.id, "import").catch(() => null);
      if (preview?.rows?.some(r => r.status !== "kept")) setReconcileMode("import");
    });
    api.fx.rates().then(d => setFxRates(d.rates || {})).catch(() => {});
  }, [shipment.id, shipment.contractId]); // eslint-disable-line react-hooks/exhaustive-deps

  const buyLines  = lines.filter(l => l.type === "BUY");
  const totalBuy  = buyLines.reduce((s, l) => s + l.amountUsd, 0);
  const hasContractLines = buyLines.some(l => l.source === "contract");
  // The current contract's snapshot — after a contract switch the newest row can belong to the old one.
  const latestSnapshot = snapshots.find(s => s.contractId === shipment.contractId) || null;

  const handleSave = async (data, mirror = false) => {
    try {
      if (lineModal === "add") {
        await api.costLines.create(shipment.id, data);
        if (mirror) {
          // Tagged 'mirror', not inherited from `data`/source — this line didn't come
          // from a contract import, so Reset/Update Carrier Costs must never touch it.
          await api.costLines.create(shipment.id, { ...data, type: "SELL", source: "mirror" });
          toast.success("Cost line added + mirrored to Invoice Entry as SELL");
        } else {
          toast.success("Cost line added");
        }
      } else {
        await api.costLines.update(shipment.id, lineModal.id, data);
        if (mirror) {
          await api.costLines.create(shipment.id, { ...data, type: "SELL", source: "mirror" });
          toast.success("Changes saved + mirrored to Invoice Entry as SELL");
        } else {
          toast.success("Cost line updated");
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
      toast.success("Cost line removed");
      setConfirm(null);
      load();
    } catch (e) { toast.error(e.message); }
  };

  const handleActualize = async data => {
    try {
      await api.costLines.actualize(shipment.id, actualizeLine.id, data);
      toast.success("Cost line actualized");
      setActualizeLine(null);
      load();
    } catch (e) { toast.error(e.message); }
  };

  const handlePost = async () => {
    const line = confirmPost;
    setConfirmPost(null);
    try {
      await api.costLines.post(shipment.id, line.id);
      toast.success("Cost line posted — now locked");
      load();
    } catch (e) { toast.error(e.message); }
  };

  const handleAdjust = async data => {
    try {
      await api.costLines.adjust(shipment.id, adjustLine.id, data);
      toast.success("Adjustment posted");
      setAdjustLine(null);
      load();
    } catch (e) { toast.error(e.message); }
  };

  const openAction = mode => {
    setSplitPerCtr(ctrs.length > 1);
    setActionModal(mode);
  };

  const runAction = async () => {
    setBusy(true);
    try {
      const result = await api.costLines.resetToContract(shipment.id, { splitPerContainer: splitPerCtr });
      toast.success(`Reset to contract — ${result.imported} line${result.imported !== 1 ? "s" : ""} regenerated from the committed rate snapshot`);
      setActionModal(null);
      await load();
      loadSnapshots();
    } catch (e) { toast.error(e.message); }
    setBusy(false);
  };

  const handleReconciled = () => {
    setReconcileMode(null);
    load();
    loadSnapshots();
  };

  const ACTION_COPY = {
    reset: { title: "Reset to Contract", confirm: "Reset", body: `Regenerate BUY lines from the rate snapshot already committed to this shipment${latestSnapshot ? ` (${latestSnapshot.reason}, ${new Date(latestSnapshot.generatedAt).toLocaleDateString()})` : ""}. This does NOT pull new rates. Edited contract charges go back to the contract's value; posted or invoiced lines, CCD lines and charges that aren't on the contract are left untouched.` },
  };

  // The Cost lines frame's figures (were the Cargo-style stat strip, mockup 25ygL745).
  const fromContractCount = buyLines.filter(l => l.source === "contract").length;
  const accruedCount = buyLines.filter(l => (l.status || "accrued") === "accrued").length;
  const postedCount  = buyLines.filter(l => l.status === "posted").length;

  // K1: lines whose name isn't on the Charge Codes list, corrected here one at a time (answer 14 B).
  const flagged = buyLines.filter(l => l.chargeOffList);
  const flaggedNames = [...new Set(flagged.map(l => l.chargeCode))];
  const handleCorrect = async (line, name) => {
    try {
      await api.costLines.correctCharge(shipment.id, line.id, name);
      toast.success(`${line.chargeCode} is now ${name}`);
      await load();
      emitLegsScheduleChanged(shipment.id); // the shipment's check under the header asks again
    } catch (e) { toast.error(e.message); }
  };
  const showFlagged = () => {
    const el = document.getElementById(`costline-${flagged[0]?.id}-row`);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    el?.querySelector("select")?.focus({ preventScroll: true });
  };

  useHorizonFonts();
  const th = right => ({ textAlign: right ? "right" : "left", padding: "9px 14px", fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700,
    color: HZ.textMuted, textTransform: "uppercase", letterSpacing: ".08em", whiteSpace: "nowrap" });
  const navItems = [["lines", "Cost lines", "shpacct-costs-lines"], ...(isCentral ? [["contract", "Contract rates", "shpacct-costs-contract"]] : [])];

  // Trade Horizon Next (2026-12-09, K1; mockup XV6vQpWD "K1 · Cost Entry"): the ground wash, a callout while lines need a
  // name, the pill nav with the page's one glowing action (＋ Add cost line), the Cost lines frame (its figures, then the
  // lines; a flagged line carries its correction), and for a Central contract the Contract rates frame. The dialogs keep
  // their look (the user's choice, 2026-12-09).
  return (
    <div id="shpacct-costs-page" data-testid="shipment-costs-page" style={{ maxWidth: 1100, margin: "0 auto", position: "relative" }}>
      <GroundWash />
      <div style={{ position: "relative", zIndex: 1, display: "flex", flexDirection: "column", gap: 18 }}>
        {flagged.length > 0 && (
          <div data-testid="cost-entry-off-list-callout" role="status" style={{ ...frameStyle(), padding: "12px 16px", display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap",
            borderColor: `color-mix(in srgb, ${HZ.warn} 45%, ${HZ.border})`, background: `color-mix(in srgb, ${HZ.warn} 8%, ${HZ.surfaceSolid})` }}>
            <div style={{ flex: "1 1 420px", fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted, lineHeight: 1.5 }}>
              <b style={{ display: "block", color: HZ.text, fontSize: 13.5 }}>
                {flagged.length} charge{flagged.length === 1 ? " needs" : "s need"} a name from the Charge Codes list
              </b>
              {flaggedNames.join(", ")}. {flagged.length === 1 ? "It can't" : "They can't"} be posted, invoiced, adjusted, put on a statement or sent to the GL until corrected; the rest of the shipment works as usual.
            </div>
            <button type="button" data-testid="cost-entry-off-list-show" onClick={showFlagged} style={pillBtnStyle()}>Show {flagged.length === 1 ? "it" : "the first"}</button>
          </div>
        )}

        <PillNav testIdPrefix="shipment-costs" items={navItems}
          actions={<>
            {canEdit && (
              <button id="shpacct-costs-history-btn" type="button" onClick={() => setHistOpen(true)} style={pillBtnStyle()}>
                <IconClipboard size={12} />History
              </button>
            )}
            {termsView && (
              <button id="shpacct-costs-offices-btn" data-testid="cost-entry-offices" type="button" onClick={() => setOfficesOpen(true)} style={pillBtnStyle()}>
                Offices
              </button>
            )}
            {canEdit && <button id="shpacct-costs-add-btn" type="button" onClick={() => setLineModal("add")} style={ctaStyle()}>＋ Add cost line</button>}
          </>} />

        <NextFrame id="shpacct-costs-lines" testId="shipment-costs-lines" label="Cost lines" glow
          right={<>
            {flagged.length > 0 && <DotPill color={HZ.warn} testId="cost-entry-to-correct">{flagged.length} to correct</DotPill>}
            {buyLines.length > 0 && <DotPill color={HZ.good}>{accruedCount} accrued · {postedCount} posted</DotPill>}
          </>}>
          <div id="shpacct-costs-stat-strip" data-check-field="costLines" tabIndex={-1} style={factGridStyle(4)}>
            <Fact label="Lines" mono>{`${buyLines.length}`}</Fact>
            <Fact label="Total buy" mono sub="In US dollars, at each line's rate">{fmtUsd(totalBuy)}</Fact>
            <Fact label="From the contract" mono>{`${fromContractCount}`}</Fact>
            <Fact label="Posted" mono sub={accruedCount ? `${accruedCount} still accrued` : null}>{`${postedCount}`}</Fact>
          </div>

          {loading ? (
            <div style={{ padding: 32, textAlign: "center", fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted }}>Loading…</div>
          ) : buyLines.length === 0 ? (
            <div id={canEdit ? undefined : "shpacct-costs-empty"} style={{ padding: "22px 4px", fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted }}>
              {canEdit ? "No cost lines yet. Add one, or import the contract's rates." : "No cost lines yet."}
            </div>
          ) : (
            <div id="shpacct-costs-table" style={{ overflowX: "auto", border: `1px solid ${HZ.border}`, borderRadius: 12 }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: `1px solid ${HZ.border}` }}>
                    {["Type", "Charge", "Container", "Source", "Currency", "Exch. rate", "Amount", "Status", ""].map((h, i) => (
                      <th key={h || i} style={th([5, 6].includes(i))}>{h || <span style={{ position: "absolute", left: -9999 }}>Actions</span>}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {buyLines.map(l => (
                    <CostLineRow key={l.id} line={l} containers={ctrs} showActions office={officeOf(l)}
                      onEdit={() => setLineModal(l)} onDelete={() => setConfirm(l.id)}
                      onActualize={() => setActualizeLine(l)} onPost={() => setConfirmPost(l)}
                      onAdjust={() => setAdjustLine(l)}
                      onCorrect={canEdit ? name => handleCorrect(l, name) : undefined} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </NextFrame>

        {isCentral && (
          <NextFrame id="shpacct-costs-contract" testId="shipment-costs-contract" label="Contract rates"
            right={canEdit ? (
              hasContractLines ? <>
                <button id="shpacct-costs-reset-btn" type="button" onClick={() => openAction("reset")} style={pillBtnStyle()}>
                  <IconRefresh size={12} />Reset to Contract
                </button>
                <button id="shpacct-costs-update-btn" type="button" onClick={() => setReconcileMode("update")} style={pillBtnStyle()}>
                  <IconArrowUp size={12} />Update Carrier Costs
                </button>
              </> : (
                <button id="shpacct-costs-import-btn" type="button" onClick={() => setReconcileMode("import")} style={pillBtnStyle()}>
                  <IconArrowDown size={12} />Import from Contract
                </button>
              )
            ) : null}>
            <div style={factGridStyle(3)}>
              <Fact label="Contract" mono>{shipment.contractRef || shipment.contractId}</Fact>
              <Fact label="Rates confirmed" sub={latestSnapshot?.reason || null}>
                {latestSnapshot ? new Date(latestSnapshot.generatedAt).toLocaleDateString() : null}
              </Fact>
              <Fact label="Lines from it" mono>{`${fromContractCount}`}</Fact>
            </div>
            <div style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted, lineHeight: 1.5 }}>
              Reset replays the rates already confirmed for this shipment; Update Carrier Costs compares them with the contract's rates today.
              Posted and invoiced lines, Charge Defaults and charges that aren't on the contract are never touched.
            </div>
          </NextFrame>
        )}
      </div>

      {officesOpen && termsView && (
        <CostsAndChargesModal shipment={shipment} view={termsView} canEdit={!!termsView.canEdit}
          categories={Object.fromEntries(termsView.categories.map(c => [c.id, { term: c.term, office: c.office }]))} categoriesDirty={false}
          onClose={() => setOfficesOpen(false)}
          onSaved={() => { setOfficesOpen(false); load(); api.paymentTerms.get(shipment.id).then(setTermsView).catch(() => {}); }} />
      )}

      {lineModal && (
        <Modal title={lineModal === "add" ? "Add Cost Line" : "Edit Cost Line"} onClose={() => setLineModal(null)}>
          <CostLineForm init={lineModal === "add" ? {} : lineModal} fxRates={fxRates} containers={ctrs} lockType="BUY" shipment={shipment}
            onSave={data => handleSave(data, false)}
            onSaveAndMirror={data => handleSave(data, true)}
            onCancel={() => setLineModal(null)} />
        </Modal>
      )}

      {actionModal && (
        <Modal title={ACTION_COPY[actionModal].title} onClose={() => setActionModal(null)} width={440}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted, lineHeight: 1.5 }}>
              {ACTION_COPY[actionModal].body}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Btn variant="secondary" onClick={() => setActionModal(null)} disabled={busy}>Cancel</Btn>
              <Btn onClick={runAction} disabled={busy}>{busy ? "Working…" : ACTION_COPY[actionModal].confirm}</Btn>
            </div>
          </div>
        </Modal>
      )}

      {reconcileMode && (
        <ReconcileCarrierCostsModal shipmentId={shipment.id} mode={reconcileMode} containerCount={ctrs.length}
          firstImport={reconcileMode === "import" && !snapshots.some(x => x.contractId === shipment.contractId)}
          onClose={() => setReconcileMode(null)} onApplied={handleReconciled} />
      )}

      {histOpen && <CostLineHistoryModal shipmentId={shipment.id} onClose={() => setHistOpen(false)} />}

      {actualizeLine && (
        <CostLineActualizeModal line={actualizeLine} onClose={() => setActualizeLine(null)} onSave={handleActualize} />
      )}

      {adjustLine && (
        <CostLineAdjustModal line={adjustLine} onClose={() => setAdjustLine(null)} onSave={handleAdjust} />
      )}

      {confirmPost && (
        <ConfirmModal
          message={`Post this ${confirmPost.chargeCode} line? Posted lines are locked — any correction after this needs a new adjusting line, not an edit.`}
          onConfirm={handlePost}
          onCancel={() => setConfirmPost(null)} />
      )}

      {confirm && (
        <ConfirmModal
          message="Remove this cost line?"
          onConfirm={() => handleDelete(confirm)}
          onCancel={() => setConfirm(null)} />
      )}
    </div>
  );
};

export default ShipmentAccountingCostsPage;
