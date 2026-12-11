import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { teuOf } from "../../tokens";
import { useAuth } from "../../AuthContext";
import Btn from "../../components/primitives/Btn";
import { Modal, ConfirmModal } from "../../components/primitives/Modal";
import { ContainerForm } from "./ShipmentDetailPage";
import ContainerEventsPanel from "../../components/shared/ContainerEventsPanel";
import ImportContainersModal from "../../components/shared/ImportContainersModal";
import SplitShipmentModal from "../../components/shared/SplitShipmentModal";
import { NavRow, PackageDetailForm } from "../../components/shared/ContainerPackagesPanel";
import { fmtCurr } from "../../utils/invoiceGenerator";
import { emitCargoValueChanged } from "../../cargoValueBus";
import { api } from "../../api";
import { toast } from "../../toast";
import useUnsavedChanges, { revealElement } from "../../hooks/useUnsavedChanges";
import { dgPolicyConflict } from "../../utils/dgPolicy";
import { canEditShipmentSide } from "../../utils/officeSide";
import { IconWarning, IconClipboard, IconPackage, IconArchive, IconClose, IconCoin } from "../../components/primitives/Icon";
import { HZ, HZ_MONO, HZ_BODY, HZ_DISPLAY, useHorizonFonts } from "./shipmentDetailTheme";

// ─── Shipment Containers Page — unified Containers + Cargo Manifest tree ──────
// Cargo Manifest & Container Details Redesign (TKT-OTKNJN), direct user-drawn concept:
// replaces the old flat container table + a separate "Cargo Manifest" modal-per-
// container with one page — a left tree spanning every container (root nodes) fanning
// out into each one's typed pack breakdown (container_packages, however deep/wide the
// operator configures it — not fixed to one pallet), and a right detail panel whose
// content depends on what's selected: a container shows its full ContainerForm plus
// a Marks & Nos. field and a read-only Description of Goods rollup of its own pack
// items; a pallet/carton shows the pack detail form (type/description/quantity/DG).

const PackageTreeNode = ({ pkg, allPackages, containerId, depth, navOpen, onToggle, selection, onSelect, packTypeById }) => {
  const children = allPackages.filter(p => p.parentId === pkg.id);
  const isOpen = navOpen[pkg.id] !== false;
  const type = pkg.packTypeId ? packTypeById[pkg.packTypeId] : null;
  const selected = selection?.kind === "package" && selection.id === pkg.id;
  return (
    <div>
      <NavRow id={`pkgnode-${pkg.id}`} icon={type?.icon || IconPackage} label={pkg.description} badge={pkg.quantity}
        dgClass={pkg.isDg ? pkg.dgClass : null}
        depth={depth} selected={selected}
        onClick={() => onSelect({ kind: "package", containerId, id: pkg.id })}
        onToggle={children.length > 0 ? () => onToggle(pkg.id) : null}
        hasChildren={children.length > 0} isOpen={isOpen} />
      {isOpen && children.map(child => (
        <PackageTreeNode key={child.id} pkg={child} allPackages={allPackages} containerId={containerId} depth={depth + 1}
          navOpen={navOpen} onToggle={onToggle} selection={selection} onSelect={onSelect} packTypeById={packTypeById} />
      ))}
    </div>
  );
};

// Landed-cost / duty estimate (TKT-U6IZCL, FCL Coverage Audit epic TKT-6PO7SV) — self-fetching,
// opened as a modal from the Cargo page toolbar since HS codes and cargo pricing are entered
// right here. Explicitly a ballpark tool (see the disclaimer the endpoint itself returns), not
// a customs broker's system of record — real per-country tariff data is a data-business gap,
// not a code gap (same caveat already applied to carrier networks, v0.69.0 competitive analysis).
// Who applied a seal (DCSA Seal.source).
const SEAL_SOURCE_LABEL = { CAR: "carrier", SHI: "shipper", CUS: "customs", VET: "veterinary" };

const CARGO_VALUE_SOURCE_LABEL = {
  "pack-items": "Based on real priced cargo line items",
  "shipment-declared-value": "Based on the shipment's single declared value (no cargo line items priced yet)",
  "none": "No pricing available — price cargo line items or set a declared value to estimate duty",
};

// VGM status → pill color (Cargo "New Style" table's VGM column) — same 4 statuses
// VgmServicePage.jsx/TestToolsPage.jsx already drive (Pending/Submitted/Accepted/Rejected).
const VGM_PILL_STYLE = {
  Accepted:  () => ({ bg: HZ.goodBg, color: HZ.good }),
  Submitted: () => ({ bg: HZ.infoBg, color: HZ.info }),
  Rejected:  () => ({ bg: HZ.critBg, color: HZ.crit }),
  Pending:   () => ({ bg: HZ.surface2, color: HZ.textMuted }),
};

const LandedCostEstimateModal = ({ shipmentId, onClose }) => {
  const [data, setData] = useState(null); // null = loading
  useEffect(() => {
    api.shipments.landedCostEstimate(shipmentId).then(setData).catch(e => { toast.error(e.message); onClose(); });
  }, [shipmentId]);

  return (
    <Modal title="Landed-Cost Estimate" onClose={onClose} width={560}>
      {data === null ? (
        <div style={{ padding: "24px 0", textAlign: "center", fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted }}>
          Calculating…
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
            {[["Freight", data.freightUsd], ["Est. Duty", data.dutyEstimateUsd], ["Est. Landed Cost", data.landedCostUsd]].map(([label, val]) => (
              <div key={label} style={{ background: HZ.bg, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 8, padding: "10px 12px" }}>
                <div style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted, textTransform: "uppercase", letterSpacing: 0.4 }}>{label}</div>
                <div style={{ fontFamily: HZ_MONO, fontSize: 16, fontWeight: 700, color: HZ.text, marginTop: 2 }}>{fmtCurr(val, "USD")}</div>
              </div>
            ))}
          </div>

          <div style={{ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textMuted, fontStyle: "italic" }}>
            {CARGO_VALUE_SOURCE_LABEL[data.cargoValueSource]}
          </div>

          {data.byChapter.length > 0 && (
            <div>
              <div style={{ fontFamily: HZ_BODY, fontSize: 11, fontWeight: 700, color: HZ.text, textTransform: "uppercase",
                letterSpacing: 0.4, marginBottom: 6 }}>
                By HS Chapter
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {data.byChapter.map(c => (
                  <div key={c.chapter || "unk"} style={{ display: "flex", justifyContent: "space-between", alignItems: "center",
                    padding: "7px 10px", background: HZ.bg, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 6,
                    fontFamily: HZ_BODY, fontSize: 11.5 }}>
                    <span style={{ color: HZ.text }}>{c.chapter ? `${c.chapter} — ${c.label}` : c.label}</span>
                    <span style={{ fontFamily: HZ_MONO, color: HZ.textMuted, flexShrink: 0, marginLeft: 10 }}>
                      {fmtCurr(c.valueUsd, "USD")} × {c.ratePct}% = {fmtCurr(c.dutyUsd, "USD")}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted, borderTop: `1px solid ${HZ.border}`, paddingTop: 10 }}>
            {data.disclaimer}
          </div>
        </div>
      )}
    </Modal>
  );
};

const ShipmentContainersPage = ({ shipment, containers, onBack, onAddContainer, onEditContainer, onDeleteContainer, onImportContainers, onSplit }) => {
  const auth = useAuth();
  // Cargo/Containers is export-edit per the Office-Side Permissions Epic (TKT-Z0LB0W) — an
  // import-side user still sees everything here (Read-only per the approved mockup), just can't
  // add/edit/remove a container or its packages.
  const canEdit = canEditShipmentSide(auth, shipment, "export");
  const ctrs     = containers.filter(c => c.shipmentId === shipment.id);
  const totalTEU = ctrs.reduce((sum, c) => sum + teuOf(c.size), 0);
  // Split shipment (C1): some containers become a part of their own (SplitShipmentModal). Needs two containers or more.
  const [splitOpen, setSplitOpen] = useState(false);
  // Cargo "New Style" stat strip (approved mockup: https://claude.ai/artifact/KmxNCy2HYyu192jg2NBBGE) —
  // a scan-at-a-glance summary above the table, same real fields the table's own columns show.
  const totalGrossWeightKg = ctrs.reduce((sum, c) => sum + (c.grossWeightKg || 0), 0);
  const totalVolumeCbm     = ctrs.reduce((sum, c) => sum + (c.volumeCbm || 0), 0);
  const vgmPendingCount    = ctrs.filter(c => (c.vgmStatus || "Pending") === "Pending").length;

  const [packagesByCtr, setPackagesByCtr] = useState({}); // { [containerId]: Package[] }
  const [packTypes,     setPackTypes]     = useState([]);
  const [navOpen,       setNavOpen]       = useState({});
  const [selection,     setSelection]     = useState(null);
  // null | {kind:"container",id} | {kind:"new-container"} | {kind:"package",containerId,id} | {kind:"new-package",containerId,parentId}
  const [saving,        setSaving]        = useState(false);
  const [eventsCtr,      setEventsCtr]     = useState(null);
  const [confirmCtr,     setConfirmCtr]    = useState(null);
  const [dgPolicy,       setDgPolicy]      = useState(null);
  const [landedCostOpen, setLandedCostOpen] = useState(false);
  const [importOpen,     setImportOpen]     = useState(false);
  const ctrFormRef = useRef(null);
  const [ctrDirty, setCtrDirty] = useState(false);

  const loadPackages = useCallback(() => {
    Promise.all(ctrs.map(c => api.containerPackages.list(shipment.id, c.id).then(pkgs => [c.id, pkgs]).catch(() => [c.id, []])))
      .then(entries => setPackagesByCtr(Object.fromEntries(entries)));
  }, [ctrs.map(c => c.id).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadPackages(); }, [loadPackages]);
  useEffect(() => { api.packTypes.list().then(setPackTypes).catch(() => setPackTypes([])); }, []);

  const packTypeById = useMemo(() => Object.fromEntries(packTypes.map(t => [t.id, t])), [packTypes]);
  const toggleNav = id => setNavOpen(p => ({ ...p, [id]: p[id] === false }));

  useEffect(() => {
    if (!shipment.contractId) { setDgPolicy(null); return; }
    api.contracts.get(shipment.contractId)
      .then(c => setDgPolicy({ dgAllowed: c.dgAllowed, imdgClasses: c.imdgClasses || [] }))
      .catch(() => setDgPolicy(null));
  }, [shipment.contractId]);

  // Leaving the page (TKT-OJYO71; validation phase 3, src/hooks/useUnsavedChanges.js): while a container form holds
  // unsaved edits, every way out validates and saves them through ContainerForm's own trySave(); fields that don't pass
  // keep the page, with the reasons on the fields. An untouched form has nothing to lose and lets the user go.
  useUnsavedChanges({
    id: "container-form", label: "Container form",
    enabled: selection?.kind === "container" || selection?.kind === "new-container",
    isDirty: () => ctrDirty,
    save: async () => (ctrFormRef.current ? ctrFormRef.current.trySave() : { ok: true }),
    reveal: () => revealElement(document.querySelector('[data-testid="shipment-containers-form"]')),
  });

  const ctrDgConflict = c => dgPolicyConflict(dgPolicy, c.isDg, c.dgClass);
  const dgConflicts = ctrs.filter(ctrDgConflict).length;

  // Auto-select a freshly-added container once it lands in the containers prop —
  // handleAddContainer (App.jsx) appends to the end of the array, so the newest one
  // is always last.
  const prevCtrCountRef = useRef(ctrs.length);
  useEffect(() => {
    if (selection?.kind === "new-container" && ctrs.length > prevCtrCountRef.current) {
      setSelection({ kind: "container", id: ctrs[ctrs.length - 1].id });
    }
    prevCtrCountRef.current = ctrs.length;
  }, [ctrs.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedCtr = selection?.kind === "container" ? ctrs.find(c => c.id === selection.id) || null : null;
  const selectedPkg = selection?.kind === "package"
    ? (packagesByCtr[selection.containerId] || []).find(p => p.id === selection.id) || null
    : null;

  const handleSaveContainer = async form => {
    try {
      if (selection?.kind === "new-container") {
        await onAddContainer(shipment.id, form);
      } else if (selectedCtr) {
        await onEditContainer(selectedCtr.id, form);
      }
    } catch { /* error already toasted by App.jsx handler */ }
  };

  // → true when saved; a refusal is toasted here.
  const handleSavePackage = async data => {
    setSaving(true);
    let saved = false;
    try {
      if (selection?.kind === "new-package") {
        const created = await api.containerPackages.create(shipment.id, selection.containerId, { ...data, parentId: selection.parentId });
        loadPackages();
        setSelection({ kind: "package", containerId: selection.containerId, id: created.id });
        toast.success("Package added");
      } else if (selection?.kind === "package") {
        await api.containerPackages.update(shipment.id, selection.id, data);
        loadPackages();
        toast.success("Package updated");
      }
      // ShipmentHeaderBar is persistent (mounted once, never remounts on navigation) so its
      // own Cargo Value rollup only refetches when the shipment's container ids change —
      // signal it directly so a priced/repriced item is reflected immediately (TKT-NSTDKF).
      emitCargoValueChanged(shipment.id);
      saved = true;
    } catch (e) { toast.error(e.message); }
    finally { setSaving(false); }
    return saved;
  };

  const handleDeletePackage = async () => {
    if (!selectedPkg) return;
    try {
      await api.containerPackages.remove(shipment.id, selectedPkg.id);
      setSelection(null);
      loadPackages();
      toast.success("Package deleted");
      emitCargoValueChanged(shipment.id);
    } catch (e) { toast.error(e.message); }
  };

  // Description of Goods — every pack item under this container, any depth, flattened
  // into one itemized list (not just top-level) so it reads as a real manifest at a
  // glance without needing to drill into the tree.
  const descriptionOfGoods = useMemo(() => {
    if (!selectedCtr) return [];
    return [...(packagesByCtr[selectedCtr.id] || [])].sort((a, b) => a.position - b.position);
  }, [selectedCtr, packagesByCtr]);

  // Cargo value rollup (Epic TKT-P3ASH1, Story TKT-NSTDKF) — sum of quantity x unitValueUsd
  // over every priced item in the same flat list above (same flattening, not a second rule;
  // a priced parent AND priced children double-count, same modeling ambiguity the existing
  // quantity rollup already accepts against an arbitrary-depth tree).
  const cargoValueRollup = useMemo(() => {
    const priced = descriptionOfGoods.filter(p => p.unitValueUsd != null);
    return {
      totalUsd: priced.reduce((s, p) => s + p.unitValueUsd * p.quantity, 0),
      pricedCount: priced.length, totalCount: descriptionOfGoods.length,
    };
  }, [descriptionOfGoods]);

  // The owning container of a selected/new pack item — selectedCtr is null in that case
  // (its own derivation only matches selection.kind === "container"), so resolve via
  // selection.containerId instead, to thread the container's own HS code into the pack
  // item form as a placeholder default (Epic TKT-P3ASH1).
  const activePkgContainer = (selection?.kind === "package" || selection?.kind === "new-package")
    ? ctrs.find(c => c.id === selection.containerId) || null : null;

  useHorizonFonts();

  return (
    <div id="shpctr-page" data-testid="shipment-containers-page" style={{ maxWidth: 1200, margin: "0 auto" }}>
      {/* Toolbar */}
      <div id="shpctr-toolbar" data-testid="shipment-containers-toolbar" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span id="shpctr-summary" data-testid="shipment-containers-summary" style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted }}>
            {ctrs.length} container{ctrs.length !== 1 ? "s" : ""} · {totalTEU} TEU total
          </span>
          {dgConflicts > 0 && (
            <span id="shpctr-dg-conflicts" data-testid="shipment-containers-dg-conflicts" style={{ fontFamily: HZ_BODY, fontSize: 11, fontWeight: 600, color: HZ.warn,
              background: HZ.warnBg, border: `1px solid ${HZ.warn}55`,
              borderRadius: 6, padding: "2px 8px", display: "inline-flex", alignItems: "center", gap: 5 }}>
              <IconWarning size={11} />{dgConflicts} DG conflict{dgConflicts !== 1 ? "s" : ""} — review required
            </span>
          )}
        </div>
        {ctrs.length > 0 && (
          <Btn size="sm" variant="secondary" onClick={() => setLandedCostOpen(true)} data-testid="shipment-containers-landed-cost-btn">
            <IconCoin size={13} /> Landed-Cost Estimate
          </Btn>
        )}
        {canEdit && ctrs.length > 1 && (
          <Btn size="sm" variant="secondary" onClick={() => setSplitOpen(true)} data-testid="shipment-containers-split-btn">
            Split shipment…
          </Btn>
        )}
      </div>
      {landedCostOpen && <LandedCostEstimateModal shipmentId={shipment.id} onClose={() => setLandedCostOpen(false)} />}
      {splitOpen && <SplitShipmentModal shipment={shipment} onClose={() => setSplitOpen(false)}
        onDone={r => { setSplitOpen(false); onSplit?.(r); }} />}

      {ctrs.length === 0 && !canEdit ? (
        <div id="shpctr-empty" data-testid="shipment-containers-empty" style={{ padding: 48, textAlign: "center", fontFamily: HZ_BODY,
          fontSize: 13, color: HZ.textMuted, fontStyle: "italic",
          background: HZ.surface, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 10 }}>
          No containers yet.
        </div>
      ) : (
        <>
          {/* Cargo "New Style" stat strip (approved mockup: cargo-offices-style.html,
              published https://claude.ai/artifact/KmxNCy2HYyu192jg2NBBGE) — scan-at-a-glance
              totals above the table, same real fields the table's own columns show. */}
          <div data-testid="shipment-containers-stat-strip" style={{ display: "grid",
            gridTemplateColumns: "repeat(5, 1fr)", gap: 10, marginBottom: 14 }}>
            {[
              ["Containers", ctrs.length],
              ["Total TEU", totalTEU],
              ["Gross Weight", `${totalGrossWeightKg.toLocaleString()} kg`],
              ["Volume", `${Number.isInteger(totalVolumeCbm) ? totalVolumeCbm : totalVolumeCbm.toFixed(1)} cbm`],
              ["VGM Pending", `${vgmPendingCount}/${ctrs.length}`],
            ].map(([label, value]) => (
              <div key={label} style={{ background: HZ.bg, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow,
                borderRadius: 8, padding: "10px 12px" }}>
                <div style={{ fontFamily: HZ_BODY, fontSize: 10, color: HZ.textMuted, textTransform: "uppercase", letterSpacing: 0.4 }}>{label}</div>
                <div style={{ fontFamily: HZ_MONO, fontSize: 16, fontWeight: 700, color: HZ.text, marginTop: 2 }}>{value}</div>
              </div>
            ))}
          </div>

          {/* Cargo table — one row per container; expanding a row reveals its own pack-item
              breakdown (container_packages) via the same PackageTreeNode as before, now nested
              under the table instead of living in a separate 260px sidebar. */}
          <div style={{ background: HZ.surface, backdropFilter: "blur(20px)", border: `1px solid ${HZ.border}`,
            boxShadow: HZ.cardShadow, borderRadius: 10, overflow: "hidden", marginBottom: 16 }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ background: HZ.bg, borderBottom: `1px solid ${HZ.border}` }}>
                  {["Container", "Size/Type", "Packages", "Weight", "Volume", "DG", "VGM"].map(h => (
                    <th key={h} style={{ textAlign: "left", padding: "9px 14px", fontFamily: HZ_BODY, fontSize: 10,
                      fontWeight: 700, color: HZ.textMuted, textTransform: "uppercase", letterSpacing: ".06em" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ctrs.length === 0 ? (
                  <tr><td colSpan={7} style={{ padding: "18px 14px", fontFamily: HZ_BODY, fontSize: 12,
                    color: HZ.textMuted, fontStyle: "italic" }}>
                    No containers yet — add one below.
                  </td></tr>
                ) : ctrs.map(c => {
                  const pkgs = packagesByCtr[c.id] || [];
                  const roots = pkgs.filter(p => !p.parentId);
                  const isOpen = navOpen[c.id] !== false;
                  const selected = selection?.kind === "container" && selection.id === c.id;
                  const incomplete = !c.containerNumber || !c.hsCode || !c.cargoDescription || !(c.grossWeightKg > 0) || !(c.volumeCbm > 0);
                  const vgmStyle = (VGM_PILL_STYLE[c.vgmStatus] || VGM_PILL_STYLE.Pending)();
                  return [
                    <tr key={c.id} id={`shpctr-${c.id}-row`} data-testid={`shipment-containers-row-${c.id}`}
                      aria-selected={selected} onClick={() => setSelection({ kind: "container", id: c.id })}
                      style={{ cursor: "pointer", background: selected ? HZ.cyanBg : "transparent", borderBottom: `1px solid ${HZ.border}` }}>
                      <td style={{ padding: "10px 14px", fontFamily: HZ_BODY, fontSize: 12.5, fontWeight: selected ? 600 : 500,
                        color: selected ? HZ.cyan : HZ.text }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          {roots.length > 0 ? (
                            <span onClick={e => { e.stopPropagation(); toggleNav(c.id); }}
                              style={{ fontSize: 9, color: HZ.textMuted, width: 10, flexShrink: 0, textAlign: "center", cursor: "pointer" }}>
                              {isOpen ? "▾" : "▸"}
                            </span>
                          ) : <span style={{ width: 10, flexShrink: 0 }} />}
                          <IconArchive size={13} />
                          <span>{c.containerNumber || c.id}</span>
                          {incomplete && (
                            <span title="Missing container number, HS code, cargo description, weight, or volume"
                              style={{ fontFamily: HZ_MONO, fontSize: 9, fontWeight: 700, color: HZ.chipText,
                                background: HZ.warn, borderRadius: 4, padding: "1px 5px", flexShrink: 0 }}>⚠ Incomplete</span>
                          )}
                        </div>
                      </td>
                      {/* The ISO 6346 code and every seal with who applied it (DCSA phase 3, 2026-10-28). */}
                      <td data-testid={`shipment-containers-row-${c.id}-equipment`} style={{ padding: "10px 14px", fontFamily: HZ_MONO, fontSize: 12, color: HZ.textMuted }}>
                        {c.isoEquipmentCode && <span style={{ color: HZ.cyan, fontWeight: 700, marginRight: 6 }}>{c.isoEquipmentCode}</span>}
                        {c.size}ft {c.type}
                        {(c.seals || []).length > 0 && (
                          <div data-testid={`shipment-containers-row-${c.id}-seals`} style={{ fontSize: 10.5, color: HZ.textFaint, marginTop: 2 }}>
                            {c.seals.length === 1 ? "seal " : "seals "}
                            {c.seals.map(x => `${x.number}${x.source ? ` (${SEAL_SOURCE_LABEL[x.source] || x.source})` : ""}`).join(", ")}
                          </div>)}
                      </td>
                      {/* Packages on the House B/L (Epic TKT-C7EBU3) — the container's own count and kind,
                          not the manifest below it (decided 2026-10-21). */}
                      <td data-testid={`shipment-containers-row-${c.id}-packages`} title={c.packageDescription || undefined}
                        style={{ padding: "10px 14px", fontFamily: HZ_MONO, fontSize: 12, color: c.numberOfPackages ? HZ.textMuted : HZ.textFaint }}>
                        {c.numberOfPackages ? `${c.numberOfPackages.toLocaleString()} ${c.packageCode || ""}`.trim() : "—"}
                      </td>
                      <td style={{ padding: "10px 14px", fontFamily: HZ_MONO, fontSize: 12, color: HZ.textMuted }}>
                        {c.grossWeightKg ? `${c.grossWeightKg.toLocaleString()} kg` : "—"}
                      </td>
                      <td style={{ padding: "10px 14px", fontFamily: HZ_MONO, fontSize: 12, color: HZ.textMuted }}>
                        {c.volumeCbm ? `${c.volumeCbm} cbm` : "—"}
                      </td>
                      <td style={{ padding: "10px 14px" }}>
                        {c.isDg && c.dgClass ? (
                          <span style={{ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, color: "#fff",
                            background: HZ.crit, borderRadius: 4, padding: "2px 6px" }}>⚠ {c.dgClass}</span>
                        ) : <span style={{ fontFamily: HZ_MONO, fontSize: 12, color: HZ.textFaint }}>—</span>}
                      </td>
                      <td style={{ padding: "10px 14px" }}>
                        <span style={{ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, textTransform: "uppercase",
                          color: vgmStyle.color, background: vgmStyle.bg, borderRadius: 4, padding: "2px 6px" }}>
                          {c.vgmStatus || "Pending"}
                        </span>
                      </td>
                    </tr>,
                    isOpen && roots.length > 0 && (
                      <tr key={`${c.id}-packages`} style={{ borderBottom: `1px solid ${HZ.border}` }}>
                        <td colSpan={7} style={{ padding: "4px 14px 10px 40px", background: HZ.bg }}>
                          {roots.map(pkg => (
                            <PackageTreeNode key={pkg.id} pkg={pkg} allPackages={pkgs} containerId={c.id} depth={0}
                              navOpen={navOpen} onToggle={toggleNav} selection={selection} onSelect={setSelection} packTypeById={packTypeById} />
                          ))}
                        </td>
                      </tr>
                    ),
                  ];
                })}
              </tbody>
            </table>
            {canEdit && (
              <div style={{ display: "flex", gap: 8, padding: "10px 14px", borderTop: `1px solid ${HZ.border}` }}>
                <button id="shpctr-add-btn" data-testid="shipment-containers-add-btn" type="button" onClick={() => setSelection({ kind: "new-container" })}
                  style={{ padding: "7px 12px", background: "none", border: `1px dashed ${HZ.cyan}55`,
                    borderRadius: 6, cursor: "pointer", fontFamily: HZ_BODY, fontSize: 12, color: HZ.cyan }}>
                  ＋ Add Container
                </button>
                <button id="shpctr-import-btn" data-testid="shipment-containers-import-btn" type="button" onClick={() => setImportOpen(true)}
                  style={{ padding: "7px 12px", background: "none", border: `1px dashed ${HZ.border}`,
                    borderRadius: 6, cursor: "pointer", fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted }}>
                  ⬆ Import Containers
                </button>
              </div>
            )}
          </div>

          {importOpen && (
            <ImportContainersModal shipment={shipment} onClose={() => setImportOpen(false)}
              onImported={created => { onImportContainers(created); setImportOpen(false); }} />
          )}

          {/* Detail panel — appears full-width below the table once something's selected;
              same ContainerForm/PackageDetailForm content as before Cargo's New Style pass,
              just no longer squeezed into a flex-1 column beside a 260px sidebar. */}
          {selection && (
          <div data-testid="shipment-containers-detail-panel" style={{ background: HZ.surface, backdropFilter: "blur(20px)",
            border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 10, minHeight: 200, padding: 20 }}>
            {selection?.kind === "new-container" ? (
              <>
                <h3 style={{ fontFamily: HZ_DISPLAY, fontSize: 15, fontWeight: 700, color: HZ.text, margin: "0 0 16px" }}>Add Container</h3>
                <ContainerForm ref={ctrFormRef} init={{}} dgPolicy={dgPolicy} onDirtyChange={setCtrDirty}
                  existingContainerNumbers={ctrs.map(c => c.containerNumber?.toUpperCase()).filter(Boolean)}
                  onSave={handleSaveContainer} onCancel={() => setSelection(null)} />
              </>
            ) : selectedCtr ? (
              <div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                  <h3 style={{ fontFamily: HZ_DISPLAY, fontSize: 15, fontWeight: 700, color: HZ.text, margin: 0 }}>
                    {selectedCtr.containerNumber || selectedCtr.id}
                  </h3>
                  <div style={{ display: "flex", gap: 6 }}>
                    <Btn id={`shpctr-${selectedCtr.id}-events-btn`} data-testid={`shipment-containers-events-btn-${selectedCtr.id}`} size="sm" variant="secondary" onClick={() => setEventsCtr(selectedCtr)}
                      title={selectedCtr.latestEventType ? `Latest: ${selectedCtr.latestEventType}${selectedCtr.latestEventLocation ? ` @ ${selectedCtr.latestEventLocation}` : ""} (${selectedCtr.latestEventAt || ""})` : "No lifecycle events yet"}>
                      <IconClipboard size={12} /> Lifecycle Events
                    </Btn>
                    {canEdit && (
                      <Btn id={`shpctr-${selectedCtr.id}-delete-btn`} data-testid={`shipment-containers-delete-btn-${selectedCtr.id}`} size="sm" variant="danger" onClick={() => setConfirmCtr(selectedCtr.id)}>
                        <IconClose size={11} /> Delete
                      </Btn>
                    )}
                  </div>
                </div>
                <ContainerForm ref={ctrFormRef} key={selectedCtr.id} init={selectedCtr} dgPolicy={dgPolicy} onDirtyChange={setCtrDirty}
                  existingContainerNumbers={ctrs.filter(c => c.id !== selectedCtr.id).map(c => c.containerNumber?.toUpperCase()).filter(Boolean)}
                  onSave={handleSaveContainer} onCancel={() => setSelection(null)} />

                <div style={{ marginTop: 24 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <div style={{ fontFamily: HZ_BODY, fontSize: 10.5, fontWeight: 700, letterSpacing: ".07em",
                        textTransform: "uppercase", color: HZ.textMuted }}>Description of Goods</div>
                      {cargoValueRollup.pricedCount > 0 && (
                        <span style={{ fontFamily: HZ_MONO, fontSize: 11, fontWeight: 700, color: HZ.cyan,
                          background: HZ.cyanBg, border: `1px solid ${HZ.cyan}55`, borderRadius: 5, padding: "2px 8px" }}>
                          {fmtCurr(cargoValueRollup.totalUsd, "USD")}
                          {cargoValueRollup.pricedCount < cargoValueRollup.totalCount
                            ? ` · ${cargoValueRollup.pricedCount}/${cargoValueRollup.totalCount} priced` : ""}
                        </span>
                      )}
                    </div>
                    {canEdit && (
                      <Btn id="shpctr-add-package-btn" data-testid="shipment-containers-add-package-btn" size="sm" variant="secondary"
                        onClick={() => setSelection({ kind: "new-package", containerId: selectedCtr.id, parentId: null })}>
                        ＋ Add Package
                      </Btn>
                    )}
                  </div>
                  {descriptionOfGoods.length === 0 ? (
                    <div style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.textMuted, fontStyle: "italic" }}>
                      No packing breakdown recorded yet{canEdit ? " — use “＋ Add Package” above to record one." : "."}
                    </div>
                  ) : (
                    <div data-testid="shipment-containers-description-of-goods" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {descriptionOfGoods.map((p, i) => (
                        <div key={p.id} data-testid={`shipment-containers-goods-row-${p.id}`} style={{ display: "flex", alignItems: "center", gap: 8,
                          padding: "6px 10px", background: HZ.bg, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 6 }}>
                          <span style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.textMuted, flexShrink: 0 }}>Item {i + 1}</span>
                          <span style={{ flex: 1, fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text }}>{p.description}</span>
                          <span style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.cyan, fontWeight: 700, flexShrink: 0 }}>× {p.quantity}</span>
                          {p.unitValueUsd != null && (
                            <span style={{ fontFamily: HZ_MONO, fontSize: 10, color: HZ.textMuted, flexShrink: 0 }}>
                              {fmtCurr(p.unitValue, p.currency || "USD")}
                            </span>
                          )}
                          {p.isDg && p.dgClass && (
                            <span style={{ fontFamily: HZ_MONO, fontSize: 9, fontWeight: 700, color: "#fff",
                              background: HZ.crit, borderRadius: 4, padding: "1px 5px", flexShrink: 0 }}>DG {p.dgClass}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : selection?.kind === "new-package" ? (
              <PackageDetailForm isNew packTypes={packTypes} canEdit={canEdit} saving={saving}
                containerHsCode={activePkgContainer?.hsCode}
                init={{ packTypeId: null }} onSave={handleSavePackage} onCancel={() => setSelection(null)} />
            ) : selectedPkg ? (
              <PackageDetailForm key={selectedPkg.id} packTypes={packTypes} canEdit={canEdit} saving={saving}
                containerHsCode={activePkgContainer?.hsCode}
                init={selectedPkg} onSave={handleSavePackage} onDelete={handleDeletePackage}
                onAddChild={() => setSelection({ kind: "new-package", containerId: selection.containerId, parentId: selectedPkg.id })} />
            ) : (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: 160,
                textAlign: "center", fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.textMuted, fontStyle: "italic" }}>
                Nothing selected.
              </div>
            )}
          </div>
          )}
        </>
      )}

      {/* Lifecycle events */}
      {eventsCtr && (
        <Modal title={`Lifecycle Events — ${eventsCtr.containerNumber || eventsCtr.id}`}
          onClose={() => setEventsCtr(null)} width={480} data-testid="shipment-containers-events-modal">
          <ContainerEventsPanel shipmentId={shipment.id} containerId={eventsCtr.id} containerNumber={eventsCtr.containerNumber} />
        </Modal>
      )}

      {/* Delete confirm */}
      {confirmCtr && (
        <ConfirmModal
          message="Remove this container from the shipment?"
          onConfirm={() => { onDeleteContainer(confirmCtr); setConfirmCtr(null); setSelection(null); }}
          onCancel={() => setConfirmCtr(null)} />
      )}
    </div>
  );
};

export default ShipmentContainersPage;
