import { useState, useEffect } from "react";
import useUnsavedChanges, { revealElement } from "../../hooks/useUnsavedChanges";
import { IMDG_CLASSES, CURRENCIES } from "../../tokens";
import Btn from "../primitives/Btn";
import { Inp, Sel, BtnToggle } from "../primitives/Form";
import { AnyIcon, IconWarning } from "../primitives/Icon";
import { HZ, HZ_MONO, HZ_BODY, useHorizonFonts } from "../../pages/shipments/shipmentDetailTheme";
import { HsCodeCombobox } from "./HsCodeCombobox";

// ─── Container cargo manifest — shared tree/detail building blocks ────────────
// NavRow and PackageDetailForm back the unified Containers + Cargo Manifest tree
// (ShipmentContainersPage.jsx, TKT-OTKNJN) — a single tree spanning every container
// in the shipment (root nodes) fanning out into each one's typed pack breakdown
// (container_packages, TKT-EMFIBR / TKT-26C70U: arbitrary nesting, Pallet/Carton/
// Box/... via the pack-type registry). Previously this file also owned a
// single-container-only tree opened from a separate "Cargo Manifest" modal button —
// that surface is gone now that the same tree lives inline on the unified page.

const NavRow = ({ id, icon, label, badge, dgClass, incomplete, depth, selected, onClick, onToggle, hasChildren, isOpen }) => (
  <div id={id} data-testid={id ? `shipment-containers-navrow-${id}` : undefined} onClick={onClick}
    style={{ display: "flex", alignItems: "center", gap: 4,
      padding: `4px 8px 4px ${8 + depth * 14}px`,
      borderRadius: 5, cursor: "pointer", userSelect: "none",
      background: selected ? HZ.cyanBg : "transparent",
      color: selected ? HZ.cyan : HZ.text,
      fontFamily: HZ_BODY, fontSize: 12.5, fontWeight: selected ? 600 : 400,
      borderLeft: selected ? `2px solid ${HZ.cyan}` : "2px solid transparent" }}>
    <span onClick={e => { if (onToggle) { e.stopPropagation(); onToggle(); } }}
      style={{ fontSize: 9, color: HZ.textMuted, width: 10, flexShrink: 0, textAlign: "center" }}>
      {hasChildren ? (isOpen ? "▾" : "▸") : ""}
    </span>
    <AnyIcon icon={icon} size={13} />
    <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
    {dgClass && (
      <span title={`DG — IMO ${dgClass}`} style={{ fontFamily: HZ_MONO, fontSize: 9, fontWeight: 700,
        color: "#fff", background: HZ.crit, borderRadius: 4, padding: "1px 5px", flexShrink: 0 }}>DG</span>
    )}
    {incomplete && (
      <span title="Missing container number, HS code, cargo description, weight, or volume"
        style={{ fontFamily: HZ_MONO, fontSize: 9, fontWeight: 700,
        color: HZ.chipText, background: HZ.warn, borderRadius: 4, padding: "1px 5px", flexShrink: 0 }}>⚠ Incomplete</span>
    )}
    {badge != null && (
      <span style={{ fontFamily: HZ_MONO, fontSize: 10, color: HZ.cyan, fontWeight: 700, flexShrink: 0 }}>× {badge}</span>
    )}
  </div>
);

const PackageDetailForm = ({ init = {}, packTypes, isNew, canEdit, saving, containerHsCode, onSave, onCancel, onDelete, onAddChild }) => {
  const [packTypeId,  setPackTypeId]  = useState(init.packTypeId || "");
  const [description, setDescription] = useState(init.description || "");
  const [quantity,    setQuantity]    = useState(init.quantity != null ? String(init.quantity) : "1");
  // Per-item DG classification (TKT-9VAD6R) — mirrors ContainerForm's own DG section (Shipment
  // DetailPage.jsx) so a single pallet/carton can be flagged DG independent of the container
  // it sits in, instead of forcing the whole container to be marked DG for one DG item.
  const [isDg,        setIsDg]        = useState(init.isDg || false);
  const [dgClass,     setDgClass]     = useState(init.dgClass || "");
  // Structured cargo line item (Epic TKT-P3ASH1) — unit value/currency/HS override, feeding
  // the cargo value rollup and the Commercial Invoice / Packing List documents.
  const [unitValue,   setUnitValue]   = useState(init.unitValue != null ? String(init.unitValue) : "");
  const [currency,    setCurrency]    = useState(init.currency || "USD");
  const [hsCode,       setHsCode]      = useState(init.hsCode || "");
  // AES/EEI export-control fields (2026-09 gap analysis finding #3) — declared by the user,
  // never auto-derived (a real license-determination engine is a separate, much larger
  // undertaking). Schedule B is the 10-digit US export classification (often but not always
  // identical to HS Code); ECCN is the dual-use export-control classification (blank/EAR99 for
  // most goods); License Type/Value records the export's license basis.
  const [scheduleBNumber, setScheduleBNumber] = useState(init.scheduleBNumber || "");
  const [eccn,            setEccn]            = useState(init.eccn || "");
  const [licenseType,     setLicenseType]     = useState(init.licenseType || "");
  const [licenseValue,    setLicenseValue]    = useState(init.licenseValue || "");

  useEffect(() => {
    setPackTypeId(init.packTypeId || "");
    setDescription(init.description || "");
    setQuantity(init.quantity != null ? String(init.quantity) : "1");
    setIsDg(init.isDg || false);
    setDgClass(init.dgClass || "");
    setUnitValue(init.unitValue != null ? String(init.unitValue) : "");
    setCurrency(init.currency || "USD");
    setHsCode(init.hsCode || "");
    setScheduleBNumber(init.scheduleBNumber || "");
    setEccn(init.eccn || "");
    setLicenseType(init.licenseType || "");
    setLicenseValue(init.licenseValue || "");
  }, [init.id, init.packTypeId, init.description, init.quantity, init.isDg, init.dgClass, init.unitValue, init.currency, init.hsCode,
      init.scheduleBNumber, init.eccn, init.licenseType, init.licenseValue]);

  const qty = parseInt(quantity, 10);
  const uv  = unitValue.trim() === "" ? null : parseFloat(unitValue);
  const validValue = uv == null || (Number.isFinite(uv) && uv >= 0);
  const needsLicenseValue = licenseType === "License Required" || licenseType === "License Exception";
  const valid = description.trim().length > 0 && Number.isFinite(qty) && qty >= 1 && (!isDg || dgClass) && validValue
    && (!needsLicenseValue || licenseValue.trim().length > 0);
  const typeOptions = [{ value: "", label: "— No type —" }, ...packTypes.map(t => ({ value: t.id, label: `${t.icon} ${t.label}` }))];

  const payload = () => ({ description: description.trim(), quantity: qty, packTypeId: packTypeId || null,
    isDg, dgClass: isDg ? dgClass : "", unitValue: uv, currency: uv != null ? currency : "", hsCode: hsCode.trim(),
    scheduleBNumber: scheduleBNumber.trim(), eccn: eccn.trim(), licenseType,
    licenseValue: needsLicenseValue ? licenseValue.trim() : "" });

  // Leaving the page with the package changed (validation phase 3): a valid one is saved as Save Changes / Add Package
  // saves it; one that doesn't pass keeps the page, naming what's missing.
  const values = [packTypeId, description, quantity, isDg, dgClass, unitValue, currency, hsCode, scheduleBNumber, eccn, licenseType, licenseValue];
  const initialValues = [init.packTypeId || "", init.description || "", init.quantity != null ? String(init.quantity) : "1", init.isDg || false,
    init.dgClass || "", init.unitValue != null ? String(init.unitValue) : "", init.currency || "USD", init.hsCode || "",
    init.scheduleBNumber || "", init.eccn || "", init.licenseType || "", init.licenseValue || ""];
  useUnsavedChanges({
    id: `package-form-${init.id || "new"}`, label: isNew ? "The new package" : "The package",
    enabled: canEdit,
    isDirty: () => JSON.stringify(values) !== JSON.stringify(initialValues),
    save: async () => {
      if (!valid) {
        const missing = [
          !description.trim() ? "a description" : null,
          !(Number.isFinite(qty) && qty >= 1) ? "a quantity of 1 or more" : null,
          isDg && !dgClass ? "the IMDG class" : null,
          !validValue ? "a unit value of 0 or more" : null,
          needsLicenseValue && !licenseValue.trim() ? "the license value" : null,
        ].filter(Boolean);
        return { ok: false, error: `it needs ${missing.join(", ")}` };
      }
      return (await onSave(payload())) ? { ok: true } : { ok: false, shown: true, error: "it wasn't saved" };
    },
    reveal: () => revealElement(document.querySelector('[data-testid="shipment-containers-package-form"]')),
  });

  useHorizonFonts();

  return (
    <div data-testid="shipment-containers-package-form" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div data-testid="shipment-containers-package-form-packtype-field">
        <Sel id="pkgform-packtype" label="Pack Type" value={packTypeId} onChange={setPackTypeId} options={typeOptions} />
      </div>
      <div data-testid="shipment-containers-package-form-description-field">
        <Inp id="pkgform-description" label="Description" value={description} onChange={setDescription}
          placeholder="e.g. Bottles of olive oil" hint="What's on/in this pack — the type above is the box/pallet/etc. itself" required />
      </div>
      <div data-testid="shipment-containers-package-form-quantity-field">
        <Inp id="pkgform-quantity" label="Quantity" value={quantity} onChange={setQuantity} type="number" required />
      </div>

      <div style={{ display: "flex", gap: 10 }}>
        <div data-testid="shipment-containers-package-form-unitvalue-field" style={{ flex: 2 }}>
          <Inp id="pkgform-unitvalue" label="Unit Value" value={unitValue} onChange={setUnitValue} type="number"
            placeholder="e.g. 12.50" hint="Per-unit declared value — leave blank if not priced yet" />
        </div>
        <div data-testid="shipment-containers-package-form-currency-field" style={{ flex: 1 }}>
          <Sel id="pkgform-currency" label="Currency" value={currency} onChange={setCurrency}
            options={CURRENCIES.map(c => ({ value: c, label: c }))} />
        </div>
      </div>
      <div data-testid="shipment-containers-package-form-hscode-field">
        <div style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted, fontWeight: 600,
          textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 6 }}>HS Code</div>
        <HsCodeCombobox value={hsCode} onChange={setHsCode}
          placeholder={containerHsCode ? `Container default: ${containerHsCode}` : "Search by code or description…"} />
        <div style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textFaint, marginTop: 4 }}>
          Optional override — leave blank to use the container's own HS code
        </div>
      </div>

      <div style={{ background: HZ.bg, border: `1px solid ${HZ.border}`, borderRadius: 8, padding: "10px 12px" }}>
        <div style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted, fontWeight: 600,
          textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 10 }}>
          Export Control (AES/EEI)
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", gap: 10 }}>
            <div data-testid="shipment-containers-package-form-scheduleb-field" style={{ flex: 1 }}>
              <Inp id="pkgform-scheduleb" label="Schedule B Number" value={scheduleBNumber} onChange={setScheduleBNumber}
                placeholder="e.g. 8471.30.0100" hint="US export classification — often, not always, the same as HS Code" />
            </div>
            <div data-testid="shipment-containers-package-form-eccn-field" style={{ flex: 1 }}>
              <Inp id="pkgform-eccn" label="ECCN" value={eccn} onChange={setEccn}
                placeholder="e.g. EAR99" hint="Export control classification — leave blank if not yet determined" />
            </div>
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <div data-testid="shipment-containers-package-form-licensetype-field" style={{ flex: 1 }}>
              <Sel id="pkgform-licensetype" label="License Type" value={licenseType} onChange={setLicenseType}
                options={[
                  { value: "", label: "— Not classified —" },
                  { value: "NLR", label: "NLR — No License Required" },
                  { value: "License Required", label: "License Required" },
                  { value: "License Exception", label: "License Exception" },
                ]} />
            </div>
            {needsLicenseValue && (
              <div data-testid="shipment-containers-package-form-licensevalue-field" style={{ flex: 1 }}>
                <Inp id="pkgform-licensevalue" label={licenseType === "License Required" ? "License Number" : "Exception Symbol"}
                  value={licenseValue} onChange={setLicenseValue}
                  placeholder={licenseType === "License Required" ? "e.g. D1234567" : "e.g. TMP, RPL, GOV"} required />
              </div>
            )}
          </div>
        </div>
      </div>

      <div style={{ background: HZ.bg, border: `1px solid ${isDg ? HZ.crit + "55" : HZ.border}`,
        borderRadius: 8, padding: "10px 12px", transition: "border-color .15s" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: isDg ? HZ.crit : HZ.textMuted,
            fontWeight: 600, textTransform: "uppercase", letterSpacing: ".08em", display: "flex", alignItems: "center", gap: 4 }}>
            <IconWarning size={11} /> Dangerous Goods
          </span>
          <span data-testid="shipment-containers-package-form-dg-toggle-btn">
            <BtnToggle selected={isDg} onClick={() => { setIsDg(v => !v); setDgClass(""); }}>{isDg ? "DG ON" : "DG OFF"}</BtnToggle>
          </span>
        </div>
        {isDg && (
          <div data-testid="shipment-containers-package-form-dgclass-field" style={{ marginTop: 10 }}>
            <Sel id="pkgform-dgclass" label="IMDG Class" value={dgClass} onChange={setDgClass} required
              options={[{ value: "", label: "— Select IMDG class —" }, ...IMDG_CLASSES.map(c => ({ value: c.code, label: `${c.label} — ${c.name}` }))]} />
          </div>
        )}
      </div>

      <div style={{ display: "flex", gap: 8, justifyContent: "space-between", alignItems: "center", paddingTop: 4 }}>
        <div>
          {!isNew && canEdit && <Btn id="pkgform-delete-btn" data-testid="shipment-containers-package-form-delete-btn" variant="danger" size="sm" onClick={onDelete}>Delete</Btn>}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {!isNew && canEdit && <Btn id="pkgform-addchild-btn" data-testid="shipment-containers-package-form-addchild-btn" variant="secondary" size="sm" onClick={onAddChild}>＋ Add Sub-Package</Btn>}
          {isNew && <Btn id="pkgform-cancel-btn" data-testid="shipment-containers-package-form-cancel-btn" variant="secondary" onClick={onCancel}>Cancel</Btn>}
          <Btn id="pkgform-save-btn" data-testid="shipment-containers-package-form-save-btn" disabled={!valid || saving}
            onClick={() => valid && onSave(payload())}>
            {saving ? "Saving…" : isNew ? "Add Package" : "Save Changes"}
          </Btn>
        </div>
      </div>
    </div>
  );
};

export { NavRow, PackageDetailForm };
