import React, { useState, useEffect, useRef, useCallback, useMemo, forwardRef, useImperativeHandle } from "react";
import { withFollowedPrincipal, principalHintText } from "../../utils/incotermPrincipal";
import useSaving from "../../hooks/useSaving";
import useUnsavedChanges, { revealElement } from "../../hooks/useUnsavedChanges";
import { CheckMark, FieldProblem, problemsFor } from "../../components/shared/ShipmentCheck";
import { presetChoices, takenCodes, summarizeChoices } from "../../utils/reconcileChoices";
import { T, INCOTERMS_2020, teuOf,
         statusVariant, contractVariant, IMDG_CLASSES,
         worstComplianceState, CUTOFF_STATE_VARIANT, COMPLIANCE_STATE_LABEL } from "../../tokens";
import { useAuth } from "../../AuthContext";
import { ContainerTypeField } from "../../components/shared/ContainerTypePickerModal";
import { CommodityCombobox, GradePill } from "../../components/shared/CommodityCombobox";
import CustomerCombobox from "../../components/shared/CustomerCombobox";
import ServicesPanel from "../../components/shared/ServicesPanel";
import OfficeCombobox from "../../components/shared/OfficeCombobox";
import { api } from "../../api";
import { toast } from "../../toast";
import { formatLegPoint, isGpsLeg } from "../../utils/legLocation";
import { countryCodeOf } from "../../utils/countryTag";
import useResolvedPortName from "../../hooks/useResolvedPortName";
import { dgPolicyConflict } from "../../utils/dgPolicy";
import { isShipmentLocked } from "../../utils/shipmentLock";
import { CATEGORIES as PAYMENT_CATEGORIES, categoryOf as paymentCategoryOf, termsOf as paymentTermsOf } from "../../utils/paymentTerms";
import { onLegsScheduleChanged } from "../../legsScheduleBus";
import ChargeCodePicker from "../../components/shared/ChargeCodePicker";
import useChargeCodes from "../../hooks/useChargeCodes";
import { indexOf as chargeIndexOf, isListed as chargeIsListed, checkTyped as chargeCheckTyped, pickable as chargePickable } from "../../utils/chargeCodes";
import Btn from "../../components/primitives/Btn";
import Spinner from "../../components/primitives/Spinner";
import Badge from "../../components/primitives/Badge";
import {Inp, Sel, BtnToggle, inputBase} from "../../components/primitives/Form";
import { PACKAGE_CODES } from "../../utils/dcsaCodes";
import { HsCodeCombobox } from "../../components/shared/HsCodeCombobox";
import DgFactsPanel, { dgFactsFromContainer, emptyDgFacts } from "../../components/shared/DgFactsPanel";
import ReeferSettingsPanel, { reeferSettingsFromContainer } from "../../components/shared/ReeferSettingsPanel";
import { normalize as normalizeDgFacts } from "../../utils/dangerousGoods";
import { normalize as normalizeReeferSettings } from "../../utils/reeferSettings";
import { Modal, ConfirmModal } from "../../components/primitives/Modal";
import DatePicker from "../../components/primitives/DatePicker";
import SailingPickerModal from "../../components/shared/SailingPickerModal";
import ContainerEventsPanel, { CONTAINER_EVENT_TYPES } from "../../components/shared/ContainerEventsPanel";
import { AnyIcon, IconClose, IconWarning, IconPackage, IconPencil, IconCheck, IconClipboard,
  IconRefresh, IconShip, IconLock, IconUnlock, IconEye, IconArrowUp, IconArrowDown, IconForbid,
  IconLink, IconAnchor, IconFile, IconFileCertificate, IconDoor, IconFlag,
  IconMapPin, IconCrane, IconWarehouseDoor, IconTime } from "../../components/primitives/Icon";
import { HZ, HZ_MONO, HZ_BODY, HZ_DISPLAY, useHorizonFonts } from "./shipmentDetailTheme";
import { PillNav, DotPill, ctaStyle, pillBtnStyle, sectionLabelStyle } from "./schedules/SchedulesParts";
import { NextFrame, RoleTag, factLabelStyle } from "../../components/shared/NextFacts";


// ─── Section header with hover tooltip ───────────────────────────────────────

const SECTION_TIPS = {
  "①": "Container reference number, physical size (20 ft / 40 ft), and equipment type — Dry, Reefer, Open Top, Flat Rack, or Tank.",
  "②": "HS Code (Harmonized System customs tariff number) and a plain-language description of the cargo contents. Both are mandatory for booking and BL documentation.",
  "③": "Gross weight in kilograms (total including packaging and dunnage) and cargo volume in cubic metres. Required for vessel stowage planning and weight declarations.",
  "④": "IMDG (International Maritime Dangerous Goods) classification. Enable only if this container carries hazardous materials — additional documentation and placarding will be required.",
  "⑤": "Container Yard (CY) receiving cutoff, plus free-time windows before demurrage (holding the box at the terminal) or detention (holding it outside the terminal) charges start accruing. VGM declaration now lives on the dedicated VGM Export Service page. Origin free time is counted from Gate In, destination from Discharged — see the container's Lifecycle Events for actual dates. All optional; leave blank if not yet known/tracked.",
};

const SectionHeader = ({ n, title }) => {
  const [tip, setTip] = React.useState(false);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 6, position: "relative" }}>
      {/* Numbered chip with tooltip */}
      <div style={{ position: "relative", flexShrink: 0 }}>
        <span
          onMouseEnter={() => setTip(true)}
          onMouseLeave={() => setTip(false)}
          style={{
            fontFamily: HZ_MONO, fontSize: 14, fontWeight: 800, color: HZ.cyan,
            background: HZ.cyanBg, border: `1px solid ${HZ.cyan}55`,
            borderRadius: 5, padding: "2px 10px", flexShrink: 0,
            cursor: "default", userSelect: "none",
            boxShadow: tip ? `0 0 0 3px ${HZ.cyan}22` : "none",
            transition: "box-shadow .15s",
          }}>
          {n}
        </span>
        {tip && (
          <div style={{
            position: "absolute", top: "calc(100% + 8px)", left: 0, zIndex: 9999,
            background: HZ.surfaceSolid, backdropFilter: "blur(16px)", border: `1px solid ${HZ.border}`,
            borderRadius: 8, padding: "10px 14px",
            boxShadow: HZ.popoverShadow,
            minWidth: 240, maxWidth: 300,
            fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted, lineHeight: 1.6,
            pointerEvents: "none",
          }}>
            <div style={{ fontFamily: HZ_BODY, fontSize: 11, fontWeight: 700,
              color: HZ.cyan, marginBottom: 5, textTransform: "uppercase",
              letterSpacing: ".06em" }}>{title}</div>
            {SECTION_TIPS[n]}
            {/* Arrow */}
            <div style={{
              position: "absolute", top: -5, left: 12,
              width: 8, height: 8, background: HZ.surfaceSolid,
              borderLeft: `1px solid ${HZ.border}`, borderTop: `1px solid ${HZ.border}`,
              transform: "rotate(45deg)",
            }} />
          </div>
        )}
      </div>
      <span style={{ fontFamily: HZ_BODY, fontSize: 11, fontWeight: 700, color: HZ.textMuted,
        textTransform: "uppercase", letterSpacing: ".09em" }}>{title}</span>
      <div style={{ flex: 1, height: 1, background: HZ.border, opacity: 0.5 }} />
    </div>
  );
};

// ─── Container type picker modal ─────────────────────────────────────────────

// Reefer set-point temperature — Celsius is the only unit actually persisted
// (containers.set_temperature_c), so a Fahrenheit entry is always converted before
// it reaches buildPayload; these are display/conversion helpers only. Rounded to 1
// decimal place — a bare 9/5 conversion produces long floating-point tails
// (e.g. -18°C → -0.3999999999999986°F) that would look broken in the input.
const cToF = c => Math.round((c * 9 / 5 + 32) * 10) / 10;
const fToC = f => Math.round(((f - 32) * 5 / 9) * 10) / 10;

// ─── Container form ───────────────────────────────────────────────────────────

// A container's seals as DCSA Seals (phase 3, 2026-10-28; mockup 1bf14417): each number with who affixed it
// (DCSA's own list: carrier, shipper, customs, veterinary). The first one is the container's seal number.
const SEAL_SOURCES = [["", "Not known"], ["CAR", "Carrier"], ["SHI", "Shipper"], ["CUS", "Customs"], ["VET", "Veterinary"]];
const SealsEditor = ({ seals, onChange }) => {
  const setSeal = (i, patch) => onChange(seals.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div data-testid="shipment-containers-form-seals" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".05em" }}>Seals</div>
      {seals.length === 0 && <div style={{ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textFaint }}>No seals yet. The Shipping Instructions need at least one.</div>}
      {seals.map((x, i) => (
        <div key={i} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.3fr) minmax(0, 1fr) auto", gap: 8, alignItems: "center" }}>
          <input id={`shpctr-seal-${i}-number`} data-testid={i === 0 ? "shipment-containers-form-seal-number-field" : undefined}
            aria-label={`Seal ${i + 1} number`} value={x.number} maxLength={15} placeholder="SL1234567"
            onChange={e => setSeal(i, { number: e.target.value.toUpperCase().replace(/\s/g, "") })}
            style={{ ...inputBase, fontFamily: HZ_MONO, fontSize: 13 }} />
          <select id={`shpctr-seal-${i}-source`} aria-label={`Seal ${i + 1} applied by`} value={x.source}
            onChange={e => setSeal(i, { source: e.target.value })} style={{ ...inputBase, fontFamily: HZ_BODY, fontSize: 13, cursor: "pointer" }}>
            {SEAL_SOURCES.map(([v, l]) => <option key={v} value={v}>{v ? l : `Applied by: ${l.toLowerCase()}`}</option>)}
          </select>
          <button type="button" id={`shpctr-seal-${i}-remove`} aria-label={`Remove seal ${x.number || i + 1}`}
            onClick={() => onChange(seals.filter((_, j) => j !== i))}
            style={{ background: "none", border: "none", color: HZ.textMuted, cursor: "pointer", fontSize: 15, padding: "0 6px" }}>✕</button>
        </div>
      ))}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <button type="button" id="shpctr-seal-add" onClick={() => onChange([...seals, { number: "", source: seals.length ? "" : "CAR" }])}
          style={{ minHeight: 30, padding: "0 12px", borderRadius: 7, border: `1px solid ${HZ.borderStrong}`, background: "transparent",
            color: HZ.text, fontFamily: HZ_BODY, fontSize: 12.5, cursor: "pointer" }}>＋ Add seal</button>
        <span style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textFaint }}>The Shipping Instructions, the VGM and the B/L list every seal with who applied it.</span>
      </div>
    </div>
  );
};

// forwardRef + useImperativeHandle exposes trySave() to a parent page's navigation
// guard (TKT-OJYO71, src/navigationGuard.js) — attempting away-navigation while this
// form is open and dirty auto-validates + auto-saves rather than silently discarding
// or just showing a generic "unsaved changes" warning (see ShipmentContainersPage.jsx).
export const ContainerForm = forwardRef(({ init = {}, onSave, onCancel, onDirtyChange, dgPolicy = null, existingContainerNumbers = [] }, ref) => {
  const initSnap = useRef({
    containerNumber:  init.containerNumber  || "",
    seals:            (init.seals?.length ? init.seals : init.sealNumber ? [{ number: init.sealNumber, source: "" }] : [])
                        .map(x => ({ number: x.number || "", source: x.source || "" })),
    isoEquipmentCode: init.isoEquipmentCode || "",
    size:             init.size             || "",
    type:             init.type             || "",
    hsCode:           init.hsCode           || "",
    cargoDescription: init.cargoDescription || "",
    marksAndNumbers:  init.marksAndNumbers  || "",
    numberOfPackages: init.numberOfPackages != null ? String(init.numberOfPackages) : "",
    packageCode:      init.packageCode      || "",
    grossWeightKg:    init.grossWeightKg    != null ? String(init.grossWeightKg) : "",
    volumeCbm:        init.volumeCbm        != null ? String(init.volumeCbm)     : "",
    isDg:             init.isDg             || false,
    dgClass:          init.dgClass          || "",
    dgUnNumber:       init.dgUnNumber       || "",
    dgProperShippingName: init.dgProperShippingName || "",
    // The rest of the DCSA dangerous goods facts (2026-11-24, TKT-L1QKHY): packing group, flash point, EmS, the nine yes/no facts.
    dgDetails:        dgFactsFromContainer(init.dgDetails),
    cyCutoff:         init.cyCutoff         || "",
    originFreeTimeDays: init.originFreeTimeDays != null ? String(init.originFreeTimeDays) : "",
    destFreeTimeDays:   init.destFreeTimeDays   != null ? String(init.destFreeTimeDays)   : "",
    originDetentionFreeDays: init.originDetentionFreeDays != null ? String(init.originDetentionFreeDays) : "",
    destDetentionFreeDays:   init.destDetentionFreeDays   != null ? String(init.destDetentionFreeDays)   : "",
    setTemperatureC:  init.setTemperatureC  != null ? String(init.setTemperatureC) : "",
    // Never loaded from init — only Celsius is persisted, so a container's saved temperature
    // always displays via the Celsius box on open, regardless of which unit it was originally
    // typed in.
    setTemperatureF:  "",
    // F3/F4 (2026-11-25, mockup 4623b3c4 version 3, approved): whose container, its tare (a SOC), a reefer as a dry box, its settings.
    isShipperOwned:   !!init.isShipperOwned,
    tareWeightKg:     init.tareWeightKg != null ? String(init.tareWeightKg) : "",
    isNonOperatingReefer: !!init.isNonOperatingReefer,
    reeferSettings:   reeferSettingsFromContainer(init.reeferSettings),
  });
  const [f, setF] = useState({ ...initSnap.current });
  const set = k => v => setF(p => ({ ...p, [k]: v }));

  const [touched,   setTouched]   = useState({});
  const [isSaving,  withSaving]   = useSaving();

  // Notify parent when form diverges from its initial values
  useEffect(() => {
    const s = initSnap.current;
    const dirty = f.containerNumber !== s.containerNumber || JSON.stringify(f.seals) !== JSON.stringify(s.seals) ||
      f.size !== s.size || f.isoEquipmentCode !== s.isoEquipmentCode ||
      f.type !== s.type || f.hsCode !== s.hsCode || f.cargoDescription !== s.cargoDescription ||
      f.marksAndNumbers !== s.marksAndNumbers ||
      f.numberOfPackages !== s.numberOfPackages || f.packageCode !== s.packageCode ||
      f.grossWeightKg !== s.grossWeightKg || f.volumeCbm !== s.volumeCbm ||
      f.isDg !== s.isDg || f.dgClass !== s.dgClass ||
      f.dgUnNumber !== s.dgUnNumber || f.dgProperShippingName !== s.dgProperShippingName || JSON.stringify(f.dgDetails) !== JSON.stringify(s.dgDetails) ||
      f.cyCutoff !== s.cyCutoff || f.originFreeTimeDays !== s.originFreeTimeDays || f.destFreeTimeDays !== s.destFreeTimeDays ||
      f.originDetentionFreeDays !== s.originDetentionFreeDays || f.destDetentionFreeDays !== s.destDetentionFreeDays ||
      f.setTemperatureC !== s.setTemperatureC || f.setTemperatureF !== s.setTemperatureF ||
      f.isShipperOwned !== s.isShipperOwned || f.tareWeightKg !== s.tareWeightKg || f.isNonOperatingReefer !== s.isNonOperatingReefer ||
      JSON.stringify(f.reeferSettings) !== JSON.stringify(s.reeferSettings);
    onDirtyChange?.(dirty);
  }, [f]);

  // Clear dirty flag when the form unmounts (modal closed)
  useEffect(() => () => onDirtyChange?.(false), []);
  const touch = k => setTouched(p => ({ ...p, [k]: true }));

  // Celsius always wins when set — typing into it locks/recomputes the Fahrenheit box.
  // Clearing it back to "" hands control back to Fahrenheit and resets whatever was there,
  // rather than leaving a stale computed number behind.
  const setCelsius = v => {
    if (v !== "" && !/^-?\d*\.?\d*$/.test(v)) return;
    setF(p => ({ ...p, setTemperatureC: v, ...(v === "" ? { setTemperatureF: "" } : {}) }));
  };
  const setFahrenheit = v => {
    if (v !== "" && !/^-?\d*\.?\d*$/.test(v)) return;
    set("setTemperatureF")(v);
  };
  const celsiusNum = parseFloat(f.setTemperatureC);
  const fahrenheitLocked = f.setTemperatureC !== "";
  const fahrenheitDisplay = fahrenheitLocked
    ? (isNaN(celsiusNum) ? "" : String(cToF(celsiusNum)))
    : f.setTemperatureF;

  const weightOk = parseFloat(f.grossWeightKg) > 0;
  const volumeOk = parseFloat(f.volumeCbm)    > 0;
  const hsOk     = f.hsCode.trim().length > 0;
  const descOk   = f.cargoDescription.trim().length > 0;

  const dgConflict = dgPolicyConflict(dgPolicy, f.isDg, f.dgClass);
  // The UN number for the House B/L (TKT-C7EBU3 gap G17): optional here, 4 digits when given
  // ("UN 1263" is saved as 1263); the House B/L asks for it, and the proper shipping name, at issue.
  const unOk = !f.isDg || !f.dgUnNumber.trim() || /^(UN\s*)?\d{4}$/i.test(f.dgUnNumber.trim());
  // Container numbers are unique physical-asset identifiers (B/L, customs, terminal EDI) —
  // catch a collision with another container on this same shipment before the round-trip to
  // the server-side check, which is the authoritative guard (this is just faster feedback).
  const dupeConflict = f.containerNumber.length > 0
    && existingContainerNumbers.includes(f.containerNumber.toUpperCase());

  // The DG facts as the server will read them: a bad flash point, EmS or subsidiary risk is said here, not after Save.
  const dgFactsError = f.isDg ? normalizeDgFacts(f.dgDetails, "").error || "" : "";
  // A reefer is told by its ISO code (type group R), as the booking does (B1, 2026-11-24): a 40' high-cube reefer saved as type
  // RH (or a custom reefer type) used to hide its set temperature and lose it on the next save.
  const isReefer = /^[0-9L][0-9A-Z]R/.test(f.isoEquipmentCode || "") || ["RF", "RH", "HR"].includes(f.type);
  // A shipper-owned container's tare weight: a number over 0 when given (the booking refuses a SOC without one).
  const tareOk = !f.isShipperOwned || f.tareWeightKg === "" || (parseFloat(f.tareWeightKg) > 0 && parseFloat(f.tareWeightKg) <= 20000);
  const reeferRunning = isReefer && !f.isNonOperatingReefer;
  const reeferError = reeferRunning ? normalizeReeferSettings(f.reeferSettings, "").error || "" : "";
  const valid    = f.containerNumber.length >= 4 && f.size && f.type
                 && hsOk && descOk && weightOk && volumeOk && (!f.isDg || f.dgClass) && unOk && !dgFactsError
                 && !dgConflict && !dupeConflict && tareOk && !reeferError;

  const FieldErr = ({ show, msg }) => show
    ? <div style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.crit, marginTop: 3 }}>{msg}</div>
    : null;

  useHorizonFonts();

  const buildPayload = () => ({
    // Every seal with who applied it; the first is also sent as sealNumber (older readers).
    containerNumber: f.containerNumber, seals: f.seals.filter(x => x.number.trim()), sealNumber: f.seals.find(x => x.number.trim())?.number || "",
    size: f.size, type: f.type, ...(f.isoEquipmentCode ? { isoEquipmentCode: f.isoEquipmentCode } : {}),
    hsCode: f.hsCode, cargoDescription: f.cargoDescription, marksAndNumbers: f.marksAndNumbers,
    // Packages on the House B/L (Epic TKT-C7EBU3): optional here, required only to issue the B/L.
    numberOfPackages: f.numberOfPackages ? parseInt(f.numberOfPackages, 10) : null,
    packageCode: f.packageCode,
    grossWeightKg: f.grossWeightKg ? parseFloat(f.grossWeightKg) : null,
    volumeCbm:     f.volumeCbm     ? parseFloat(f.volumeCbm)     : null,
    isDg: f.isDg, dgClass: f.dgClass,
    dgUnNumber: f.isDg ? f.dgUnNumber.trim().replace(/^UN\s*/i, "") : "",
    dgProperShippingName: f.isDg ? f.dgProperShippingName.trim() : "",
    ...(f.isDg ? { dgDetails: f.dgDetails } : {}),
    // VGM fields are no longer edited on this form (moved to the dedicated VGM Export
    // Service page) — passed through unchanged from the current container record so an
    // ordinary Cargo-page save never wipes them (PUT /api/containers/:id is a full-row
    // replace, not a merge).
    vgmWeightKg: init.vgmWeightKg ?? null, vgmStatus: init.vgmStatus || "Pending", vgmCutoff: init.vgmCutoff || "", vgmMethod: init.vgmMethod || "",
    cyCutoff: f.cyCutoff,
    originFreeTimeDays: f.originFreeTimeDays ? parseInt(f.originFreeTimeDays, 10) : null,
    destFreeTimeDays:   f.destFreeTimeDays   ? parseInt(f.destFreeTimeDays, 10)   : null,
    originDetentionFreeDays: f.originDetentionFreeDays ? parseInt(f.originDetentionFreeDays, 10) : null,
    destDetentionFreeDays:   f.destDetentionFreeDays   ? parseInt(f.destDetentionFreeDays, 10)   : null,
    // Cleared automatically if the type is switched away from Reefer, rather than left as a
    // stale setting on what's now a dry container. Only Celsius is ever persisted — a
    // Fahrenheit-only entry (Celsius box left empty) is converted here at save time, same
    // effective value as if the operator had typed the Celsius equivalent directly.
    setTemperatureC: !reeferRunning ? null
      : f.setTemperatureC !== "" ? parseFloat(f.setTemperatureC)
      : f.setTemperatureF !== "" && !isNaN(parseFloat(f.setTemperatureF)) ? fToC(parseFloat(f.setTemperatureF))
      : null,
    isShipperOwned: f.isShipperOwned,
    tareWeightKg: f.isShipperOwned && f.tareWeightKg !== "" ? parseFloat(f.tareWeightKg) : null,
    ...(isReefer ? { isNonOperatingReefer: f.isNonOperatingReefer } : {}),
    ...(reeferRunning ? { reeferSettings: f.reeferSettings } : {}),
  });

  // Exposed to a parent's navigation guard — touches every mandatory field (so
  // FieldErr messages surface, same as clicking Save) and reports back exactly
  // what's missing instead of silently discarding or saving partial data.
  useImperativeHandle(ref, () => ({
    trySave: async () => {
      setTouched({ weight: true, volume: true, hsCode: true, desc: true });
      if (!valid) {
        const missing = [
          !f.containerNumber || f.containerNumber.length < 4 ? "Container Number" : null,
          dupeConflict ? "Container Number (duplicate on this shipment)" : null,
          !f.size || !f.type ? "Container Type" : null,
          !hsOk   ? "HS Code" : null,
          !descOk ? "Cargo Description" : null,
          !weightOk ? "Gross Weight" : null,
          !volumeOk ? "Volume" : null,
          f.isDg && !f.dgClass ? "IMDG Class" : null,
          !unOk ? "UN Number (4 digits)" : null,
          dgFactsError ? `Dangerous goods facts (${dgFactsError})` : null,
          !tareOk ? "Tare weight (kg, more than 0)" : null,
          reeferError ? `Reefer settings (${reeferError})` : null,
          dgConflict,
        ].filter(Boolean);
        return { ok: false, error: `incomplete or invalid fields: ${missing.join(", ")}` };
      }
      await onSave(buildPayload());
      return { ok: true };
    },
  }));

  return (
    <div data-testid="shipment-containers-form" style={{ display: "flex", flexDirection: "column", gap: 12 }}>

      {/* ① Container Identity */}
      <SectionHeader n="①" title="Container Identity" />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div data-testid="shipment-containers-form-container-number-field">
          <Inp label="Container Number" value={f.containerNumber}
            onChange={v => set("containerNumber")(v.toUpperCase().replace(/\s/g, ""))}
            placeholder="MAEU1234567" mono required
            hint="ISO 6346 container ID" />
          <FieldErr show={dupeConflict} msg="Already used by another container on this shipment" />
        </div>
        <div data-testid="shipment-containers-form-type-field">
          <ContainerTypeField
            size={f.size} type={f.type} isoCode={f.isoEquipmentCode} required
            onChange={opt => setF(p => ({ ...p, size: opt?.size || "", type: opt?.type || "", isoEquipmentCode: opt?.iso || "" }))} />
          <div style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textFaint, marginTop: 4 }}>
            The ISO 6346 code the carrier, the VGM and the B/L use; the label is for people.
          </div>
        </div>
      </div>

      <SealsEditor seals={f.seals} onChange={v => setF(p => ({ ...p, seals: v }))} />

      {/* Whose container (F3): a shipper-owned one (SOC) goes to the carrier on its own line, with its number and tare weight. */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, alignItems: "start" }}>
        <div>
          <div style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 6 }}>Whose container</div>
          <div role="group" aria-label="Whose container" data-testid="shipment-containers-form-owner"
            style={{ display: "inline-flex", gap: 2, padding: 2, border: `1px solid ${HZ.border}`, borderRadius: 999, background: HZ.bg }}>
            {[[false, "Carrier's"], [true, "Shipper-owned (SOC)"]].map(([soc, label]) => (
              <button key={label} type="button" aria-pressed={f.isShipperOwned === soc} data-testid={`shipment-containers-form-owner-${soc ? "soc" : "carrier"}`}
                onClick={() => setF(p => ({ ...p, isShipperOwned: soc }))}
                style={{ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600, border: 0, borderRadius: 999, padding: "5px 12px", cursor: "pointer",
                  background: f.isShipperOwned === soc ? HZ.cyanBg : "transparent", color: f.isShipperOwned === soc ? HZ.cyan : HZ.textMuted }}>{label}</button>
            ))}
          </div>
        </div>
        {f.isShipperOwned && (
          <div data-testid="shipment-containers-form-tare-field">
            <Inp id="ctr-tare-weight" label="Tare weight (kg)" value={f.tareWeightKg} mono inputMode="decimal" placeholder="e.g. 3,750"
              onChange={v => { if (v === "" || /^\d*[.,]?\d*$/.test(v)) set("tareWeightKg")(v.replace(",", ".")); }}
              hint="The empty container's weight. DCSA requires it for a shipper-owned container." />
            <FieldErr show={!tareOk} msg="More than 0 kg, up to 20,000" />
          </div>
        )}
      </div>

      {/* ② Cargo Details */}
      <SectionHeader n="②" title="Cargo Details" />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div data-testid="shipment-containers-form-hscode-field">
          <div style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted, fontWeight: 600,
            textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 6 }}>HS Code <span style={{ color: HZ.crit }}>*</span></div>
          <HsCodeCombobox value={f.hsCode}
            onChange={v => { set("hsCode")(v); touch("hsCode"); }}
            placeholder="Search by code or description…" />
          <div style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textFaint, marginTop: 4 }}>
            Customs tariff classification number
          </div>
          <FieldErr show={touched.hsCode && !hsOk} msg="HS Code is required" />
        </div>
        <div data-testid="shipment-containers-form-description-field">
          <Inp label="Cargo Description" value={f.cargoDescription}
            onChange={v => { set("cargoDescription")(v); touch("desc"); }}
            placeholder="e.g. Laptop computers, new" required
            hint="Free-text description of cargo contents" />
          <FieldErr show={touched.desc && !descOk} msg="Cargo description is required" />
        </div>
      </div>

      <div data-testid="shipment-containers-form-marks-field">
        <Inp label="Marks & Nos." value={f.marksAndNumbers} onChange={set("marksAndNumbers")}
          placeholder="e.g. IN DIAMOND / MADE IN CHINA / NO. 1-50"
          hint="Identifying marks and numbers stenciled on the packages, as shown on the B/L or packing list" />
      </div>

      {/* Packages on the House B/L (Epic TKT-C7EBU3): printed on it, and required by DCSA on every
          cargo item. Optional here; issuing the B/L asks for them. */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.6fr", gap: 12 }}>
        <div data-testid="shipment-containers-form-packages-field">
          <Inp id="ctr-number-of-packages" label="Packages" value={f.numberOfPackages}
            onChange={v => { if (v === "" || /^\d{1,7}$/.test(v)) set("numberOfPackages")(v); }}
            type="text" inputMode="numeric" placeholder="e.g. 1200"
            hint="Number of packages, as printed on the B/L" />
        </div>
        <div data-testid="shipment-containers-form-package-kind-field">
          <Sel id="ctr-package-code" label="Kind of packages" value={f.packageCode} onChange={set("packageCode")}
            options={[{ value: "", label: "Choose…" }, ...Object.entries(PACKAGE_CODES).map(([code, label]) => ({ value: code, label: `${code} · ${label}` }))]}
            hint="UN/ECE Recommendation 21 code" />
        </div>
      </div>

      {isReefer && (
        <div data-testid="shipment-containers-form-reefer-running" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".05em" }}>Reefer</span>
          <div role="group" aria-label="Reefer running" style={{ display: "inline-flex", gap: 2, padding: 2, border: `1px solid ${HZ.border}`, borderRadius: 999, background: HZ.bg }}>
            {[[false, "Operating"], [true, "Non-operating (as a dry box)"]].map(([nor, label]) => (
              <button key={label} type="button" aria-pressed={f.isNonOperatingReefer === nor} data-testid={`shipment-containers-form-reefer-${nor ? "nor" : "operating"}`}
                onClick={() => setF(p => ({ ...p, isNonOperatingReefer: nor }))}
                style={{ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600, border: 0, borderRadius: 999, padding: "5px 12px", cursor: "pointer",
                  background: f.isNonOperatingReefer === nor ? HZ.cyanBg : "transparent", color: f.isNonOperatingReefer === nor ? HZ.cyan : HZ.textMuted }}>{label}</button>
            ))}
          </div>
          {f.isNonOperatingReefer && <span style={{ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textFaint }}>Goes to the carrier as a dry box: no temperature, no settings.</span>}
        </div>
      )}
      {reeferRunning && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div data-testid="shipment-containers-form-reefer-celsius-field">
            <Inp label="Reefer Set Temperature (°C)" value={f.setTemperatureC}
              onChange={setCelsius}
              type="text" inputMode="decimal" placeholder="e.g. -18"
              hint="Carrier set-point temperature — declared on the booking and B/L" />
          </div>
          <div data-testid="shipment-containers-form-reefer-fahrenheit-field">
            <Inp label="Reefer Set Temperature (°F)" value={fahrenheitDisplay}
              onChange={setFahrenheit}
              disabled={fahrenheitLocked}
              type="text" inputMode="decimal" placeholder="e.g. -0.4"
              hint={fahrenheitLocked ? "Computed from °C — clear °C to enter °F directly" : "Converted to °C for storage"} />
          </div>
        </div>
      )}
      {reeferRunning && (
        <ReeferSettingsPanel value={f.reeferSettings} onChange={v => setF(p => ({ ...p, reeferSettings: v }))}
          setTemperatureC={f.setTemperatureC !== "" ? f.setTemperatureC : (f.setTemperatureF !== "" && !isNaN(parseFloat(f.setTemperatureF)) ? String(fToC(parseFloat(f.setTemperatureF))) : "")} />
      )}

      {/* ③ Measurements */}
      <SectionHeader n="③" title="Physical Measurements" />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div data-testid="shipment-containers-form-weight-field">
          <Inp label="Gross Weight (kg)" value={f.grossWeightKg}
            onChange={v => { if (v === "" || /^\d*\.?\d*$/.test(v)) { set("grossWeightKg")(v); touch("weight"); } }}
            type="text" inputMode="decimal" placeholder="18 000" required
            hint="Total gross weight including packaging" />
          <FieldErr show={touched.weight && !weightOk} msg="Gross weight must be greater than 0" />
        </div>
        <div data-testid="shipment-containers-form-volume-field">
          <Inp label="Volume (CBM)" value={f.volumeCbm}
            onChange={v => { if (v === "" || /^\d*\.?\d*$/.test(v)) { set("volumeCbm")(v); touch("volume"); } }}
            type="text" inputMode="decimal" placeholder="28.5" required
            hint="Cubic metres — cargo measurement" />
          <FieldErr show={touched.volume && !volumeOk} msg="Volume must be greater than 0" />
        </div>
      </div>

      {/* ④ Dangerous Goods */}
      <SectionHeader n="④" title="Dangerous Goods" />

      <div data-testid="shipment-containers-form-dg-section" style={{ background: HZ.bg, border: `1px solid ${f.isDg ? HZ.crit + "55" : HZ.border}`,
        borderRadius: 8, padding: "14px 16px", transition: "border-color .15s" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between",
          marginBottom: f.isDg ? 14 : 0 }}>
          <div>
            <div style={{ fontFamily: HZ_BODY, fontSize: 10.5,
              color: f.isDg ? HZ.crit : HZ.textMuted,
              fontWeight: 600, textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 3 }}>
              <IconWarning size={11} style={{ marginRight: 4, position: "relative", top: 1 }} /> IMDG Classified Cargo
            </div>
            {!f.isDg && (
              <div style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textFaint }}>
                Toggle on if this container carries dangerous goods
              </div>
            )}
          </div>
          <span data-testid="shipment-containers-form-dg-toggle-btn">
            <BtnToggle selected={f.isDg}
              onClick={() => setF(p => ({ ...p, isDg: !p.isDg, dgClass: "", dgUnNumber: "", dgProperShippingName: "", dgDetails: emptyDgFacts() }))}>
              {f.isDg ? "DG ON" : "DG OFF"}
            </BtnToggle>
          </span>
        </div>

        {f.isDg && (
          <div data-testid="shipment-containers-form-dgclass-field">
            <Sel label="IMDG Class" value={f.dgClass} onChange={set("dgClass")} required
              hint="Select the applicable IMO dangerous goods class"
              options={[
                { value: "", label: "— Select IMDG class —" },
                ...IMDG_CLASSES.map(c => ({ value: c.code, label: `${c.label} — ${c.name}` }))
              ]} />
            <div data-testid="shipment-containers-form-dg-un-fields" style={{ display: "grid", gridTemplateColumns: "180px minmax(0, 1fr)", gap: 12, marginTop: 12 }}>
              <div>
                <Inp id="ctr-dg-un-number" label="UN Number" value={f.dgUnNumber} onChange={set("dgUnNumber")} mono maxLength={7} placeholder="1263" inputMode="numeric" />
                <FieldErr show={!unOk} msg="The 4-digit UN number, e.g. 1263" />
              </div>
              <Inp id="ctr-dg-proper-shipping-name" label="Proper Shipping Name" value={f.dgProperShippingName} onChange={set("dgProperShippingName")} maxLength={250} placeholder="PAINT" />
            </div>
            <div style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted, marginTop: 6, lineHeight: 1.5 }}>
              The House B/L prints them under the container and sends them to DCSA; it can't be issued for a DG container without both.
            </div>
            <DgFactsPanel value={f.dgDetails} onChange={v => setF(p => ({ ...p, dgDetails: v }))} imoClass={f.dgClass}
              properShippingName={f.dgProperShippingName} containerNumber={f.containerNumber} unNumber={f.dgUnNumber.trim().replace(/^UN\s*/i, "")} />
            <FieldErr show={!!dgFactsError} msg={dgFactsError} />
          </div>
        )}

        {f.isDg && f.dgClass && (() => {
          const cls = IMDG_CLASSES.find(c => c.code === f.dgClass);
          return cls ? (
            <div style={{ marginTop: 10, padding: "10px 12px",
              background: HZ.surface, borderRadius: 6, border: `1px solid ${HZ.crit}22` }}>
              <div style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.crit,
                fontWeight: 600, marginBottom: 4 }}>
                {cls.label} — {cls.name}
              </div>
              <div style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted, lineHeight: 1.6 }}>
                {cls.description}
              </div>
            </div>
          ) : null;
        })()}

        {dgConflict && (
          <div style={{ marginTop: 10, padding: "10px 12px",
            background: HZ.crit + "12", borderRadius: 6,
            border: `1px solid ${HZ.crit}55`,
            fontFamily: HZ_BODY, fontSize: 12, color: HZ.crit,
            display: "flex", alignItems: "flex-start", gap: 7 }}>
            <IconForbid size={14} style={{ flexShrink: 0 }} />
            <span>{dgConflict}</span>
          </div>
        )}
      </div>

      {/* ⑤ Cutoffs & Free Time */}
      <SectionHeader n="⑤" title="Cutoffs & Free Time" />

      <div data-testid="shipment-containers-form-cy-cutoff-field">
        <DatePicker label="CY Cutoff" value={f.cyCutoff} onChange={set("cyCutoff")}
          hint="Container yard / terminal receiving cutoff" />
      </div>

      <div style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted, fontWeight: 600,
        textTransform: "uppercase", letterSpacing: ".08em", marginTop: 4 }}>
        Demurrage — terminal dwell time
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div data-testid="shipment-containers-form-origin-demurrage-field">
          <Inp label="Origin Demurrage Free Time (days)" value={f.originFreeTimeDays}
            onChange={v => { if (v === "" || /^\d*$/.test(v)) set("originFreeTimeDays")(v); }}
            type="text" inputMode="numeric" placeholder="e.g. 5"
            hint="Days allowed from Gate In before origin demurrage charges start" />
        </div>
        <div data-testid="shipment-containers-form-dest-demurrage-field">
          <Inp label="Destination Demurrage Free Time (days)" value={f.destFreeTimeDays}
            onChange={v => { if (v === "" || /^\d*$/.test(v)) set("destFreeTimeDays")(v); }}
            type="text" inputMode="numeric" placeholder="e.g. 5"
            hint="Days allowed from Discharged before destination demurrage charges start" />
        </div>
      </div>

      <div style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted, fontWeight: 600,
        textTransform: "uppercase", letterSpacing: ".08em", marginTop: 4 }}>
        Detention — carrier equipment held
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div data-testid="shipment-containers-form-origin-detention-field">
          <Inp label="Origin Detention Free Time (days)" value={f.originDetentionFreeDays}
            onChange={v => { if (v === "" || /^\d*$/.test(v)) set("originDetentionFreeDays")(v); }}
            type="text" inputMode="numeric" placeholder="e.g. 7"
            hint="Days allowed from Empty Pickup before origin detention charges start" />
        </div>
        <div data-testid="shipment-containers-form-dest-detention-field">
          <Inp label="Destination Detention Free Time (days)" value={f.destDetentionFreeDays}
            onChange={v => { if (v === "" || /^\d*$/.test(v)) set("destDetentionFreeDays")(v); }}
            type="text" inputMode="numeric" placeholder="e.g. 7"
            hint="Days allowed from Gate Out before destination detention charges start" />
        </div>
      </div>
      <div style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textFaint, marginTop: -4 }}>
        Counted from this container's Lifecycle Events (Empty Pickup / Gate In / Discharged / Gate Out / Empty Return) — see the 📋 button on the container list.
      </div>

      {/* Actions */}
      <div data-testid="shipment-containers-form-actions" style={{ display: "flex", gap: 8, justifyContent: "flex-end", paddingTop: 4 }}>
        <Btn variant="secondary" onClick={onCancel} data-testid="shipment-containers-form-cancel-btn">Cancel</Btn>
        <Btn
          disabled={!valid || isSaving}
          data-testid="shipment-containers-form-save-btn"
          onClick={() => {
            setTouched({ weight: true, volume: true, hsCode: true, desc: true });
            if (!valid) return;
            withSaving(() => onSave(buildPayload()));
          }}>
          <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
            {isSaving && <Spinner size="sm" color="currentColor" />}
            {isSaving ? "Saving…" : (init.id ? "Update Container" : "Add Container")}
          </span>
        </Btn>
      </div>
    </div>
  );
});

// ─── Page: Shipment Detail ────────────────────────────────────────────────────

// ─── Inline commodity display ─────────────────────────────────────────────────
export const CommodityDisplay = ({ code }) => {
  const [comm, setComm] = React.useState(null);
  React.useEffect(() => {
    if (!code) return;
    import("../../api").then(m => m.api.commodities.get(code).then(setComm).catch(() => setComm({ code, description: code })));
  }, [code]);
  if (!comm) return <span data-testid="shipment-conditions-commodity-value" style={{ fontFamily: HZ_MONO, fontSize: 12, color: HZ.textMuted }}>{code}</span>;
  return (
    <div data-testid="shipment-conditions-commodity-value" style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span style={{ fontFamily: HZ_MONO, fontSize: 12, color: HZ.cyan, fontWeight: 700 }}>{comm.code}</span>
      <span style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text }}>{comm.description}</span>
      {comm.gradeCode && <GradePill code={comm.gradeCode} name={comm.gradeName} />}
    </div>
  );
};


// ─── Status Timeline ──────────────────────────────────────────────────────────

const STATUS_ICON = {
  Active: "🟢", Pending: "🟡", Sailed: IconShip,
  Arrived: IconAnchor, Completed: IconCheck, Cancelled: IconClose,
};

export const relTime = iso => {
  const d = Math.floor((Date.now() - new Date(iso)) / 1000);
  if (d < 60)    return "just now";
  if (d < 3600)  return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  return `${Math.floor(d / 86400)}d ago`;
};

export const fmtDateTime = iso => new Date(iso).toLocaleString("en-GB", {
  day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});

const StatusTimeline = ({ log, currentStatus, open, onToggle }) => (
  <div style={{ background: T.surface, borderRadius: 12,
    border: `1px solid ${T.border}`, overflow: "hidden" }}>
    <button type="button" onClick={onToggle}
      style={{ display: "flex", alignItems: "center", gap: 10, width: "100%",
        padding: "14px 20px", background: "none", border: "none",
        cursor: "pointer", textAlign: "left" }}>
      <span style={{ fontFamily: T.head, fontSize: 15, fontWeight: 700, color: T.text }}>
        {open ? "▾" : "▸"} Status History
      </span>
      <span style={{ fontFamily: T.mono, fontSize: 11, color: T.textMuted,
        background: T.bg, border: `1px solid ${T.border}`, borderRadius: 8, padding: "1px 8px" }}>
        {log.length} transition{log.length !== 1 ? "s" : ""}
      </span>
    </button>

    {open && (
      <div style={{ padding: "0 20px 20px" }}>
        {log.length === 0 ? (
          <p style={{ fontFamily: T.body, fontSize: 13, color: T.textMuted,
            fontStyle: "italic", margin: 0 }}>
            No status changes recorded yet. Transitions are logged automatically on update.
          </p>
        ) : (
          <div style={{ position: "relative" }}>
            <div style={{ position: "absolute", left: 15, top: 0, bottom: 0,
              width: 1, background: T.border }} />
            <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
              {log.map((entry, i) => (
                <div key={entry.id} style={{ display: "flex", gap: 14,
                  alignItems: "flex-start", paddingBottom: 16 }}>
                  <div style={{ width: 30, flexShrink: 0, display: "flex",
                    justifyContent: "center", paddingTop: 2, zIndex: 1 }}>
                    <div style={{ width: 10, height: 10, borderRadius: "50%",
                      background: T.accent, border: `2px solid ${T.surface}`,
                      boxShadow: `0 0 0 1px ${T.accent}` }} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center",
                      gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontFamily: T.mono, fontSize: 12, color: T.textMuted,
                        display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <AnyIcon icon={STATUS_ICON[entry.fromStatus] || "○"} size={11} /> {entry.fromStatus}
                      </span>
                      <span style={{ fontFamily: T.mono, fontSize: 12, color: T.border }}>→</span>
                      <span style={{ fontFamily: T.mono, fontSize: 12,
                        color: T.accent, fontWeight: 700,
                        display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <AnyIcon icon={STATUS_ICON[entry.toStatus] || "○"} size={11} /> {entry.toStatus}
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: 10, marginTop: 3, flexWrap: "wrap" }}>
                      <span style={{ fontFamily: T.mono, fontSize: 11, color: T.textMuted }}>
                        {fmtDateTime(entry.changedAt)}
                      </span>
                      <span style={{ fontFamily: T.body, fontSize: 11, color: T.border }}>
                        · {relTime(entry.changedAt)}
                      </span>
                      {entry.changedBy && entry.changedBy !== "system" && (
                        <span style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted }}>
                          · by {entry.changedBy}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {/* Current status cap */}
              <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
                <div style={{ width: 30, flexShrink: 0, display: "flex",
                  justifyContent: "center", paddingTop: 2, zIndex: 1 }}>
                  <div style={{ width: 12, height: 12, borderRadius: "50%",
                    background: T.success, border: `2px solid ${T.surface}`,
                    boxShadow: `0 0 0 1px ${T.success}` }} />
                </div>
                <div>
                  <div style={{ fontFamily: T.mono, fontSize: 12,
                    color: T.success, fontWeight: 700,
                    display: "flex", alignItems: "center", gap: 4 }}>
                    <AnyIcon icon={STATUS_ICON[currentStatus] || "○"} size={12} /> {currentStatus}
                  </div>
                  <div style={{ fontFamily: T.body, fontSize: 11,
                    color: T.textMuted, marginTop: 2 }}>Current status</div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    )}
  </div>
);


// ─── Shipment History Timeline ────────────────────────────────────────────────

// Colors are HZ (Trade Horizon) — the only real consumer is ShipmentHistoryPage.jsx (Accounting
// Tabs Restyle sibling pass, approved mockup https://claude.ai/artifact/25ygL745mmMfvYWBXZWoAE
// established the pattern, now extended app-wide across the shipment detail experience).
// EntityHistoryModal.jsx has its own, separate, same-named EVENT_CONFIG — not this one.
export const EVENT_CONFIG = {
  SHIPMENT_CREATED:  { icon: IconShip,    label: "Shipment created",       color: () => HZ.good  },
  // A split (C1, lib/shipment-split.js): on the original, which containers left for which part.
  SHIPMENT_SPLIT:    { icon: IconLink,    label: "Shipment split",         color: () => HZ.cyan  },
  STATUS_CHANGED:    { icon: IconRefresh, label: "Status changed",          color: () => HZ.cyan   },
  FIELD_UPDATED:     { icon: IconPencil,  label: "Field updated",           color: () => HZ.info     },
  CONTAINER_ADDED:   { icon: "➕",  label: "Container added",         color: () => HZ.good  },
  CONTAINER_REMOVED: { icon: "➖",  label: "Container removed",       color: () => HZ.crit   },
  CONTAINER_UPDATED: { icon: IconPackage, label: "Container updated",       color: () => HZ.warn  },
  COMPLIANCE_HIT:    { icon: IconWarning, label: "Compliance hit detected", color: () => HZ.crit   },
  COST_LINE_ADDED:   { icon: "＋",  label: "Cost line added",          color: () => HZ.good  },
  COST_LINE_UPDATED: { icon: IconPencil,  label: "Cost line updated",        color: () => HZ.info     },
  COST_LINE_REMOVED: { icon: IconClose,   label: "Cost line removed",        color: () => HZ.crit   },
  PARTY_ASSIGNED:      { icon: "＋",  label: "Party assigned",       color: () => HZ.good  },
  PARTY_REASSIGNED:    { icon: IconPencil, label: "Party reassigned",     color: () => HZ.info     },
  PARTY_REMOVED:       { icon: IconClose,  label: "Party removed",        color: () => HZ.crit   },
  SIDE_OFFICE_ADDED:   { icon: "＋",  label: "Office added",         color: () => HZ.good  },
  SIDE_OFFICE_REMOVED: { icon: IconClose,  label: "Office removed",       color: () => HZ.crit   },
  OFFICE_REASSIGNED:   { icon: IconPencil, label: "Office reassigned",    color: () => HZ.info     },
  // The office split (§8.52).
  PAYMENT_TERMS_SET:       { icon: IconPencil, label: "Payment terms set",     color: () => HZ.amber },
  PAYMENT_TERMS_CHANGED:   { icon: IconPencil, label: "Payment terms changed", color: () => HZ.amber },
  COST_LINE_OFFICE_CHANGED: { icon: IconPencil, label: "Line office changed",  color: () => HZ.amber },
  LINE_AGENT_AUTO_ASSIGNED: { icon: "＋", label: "Line Agent auto-assigned", color: () => HZ.good },
  // Carrier offices (§8.53): picked from the carrier's coverage, changed by hand, or emptied by a new carrier or port.
  CARRIER_OFFICE_ASSIGNED: { icon: "＋", label: "Carrier office picked", color: () => HZ.good },
  CARRIER_OFFICE_CHANGED:  { icon: IconPencil, label: "Carrier office changed", color: () => HZ.info },
  CARRIER_OFFICE_CLEARED:  { icon: IconClose, label: "Carrier office cleared", color: () => HZ.warn },
  CONTRACT_DROPPED:    { icon: IconWarning, label: "Contract dropped",    color: () => HZ.crit   },
  SPACE_SKIPPED:       { icon: IconWarning, label: "Space match skipped", color: () => HZ.warn  },
  SPACE_OVERAGE:       { icon: IconWarning, label: "Space overage",       color: () => HZ.warn  },
  SPOT_OFFER_ATTACHED: { icon: "＋",  label: "Spot offer attached", color: () => HZ.good  },
  SPOT_OFFER_DETACHED: { icon: IconClose,   label: "Spot offer removed",  color: () => HZ.crit  },
  SPOT_PENALTY_ACCRUED: { icon: IconWarning, label: "Spot offer fee accrued", color: () => HZ.warn },
  BOOKED_OUT_OF_ORDER: { icon: IconWarning, label: "Booked out of order", color: () => HZ.warn },
  BOOKED_OFF_STEERING: { icon: IconWarning, label: "Booked off the steering", color: () => HZ.warn },
  // Phase 2 of the space configuration rework (§8.72): from the contract search after "Don't use the steering" (S8, the user's
  // words), and a booking that went into a configuration's overbooking (no warning, S4).
  BOOKED_WITHOUT_STEERING: { icon: IconWarning, label: "Booked without steering", color: () => HZ.warn },
  BOOKED_INTO_OVERBOOKING: { icon: IconWarning, label: "Booked into the overbooking", color: () => HZ.warn },
  // Space holds (TKT-K1RODK): the space taken, the hold ending unsent, and the booking request taking it again.
  SPACE_HOLD_SET:      { icon: IconTime,    label: "Space held",            color: () => HZ.info },
  SPACE_HOLD_ENDED:    { icon: IconWarning, label: "Space hold ended",      color: () => HZ.warn },
  SPACE_HOLD_RETAKEN:  { icon: "＋",        label: "Space taken again",     color: () => HZ.good },
  SCHEDULE_ASSIGNED:   { icon: IconAnchor,  label: "Schedule assigned",   color: () => HZ.good  },
  SCHEDULE_UPDATED:    { icon: IconAnchor,  label: "Schedule updated",    color: () => HZ.info     },
  SCHEDULE_REMOVED:    { icon: IconAnchor,  label: "Schedule removed",    color: () => HZ.crit   },
  SERVICE_ORDERED:     { icon: "＋",  label: "Service ordered",      color: () => HZ.good  },
  SERVICE_UPDATED:     { icon: IconPencil,  label: "Service updated",      color: () => HZ.info     },
  SERVICE_REMOVED:     { icon: IconClose,   label: "Service removed",      color: () => HZ.crit   },
  HAULAGE_PLAN_UPDATED: { icon: IconPencil, label: "Haulage stops updated", color: () => HZ.info     },
  DOCUMENT_GENERATED:            { icon: IconFile, label: "Document generated",          color: () => HZ.good },
  DOCUMENT_GENERATION_ATTEMPTED: { icon: IconFile, label: "Document generation attempted", color: () => HZ.info },
  DOCUMENT_GENERATION_FAILED:    { icon: IconFile, label: "Document generation failed",   color: () => HZ.crit },
};

export const FIELD_LABELS = {
  pol: "Port of Loading", pod: "Port of Discharge", status: "Status",
  steering_verdict: "Steering", steering_reason: "Steering reason",
  etd: "Estimated Departure", eta: "Estimated Arrival", carrier_code: "Carrier",
  vessel: "Vessel", vessel_imo: "Vessel IMO", voyage: "Voyage/Loop", incoterm: "Incoterm",
  commodity_code: "Commodity", booking_ref: "Booking Reference", bl_number: "B/L Number",
  contract_type: "Contract Type", contract_id: "Contract ID", contract_ref: "Contract Reference",
  container_number: "Container Number", size: "Size", type: "Equipment Type",
  hs_code: "HS Code", cargo_description: "Cargo Description",
  gross_weight_kg: "Gross Weight (kg)", volume_cbm: "Volume (CBM)",
  is_dg: "Dangerous Goods", dg_class: "DG Class",
  shipper_name: "Shipper", consignee_name: "Consignee", notify_name: "Notify Party", principal_name: "Principal",
  // The office split (§8.52): the payment terms per category, Freight Terms following the freight's, the billing office.
  payment_terms: "Payment terms", freight_terms: "Freight Terms", billingOfficeId: "Billing Office", responsible_office: "Office",
  originHaulage: "Origin haulage", originPort: "Origin port charges", originOther: "Other origin charges", freight: "Ocean freight",
  destinationPort: "Destination port charges", destinationHaulage: "Destination haulage", destinationOther: "Other destination charges",
};

// A cost line moved to another office or side (the office split, §8.52).
const lineOfficeSummary = ev => {
  const m = ev.meta || {};
  return `${[m.type, m.chargeCode].filter(Boolean).join(" ")}: ${ev.oldValue || "—"} → ${ev.newValue || "—"}`;
};

// Why a field changed, when the server recorded it (a principal moved by the incoterm rule, 2026-11-13).
const withReason = (s, ev) => ev.meta?.reason ? `${s}  ·  ${ev.meta.reason}` : s;

// Booked against the Lane Steering (Epic TKT-KFGL81, Story 3): what it was, what it would have been, why.
const steeringSummary = (m, type = "") => {
  const b = !m.better ? "" : type === "BOOKED_WITHOUT_STEERING" ? `the steering's pick was #${m.better.rank} ${m.better.carrierCode} ${m.better.contractNumber}`
    : `would have been #${m.better.rank} ${m.better.carrierCode} ${m.better.contractNumber}`;
  return [m.contract, m.bookedRank ? `option #${m.bookedRank}` : "", b, m.reason ? `reason: ${m.reason}` : "no reason given"].filter(Boolean).join("  ·  ");
};

const STEERING_EVENTS = ["BOOKED_OUT_OF_ORDER", "BOOKED_OFF_STEERING", "BOOKED_WITHOUT_STEERING"];
const spaceFactsSummary = m => [m.text, m.allocationId, m.shipmentTEU != null ? `${m.shipmentTEU} TEU, ${m.freeTEU ?? 0} free${m.overbookTEU ? `, +${m.overbookTEU} overbooking` : ", overbooking off"}` : "",
  m.weekNumber ? `week ${m.weekNumber}` : ""].filter(Boolean).join("  ·  ");

const EventRow = ({ ev }) => {
  const cfg   = EVENT_CONFIG[ev.eventType] ?? { icon: "·", label: ev.eventType, color: () => T.textMuted };
  const color = cfg.color();
  const field = ev.field ? (FIELD_LABELS[ev.field] || ev.field) : null;

  let summary = "";
  if (ev.eventType === "SHIPMENT_CREATED" && ev.meta?.source === "split") {
    summary = splitCreatedSummary(ev.meta);
  } else if (ev.eventType === "SHIPMENT_SPLIT") {
    summary = splitSummary(ev.meta || {}, ev.newValue);
  } else if (ev.eventType === "SHIPMENT_CREATED") {
    const m = ev.meta || {};
    summary = [m.pol, m.pod].filter(Boolean).join(" → ");
    if (m.carrier) summary += `  ·  ${m.carrier}`;
    if (m.etd)     summary += `  ·  ETD ${m.etd}`;
  } else if (ev.eventType === "CONTAINER_ADDED") {
    const m = ev.meta || {};
    summary = `${ev.newValue}  ${m.size ? `${m.size}ft` : ""}  ${m.type || ""}`.trim();
  } else if (ev.eventType === "CONTAINER_REMOVED") {
    const m = ev.meta || {};
    summary = `${ev.oldValue}  ${m.size ? `${m.size}ft` : ""}  ${m.type || ""}`.trim();
  } else if (ev.eventType === "CONTAINER_UPDATED") {
    const m = ev.meta || {};
    summary = m.containerNumber ? `${m.containerNumber} — ` : "";
    summary += `${field}: `;
    summary += ev.oldValue ? `${ev.oldValue} → ` : "";
    summary += ev.newValue || "—";
  } else if (ev.eventType === "COST_LINE_ADDED" || ev.eventType === "COST_LINE_REMOVED") {
    const m = ev.meta || {};
    summary = [m.type, m.chargeCode].filter(Boolean).join("  ·  ");
    if (m.amountUsd != null) summary += `  ·  USD ${Number(m.amountUsd).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  } else if (ev.eventType === "COST_LINE_UPDATED") {
    const m = ev.meta || {};
    summary = [m.type, m.chargeCode].filter(Boolean).join("  ·  ");
    if (field) summary += `  —  ${field}: ${ev.oldValue} → ${ev.newValue}`;
  } else if (ev.eventType === "SCHEDULE_ASSIGNED" || ev.eventType === "SCHEDULE_REMOVED") {
    const m = ev.meta || {};
    summary = [m.carrier, m.vesselName, m.voyageNumber].filter(Boolean).join("  ·  ");
    if (m.pol || m.pod) summary += `  ·  ${[m.pol, m.pod].filter(Boolean).join(" → ")}`;
  } else if (ev.eventType === "SERVICE_ORDERED" || ev.eventType === "SERVICE_REMOVED") {
    const m = ev.meta || {};
    summary = [m.side, m.serviceType, m.vendorName].filter(Boolean).join("  ·  ");
  } else if (STEERING_EVENTS.includes(ev.eventType)) {
    summary = steeringSummary(ev.meta || {}, ev.eventType);
  } else if ((ev.eventType === "BOOKED_INTO_OVERBOOKING" || ev.eventType === "SPACE_OVERAGE") && ev.meta?.text) {
    summary = spaceFactsSummary(ev.meta);
  } else if (ev.eventType.startsWith("SPACE_HOLD_")) {
    summary = ev.meta?.note || "";
  } else if (ev.eventType === "COST_LINE_OFFICE_CHANGED") {
    summary = lineOfficeSummary(ev);
  } else {
    summary = field ? `${field}: ` : "";
    summary += ev.oldValue ? `${ev.oldValue} → ` : "";
    summary += ev.newValue || "—";
    summary = withReason(summary, ev);
  }

  return (
    <div style={{ display: "flex", gap: 14, alignItems: "flex-start", paddingBottom: 14 }}>
      {/* Dot */}
      <div style={{ width: 30, flexShrink: 0, display: "flex", justifyContent: "center",
        paddingTop: 2, zIndex: 1 }}>
        <div style={{ width: 10, height: 10, borderRadius: "50%",
          background: color, border: `2px solid ${T.surface}`,
          boxShadow: `0 0 0 1px ${color}` }} />
      </div>
      {/* Content */}
      <div style={{ flex: 1 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: 13, display: "inline-flex", alignItems: "center" }}><AnyIcon icon={cfg.icon} size={13} /></span>
          <span style={{ fontFamily: T.body, fontSize: 12, fontWeight: 700, color }}>
            {cfg.label}
          </span>
        </div>
        {ev.eventType === "COMPLIANCE_HIT" ? (() => {
          const hits = Array.isArray(ev.meta?.hits) ? ev.meta.hits : [];
          return (
            <div style={{ marginTop: 4, display: "flex", flexDirection: "column", gap: 3 }}>
              {hits.length === 0
                ? <span style={{ fontFamily: T.mono, fontSize: 11, color: T.danger }}>Sanctioned party or embargoed route detected</span>
                : hits.map((h, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                    <span style={{ fontFamily: T.body, fontSize: 11, fontWeight: 600, color: T.danger, minWidth: 80 }}>
                      {h.field}
                    </span>
                    <span style={{ fontFamily: T.mono, fontSize: 11, color: T.text }}>{h.value}</span>
                    {h.program && (
                      <span style={{ fontFamily: T.mono, fontSize: 10, color: T.textMuted }}>· {h.program}</span>
                    )}
                  </div>
                ))}
            </div>
          );
        })() : summary && (
          <div style={{ fontFamily: T.mono, fontSize: 11, color: T.textMuted,
            marginTop: 3, lineHeight: 1.5 }}>
            {summary}
          </div>
        )}
        <div style={{ display: "flex", gap: 10, marginTop: 3, flexWrap: "wrap" }}>
          <span style={{ fontFamily: T.mono, fontSize: 10, color: T.textMuted }}>
            {fmtDateTime(ev.occurredAt)}
          </span>
          <span style={{ fontFamily: T.body, fontSize: 10, color: T.border }}>
            · {relTime(ev.occurredAt)}
          </span>
          {ev.actor && ev.actor !== "system" && (
            <span style={{ fontFamily: T.body, fontSize: 10, color: T.textMuted }}>
              · by {ev.actor}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

// A split (C1): the part says where it came from and what it took; the original, what left and where to.
const splitCreatedSummary = m => `Split from ${m.splitFrom}, part ${m.part}: ${(m.containers || []).join(", ")}${m.vessel ? `  ·  ${m.vessel}` : m.sailing === "later" ? "  ·  sailing to pick" : ""}`;
const splitSummary = (m, partId) => `${(m.containers || []).length} container${(m.containers || []).length === 1 ? "" : "s"} moved to ${m.partId || partId} (part ${m.part}): ${(m.containers || []).join(", ")}`;
export const getEventSummary = ev => {
  const field = ev.field ? (FIELD_LABELS[ev.field] || ev.field) : null;
  if (ev.eventType === "SHIPMENT_CREATED" && ev.meta?.source === "split") return splitCreatedSummary(ev.meta);
  if (ev.eventType === "SHIPMENT_SPLIT") return splitSummary(ev.meta || {}, ev.newValue);
  if (ev.eventType === "SHIPMENT_CREATED") {
    const m = ev.meta || {};
    let s = [m.pol, m.pod].filter(Boolean).join(" → ");
    if (m.carrier) s += `  ·  ${m.carrier}`;
    if (m.etd) s += `  ·  ETD ${m.etd}`;
    return s;
  }
  if (ev.eventType === "CONTAINER_ADDED") {
    const m = ev.meta || {};
    return `${ev.newValue}  ${m.size ? `${m.size}ft` : ""}  ${m.type || ""}`.trim();
  }
  if (ev.eventType === "CONTAINER_REMOVED") {
    const m = ev.meta || {};
    return `${ev.oldValue}  ${m.size ? `${m.size}ft` : ""}  ${m.type || ""}`.trim();
  }
  if (ev.eventType === "CONTAINER_UPDATED") {
    const m = ev.meta || {};
    let s = m.containerNumber ? `${m.containerNumber} — ` : "";
    s += `${field}: ${ev.oldValue ? `${ev.oldValue} → ` : ""}${ev.newValue || "—"}`;
    return s;
  }
  if (ev.eventType === "COST_LINE_ADDED" || ev.eventType === "COST_LINE_REMOVED") {
    const m = ev.meta || {};
    let s = [m.type, m.chargeCode].filter(Boolean).join("  ·  ");
    if (m.amountUsd != null) s += `  ·  USD ${Number(m.amountUsd).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    return s;
  }
  if (ev.eventType === "COST_LINE_UPDATED") {
    const m = ev.meta || {};
    let s = [m.type, m.chargeCode].filter(Boolean).join("  ·  ");
    if (field) s += `  —  ${field}: ${ev.oldValue} → ${ev.newValue}`;
    return s;
  }
  if (ev.eventType === "SCHEDULE_ASSIGNED" || ev.eventType === "SCHEDULE_REMOVED") {
    const m = ev.meta || {};
    let s = [m.carrier, m.vesselName, m.voyageNumber].filter(Boolean).join("  ·  ");
    if (m.pol || m.pod) s += `  ·  ${[m.pol, m.pod].filter(Boolean).join(" → ")}`;
    return s;
  }
  if (STEERING_EVENTS.includes(ev.eventType)) return steeringSummary(ev.meta || {}, ev.eventType);
  if ((ev.eventType === "BOOKED_INTO_OVERBOOKING" || ev.eventType === "SPACE_OVERAGE") && ev.meta?.text) return spaceFactsSummary(ev.meta);
  if (ev.eventType.startsWith("SPACE_HOLD_")) return ev.meta?.note || "";
  if (ev.eventType === "COST_LINE_OFFICE_CHANGED") return lineOfficeSummary(ev);
  if (ev.eventType === "SERVICE_ORDERED" || ev.eventType === "SERVICE_REMOVED") {
    const m = ev.meta || {};
    return [m.side, m.serviceType, m.vendorName].filter(Boolean).join("  ·  ");
  }
  if (ev.eventType === "COMPLIANCE_HIT") {
    const hits = Array.isArray(ev.meta?.hits) ? ev.meta.hits : [];
    return hits.map(h => `${h.field}: ${h.value}`).join(", ") || "Sanctioned party or embargoed route detected";
  }
  return field ? withReason(`${field}: ${ev.oldValue ? `${ev.oldValue} → ` : ""}${ev.newValue || "—"}`, ev) : "";
};

// ─── Messages drawer ─────────────────────────────────────────────────────────

export const MessagesDrawer = ({ shipment, messages, onPost, onClose }) => {
  const [body,    setBody]    = useState("");
  const [posting, setPosting] = useState(false);
  const [sortAsc, setSortAsc] = useState(true);
  const listRef = useRef(null);
  const shipmentId = shipment.id;

  const sorted = sortAsc ? [...messages] : [...messages].reverse();

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (sortAsc) {
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      if (nearBottom) el.scrollTop = el.scrollHeight;
    } else {
      const nearTop = el.scrollTop < 80;
      if (nearTop) el.scrollTop = 0;
    }
  }, [messages, sortAsc]);

  const charCount = body.length;
  const valid = charCount >= 15 && charCount <= 500;

  useHorizonFonts();

  const handlePost = async () => {
    if (!valid || posting) return;
    setPosting(true);
    try {
      // The server signs it with the signed-in user's name and role.
      await api.shipmentMessages.post(shipmentId, { body });
      await onPost();
      setBody("");
    } finally { setPosting(false); }
  };

  const fmtTs = iso => {
    const d = new Date(iso);
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) +
      " · " + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  };

  return (
    <>
      {/* Backdrop — semi-transparent, click to close */}
      <div onClick={onClose}
        style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.25)", zIndex: 1100 }} />

      {/* Drawer panel */}
      <div style={{
        position: "fixed", top: 0, right: 0, bottom: 0, width: 420,
        background: HZ.surfaceSolid, backdropFilter: "blur(22px)", borderLeft: `1px solid ${HZ.border}`,
        boxShadow: "-8px 0 32px rgba(0,0,0,.5)",
        zIndex: 1101, display: "flex", flexDirection: "column",
      }}>
        {/* Header */}
        <div style={{ borderBottom: `1px solid ${HZ.border}`, flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between",
            padding: "16px 20px 12px" }}>
            <div>
              <div style={{ fontFamily: HZ_DISPLAY, fontSize: 15, fontWeight: 700, color: HZ.text }}>
                💬 Messages
              </div>
              <div style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.textMuted, marginTop: 2 }}>
                {sorted.length} message{sorted.length !== 1 ? "s" : ""}
              </div>
            </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              onClick={() => setSortAsc(a => !a)}
              title={sortAsc ? "Showing oldest first — click for newest first" : "Showing newest first — click for oldest first"}
              style={{ background: "none", border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 6,
                cursor: "pointer", color: HZ.textMuted, fontSize: 12, padding: "4px 10px",
                fontFamily: HZ_MONO, lineHeight: 1, whiteSpace: "nowrap",
                transition: "border-color .15s, color .15s" }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = HZ.cyan; e.currentTarget.style.color = HZ.cyan; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = HZ.border; e.currentTarget.style.color = HZ.textMuted; }}>
              {sortAsc
                ? <><IconArrowUp size={11} style={{ marginRight: 4 }} />Oldest first</>
                : <><IconArrowDown size={11} style={{ marginRight: 4 }} />Newest first</>}
            </button>
            <button onClick={onClose}
            style={{ background: "none", border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 6,
              cursor: "pointer", color: HZ.textMuted, fontSize: 15, padding: "4px 10px",
              lineHeight: 1, display: "inline-flex", alignItems: "center" }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = HZ.crit; e.currentTarget.style.color = HZ.crit; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = HZ.border; e.currentTarget.style.color = HZ.textMuted; }}>
            <IconClose size={13} />
          </button>
          </div>
          </div>
          {/* Context strip */}
          <div style={{ display: "flex", alignItems: "center", gap: 10,
            padding: "8px 20px 12px", flexWrap: "wrap" }}>
            <span style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.textMuted, fontWeight: 600 }}>
              {shipmentId}
            </span>
            <span style={{ color: HZ.textFaint }}>·</span>
            <span style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.text }}>
              {shipment.pol} → {shipment.pod}
            </span>
            {(shipment.polName || shipment.podName) && (
              <span style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted }}>
                ({shipment.polName || shipment.pol} → {shipment.podName || shipment.pod})
              </span>
            )}
            <span style={{ color: HZ.textFaint }}>·</span>
            <span style={{
              fontFamily: HZ_BODY, fontSize: 10.5, fontWeight: 700,
              color: statusVariant(shipment.status).color,
              background: statusVariant(shipment.status).bg,
              border: `1px solid ${statusVariant(shipment.status).color}44`,
              borderRadius: 4, padding: "1px 7px",
            }}>
              {shipment.status}
            </span>
          </div>
        </div>

        {/* Message list */}
        <div ref={listRef} style={{ flex: 1, overflowY: "auto", padding: "16px 20px",
          display: "flex", flexDirection: "column", gap: 14 }}>
          {sorted.length === 0 ? (
            <div style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted,
              fontStyle: "italic", textAlign: "center", marginTop: 40 }}>
              No messages yet. Be the first to post one.
            </div>
          ) : sorted.map(m => (
            <div key={m.id} style={{ background: HZ.surface, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow,
              borderRadius: 10, padding: "12px 14px" }}>
              {/* Author row */}
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <div style={{ width: 28, height: 28, borderRadius: "50%",
                  background: HZ.gradCyan, display: "flex", alignItems: "center", justifyContent: "center",
                  fontFamily: HZ_DISPLAY, fontSize: 12, fontWeight: 800, color: HZ.chipText, flexShrink: 0 }}>
                  {m.author.charAt(0).toUpperCase()}
                </div>
                <div>
                  <div style={{ fontFamily: HZ_BODY, fontSize: 13, fontWeight: 700, color: HZ.text }}>
                    {m.author}
                  </div>
                  {m.role && (
                    <div style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted }}>
                      {m.role}
                    </div>
                  )}
                </div>
              </div>
              {/* Timestamp */}
              <div style={{ fontFamily: HZ_MONO, fontSize: 10.5, color: HZ.textMuted, marginBottom: 8 }}>
                {fmtTs(m.createdAt)}
              </div>
              {/* Body */}
              <div style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text, lineHeight: 1.6,
                whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                {m.body}
              </div>
            </div>
          ))}
        </div>

        {/* Compose area */}
        <div style={{ borderTop: `1px solid ${HZ.border}`, padding: "14px 20px",
          display: "flex", flexDirection: "column", gap: 10, flexShrink: 0 }}>
          <textarea
            value={body}
            onChange={e => setBody(e.target.value)}
            placeholder="Type a message… (min 15, max 500 characters)"
            rows={4}
            maxLength={500}
            style={{ background: HZ.bg, border: `1px solid ${body.length > 0 && !valid ? HZ.crit : HZ.border}`,
              borderRadius: 8, color: HZ.text, fontFamily: HZ_BODY, fontSize: 13,
              padding: "10px 12px", outline: "none", resize: "none",
              lineHeight: 1.5, transition: "border-color .15s" }}
            onFocus={e => e.currentTarget.style.borderColor = HZ.cyan}
            onBlur={e => e.currentTarget.style.borderColor = body.length > 0 && !valid ? HZ.crit : HZ.border}
            onKeyDown={e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) handlePost(); }}
          />
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontFamily: HZ_MONO, fontSize: 11,
              color: charCount > 500 ? HZ.crit : charCount >= 15 ? HZ.good : HZ.textMuted }}>
              {charCount} / 500{charCount < 15 && charCount > 0 ? ` (min ${15 - charCount} more)` : ""}
            </span>
            <button onClick={handlePost} disabled={!valid || posting}
              style={{ background: valid ? HZ.gradCyan : HZ.border, border: "none", borderRadius: 7,
                color: valid ? HZ.chipText : HZ.textMuted, cursor: valid ? "pointer" : "default",
                padding: "8px 20px", fontFamily: HZ_BODY, fontSize: 13, fontWeight: 700,
                transition: "background .15s" }}>
              {posting ? "Posting…" : "Post"}
            </button>
          </div>
          <div style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textFaint }}>
            Ctrl+Enter to post quickly
          </div>
        </div>
      </div>
    </>
  );
};

// ─── Compliance Modal ─────────────────────────────────────────────────────────

const RESULT_STYLE = () => ({
  HIT:    { color: HZ.crit, bg: HZ.critBg, border: `${HZ.crit}44` },
  CLEAR:  { color: HZ.good, bg: HZ.goodBg, border: `${HZ.good}44` },
  OVERRIDE: { color: HZ.warn, bg: HZ.warnBg, border: `${HZ.warn}44` },
});

export const ComplianceModal = ({ shipment, screening, onChange, onClose }) => {
  const [busy,           setBusy]           = useState(false);
  const [syncing,        setSyncing]        = useState(false);
  const [overrideOpen,   setOverrideOpen]   = useState(false);
  const [overrideReason, setOverrideReason] = useState("");

  const effectiveResult = screening?.result === "CLEAR" && screening?.overriddenAt ? "OVERRIDE" : screening?.result;
  const rs = RESULT_STYLE()[effectiveResult] || RESULT_STYLE().CLEAR;

  // Organization Model Enhancement Epic 3 — this was already the app's one unified compliance
  // view (reachable from every shipment sub-page via the persistent ShipmentHeaderBar), just
  // scoped to 3 of the 13 possible party-role slots. Notify Party joins the 4 fixed roles here;
  // the 9 shipment_parties roles (Forwarder, Customs Broker Export/Import, Trucker Pre/On-
  // carriage, Also Notify Party, Bank, Insurance Provider, Agent) are fetched and shown as their
  // own phase — screenShipmentById (server.js) now screens all 13, this just surfaces them.
  const [additionalParties, setAdditionalParties] = useState(null);
  useEffect(() => {
    api.shipmentParties.list(shipment.id).then(setAdditionalParties).catch(() => setAdditionalParties([]));
  }, [shipment.id]);

  // Service vendors (truckers, CFS/warehousing operators, ... ordered via "Request Service" on
  // Export/Import Services) are now screened server-side (screenShipmentById, server.js) same
  // as any other party — surfaced here so a HIT on a vendor is actually visible, not silently
  // computed and never shown. Cancelled services are excluded, matching the backend's own filter.
  const [serviceVendors, setServiceVendors] = useState(null);
  useEffect(() => {
    api.services.list(shipment.id)
      .then(rows => setServiceVendors(rows.filter(r => r.status !== 'Cancelled' && r.vendorName)))
      .catch(() => setServiceVendors([]));
  }, [shipment.id]);

  // The carrier's offices on the shipment (§8.53) are screened by name like the parties (they were the Line Agent
  // parties until 2026-11-16): shown as their own phase, so a hit on one says which (audit F7). Only the offices the
  // shipment holds are screened — a billing office worked out from the booking/import office is that office.
  const [carrierOfficeChecks, setCarrierOfficeChecks] = useState(null);
  useEffect(() => {
    api.shipments.carrierOffices.get(shipment.id)
      .then(v => setCarrierOfficeChecks(Object.values(v?.roles || {}).filter(r => r.office?.name && !r.fallback)
        .map(r => ({ field: r.label, label: r.label, value: r.office.name, desc: r.office.unlocode || null }))))
      .catch(() => setCarrierOfficeChecks([]));
  }, [shipment.id]);

  // Phase-based check definitions
  const PHASES = [
    {
      id: "parties", label: "Phase 1", title: "Parties",
      checks: [
        { field: "Shipper",      label: "Shipper",      value: shipment.shipperName,   desc: null },
        { field: "Consignee",    label: "Consignee",    value: shipment.consigneeName, desc: null },
        { field: "Principal",    label: "Principal",    value: shipment.principalName, desc: null },
        { field: "Notify Party", label: "Notify Party",  value: shipment.notifyName,    desc: null },
      ],
    },
    ...(additionalParties && additionalParties.length > 0 ? [{
      id: "additional-parties", label: "Phase 1b", title: "Additional Parties",
      checks: additionalParties.map(p => ({ field: p.role, label: p.role, value: p.customerName, desc: null })),
    }] : []),
    ...(serviceVendors && serviceVendors.length > 0 ? [{
      id: "service-vendors", label: "Phase 1c", title: "Service Vendors",
      checks: serviceVendors.map(sv => {
        const field = `${sv.side} ${sv.serviceType} Vendor`;
        return { field, label: `${sv.side} ${sv.serviceType}`, value: sv.vendorName, desc: null };
      }),
    }] : []),
    ...(carrierOfficeChecks && carrierOfficeChecks.length > 0 ? [{
      id: "carrier-offices", label: "Phase 1d", title: "Carrier Offices", checks: carrierOfficeChecks,
    }] : []),
    {
      id: "routing", label: "Phase 2", title: "Routing",
      checks: [
        { field: "POL", label: "Port of Loading",    value: shipment.pol, desc: shipment.polName },
        { field: "POD", label: "Port of Discharge",  value: shipment.pod, desc: shipment.podName },
      ],
    },
  ];

  const checkStatus = c => {
    if (!c.value || !c.value.trim()) return "no_data";
    if (!screening)                  return "pending";
    return screening.hits?.some(h => h.field === c.field) ? "hit" : "clear";
  };
  const checkHit = c => screening?.hits?.find(h => h.field === c.field) || null;
  const phaseRollup = phase => {
    const ss = phase.checks.map(c => checkStatus(c));
    if (ss.some(s => s === "hit"))    return "hit";
    if (ss.every(s => s === "clear")) return "clear";
    return "pending";
  };

  const CHECK_COLOR = { hit: HZ.crit, clear: HZ.good, pending: HZ.textMuted, no_data: HZ.textFaint };
  const CHECK_ICON  = { hit: "✗", clear: "✓", pending: "◎", no_data: "—" };
  const CHECK_LABEL = { hit: "HIT", clear: "Clear", pending: "Not Screened", no_data: "No Data" };

  useHorizonFonts();

  const runScreen = async () => {
    setBusy(true);
    try {
      const r = await api.screening.run(shipment.id);
      onChange(r);
      toast.success(`Screening complete — ${r.result}`);
    } catch (e) {
      toast.error(e.message || "Screening failed");
    } finally { setBusy(false); }
  };

  const csvInputRef = useRef(null);
  const importCsv = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setSyncing(true);
    try {
      const csv = await file.text();
      const r = await api.sanctions.importCsv(csv);
      toast.success(`OFAC SDN imported — ${r.entries.toLocaleString()} entries loaded`);
    } catch (err2) {
      toast.error(err2.message || "Import failed");
    } finally { setSyncing(false); }
  };
  const syncFromSource = async () => {
    setSyncing(true);
    try {
      const r = await api.sanctions.sync();
      toast.success(`OFAC SDN synced — ${r.entries.toLocaleString()} entries loaded`);
    } catch (err2) {
      toast.error(err2.message || "Sync failed");
    } finally { setSyncing(false); }
  };

  const submitOverride = async () => {
    if (!overrideReason.trim()) return;
    setBusy(true);
    try {
      const r = await api.screening.override(shipment.id, { reason: overrideReason });
      onChange({ ...screening, result: "CLEAR", overriddenAt: r.overriddenAt, overrideReason: r.overrideReason });
      toast.success("Override saved — status set to CLEAR");
      setOverrideOpen(false);
      setOverrideReason("");
    } catch (e) {
      toast.error(e.message || "Override failed");
    } finally { setBusy(false); }
  };

  return (
    <Modal title="Compliance Screening" onClose={onClose} width={560}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

        {/* Status banner */}
        {screening ? (
          <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 16px",
            background: rs.bg, border: `1px solid ${rs.border}`, borderRadius: 8 }}>
            <span style={{ fontSize: 24, lineHeight: 1 }}>
              {effectiveResult === "HIT" ? "🔴" : effectiveResult === "OVERRIDE" ? "🟡" : "🟢"}
            </span>
            <div>
              <div style={{ fontFamily: HZ_DISPLAY, fontSize: 15, fontWeight: 700, color: rs.color }}>
                {effectiveResult === "HIT" ? "Compliance review required"
                  : effectiveResult === "OVERRIDE" ? "CLEAR (manually overridden)"
                  : "CLEAR — No matches found"}
              </div>
              <div style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted, marginTop: 3 }}>
                Screened {new Date(screening.screenedAt).toLocaleString("en-GB")} · OFAC SDN
                {screening.overriddenAt && ` · Overridden ${new Date(screening.overriddenAt).toLocaleString("en-GB")}`}
              </div>
            </div>
          </div>
        ) : (
          <div style={{ padding: "14px 16px", background: HZ.surface, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow,
            borderRadius: 8, fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted }}>
            This shipment has not been screened yet. Run a screening to check all parties against the OFAC SDN list.
          </div>
        )}

        {/* Phase cards */}
        {PHASES.map(phase => {
          const rollup = phaseRollup(phase);
          const rollupColor = CHECK_COLOR[rollup] || CHECK_COLOR.pending;
          return (
            <div key={phase.id} style={{ background: HZ.bg, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow,
              borderRadius: 8, overflow: "hidden" }}>
              {/* Phase header */}
              <div style={{ display: "flex", alignItems: "center", gap: 10,
                padding: "10px 14px", borderBottom: `1px solid ${HZ.border}`,
                background: HZ.surface }}>
                <span style={{ fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700,
                  letterSpacing: ".1em", textTransform: "uppercase",
                  color: HZ.textMuted, flexShrink: 0 }}>
                  {phase.label}
                </span>
                <span style={{ fontFamily: HZ_BODY, fontSize: 13, fontWeight: 600,
                  color: HZ.text, flex: 1 }}>
                  {phase.title}
                </span>
                <span style={{ fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700,
                  letterSpacing: ".06em", textTransform: "uppercase",
                  color: rollupColor, background: rollupColor + "18",
                  border: `1px solid ${rollupColor}44`, borderRadius: 4, padding: "2px 8px" }}>
                  {rollup === "hit" ? "HIT" : rollup === "clear" ? "All Clear" : "Pending"}
                </span>
              </div>

              {/* Check rows */}
              {phase.checks.map((check, idx) => {
                const stat = checkStatus(check);
                const hit  = checkHit(check);
                const col  = CHECK_COLOR[stat];
                return (
                  <div key={check.field} style={{ padding: "10px 14px",
                    borderBottom: idx < phase.checks.length - 1 ? `1px solid ${HZ.border}` : "none" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "16px 88px 1fr auto",
                      alignItems: "center", gap: "0 10px" }}>
                      <span style={{ fontSize: 11, color: col, fontWeight: 700, textAlign: "center" }}>
                        {CHECK_ICON[stat]}
                      </span>
                      <span style={{ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600,
                        color: HZ.textMuted }}>
                        {check.label}
                      </span>
                      <span style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.text,
                        overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {check.value
                          ? <>{check.value}{check.desc && check.desc !== check.value &&
                              <span style={{ color: HZ.textMuted, fontSize: 11, marginLeft: 5 }}>
                                {check.desc}
                              </span>}
                            </>
                          : <span style={{ color: HZ.textFaint, fontStyle: "italic" }}>—</span>
                        }
                      </span>
                      <span style={{ fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700,
                        letterSpacing: ".06em", textTransform: "uppercase",
                        color: col, background: col + "15",
                        border: `1px solid ${col}44`, borderRadius: 4,
                        padding: "1px 6px", flexShrink: 0, minWidth: 72, textAlign: "center" }}>
                        {CHECK_LABEL[stat]}
                      </span>
                    </div>
                    {hit && (
                      <div style={{ marginTop: 6, marginLeft: 26, padding: "7px 10px",
                        background: HZ.critBg,
                        border: `1px solid ${HZ.crit}30`,
                        borderLeft: `3px solid ${HZ.crit}`,
                        borderRadius: 4, fontFamily: HZ_BODY, fontSize: 11, color: HZ.text }}>
                        Matched:{" "}
                        <span style={{ fontWeight: 600 }}>{hit.matchedEntry}</span>
                        {hit.program && <> · <span style={{ color: HZ.warn }}>{hit.program}</span></>}
                        {hit.source  && <> · <span style={{ color: HZ.textMuted }}>{hit.source}</span></>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}

        {/* Override reason display */}
        {screening?.overrideReason && (
          <div style={{ padding: "8px 12px", background: HZ.warnBg,
            border: `1px solid ${HZ.warn}44`, borderRadius: 6,
            fontFamily: HZ_BODY, fontSize: 12, color: HZ.text }}>
            <span style={{ fontWeight: 600 }}>Override reason: </span>{screening.overrideReason}
          </div>
        )}

        {/* Override form */}
        {screening?.result === "HIT" && !screening?.overriddenAt && (
          overrideOpen ? (
            <div style={{ padding: 14, background: HZ.surface, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow,
              borderRadius: 8, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600, color: HZ.text }}>
                Override reason <span style={{ color: HZ.crit }}>*</span>
              </div>
              <textarea
                value={overrideReason}
                onChange={e => setOverrideReason(e.target.value)}
                placeholder="Explain why this is a false positive or has been cleared by compliance…"
                rows={3}
                style={{ fontFamily: HZ_BODY, fontSize: 13, resize: "vertical",
                  background: HZ.bg, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 6,
                  padding: "8px 10px", color: HZ.text, outline: "none", width: "100%", boxSizing: "border-box" }}
              />
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <Btn variant="secondary" onClick={() => { setOverrideOpen(false); setOverrideReason(""); }}>Cancel</Btn>
                <Btn disabled={!overrideReason.trim() || busy} onClick={submitOverride}>
                  {busy ? "Saving…" : "Confirm Override"}
                </Btn>
              </div>
            </div>
          ) : (
            <Btn variant="secondary" onClick={() => setOverrideOpen(true)}>
              Clear as false positive (override)
            </Btn>
          )
        )}

        {/* Footer actions */}
        <div style={{ display: "flex", gap: 8, alignItems: "center",
          borderTop: `1px solid ${HZ.border}`, paddingTop: 14 }}>
          <input ref={csvInputRef} type="file" accept=".csv,text/csv"
            onChange={importCsv} style={{ display: "none" }} />
          <button onClick={() => csvInputRef.current?.click()} disabled={syncing}
            style={{ fontFamily: HZ_BODY, fontSize: 12, background: "none",
              border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 6, padding: "6px 12px",
              color: HZ.textMuted, cursor: syncing ? "default" : "pointer",
              display: "inline-flex", alignItems: "center", gap: 5 }}>
            {syncing ? "Working…" : <><IconArrowUp size={12} />Import sdn.csv</>}
          </button>
          <button onClick={syncFromSource} disabled={syncing}
            style={{ fontFamily: HZ_BODY, fontSize: 12, background: "none",
              border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 6, padding: "6px 12px",
              color: HZ.textMuted, cursor: syncing ? "default" : "pointer",
              display: "inline-flex", alignItems: "center", gap: 5 }}>
            {syncing ? "Working…" : <><IconRefresh size={12} />Sync from source</>}
          </button>
          <Btn onClick={runScreen} disabled={busy} style={{ marginLeft: "auto" }}>
            {busy ? "Screening…" : screening
              ? <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><IconRefresh size={12} />Re-screen</span>
              : "Run Screening"}
          </Btn>
        </div>
      </div>
    </Modal>
  );
};

// ─── Shipment Milestones ──────────────────────────────────────────────────────

const MILESTONE_ICONS = {
  booking_confirmed: IconClipboard,
  si_submitted:      IconFile,
  cargo_gated_in:    IconDoor,
  vessel_departed:   IconShip,
  bl_issued:         IconFileCertificate,
  vessel_arrived:    IconAnchor,
  customs_cleared:   IconCheck,
  cargo_released:    IconPackage,
  delivered:         IconFlag,
};

// ─── Parties & Offices Panel ───────────────────────────────────────────────────

// Trade Horizon Next (2026-12-04, mockup 2DgaCBJh "Parties and Conditions in Next", approved): one party, its name and where
// it is (the customer's city and country) or, for the notify party, that it is the consignee.
const PartyTile = ({ id, label, value, sub }) => (
  <div id={id} data-testid={id ? `shipment-parties-card-${id.replace(/^shpparties-/, "")}` : undefined}
    style={{ flex: 1, background: HZ.tint, border: `1px solid ${HZ.border}`, borderRadius: 12, padding: "12px 14px",
      display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
    <span style={factLabelStyle()}>{label}</span>
    <span style={{ fontFamily: HZ_DISPLAY, fontSize: 15, fontWeight: 700, lineHeight: 1.3, color: value ? HZ.text : HZ.textFaint, overflowWrap: "anywhere" }}>
      {value || "—"}
    </span>
    {sub && <span style={{ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textMuted }}>{sub}</span>}
  </div>
);

// Where each party is: the customer record's city and country, by customer id (one read per party; a party this user can't
// read shows no place).
const usePartyPlaces = shipment => {
  const key = [...new Set([shipment.shipperId, shipment.consigneeId, shipment.notifyId, shipment.principalId].filter(Boolean))].sort().join(",");
  const [places, setPlaces] = useState({});
  useEffect(() => {
    let live = true;
    const ids = key ? key.split(",") : [];
    Promise.all(ids.map(cid => api.customers.get(cid)
      .then(c => [cid, [c.city, c.countryIso2].filter(Boolean).join(", ")])
      .catch(() => [cid, ""])))
      .then(rows => { if (live) setPlaces(Object.fromEntries(rows)); });
    return () => { live = false; };
  }, [key]);
  return places;
};

// Edit form — PARTIES ONLY (Shipper/Consignee/Notify/Principal). Reuses the same
// CustomerCombobox pattern as ShipmentFormPage's Parties section. Offices moved out
// to inline-editable selects directly on PartiesOfficesPanel (TKT-PNFO5O) — the
// CustomerCombobox search+pick flow benefits from a focused modal, but a plain
// department-filtered <select> doesn't need one, so the modal stays for parties only
// per explicit direction, not dropped project-wide.
// check: the shipment's re-check (validation phase 4): a party it finds missing says so under its field until one is picked.
const PartiesEditForm = ({ shipment, onSave, onCancel, check = null }) => {
  const missing = (field, idKey, nameKey) => <FieldProblem problem={problemsFor(check, [field])[0]} show={!f[idKey] && !f[nameKey]} testId={`shipment-parties-form-${field}-problem`} />;
  const initialParties = useRef(null);
  const [f, setF] = useState(() => (initialParties.current = {
    shipperId:     shipment.shipperId     || "",
    shipperName:   shipment.shipperName   || "",
    consigneeId:   shipment.consigneeId   || "",
    consigneeName: shipment.consigneeName || "",
    notifyId:      shipment.notifyId      || "",
    notifyName:    shipment.notifyName    || "",
    principalId:   shipment.principalId   || "",
    principalName: shipment.principalName || "",
  }));
  const initialSameNotify = !shipment.notifyId || shipment.notifyId === shipment.consigneeId;
  const [sameNotify, setSameNotify] = useState(initialSameNotify);
  const [isSaving, withSaving] = useSaving();

  // The shipment PUT endpoint replaces the full record (not a PATCH), so every
  // other field must ride along unchanged — only the party keys differ.
  const payload = () => ({
    ...shipment,
    ...f,
    notifyId:   sameNotify ? f.consigneeId   : f.notifyId,
    notifyName: sameNotify ? f.consigneeName : f.notifyName,
  });
  const handleSave = () => withSaving(() => onSave(payload()));

  // Leaving the page with the form open (Back/Forward, signing out; validation phase 3): changed parties are saved as
  // Save saves them; the server's refusal (already shown by the save) keeps the page.
  useUnsavedChanges({
    id: "parties", label: "Parties",
    isDirty: () => JSON.stringify(f) !== JSON.stringify(initialParties.current) || sameNotify !== initialSameNotify,
    save: async () => {
      let saved = false;
      await withSaving(async () => { saved = await onSave(payload()); });
      return saved ? { ok: true } : { ok: false, shown: true, error: "the change wasn't saved" };
    },
    reveal: () => revealElement(document.querySelector('[data-testid="shipment-parties-edit-form"]')),
  });

  return (
    <div data-testid="shipment-parties-edit-form" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div data-testid="shipment-parties-form-shipper-field">
          <CustomerCombobox label="Shipper" required roleFilter="Shipper"
            value={{ id: f.shipperId, name: f.shipperName }}
            onChange={v => setF(p => withFollowedPrincipal({ ...p, incoterm: shipment.incoterm }, { ...p, incoterm: shipment.incoterm, shipperId: v.id, shipperName: v.name }))} />
          {missing("shipperId", "shipperId", "shipperName")}
        </div>
        <div data-testid="shipment-parties-form-consignee-field">
          <CustomerCombobox label="Consignee" required roleFilter="Consignee"
            value={{ id: f.consigneeId, name: f.consigneeName }}
            onChange={v => setF(p => withFollowedPrincipal({ ...p, incoterm: shipment.incoterm }, { ...p, incoterm: shipment.incoterm, consigneeId: v.id, consigneeName: v.name }))} />
          {missing("consigneeId", "consigneeId", "consigneeName")}
        </div>
        <div data-testid="shipment-parties-form-principal-field">
          <CustomerCombobox label="Principal" required roleFilter="Principal"
            value={{ id: f.principalId, name: f.principalName }}
            onChange={v => setF(p => ({ ...p, principalId: v.id, principalName: v.name }))} />
          {missing("principalId", "principalId", "principalName")}
          {/* The principal follows the incoterm while it is the party it implies (src/utils/incotermPrincipal.js). */}
          {principalHintText({ ...f, incoterm: shipment.incoterm }) && (
            <div data-testid="principal-from-incoterm" style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted, marginTop: 4 }}>
              {principalHintText({ ...f, incoterm: shipment.incoterm })}</div>
          )}
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 7, cursor: "pointer",
          fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted, userSelect: "none", width: "fit-content" }}>
          <input type="checkbox" checked={!sameNotify} data-testid="shipment-parties-form-different-notify-checkbox"
            onChange={e => {
              const diff = e.target.checked;
              setSameNotify(!diff);
              if (!diff) setF(p => ({ ...p, notifyId: p.consigneeId, notifyName: p.consigneeName }));
            }}
            style={{ accentColor: HZ.cyan, width: 13, height: 13 }} />
          Different notify party
        </label>
        {sameNotify
          ? <div style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted, fontStyle: "italic", paddingLeft: 2 }}>
              {f.consigneeName
                ? <>Notify → <span style={{ color: HZ.text, fontStyle: "normal" }}>{f.consigneeName}</span></>
                : "Same as Consignee (select a Consignee above)"}
            </div>
          : <div data-testid="shipment-parties-form-notify-field">
              <CustomerCombobox label="Notify Party" roleFilter="Notify Party"
                value={{ id: f.notifyId, name: f.notifyName }}
                onChange={v => setF(p => ({ ...p, notifyId: v.id, notifyName: v.name }))} />
            </div>
        }
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
        <Btn id="shpparties-form-cancel-btn" data-testid="shipment-parties-form-cancel-btn" variant="secondary" onClick={onCancel} disabled={isSaving}>Cancel</Btn>
        <Btn id="shpparties-form-save-btn" data-testid="shipment-parties-form-save-btn" onClick={handleSave} disabled={isSaving}>{isSaving ? "Saving…" : "Save"}</Btn>
      </div>
    </div>
  );
};

// Offices — inline select, no modal (TKT-PNFO5O). Commits immediately on change
// (same "changing it IS the save" idiom as ServicesPanel's status-advance buttons)
// rather than needing a separate dirty-state/Save affordance for a single dropdown.
// `role` backs the Nested Office Groups redesign below — the short badge label shown
// next to an office's name wherever it shows up (its own home group, or nested inside
// a column when a service was cross-assigned to it).
const OFFICE_FIELDS = [
  { key: "emoOfficeId",         nameKey: "emoOfficeName",         codeKey: "emoOfficeCode",         label: "Export Managing Office (EMO)", role: "EMO",         required: true,  dept: "SE" },
  { key: "imoOfficeId",         nameKey: "imoOfficeName",         codeKey: "imoOfficeCode",         label: "Import Managing Office (IMO)", role: "IMO",         required: true,  dept: "SI" },
  { key: "controllingOfficeId", nameKey: "controllingOfficeName", codeKey: "controllingOfficeCode", label: "Controlling Office",           role: "Controlling", required: false, dept: null },
];

// Export offices are department SE, Import SI — mirrors OFFICE_FIELDS' own dept constraint,
// used both for the "+ Add Office" candidate filter and the client-side edit-permission mirror
// of the server's canEditOfficeSide (routes/shipments.js).
const SIDE_DEPT = { Export: "SE", Import: "SI" };

// Which OFFICE_FIELDS role (if any) a given office id currently holds on this shipment —
// used to badge an office wherever it's nested (e.g. the Controlling Office nested inside
// the Export column once an Export service is actually assigned to it).
const officeRoleLabel = (shipment, officeId) => {
  if (!officeId) return null;
  const field = OFFICE_FIELDS.find(f => shipment[f.key] === officeId);
  return field ? field.role : null;
};

// Disaster-recovery reassignment — a dedicated action, not a routine field edit: picking a new
// EMO/IMO/Controlling office always requires a stated reason and logs its own OFFICE_REASSIGNED
// event via POST .../reassign-office, independent of the generic shipment PUT (which doesn't
// track these 3 columns at all). Server-side permission is department-scoped (canEditOfficeSide),
// not tied to whichever office already holds the slot — the whole point is that a DIFFERENT
// office can step in.
//
// Direct follow-up: once a replaced office is genuinely out of action (the whole reason a
// disaster-recovery reassignment exists), the operator should be asked whether to mark it
// inactive org-wide too — otherwise it keeps showing up as a pickable candidate on every OTHER
// shipment. This is a second, distinct step after a successful reassignment (not folded into the
// same confirm click) since it's a materially bigger, global action — deactivating an office
// hides it from every shipment in CargoDesk, not just this one — and PUT /api/offices/:id is
// itself admin-only, so the prompt only ever appears for an admin; a department-scoped operator
// can still reassign, they just never see a deactivation offer they couldn't act on anyway.
const ReassignOfficeModal = ({ field, shipment, offices, onClose, onReassigned }) => {
  const { isAdmin } = useAuth();
  const [officeId, setOfficeId] = useState(shipment[field.key] || "");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  // Set once the reassignment itself has succeeded — { updated, oldOffice } — switches the modal
  // into its second step (the deactivate-old-office choice) instead of closing immediately.
  const [deactivateStep, setDeactivateStep] = useState(null);
  const [deactivating, setDeactivating] = useState(false);
  const candidates = field.dept ? offices.filter(o => o.department === field.dept && o.isActive) : offices.filter(o => o.isActive);

  const handleConfirm = async () => {
    if (field.required && !officeId) { toast.error(`${field.label} is required`); return; }
    if (!reason.trim()) { toast.error("A reason for reassignment is required"); return; }
    setSaving(true);
    try {
      const oldOfficeId = shipment[field.key] || "";
      const updated = await api.shipments.reassignOffice(shipment.id, { field: field.key, officeId, reason: reason.trim() });
      // Server-side, the replaced office's own lingering services (any still individually
      // assigned to it on this shipment) were already moved to the new office as part of the
      // same reassignment — direct bug report: the old office kept quietly handling services
      // here regardless of whatever was chosen below. Purely informational; nothing left to do.
      if (updated.migratedServiceCount > 0) {
        toast.success(`${updated.migratedServiceCount} service${updated.migratedServiceCount === 1 ? "" : "s"} on this shipment moved to the new office`);
      }
      const oldOffice = oldOfficeId && oldOfficeId !== officeId ? offices.find(o => o.id === oldOfficeId) : null;
      if (isAdmin && oldOffice?.isActive) { setDeactivateStep({ updated, oldOffice }); return; }
      onReassigned(updated);
    } catch (ex) { toast.error(ex.message); }
    finally { setSaving(false); }
  };

  const handleDeactivateChoice = async keepActive => {
    if (!keepActive) {
      setDeactivating(true);
      try {
        await api.offices.update(deactivateStep.oldOffice.id, { isActive: false });
        toast.success(`${deactivateStep.oldOffice.code} marked inactive`);
      } catch (ex) { toast.error(ex.message); }
      setDeactivating(false);
    }
    onReassigned(deactivateStep.updated);
  };

  if (deactivateStep) {
    const { oldOffice } = deactivateStep;
    return (
      <Modal title="Deactivate replaced office?" onClose={() => handleDeactivateChoice(true)} width={440} data-testid="shipment-parties-deactivate-office-modal">
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <p style={{ fontFamily: HZ_BODY, fontSize: 13.5, color: HZ.text, lineHeight: 1.6, margin: 0 }}>
            <b>{oldOffice.name}</b> ({oldOffice.code}) was just replaced as the {field.label} on this
            shipment. Mark it inactive across CargoDesk too? It will no longer be selectable on any
            shipment until reactivated — this doesn't affect any shipment it's already on.
          </p>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", borderTop: `1px solid ${HZ.border}`, paddingTop: 14 }}>
            <Btn variant="secondary" onClick={() => handleDeactivateChoice(true)} disabled={deactivating} data-testid="shipment-parties-deactivate-office-keep-btn">Keep Active</Btn>
            <Btn variant="danger" onClick={() => handleDeactivateChoice(false)} disabled={deactivating} data-testid="shipment-parties-deactivate-office-confirm-btn">
              {deactivating ? "Deactivating…" : "Mark Inactive"}
            </Btn>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={`Reassign ${field.label}`} onClose={onClose} width={440} data-testid="shipment-parties-reassign-office-modal">
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div data-testid="shipment-parties-reassign-office-select-field">
          <div style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted, marginBottom: 6 }}>New Office</div>
          <OfficeCombobox offices={candidates} value={officeId} onChange={setOfficeId}
            allowClear={!field.required}
            placeholder="Search office by name, code, or country…" />
        </div>
        <div data-testid="shipment-parties-reassign-office-reason-field">
          <div style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted, marginBottom: 6 }}>
            Reason for reassignment <span style={{ color: HZ.crit }}>*</span>
          </div>
          <textarea value={reason} onChange={e => setReason(e.target.value)} rows={3}
            placeholder="e.g. Rotterdam office affected by a regional outage — reassigning to keep the booking moving."
            style={{ width: "100%", fontFamily: HZ_BODY, fontSize: 13, background: HZ.surface, color: HZ.text,
              border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 6, padding: "8px 10px", resize: "vertical", boxSizing: "border-box" }} />
        </div>
        <div style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted }}>
          Logged as its own event on the shipment's History, separate from a routine edit.
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", borderTop: `1px solid ${HZ.border}`, paddingTop: 14 }}>
          <Btn variant="secondary" onClick={onClose} disabled={saving} data-testid="shipment-parties-reassign-office-cancel-btn">Cancel</Btn>
          <Btn onClick={handleConfirm} disabled={saving} data-testid="shipment-parties-reassign-office-confirm-btn">{saving ? "Reassigning…" : "Reassign"}</Btn>
        </div>
      </div>
    </Modal>
  );
};

// ─── Offices, Trade Horizon Next (2026-12-04, mockup 2DgaCBJh, approved) ──────────────────────────────────────────────
// One Offices frame: the controlling and billing offices on a line at the top, then Export and Import side by side, each
// with its managing office (manager, the carrier's office), its services, any office added to the side, and the inactive
// offices folded at the bottom. Every action of the earlier layout is here: reassign, the billing office, a service's office,
// add / remove an office, reactivate. Styles are functions: HZ is swapped in place on a theme switch.
const officeTileStyle = ({ dashed = false } = {}) => ({ background: HZ.tint, border: `1px ${dashed ? "dashed" : "solid"} ${dashed ? HZ.borderStrong : HZ.border}`,
  borderRadius: 12, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 10, minWidth: 0 });
const iconPillStyle = () => ({ flexShrink: 0, width: 26, height: 26, borderRadius: 999, border: `1px solid ${HZ.border}`, background: HZ.tint,
  color: HZ.textMuted, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0 });
const smallPillStyle = () => ({ ...pillBtnStyle(), padding: "4px 12px", fontSize: 11.5, flexShrink: 0 });
const ROLE_COLOR = () => ({ EMO: HZ.cyan, IMO: HZ.violet, Controlling: HZ.cyan });

// A home office (EMO/IMO/Controlling) with a Reassign pill that opens the dedicated modal above — the Controlling office tile
// and each side's home office card. `canEdit` is already the caller's resolved per-side permission (see PartiesOfficesPanel's
// canEditExport/canEditImport/canEditControlling).
const InlineOfficeEdit = ({ id, field, shipment, offices, canEdit, onReassigned }) => {
  const [open, setOpen] = useState(false);
  const name = shipment[field.nameKey];
  return (
    <div id={id} style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 }}>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontFamily: HZ_DISPLAY, fontSize: 14, fontWeight: 700, lineHeight: 1.3, color: name ? HZ.text : HZ.textFaint, overflowWrap: "anywhere" }}>
          {name || (field.required ? "Not assigned" : "No controlling office")}
        </div>
        {name && <div style={{ fontFamily: HZ_MONO, fontSize: 10.5, color: HZ.textMuted, marginTop: 1 }}>{shipment[field.codeKey]}</div>}
      </div>
      {canEdit && (
        <button type="button" onClick={() => setOpen(true)} title={`Reassign ${field.label}`} data-testid={`shipment-parties-reassign-btn-${field.key}`}
          style={smallPillStyle()}>
          <IconPencil size={11} />Reassign
        </button>
      )}
      {open && (
        <ReassignOfficeModal field={field} shipment={shipment} offices={offices}
          onClose={() => setOpen(false)}
          onReassigned={updated => { onReassigned(updated); setOpen(false); }} />
      )}
    </div>
  );
};

// Per-service office assignment — the Controlling Office can order ancillary services (Fumigation, Haulage, ...) that don't
// have to be handled by the same office as the core EMO/IMO-managed movement. A service's office lives on its own
// shipment_services row (api.services.update), not a shipment-level field. Candidates are the offices already INVOLVED with
// this shipment (its own EMO/IMO/Controlling and added offices), for Export and Import services alike. Shown under whichever
// office it's assigned to: a service ordered under Export but assigned to the Controlling Office sits under that office.
const SERVICE_STATUS_COLOR = () => ({ Confirmed: HZ.good, Requested: HZ.info });
const ServiceBranch = ({ service, offices, shipmentOfficeIds, canEdit, onUpdated }) => {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const candidates = offices.filter(o => shipmentOfficeIds.has(o.id));

  const handleChange = async e => {
    const next = e.target.value;
    setSaving(true);
    try {
      const updated = await api.services.update(service.shipmentId, service.id, { officeId: next });
      onUpdated(updated);
    } catch (ex) { toast.error(ex.message); }
    finally { setSaving(false); setEditing(false); }
  };

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 10px", borderRadius: 9, border: `1px solid ${HZ.border}`, minWidth: 0 }}>
      <div style={{ minWidth: 0, flex: 1, display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <b style={{ fontFamily: HZ_BODY, fontSize: 12.5, fontWeight: 600, color: HZ.text }}>{service.serviceType}</b>
        <span style={{ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textMuted }}>{service.vendorName || "No vendor set"}</span>
      </div>
      <DotPill color={SERVICE_STATUS_COLOR()[service.status] || HZ.textMuted}>{service.status}</DotPill>
      {canEdit && (editing ? (
        <select autoFocus value={service.officeId} disabled={saving} onChange={handleChange} onBlur={() => setEditing(false)}
          data-testid={`shipment-parties-service-${service.id}-office-select`}
          style={{ flexShrink: 0, fontFamily: HZ_MONO, fontSize: 11, color: HZ.text, border: `1px solid ${HZ.borderStrong}`,
            background: HZ.surfaceSolid, borderRadius: 8, padding: "4px 7px", outline: "none", cursor: saving ? "wait" : "pointer", maxWidth: 190 }}>
          <option value="">No office set</option>
          {candidates.map(o => <option key={o.id} value={o.id}>{o.code} — {o.name}</option>)}
        </select>
      ) : (
        <button type="button" onClick={() => setEditing(true)} title="Change the office handling this service" aria-label="Change office"
          data-testid={`shipment-parties-service-${service.id}-edit-office-btn`} style={iconPillStyle()}>
          <IconPencil size={10} />
        </button>
      ))}
    </div>
  );
};

// One office: its role tag (EMO, IMO, Controlling, Added), its name and code — reassignable when `field` is passed (the side's
// home office) — who manages it and the carrier's office on that side (approved mockup KmxNCy2H: who's running it without
// leaving the page), then its services, or a line saying it has none. `manager`/`carrierOffice` are undefined when they don't
// apply to this card, null when they apply but are unset. `onRemove` (an added office only) is the × beside it, with no
// confirmation (as on Additional parties).
const OfficeGroupCard = ({ tag, field, officeName, officeCode, services, offices, shipmentOfficeIds, canEditOffice, canEditService,
  onReassigned, shipment, onUpdatedService, emptyLabel, onRemove, manager, carrierOffice, dashed = false }) => {
  const showFacts = manager !== undefined || carrierOffice !== undefined;
  const factText = set => ({ fontFamily: HZ_BODY, fontSize: 12.5, color: set ? HZ.text : HZ.textFaint, fontStyle: set ? "normal" : "italic", overflowWrap: "anywhere" });
  return (
    <div style={officeTileStyle({ dashed })}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
        {tag && <RoleTag color={tag.color}>{tag.label}</RoleTag>}
        {field ? (
          <InlineOfficeEdit field={field} shipment={shipment} offices={offices} canEdit={canEditOffice} onReassigned={onReassigned} />
        ) : (
          <>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontFamily: HZ_DISPLAY, fontSize: 14, fontWeight: 700, lineHeight: 1.3, color: HZ.text, overflowWrap: "anywhere" }}>{officeName}</div>
              {officeCode && <div style={{ fontFamily: HZ_MONO, fontSize: 10.5, color: HZ.textMuted, marginTop: 1 }}>{officeCode}</div>}
            </div>
            {onRemove && canEditOffice && (
              <button type="button" onClick={onRemove} title="Remove this office" aria-label="Remove this office"
                data-testid={`shipment-parties-remove-office-btn-${officeCode}`} style={{ ...iconPillStyle(), fontSize: 14, lineHeight: 1 }}>
                ×
              </button>
            )}
          </>
        )}
      </div>
      {showFacts && (
        <div style={{ display: "grid", gridTemplateColumns: carrierOffice !== undefined && manager !== undefined ? "1fr 1fr" : "1fr", gap: 12 }}>
          {manager !== undefined && (
            <div data-testid="shipment-parties-office-manager" style={{ minWidth: 0 }}>
              <span style={factLabelStyle()}>Manager</span>
              <div style={factText(!!manager)}>{manager || "Not set"}</div>
            </div>
          )}
          {carrierOffice !== undefined && (
            <div data-testid="shipment-parties-office-carrier-office" style={{ minWidth: 0 }}>
              <span style={factLabelStyle()}>Carrier's office</span>
              <div style={factText(!!carrierOffice)}>{carrierOffice ? `${carrierOffice.name}${carrierOffice.unlocode ? ` · ${carrierOffice.unlocode}` : ""}` : "None set"}</div>
            </div>
          )}
        </div>
      )}
      {services.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {services.map(s => (
            <ServiceBranch key={s.id} service={s} offices={offices} shipmentOfficeIds={shipmentOfficeIds}
              canEdit={canEditService} onUpdated={onUpdatedService} />
          ))}
        </div>
      ) : emptyLabel ? (
        <div style={{ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textMuted }}>{emptyLabel}</div>
      ) : null}
    </div>
  );
};

// Adding an office to one side (the disaster-recovery follow-up: a side can hold more than its EMO/IMO): the side's
// "＋ Add … office" pill opens this, a department-filtered pick (SE offices for Export, SI for Import).
const AddSideOfficeForm = ({ side, candidates, onAdd, onClose }) => {
  const [officeId, setOfficeId] = useState("");
  const [saving, setSaving] = useState(false);
  const s = side.toLowerCase();
  const handleAdd = async () => {
    if (!officeId) return;
    setSaving(true);
    try { await onAdd(officeId); onClose(); }
    finally { setSaving(false); }
  };
  return (
    <div data-testid={`shipment-parties-add-${s}-office-form`} style={{ display: "flex", gap: 8, padding: 8, borderRadius: 12,
      border: `1px dashed ${HZ.borderStrong}`, background: HZ.tint, alignItems: "center", flexWrap: "wrap" }}>
      <select autoFocus value={officeId} onChange={e => setOfficeId(e.target.value)} aria-label={`${side} office to add`}
        data-testid={`shipment-parties-add-${s}-office-select`}
        style={{ flex: 1, minWidth: 160, fontFamily: HZ_MONO, fontSize: 11.5, color: HZ.text, border: `1px solid ${HZ.borderStrong}`,
          background: HZ.surfaceSolid, borderRadius: 8, padding: "6px 8px", outline: "none", cursor: "pointer" }}>
        <option value="">Select office…</option>
        {candidates.map(o => <option key={o.id} value={o.id}>{o.code} — {o.name}</option>)}
      </select>
      <button type="button" onClick={onClose} disabled={saving} data-testid={`shipment-parties-add-${s}-office-cancel-btn`}
        style={pillBtnStyle({ disabled: saving })}>Cancel</button>
      <button type="button" onClick={handleAdd} disabled={saving || !officeId} data-testid={`shipment-parties-add-${s}-office-confirm-btn`}
        style={pillBtnStyle({ disabled: saving || !officeId, accent: true })}>{saving ? "Adding…" : "Add"}</button>
    </div>
  );
};

// One side, Export or Import: its home office (EMO / IMO) always shows, so the assignment stays editable with no services
// ordered yet; an office added to the side shows the same way. A service assigned to a DIFFERENT office not covered above
// (most often the Controlling Office) gets that office's card underneath, in the order found; a service with no office at
// all falls into a last "No office assigned" card rather than vanishing.
const OfficeColumn = ({ side, shipment, offices, services, shipmentOfficeIds, sideOfficeEntries,
  canEditOffice, canEditService, isMySide, carrierOffice, onReassigned, onUpdatedService, onAddOffice, onRemoveOffice, check = null }) => {
  const [adding, setAdding] = useState(false);
  const homeField = side === "Export" ? OFFICE_FIELDS[0] : OFFICE_FIELDS[1];
  const homeOfficeId = shipment[homeField.key];
  const homeOffice = offices.find(o => o.id === homeOfficeId) || null;
  const accent = side === "Export" ? HZ.cyan : HZ.violet;
  const s = side.toLowerCase();

  const byOffice = new Map();
  const unassigned = [];
  services.forEach(sv => {
    if (!sv.officeId) { unassigned.push(sv); return; }
    if (!byOffice.has(sv.officeId)) byOffice.set(sv.officeId, []);
    byOffice.get(sv.officeId).push(sv);
  });
  const sideOfficeIds = new Set(sideOfficeEntries.map(so => so.officeId));
  const otherOfficeIds = [...byOffice.keys()].filter(id => id !== homeOfficeId && !sideOfficeIds.has(id));
  const taken = new Set([homeOfficeId, ...sideOfficeIds].filter(Boolean));
  const addCandidates = offices.filter(o => o.isActive && o.department === SIDE_DEPT[side] && !taken.has(o.id));
  const card = { offices, shipmentOfficeIds, canEditOffice, canEditService, onReassigned, onUpdatedService, shipment };

  return (
    <div data-testid={`shipment-parties-office-column-${s}`} style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", minHeight: 28 }}>
        <span style={{ ...sectionLabelStyle(), color: accent }}>{side}</span>
        {isMySide && canEditOffice ? (
          <DotPill color={HZ.good} testId={`shipment-parties-your-side-badge-${s}`}>Your side</DotPill>
        ) : !canEditOffice ? (
          <span style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted, display: "inline-flex", alignItems: "center", gap: 4 }}>
            <IconLock size={10} /> Read only
          </span>
        ) : null}
        {canEditOffice && !adding && addCandidates.length > 0 && (
          <button type="button" onClick={() => setAdding(true)} data-testid={`shipment-parties-add-${s}-office-btn`}
            style={{ ...smallPillStyle(), marginLeft: "auto" }}>＋ Add {s} office</button>
        )}
      </div>
      {/* The EMO / IMO, marked when the shipment's check finds it missing, inactive or of the wrong department (phase 4). */}
      <CheckMark fields={[homeField.key]} check={check} radius={12} testId={`shipment-parties-check-${homeField.key}`}>
        <OfficeGroupCard {...card} tag={{ label: homeField.role, color: accent }} field={homeField}
          services={byOffice.get(homeOfficeId) || []}
          emptyLabel={homeOfficeId ? "No services assigned to this office yet" : null}
          manager={homeOfficeId ? (homeOffice?.managerName || null) : undefined}
          carrierOffice={homeOfficeId ? carrierOffice : undefined} />
      </CheckMark>
      {sideOfficeEntries.map(so => (
        <OfficeGroupCard key={so.id} {...card} tag={{ label: "Added", color: HZ.textMuted }} field={null}
          officeName={so.officeName} officeCode={so.officeCode}
          services={byOffice.get(so.officeId) || []}
          emptyLabel="No services assigned to this office yet"
          onRemove={() => onRemoveOffice(so.id)} />
      ))}
      {otherOfficeIds.map(officeId => {
        const office = offices.find(o => o.id === officeId);
        if (!office) return null;
        const role = officeRoleLabel(shipment, officeId);
        return (
          <OfficeGroupCard key={officeId} {...card} tag={role ? { label: role, color: ROLE_COLOR()[role] } : null} field={null}
            officeName={office.name} officeCode={office.code} services={byOffice.get(officeId)} emptyLabel={null} />
        );
      })}
      {unassigned.length > 0 && (
        <OfficeGroupCard {...card} tag={null} field={null} officeName="No office assigned" officeCode="" dashed
          services={unassigned} emptyLabel={null} />
      )}
      {canEditOffice && adding && (
        <AddSideOfficeForm side={side} candidates={addCandidates} onAdd={onAddOffice} onClose={() => setAdding(false)} />
      )}
    </div>
  );
};

// The offices marked inactive (the disaster-recovery reassignment can deactivate one): folded at the bottom of the Offices
// frame, its count always visible; an admin reactivates one here. Nothing shows when there are none.
const InactiveOfficesSection = ({ offices, isAdmin, onReactivate }) => {
  const [open, setOpen] = useState(false);
  const inactiveExport = offices.filter(o => !o.isActive && o.department === "SE");
  const inactiveImport = offices.filter(o => !o.isActive && o.department === "SI");
  const total = inactiveExport.length + inactiveImport.length;
  if (total === 0) return null;

  const renderList = (label, list) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
      <span style={factLabelStyle()}>{label}</span>
      {list.length === 0 ? (
        <div style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted }}>None</div>
      ) : list.map(o => (
        <div key={o.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8,
          background: HZ.tint, border: `1px solid ${HZ.border}`, borderRadius: 9, padding: "6px 10px" }}>
          <div style={{ minWidth: 0 }}>
            <span style={{ fontFamily: HZ_MONO, fontSize: 11.5, color: HZ.textMuted, fontWeight: 700, marginRight: 7 }}>{o.code}</span>
            <span style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text }}>{o.name}</span>
          </div>
          {isAdmin && (
            <button type="button" onClick={() => onReactivate(o.id)} data-testid={`shipment-parties-reactivate-office-btn-${o.id}`}
              style={smallPillStyle()}>Reactivate</button>
          )}
        </div>
      ))}
    </div>
  );

  return (
    <div data-testid="shipment-parties-inactive-offices-section" style={{ borderTop: `1px solid ${HZ.border}`, paddingTop: 8 }}>
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} data-testid="shipment-parties-inactive-offices-toggle"
        style={{ ...sectionLabelStyle(), display: "inline-flex", alignItems: "center", gap: 8, background: "none", border: 0, padding: "4px 0", cursor: "pointer" }}>
        <span aria-hidden style={{ display: "inline-block", transform: open ? "rotate(90deg)" : "none", transition: "transform .1s" }}>▸</span>
        Inactive offices · {total}
      </button>
      {open && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18, marginTop: 8 }}>
          {renderList("Export", inactiveExport)}
          {renderList("Import", inactiveImport)}
        </div>
      )}
    </div>
  );
};

// The billing office (the office split, 2026-11-14, ARCHITECTURE.md §8.52): the office that issues every invoice on the
// shipment, copied from its export office's at creation; the OCC/BK of the export side changes it (the server checks).
const BillingOfficeStrip = ({ shipment, offices, canEdit, onUpdate }) => {
  const [busy, setBusy] = useState(false);
  const current = offices.find(o => o.id === shipment.billingOfficeId);
  const choices = offices.filter(o => o.isActive || o.id === shipment.billingOfficeId).sort((a, b) => String(a.code).localeCompare(String(b.code)));
  const change = async value => {
    setBusy(true);
    try { await onUpdate(shipment.id, { ...shipment, billingOfficeId: value || null }); }
    catch { /* the caller toasts */ }
    finally { setBusy(false); }
  };
  return (
    <div id="shpparties-billing-office" data-testid="parties-billing-office" style={officeTileStyle()}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}><RoleTag color={HZ.amber}>Billing office</RoleTag></div>
      <div>
        <div style={{ fontFamily: HZ_DISPLAY, fontSize: 14, fontWeight: 700, lineHeight: 1.3, color: current ? HZ.text : HZ.textFaint, overflowWrap: "anywhere" }}>
          {current ? current.name : "None"}
        </div>
        {current && <div style={{ fontFamily: HZ_MONO, fontSize: 10.5, color: HZ.textMuted, marginTop: 1 }}>{current.code}</div>}
      </div>
      <div style={{ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textMuted, lineHeight: 1.45 }}>
        {current ? "Issues every invoice on this shipment; each charge still counts for its responsible office (Carrier Booking → Payment terms)."
          : "Each responsible office invoices its own charges (Carrier Booking → Payment terms)."}
      </div>
      {canEdit && (
        <select id="shpparties-billing-office-select" data-testid="parties-billing-office-select" aria-label="Billing office" value={shipment.billingOfficeId || ""} disabled={busy}
          onChange={e => change(e.target.value)}
          style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text, background: HZ.surfaceSolid, border: `1px solid ${HZ.borderStrong}`, borderRadius: 8, padding: "5px 8px", maxWidth: "100%" }}>
          <option value="">None: each office invoices its own</option>
          {choices.map(o => <option key={o.id} value={o.id}>{o.code} — {o.name}</option>)}
        </select>
      )}
    </div>
  );
};

export const PartiesOfficesPanel = ({ shipment, onUpdate, onShipmentPatched, parties, check = null }) => {
  const { canEditShipments: roleCanEdit, activeOffice, allOffices, isAdmin, activeRoles } = useAuth();
  const canEdit = roleCanEdit && !isShipmentLocked(shipment); // Completed / Cancelled: parties and offices locked (TKT-SPXTGR)
  const [editing, setEditing] = useState(false);
  const [services, setServices] = useState(null);
  useEffect(() => { api.services.list(shipment.id).then(setServices).catch(() => setServices([])); }, [shipment.id]);
  // Active only (Requested/Confirmed) — matches Overview's own ServicesPanel convention;
  // a Completed/Cancelled service's office assignment is no longer actionable here.
  const activeServices = (services || []).filter(s => s.status === "Requested" || s.status === "Confirmed");
  const exportServices = activeServices.filter(s => s.side === "Export");
  const importServices = activeServices.filter(s => s.side === "Import");
  const updateServiceInList = updated => setServices(list => list.map(s => s.id === updated.id ? updated : s));

  // Additional (backup) offices per side — the disaster-recovery follow-up: a shipment can now
  // hold more than one Export or Import office at once, not just the single fixed EMO/IMO.
  const [sideOfficesList, setSideOfficesList] = useState(null);
  const loadSideOffices = () => api.sideOffices.list(shipment.id).then(setSideOfficesList).catch(() => setSideOfficesList([]));
  useEffect(() => { loadSideOffices(); }, [shipment.id]);
  const exportSideOffices = (sideOfficesList || []).filter(so => so.side === "Export");
  const importSideOffices = (sideOfficesList || []).filter(so => so.side === "Import");

  // The carrier's offices (§8.53) — its booking office on the export card, its import office on the import card, so
  // the carrier relationship is visible without leaving this tab (they replaced the Line Agents). Changed on Contracts
  // & Schedules' carrier office tiles; this only reads.
  const [carrierOffices, setCarrierOffices] = useState(null);
  useEffect(() => {
    let live = true;
    api.shipments.carrierOffices.get(shipment.id).then(r => { if (live) setCarrierOffices(r); }).catch(() => { if (live) setCarrierOffices(null); });
    return () => { live = false; };
  }, [shipment.id, shipment.carrierCode, shipment.pol, shipment.pod]);
  const exportCarrierOffice = carrierOffices?.roles?.booking?.office || null;
  const importCarrierOffice = carrierOffices?.roles?.import?.office || null;

  const shipmentOfficeIds = new Set([
    shipment.emoOfficeId, shipment.imoOfficeId, shipment.controllingOfficeId,
    ...(sideOfficesList || []).map(so => so.officeId),
  ].filter(Boolean));

  // null (not []) while the offices fetch is in flight — same "empty [] is indistinguishable
  // from a real zero-office result" gap already fixed for ServicesPanel/the sidebar Export-
  // Import group. It mattered more here than usual: a slow-loading offices fetch left every
  // OfficeInlineSelect dropdown showing NO real candidates at all (just the placeholder
  // option) for however long the request took, which reads as "this shipment has no offices
  // configured" rather than "still loading" — reported directly as an office loading delay.
  const [offices, setOffices] = useState(null);
  useEffect(() => { api.offices.list().then(setOffices).catch(() => setOffices([])); }, []);

  // Client-side mirror of the server's canEditOfficeSide (routes/shipments.js) — the server is
  // the real enforcement boundary (every write route re-checks this), this only decides what to
  // render. admin/operator and any user with allOffices (the existing office-based-visibility
  // opt-out) always pass; otherwise it comes down to the user's own active office's department —
  // the same field ShipmentFormPage.jsx already reads to auto-default a NEW shipment's EMO/IMO.
  const roleBypass = isAdmin || (activeRoles || []).includes("operator");
  const canEditSideDept = dept => canEdit && !!onUpdate && (roleBypass || allOffices || activeOffice?.department === dept);
  const canEditExport = canEditSideDept("SE");
  const canEditImport = canEditSideDept("SI");
  const canEditControlling = canEditExport || canEditImport;
  // "Your Side" badge — deliberately distinct from canEditExport/Import (which also covers the
  // admin/operator/allOffices bypass): only true when this user's own office literally sits on
  // that side, so an admin viewing either column isn't told it's uniquely "theirs." Reads the
  // server-computed myOfficeSide (routes/shipments.js) rather than the user's activeOffice
  // department directly — activeOffice.department only says what KIND of office the user is
  // currently in, not whether it's actually this shipment's EMO/IMO office.
  const isMySideExport = shipment.myOfficeSide === "export";
  const isMySideImport = shipment.myOfficeSide === "import";

  const handleReassigned = updated => { onShipmentPatched?.(updated); toast.success("Office reassigned"); };

  const handleAddSideOffice = async (side, officeId) => {
    try {
      await api.sideOffices.create(shipment.id, { side, officeId });
      await loadSideOffices();
      toast.success(`${side} office added`);
    } catch (ex) { toast.error(ex.message); }
  };
  const handleRemoveSideOffice = async id => {
    try {
      await api.sideOffices.remove(shipment.id, id);
      setSideOfficesList(list => list.filter(so => so.id !== id));
    } catch (ex) { toast.error(ex.message); }
  };
  const handleReactivateOffice = async officeId => {
    try {
      const updated = await api.offices.update(officeId, { isActive: true });
      setOffices(list => list.map(o => o.id === officeId ? updated : o));
      toast.success(`${updated.code} reactivated`);
    } catch (ex) { toast.error(ex.message); }
  };

  useHorizonFonts();
  const places = usePartyPlaces(shipment);

  if (offices === null || sideOfficesList === null || parties === null) {
    return (
      <div id="shpparties-panel" style={{ display: "flex", alignItems: "center", gap: 8,
        color: HZ.textMuted, fontFamily: HZ_BODY, fontSize: 13, padding: "30px 0", justifyContent: "center" }}>
        <Spinner size="sm" /> Loading parties &amp; offices…
      </div>
    );
  }

  // The notify party is the consignee when it names the same customer (or, with no ids, the same name).
  const notifyIsConsignee = !!shipment.notifyName && (shipment.notifyId ? shipment.notifyId === shipment.consigneeId : shipment.notifyName === shipment.consigneeName);
  // Each party's tile fills its grid cell, its check's reason (phase 4) included.
  const markStyle = { display: "flex", flexDirection: "column" };
  const showControlling = !!shipment.controllingOfficeId || canEditControlling;
  const showBilling = !!shipment.billingOfficeId || (canEditExport && !!onUpdate);

  return (
    <div id="shpparties-panel" data-testid="shipment-parties-panel" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <PillNav testIdPrefix="shipment-parties"
        items={[["parties", "Parties", "shpparties-parties"], ["offices", "Offices", "shpparties-office-groups"], ["additional", "Additional parties", "shpparties-additional-panel"]]}
        actions={canEdit && onUpdate ? (
          <button type="button" id="shpparties-edit-btn" data-testid="shipment-parties-edit-btn" onClick={() => setEditing(true)} style={ctaStyle()}>
            <IconPencil size={12} />Edit parties
          </button>
        ) : null} />

      <NextFrame id="shpparties-parties" testId="shipment-parties-parties-section" label="Parties" glow
        right={<DotPill color={HZ.violet} testId="shipment-parties-incoterm">{shipment.incoterm ? `Incoterm ${shipment.incoterm}` : "No Incoterm"}</DotPill>}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
          {/* A party the shipment's check finds missing is marked on its tile (validation phase 4). */}
          <CheckMark fields={["shipperId"]} check={check} radius={12} style={markStyle} testId="shipment-parties-check-shipperId">
            <PartyTile id="shpparties-shipper" label="Shipper" value={shipment.shipperName} sub={places[shipment.shipperId]} />
          </CheckMark>
          <CheckMark fields={["consigneeId"]} check={check} radius={12} style={markStyle} testId="shipment-parties-check-consigneeId">
            <PartyTile id="shpparties-consignee" label="Consignee" value={shipment.consigneeName} sub={places[shipment.consigneeId]} />
          </CheckMark>
          <PartyTile id="shpparties-notify" label="Notify party" value={shipment.notifyName}
            sub={notifyIsConsignee ? "Same as the consignee" : places[shipment.notifyId]} />
          <CheckMark fields={["principalId"]} check={check} radius={12} style={markStyle} testId="shipment-parties-check-principalId">
            <PartyTile id="shpparties-principal" label="Principal" value={shipment.principalName} sub={places[shipment.principalId]} />
          </CheckMark>
        </div>
      </NextFrame>

      <NextFrame id="shpparties-office-groups" testId="shipment-parties-offices-section" label="Offices">
        {(showControlling || showBilling) && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 14 }}>
            {showControlling && (
              <div id="shpparties-controllingOfficeId-banner" data-testid="shipment-parties-controlling-office" style={officeTileStyle()}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}><RoleTag color={HZ.cyan}>Controlling office</RoleTag></div>
                {/* In a row of its own, so the name sits at the top of the tile however tall the billing tile beside it is. */}
                <div style={{ display: "flex", minWidth: 0 }}>
                  <InlineOfficeEdit field={OFFICE_FIELDS[2]} shipment={shipment} offices={offices}
                    canEdit={canEditControlling} onReassigned={handleReassigned} />
                </div>
              </div>
            )}
            {showBilling && <BillingOfficeStrip shipment={shipment} offices={offices} canEdit={canEditExport && !!onUpdate} onUpdate={onUpdate} />}
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 14, alignItems: "start" }}>
          <OfficeColumn side="Export" shipment={shipment} offices={offices} services={exportServices}
            shipmentOfficeIds={shipmentOfficeIds} sideOfficeEntries={exportSideOffices}
            canEditOffice={canEditExport} canEditService={canEditExport}
            isMySide={isMySideExport} carrierOffice={exportCarrierOffice} check={check}
            onReassigned={handleReassigned} onUpdatedService={updateServiceInList}
            onAddOffice={officeId => handleAddSideOffice("Export", officeId)}
            onRemoveOffice={handleRemoveSideOffice} />
          <OfficeColumn side="Import" shipment={shipment} offices={offices} services={importServices}
            shipmentOfficeIds={shipmentOfficeIds} sideOfficeEntries={importSideOffices}
            canEditOffice={canEditImport} canEditService={canEditImport}
            isMySide={isMySideImport} carrierOffice={importCarrierOffice} check={check}
            onReassigned={handleReassigned} onUpdatedService={updateServiceInList}
            onAddOffice={officeId => handleAddSideOffice("Import", officeId)}
            onRemoveOffice={handleRemoveSideOffice} />
        </div>
        <InactiveOfficesSection offices={offices} isAdmin={isAdmin} onReactivate={handleReactivateOffice} />
      </NextFrame>

      {editing && (
        <Modal title="Edit Parties" onClose={() => setEditing(false)} width={560} data-testid="shipment-parties-edit-modal">
          <PartiesEditForm
            shipment={shipment} check={check}
            onCancel={() => setEditing(false)}
            onSave={async form => {
              try {
                await onUpdate(shipment.id, form);
                setEditing(false);
                return true;
              } catch { return false; /* error already toasted by caller */ }
            }} />
        </Modal>
      )}
    </div>
  );
};

export const MilestonePanel = ({ shipmentId, shipment, onProgress }) => {
  const { user } = useAuth();
  const [milestones,   setMilestones]   = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [initializing, setInitializing] = useState(false);
  const [expanded,     setExpanded]     = useState(null);
  const [saving,       setSaving]       = useState(null);
  const [fields,       setFields]       = useState({});
  const [collapsed,    setCollapsed]    = useState(false);

  const today = new Date().toISOString().slice(0, 10);

  const load = () => {
    setLoading(true);
    return api.milestones.list(shipmentId)
      .then(m => {
        setMilestones(m);
        onProgress?.({ done: m.filter(x => x.completedAt).length, total: m.length });
        // The shipment sidebar's progress rail keeps its own copy; hand it the fresh list so a
        // tick here (or a carrier-event sync) shows there at once (2026-10-10).
        window.dispatchEvent(new CustomEvent("cargodesk:milestones-loaded", { detail: { shipmentId, milestones: m } }));
      })
      .catch(() => { setMilestones([]); onProgress?.({ done: 0, total: 0 }); })
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [shipmentId]);

  const handleInit = async (reset = false) => {
    setInitializing(true);
    try {
      await api.milestones.init(shipmentId, {
        carrierCode: shipment?.carrierCode,
        etd: shipment?.etd || '',
        eta: shipment?.eta || '',
      });
      await load();
      toast.success(reset ? "Milestones reset" : "Milestones initialized");
    } catch (e) { toast.error(e.message); }
    setInitializing(false);
  };

  const handleToggleComplete = async m => {
    setSaving(m.id);
    try {
      const completing = !m.completedAt;
      const completedBy = completing ? (user?.name || user?.email || 'User') : '';
      await api.milestones.update(shipmentId, m.id, {
        estimatedDate: m.estimatedDate,
        note: m.note,
        completedAt: completing ? new Date().toISOString() : '',
        completedBy,
      });
      if (completing) setExpanded(null);
      await load();
      if (completing) toast.success(`${m.label} marked complete`);
    } catch (e) { toast.error(e.message); }
    setSaving(null);
  };

  // → true when saved; a refusal is toasted here.
  const handleSaveFields = async m => {
    setSaving(m.id);
    let saved = false;
    try {
      const f = fields[m.id] || {};
      await api.milestones.update(shipmentId, m.id, {
        estimatedDate: f.estimatedDate ?? m.estimatedDate,
        note:          f.note          ?? m.note,
        completedAt:   m.completedAt,
        completedBy:   m.completedBy,
      });
      saved = true;
      await load();
      setExpanded(null);
    } catch (e) { toast.error(e.message); }
    setSaving(null);
    return saved;
  };

  // Leaving the page with a step's estimated date or note changed (validation phase 3): saved as its Save saves it.
  const changedSteps = () => milestones.filter(m => {
    const f = fields[m.id];
    return f && ((f.estimatedDate !== undefined && (f.estimatedDate || "") !== (m.estimatedDate || ""))
      || (f.note !== undefined && (f.note || "") !== (m.note || "")));
  });
  useUnsavedChanges({
    id: "milestones", label: "Milestones",
    isDirty: () => changedSteps().length > 0,
    save: async () => {
      for (const m of changedSteps()) {
        if (!(await handleSaveFields(m))) { setExpanded(m.id); return { ok: false, shown: true, error: `${m.label || m.milestoneKey} wasn't saved` }; }
      }
      return { ok: true };
    },
    reveal: () => revealElement(document.querySelector(`[data-testid="shipment-milestones-step-${changedSteps()[0]?.milestoneKey}"]`)),
  });

  const milestoneState = (m, idx) => {
    if (m.completedAt) return 'completed';
    if (m.estimatedDate && m.estimatedDate < today) return 'overdue';
    const firstIncomplete = milestones.findIndex(x => !x.completedAt);
    if (idx === firstIncomplete) return 'current';
    return 'upcoming';
  };

  const stateColor = st => ({
    completed: HZ.good, overdue: HZ.crit, current: HZ.cyan, upcoming: HZ.textFaint,
  }[st]);

  useHorizonFonts();

  const overdueCount    = milestones.filter(m => !m.completedAt && m.estimatedDate && m.estimatedDate < today).length;
  const completedCount  = milestones.filter(m => !!m.completedAt).length;
  const progress        = milestones.length > 0 ? Math.round((completedCount / milestones.length) * 100) : 0;

  const fmtCompleted = iso =>
    new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

  return (
    <div id="shpmiles-panel" data-testid="shipment-milestones-panel" style={{ background: HZ.surface, backdropFilter: "blur(20px)", border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 10, overflow: "hidden" }}>
      {/* Header */}
      <div data-testid="shipment-milestones-header-toggle" style={{ display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "14px 18px", borderBottom: collapsed ? "none" : `1px solid ${HZ.border}`,
        cursor: "pointer" }}
        onClick={() => setCollapsed(c => !c)}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontFamily: HZ_DISPLAY, fontSize: 15, fontWeight: 700, color: HZ.text }}>
            Shipment Milestones
          </span>
          {milestones.length > 0 && (
            <span style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.textMuted }}>
              {completedCount}/{milestones.length}
            </span>
          )}
          {overdueCount > 0 && <Badge variant="danger">{overdueCount} overdue</Badge>}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {milestones.length > 0 && (
            <button id="shpmiles-reset-btn" data-testid="shipment-milestones-reset-btn" type="button" onClick={e => { e.stopPropagation(); handleInit(true); }} disabled={initializing}
              style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted, background: "none",
                border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 7, padding: "3px 10px",
                cursor: initializing ? "not-allowed" : "pointer" }}>
              {initializing ? "Resetting…" : "↺ Reset"}
            </button>
          )}
          <span style={{ fontFamily: HZ_MONO, fontSize: 13, color: HZ.textMuted, lineHeight: 1, userSelect: "none" }}>
            {collapsed ? "▸" : "▾"}
          </span>
        </div>
      </div>

      {/* Body */}
      {!collapsed && (loading ? (
        <div style={{ padding: "24px 18px", fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted }}>
          Loading…
        </div>
      ) : milestones.length === 0 ? (
        <div id="shpmiles-empty" data-testid="shipment-milestones-empty" style={{ padding: "32px 18px", display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
          <div style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted }}>
            No milestones set for this shipment.
          </div>
          <Btn id="shpmiles-init-btn" data-testid="shipment-milestones-init-btn" onClick={() => handleInit(false)} disabled={initializing}>
            {initializing ? "Initializing…" : "⚑ Initialize Milestones"}
          </Btn>
        </div>
      ) : (
        <div id="shpmiles-steps" data-testid="shipment-milestones-steps" style={{ padding: "18px 18px 10px" }}>
          {/* Progress bar */}
          <div style={{ marginBottom: 18 }}>
            <div style={{ height: 4, background: HZ.border, borderRadius: 2, overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${progress}%`, background: HZ.gradCyan,
                transition: "width .3s ease", borderRadius: 2 }} />
            </div>
            <div style={{ fontFamily: HZ_MONO, fontSize: 10, color: HZ.textMuted, marginTop: 4 }}>
              {progress}% complete
            </div>
          </div>

          {/* Steps */}
          {milestones.map((m, idx) => {
            const state      = milestoneState(m, idx);
            const color      = stateColor(state);
            const isLast     = idx === milestones.length - 1;
            const isExpanded = expanded === m.id;
            const isBusy     = saving === m.id;
            const f          = fields[m.id] || {};

            return (
              <div key={m.id} id={`shpmiles-step-${m.milestoneKey}`} data-testid={`shipment-milestones-step-${m.milestoneKey}`} style={{ display: "flex", gap: 14 }}>
                {/* Timeline column */}
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center",
                  flexShrink: 0, width: 30 }}>
                  <div
                    onClick={() => !m.completedAt && setExpanded(isExpanded ? null : m.id)}
                    style={{
                      width: 28, height: 28, borderRadius: "50%",
                      background: state === 'upcoming' ? HZ.surface : color,
                      border: `2px solid ${color}`,
                      display: "flex", alignItems: "center", justifyContent: "center",
                      color: state === 'upcoming' ? HZ.textMuted : HZ.chipText,
                      fontSize: state === 'completed' || state === 'overdue' ? 12 : 14,
                      fontWeight: 700, flexShrink: 0,
                      cursor: state !== 'completed' ? "pointer" : "default",
                      boxShadow: state === 'current' ? `0 0 0 5px ${color}22` : "none",
                      lineHeight: 1,
                    }}>
                    {state === 'completed' ? <IconCheck size={13} /> : state === 'overdue' ? "!" :
                      MILESTONE_ICONS[m.milestoneKey] ? <AnyIcon icon={MILESTONE_ICONS[m.milestoneKey]} size={13} /> : m.sequenceOrder}
                  </div>
                  {!isLast && (
                    <div style={{ width: 2, flex: 1, minHeight: 28,
                      background: m.completedAt ? HZ.good : HZ.border, opacity: .45 }} />
                  )}
                </div>

                {/* Content column */}
                <div style={{ flex: 1, paddingBottom: isLast ? 8 : 24 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 2,
                    cursor: state !== 'completed' ? "pointer" : "default" }}
                    onClick={() => !m.completedAt && setExpanded(isExpanded ? null : m.id)}>
                    <span style={{ fontFamily: HZ_BODY, fontSize: 13,
                      fontWeight: state === 'current' ? 700 : 500,
                      color: state === 'upcoming' ? HZ.textMuted : HZ.text }}>
                      {m.label}
                    </span>
                    {state === 'current' && <Badge variant="info" size={10}>Current</Badge>}
                    {state === 'overdue' && <Badge variant="danger" size={10}>Overdue</Badge>}
                  </div>

                  {/* The DCSA events that complete it (phase 6): what the carrier, or a container event, has to report. */}
                  {m.dcsaEvents && (
                    <div data-testid={`shipment-milestones-step-${m.milestoneKey}-dcsa`} style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "3px 0 4px" }}>
                      {(m.dcsaEvents.length ? m.dcsaEvents.map(d => d.label) : ["Completed by hand"]).map(l => (
                        <span key={l} style={{ fontFamily: HZ_BODY, fontSize: 10.5, padding: "1px 8px", borderRadius: 999,
                          border: `1px solid ${HZ.borderStrong}`, color: HZ.textMuted }}>{l}</span>
                      ))}
                    </div>
                  )}

                  {/* Sub-info line */}
                  <div style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted, display: "flex", gap: 8 }}>
                    {m.completedAt && (
                      <span>Completed {fmtCompleted(m.completedAt)}{m.completedBy ? ` · ${m.completedBy}` : ""}</span>
                    )}
                    {!m.completedAt && m.estimatedDate && (
                      <span style={{ color: state === 'overdue' ? HZ.crit : HZ.textMuted }}>
                        Est. {m.estimatedDate}
                      </span>
                    )}
                    {m.note && <span>{m.note}</span>}
                  </div>

                  {/* Expanded edit form */}
                  {isExpanded && !m.completedAt && (
                    <div style={{ marginTop: 10, padding: "12px 14px",
                      background: HZ.bg, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 8,
                      display: "flex", flexDirection: "column", gap: 10 }}>
                      <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
                        <div>
                          <div style={{ fontFamily: HZ_BODY, fontSize: 10, fontWeight: 600, color: HZ.textMuted,
                            marginBottom: 4, textTransform: "uppercase", letterSpacing: ".06em" }}>
                            Estimated Date
                          </div>
                          <input type="date"
                            data-testid={`shipment-milestones-step-${m.milestoneKey}-date-input`}
                            value={f.estimatedDate ?? m.estimatedDate}
                            onChange={e => setFields(prev => ({ ...prev, [m.id]: { ...prev[m.id], estimatedDate: e.target.value } }))}
                            style={{ fontFamily: HZ_MONO, fontSize: 12, padding: "5px 8px", borderRadius: 6,
                              border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, background: HZ.surface, color: HZ.text, outline: "none" }} />
                        </div>
                        <div style={{ flex: 1, minWidth: 140 }}>
                          <div style={{ fontFamily: HZ_BODY, fontSize: 10, fontWeight: 600, color: HZ.textMuted,
                            marginBottom: 4, textTransform: "uppercase", letterSpacing: ".06em" }}>
                            Note
                          </div>
                          <input type="text"
                            data-testid={`shipment-milestones-step-${m.milestoneKey}-note-input`}
                            value={f.note ?? m.note}
                            onChange={e => setFields(prev => ({ ...prev, [m.id]: { ...prev[m.id], note: e.target.value } }))}
                            placeholder="Optional note…"
                            style={{ fontFamily: HZ_BODY, fontSize: 12, padding: "5px 8px", borderRadius: 6,
                              border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, background: HZ.surface, color: HZ.text,
                              outline: "none", width: "100%", boxSizing: "border-box" }} />
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <Btn id={`shpmiles-step-${m.milestoneKey}-save-btn`} data-testid={`shipment-milestones-step-${m.milestoneKey}-save-btn`} size="sm" onClick={() => handleSaveFields(m)} disabled={isBusy}>
                          {isBusy ? "Saving…" : "Save"}
                        </Btn>
                        <Btn id={`shpmiles-step-${m.milestoneKey}-complete-btn`} data-testid={`shipment-milestones-step-${m.milestoneKey}-complete-btn`} size="sm" variant="success" onClick={() => handleToggleComplete(m)} disabled={isBusy}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><IconCheck size={12} />Mark Complete</span>
                        </Btn>
                        <button type="button" onClick={() => setExpanded(null)}
                          data-testid={`shipment-milestones-step-${m.milestoneKey}-cancel-btn`}
                          style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted,
                            background: "none", border: "none", cursor: "pointer" }}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Undo for completed */}
                  {m.completedAt && (
                    <button id={`shpmiles-step-${m.milestoneKey}-undo-btn`} data-testid={`shipment-milestones-step-${m.milestoneKey}-undo-btn`} type="button" onClick={() => handleToggleComplete(m)} disabled={isBusy}
                      style={{ marginTop: 3, fontFamily: HZ_BODY, fontSize: 10, color: HZ.textMuted,
                        background: "none", border: "none", cursor: "pointer", padding: 0 }}>
                      {isBusy ? "Undoing…" : "↩ Undo"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
};

// ─── Container Events Stepper ─────────────────────────────────────────────────
// Reuses MilestonePanel's state-coloring palette and progress-bar idiom, but is a
// separate component rather than a literal reuse of MilestonePanel itself:
// container_events is per-container (a shipment with N containers has N independent
// lifecycle timelines, each potentially at a different point), unlike
// shipment_milestones' single shipment-wide linear sequence that MilestonePanel's
// "current = first incomplete row" logic assumes. Rendered once per container, in a
// compact horizontal strip rather than MilestonePanel's vertical layout, since N of
// these stack on the page. No "overdue" state — container_events has no due-date
// field to compare against (unlike shipment_milestones.estimatedDate).
const ContainerEventsStepper = ({ container }) => {
  const [events, setEvents] = useState(null);

  useEffect(() => {
    api.containers.events(container.shipmentId, container.id).then(setEvents).catch(() => setEvents([]));
  }, [container.id]);

  const stateColor = st => ({ completed: HZ.good, current: HZ.cyan, upcoming: HZ.textFaint }[st]);

  if (events === null) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 8, color: HZ.textMuted,
        fontFamily: HZ_BODY, fontSize: 12, padding: "8px 0" }}>
        <Spinner size="sm" /> Loading…
      </div>
    );
  }

  const loggedTypes = new Set(events.map(e => e.eventType));
  const firstIncompleteIdx = CONTAINER_EVENT_TYPES.findIndex(t => !loggedTypes.has(t));
  const stepState = (type, idx) => loggedTypes.has(type) ? 'completed' : idx === firstIncompleteIdx ? 'current' : 'upcoming';
  const completedCount = CONTAINER_EVENT_TYPES.filter(t => loggedTypes.has(t)).length;
  const progress = Math.round((completedCount / CONTAINER_EVENT_TYPES.length) * 100);

  return (
    <div id={`shpmiles-ctrstepper-${container.id}`} data-testid={`shipment-milestones-container-stepper-${container.id}`} style={{ marginBottom: 18, paddingBottom: 18, borderBottom: `1px solid ${HZ.border}` }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <span style={{ fontFamily: HZ_MONO, fontSize: 12, fontWeight: 700, color: HZ.text }}>
          {container.containerNumber || container.id}
        </span>
        <span style={{ fontFamily: HZ_MONO, fontSize: 10, color: HZ.textMuted }}>{completedCount}/{CONTAINER_EVENT_TYPES.length} complete</span>
      </div>
      <div style={{ height: 4, background: HZ.border, borderRadius: 2, overflow: "hidden", marginBottom: 12 }}>
        <div style={{ height: "100%", width: `${progress}%`, background: HZ.gradCyan, transition: "width .3s ease", borderRadius: 2 }} />
      </div>
      <div style={{ display: "flex", gap: 4 }}>
        {CONTAINER_EVENT_TYPES.map((type, idx) => {
          const state = stepState(type, idx);
          const color = stateColor(state);
          return (
            <div key={type} title={type} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4, minWidth: 0 }}>
              <div style={{
                width: 22, height: 22, borderRadius: "50%", flexShrink: 0,
                background: state === 'upcoming' ? HZ.surface : color,
                border: `2px solid ${color}`,
                display: "flex", alignItems: "center", justifyContent: "center",
                color: state === 'upcoming' ? HZ.textMuted : HZ.chipText,
                fontSize: 10, fontWeight: 700, lineHeight: 1,
                boxShadow: state === 'current' ? `0 0 0 4px ${color}22` : "none",
              }}>
                {state === 'completed' ? <IconCheck size={11} /> : idx + 1}
              </div>
              <span style={{ fontFamily: HZ_BODY, fontSize: 9, color: HZ.textMuted, textAlign: "center",
                lineHeight: 1.2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", width: "100%" }}>
                {type}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const ContainerEventsSteppers = ({ shipment, containers }) => {
  const ctrs = containers.filter(c => c.shipmentId === shipment.id);
  useHorizonFonts();
  if (ctrs.length === 0) return null;
  return (
    <div id="shpmiles-ctrsteppers" data-testid="shipment-milestones-container-steppers" style={{ background: HZ.surface, backdropFilter: "blur(20px)", borderRadius: 12, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, padding: "18px 20px", marginTop: 20 }}>
      <div style={{ fontFamily: HZ_DISPLAY, fontSize: 15, fontWeight: 800, color: HZ.text, marginBottom: 16 }}>
        Container Events
      </div>
      {ctrs.map(c => <ContainerEventsStepper key={c.id} container={c} />)}
    </div>
  );
};

// ─── Operational Accounting ───────────────────────────────────────────────────

const CURRENCIES   = ["USD", "EUR", "GBP", "CNY", "SGD", "JPY", "AED", "CHF"];

const marginColor  = pct => pct == null ? T.textMuted : pct >= 20 ? T.success : pct >= 10 ? T.warning : T.danger;
const marginVariant = pct => pct == null ? "default" : pct >= 20 ? "success" : pct >= 10 ? "warning" : "danger";

const fmtUsd = v => v == null ? "—" : `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const CostLineForm = ({ init = {}, fxRates = {}, containers = [], lockType = null, shipment = null, onSave, onSaveAndMirror, onCancel }) => {
  const [type,         setType]         = useState(lockType || init.type || "BUY");
  const [chargeCode,   setChargeCode]   = useState(init.chargeCode   || "Ocean Freight");
  const [currency,     setCurrency]     = useState(init.currency     || "USD");
  const [amount,       setAmount]       = useState(init.amount       != null ? String(init.amount) : "");
  const [exchangeRate, setExchangeRate] = useState(init.exchangeRate != null ? String(init.exchangeRate) : "1");
  const [vatRate,      setVatRate]      = useState(init.vatRate      != null ? String(init.vatRate) : "0");
  const [vatTreatment, setVatTreatment] = useState(init.vatTreatment || "standard");
  const [notes,        setNotes]        = useState(init.notes        || "");
  const [containerId,  setContainerId]  = useState(init.containerId  || "");
  const [paymentIndicator, setPaymentIndicator] = useState(init.paymentIndicator || "Prepaid");
  // Once the shipment is split (§8.52) a line's Prepaid/Collect is its category's payment term; the server sets it the
  // same way, so the field only shows it.
  const splitTerms = shipment?.paymentTerms ? paymentTermsOf(shipment) : null;
  const splitCategory = splitTerms ? paymentCategoryOf({ chargeCode, chargeSide: init.chargeSide || "", source: init.source || "manual" }) : null;
  const splitMark = splitCategory ? (splitTerms.categories[splitCategory].term === "COL" ? "Collect" : "Prepaid") : null;
  const cpi = splitMark || paymentIndicator;
  const [saving, setSaving] = useState(false);
  const isEdit = !!init.id;

  // Guards against a double-submit: onSave/onSaveAndMirror are async (they await the create/
  // update API call before the parent closes this modal), and with no visible feedback in that
  // window, a second click before the request resolves fired a second create — found live as
  // "added one cost line, got two". disabled+"Saving…" below block the click; this catches any
  // race the disabled attribute doesn't (e.g. a click already in flight when it re-renders).
  const submit = async fn => {
    if (saving) return;
    setSaving(true);
    try { await fn(); } finally { setSaving(false); }
  };

  // Auto-fill exchange rate when currency changes (rates are FROM USD: 1 USD = X ccy)
  const handleCurrency = c => {
    setCurrency(c);
    if (c === "USD") { setExchangeRate("1"); return; }
    const rate = fxRates[c];
    if (rate) setExchangeRate(String(Math.round((1 / rate) * 100000) / 100000));
  };

  // K1: the charge is a name from the Charge Codes list (the picker never hands over anything else); a line's own name stays
  // valid while it is on the list, retired or not. Until the list is in, the server's check is the only one.
  const { rows: chargeRows, loaded: chargesLoaded } = useChargeCodes();
  const chargeIdx = useMemo(() => chargeIndexOf(chargeRows), [chargeRows]);
  const keepsOwnName = isEdit && chargeCode === init.chargeCode && (lockType || type) === init.type && chargeIsListed(chargeIdx, chargeCode);
  const chargeOk = !!chargeCode && (!chargesLoaded || keepsOwnName || !!chargeCheckTyped(chargeIdx, chargeCode, { type: lockType || type }).ok);

  const amtNum  = parseFloat(amount)       || 0;
  const rateNum = parseFloat(exchangeRate) || 1;
  // A zero-rated / reverse-charged / exempt line never carries a rate — the server forces it to 0
  // too; mirrored here so the preview can't show VAT the saved line won't have.
  const vatNum  = vatTreatment === "standard" ? (parseFloat(vatRate) || 0) : 0;
  const amtUsd  = Math.round(amtNum * rateNum * 100) / 100;
  const vatUsd  = Math.round(amtUsd * vatNum / 100 * 100) / 100;
  const valid   = amtNum > 0 && chargeOk;

  // Leaving the page with the line changed (validation phase 3): saved as Add Line / Save Changes saves it (no mirror);
  // without an amount the page stays. onSave answers true once saved (both accounting pages).
  const fields = { type, chargeCode, currency, amount, exchangeRate, vatRate, vatTreatment, notes, containerId, paymentIndicator };
  const startFields = useRef(JSON.stringify(fields));
  const lineWord = (lockType || type) === "SELL" ? "Invoice line" : "Cost line";
  useUnsavedChanges({
    id: "cost-line-form", label: isEdit ? lineWord : `New ${lineWord.toLowerCase()}`,
    isDirty: () => JSON.stringify(fields) !== startFields.current,
    save: async () => {
      if (!valid) return { ok: false, error: !chargeOk ? "the charge needs a name from the Charge Codes list, or Cancel" : "an amount above 0 is needed to save it, or Cancel" };
      const ok = await onSave({ type, chargeCode, currency, amount: amtNum, exchangeRate: rateNum, vatRate: vatNum, vatTreatment, notes, containerId, paymentIndicator: cpi });
      return ok === false ? { ok: false, shown: true, error: "it wasn't saved" } : { ok: true };
    },
    reveal: () => revealElement(document.querySelector('[data-testid="costline-form"]')),
  });

  const lbl = { fontFamily: HZ_BODY, fontSize: 11, fontWeight: 600, color: HZ.textMuted,
    textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 4 };
  const inp = { fontFamily: HZ_BODY, fontSize: 14, color: HZ.text, background: HZ.bg,
    border: `1px solid ${HZ.border}`, borderRadius: 8, padding: "7px 12px",
    outline: "none", width: "100%", boxSizing: "border-box" };

  return (
    <div data-testid="costline-form" style={{ display: "flex", flexDirection: "column", gap: 14, padding: "4px 0" }}>
      <div style={{ display: "grid", gridTemplateColumns: lockType ? "1fr" : "1fr 1fr", gap: 12 }}>
        {!lockType && (
          <div>
            <div style={lbl}>Type</div>
            <select value={type} onChange={e => setType(e.target.value)} style={inp}>
              <option value="BUY">BUY (Cost)</option>
              <option value="SELL">SELL (Revenue)</option>
            </select>
          </div>
        )}
        <div>
          <label htmlFor="costline-charge" style={{ ...lbl, display: "block" }}>Charge</label>
          <ChargeCodePicker id="costline-charge" testId="costline-charge" value={chargeCode} onChange={setChargeCode}
            type={lockType || type} keep={isEdit ? init.chargeCode || "" : ""} inputStyle={inp} />
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
        <div>
          <div style={lbl}>Currency</div>
          <select value={currency} onChange={e => handleCurrency(e.target.value)} style={inp}>
            {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <div style={lbl}>Amount</div>
          <input type="number" min="0" step="0.01" value={amount}
            onChange={e => setAmount(e.target.value)} placeholder="0.00" style={inp} autoFocus={!isEdit} />
        </div>
        <div>
          <div style={lbl}>Exchange Rate → USD</div>
          <input type="number" min="0.000001" step="0.0001" value={exchangeRate}
            onChange={e => setExchangeRate(e.target.value)} style={inp} />
        </div>
      </div>
      {currency !== "USD" && (
        <div style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.textMuted }}>
          ≈ {fmtUsd(amtUsd)} USD at rate {rateNum}
        </div>
      )}
      {/* Both directions: output VAT on a SELL line (charged to the customer), input VAT on a
          BUY line (paid to a vendor, reclaimable) — the VAT Liability report nets one against the
          other. BUY lines used to have no VAT field at all. */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 2fr", gap: 12, alignItems: "end" }}>
        <div>
          <div style={lbl}>VAT Treatment</div>
          <select id="costline-vat-treatment" value={vatTreatment} onChange={e => setVatTreatment(e.target.value)} style={inp}>
            <option value="standard">Standard</option>
            <option value="zero_rated">Zero-rated</option>
            <option value="reverse_charge">Reverse charge</option>
            <option value="exempt">Exempt</option>
          </select>
        </div>
        <div>
          <div style={lbl}>{type === "SELL" ? "Output VAT (%)" : "Input VAT (%)"}</div>
          <input id="costline-vat-rate" type="number" min="0" max="100" step="0.1"
            value={vatTreatment === "standard" ? vatRate : "0"}
            disabled={vatTreatment !== "standard"}
            onChange={e => setVatRate(e.target.value)} placeholder="0"
            style={{ ...inp, ...(vatTreatment !== "standard" ? { opacity: 0.5, cursor: "not-allowed" } : {}) }} />
        </div>
        <div style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.textMuted, paddingBottom: 9 }}>
          {vatTreatment === "reverse_charge"
            ? (type === "SELL" ? "Customer accounts for the VAT — noted on the invoice" : "You self-assess this VAT")
            : vatTreatment === "zero_rated" ? "Taxable at 0% — still reported"
            : vatTreatment === "exempt" ? "Outside VAT — reported separately"
            : vatNum > 0 ? `VAT: ${fmtUsd(vatUsd)} — Total incl. VAT: ${fmtUsd(amtUsd + vatUsd)}` : ""}
        </div>
      </div>
      {containers.length > 0 && (
        <div>
          <div style={lbl}>Container <span style={{ fontWeight: 400, color: HZ.textMuted, textTransform: "none", letterSpacing: 0 }}>(optional — leave blank for shipment-level)</span></div>
          <select value={containerId} onChange={e => setContainerId(e.target.value)} style={inp}>
            <option value="">— All containers / shipment-level —</option>
            {containers.map(c => {
              const label = c.containerNumber
                ? `${c.containerNumber}${c.size || c.type ? ` (${c.size}${c.type})` : ''}`
                : `(${c.size || ""}${c.type || ""})`;
              return <option key={c.id} value={c.id}>{label}</option>;
            })}
          </select>
        </div>
      )}
      <div>
        <div style={lbl}>Notes</div>
        <input value={notes} onChange={e => setNotes(e.target.value)}
          placeholder="Optional notes…" style={inp} />
      </div>
      <div>
        <div style={lbl}>Carrier Payment Indicator (CPI)</div>
        <select value={cpi} onChange={e => setPaymentIndicator(e.target.value)} style={{ ...inp, ...(splitMark ? { opacity: 0.7, cursor: "not-allowed" } : {}) }}
          disabled={!!splitMark} data-testid="costline-cpi">
          <option value="Prepaid">Prepaid — paid at origin</option>
          <option value="Collect">Collect — paid at destination</option>
        </select>
        {splitMark && (
          <div data-testid="costline-cpi-follows" style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted, marginTop: 4 }}>
            Set by the payment terms on Carrier Booking ({PAYMENT_CATEGORIES.find(c => c.id === splitCategory)?.label}: {splitMark}).
          </div>
        )}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
        <Btn variant="secondary" onClick={onCancel} disabled={saving}>Cancel</Btn>
        <Btn variant="secondary"
          onClick={() => submit(() => onSaveAndMirror({ type, chargeCode, currency, amount: amtNum, exchangeRate: rateNum, vatRate: vatNum, vatTreatment, notes, containerId, paymentIndicator: cpi }))}
          disabled={!valid || saving}
          title={`Save this line and create a mirrored ${type === "BUY" ? "SELL" : "BUY"} line with the same values`}>
          {saving ? "Saving…" : `⇄ Mirror as ${type === "BUY" ? "SELL" : "BUY"}`}
        </Btn>
        <Btn onClick={() => submit(() => onSave({ type, chargeCode, currency, amount: amtNum, exchangeRate: rateNum, vatRate: vatNum, vatTreatment, notes, containerId, paymentIndicator: cpi }))} disabled={!valid || saving}>
          {saving ? "Saving…" : (isEdit ? "Save Changes" : "Add Line")}
        </Btn>
      </div>
    </div>
  );
};

const CL_FIELD_LABELS = {
  type: "Type", charge_code: "Charge Code", currency: "Currency",
  amount: "Amount", exchange_rate: "Exchange Rate", notes: "Notes", container_id: "Container",
};

export const CostLineHistoryModal = ({ shipmentId, onClose }) => {
  const [events,    setEvents]    = useState([]);
  const [lineIndex, setLineIndex] = useState({});
  const [loading,   setLoading]   = useState(true);
  const [filter,    setFilter]    = useState(new Set(["CREATED","IMPORTED","UPDATED","DELETED","GENERATED","CONFIRMED","AUTO_REMOVED","ACTUALIZED","POSTED","ADJUSTED"]));

  useEffect(() => {
    Promise.all([api.costLines.events(shipmentId), api.costLines.list(shipmentId)])
      .then(([evts, lines]) => {
        setEvents(evts);
        setLineIndex(Object.fromEntries(lines.map(l => [l.id, l])));
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [shipmentId]);

  const toggleFilter = t =>
    setFilter(prev => { const s = new Set(prev); s.has(t) ? s.delete(t) : s.add(t); return s; });

  const visible = events.filter(e => filter.has(e.event_type));

  const evtColor = t => ({
    CREATED: HZ.good, IMPORTED: HZ.info, UPDATED: HZ.warn, DELETED: HZ.crit,
    GENERATED: HZ.info, CONFIRMED: HZ.good, AUTO_REMOVED: HZ.warn,
    ACTUALIZED: HZ.info, POSTED: HZ.textMuted, ADJUSTED: HZ.warn,
  }[t] || HZ.textMuted);

  // Cost/invoice lines show their charge code; generated invoice documents (a different
  // entity_type sharing this same history feed) show their doc type + scope instead.
  const resolveLabel = ev => {
    try {
      const m = JSON.parse(ev.meta || "{}");
      if (ev.entity_type === "document") {
        const scope = m.containerId ? `Container ${m.containerId}` : "Consolidated";
        return `${m.docType || "Doc"} — ${scope}`;
      }
      if (m.chargeCode) return m.chargeCode;
    } catch {}
    return lineIndex[ev.entity_id]?.chargeCode || ev.entity_id;
  };

  const fmtVal = (field, val) => {
    if (val == null || val === "") return "—";
    if (field === "amount" || field === "exchange_rate") return Number(val).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
    return String(val);
  };

  const exportCsv = () => {
    const rows = [["Time","Event","Item","Field","Old Value","New Value","ID"]];
    visible.forEach(e => rows.push([
      e.created_at, e.event_type, resolveLabel(e),
      CL_FIELD_LABELS[e.field] || e.field || "",
      fmtVal(e.field, e.old_value), fmtVal(e.field, e.new_value), e.entity_id,
    ]));
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g,'""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `cost-line-history-${shipmentId}.csv`;
    a.click();
  };

  const th = { fontFamily: HZ_BODY, fontSize: 10, fontWeight: 600, color: HZ.textMuted,
    textTransform: "uppercase", letterSpacing: ".07em" };

  const TYPE_LABELS = {
    CREATED: "Created", IMPORTED: "Imported", UPDATED: "Updated", DELETED: "Deleted",
    GENERATED: "Generated", CONFIRMED: "Confirmed", AUTO_REMOVED: "Auto-removed",
    ACTUALIZED: "Actualized", POSTED: "Posted", ADJUSTED: "Adjusted",
  };
  const ALL_TYPES = ["CREATED","IMPORTED","UPDATED","DELETED","GENERATED","CONFIRMED","AUTO_REMOVED","ACTUALIZED","POSTED","ADJUSTED"];

  return (
    <Modal title={`Accounting History — ${shipmentId}`} onClose={onClose} width={860}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>

        {/* Toolbar */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted }}>Show:</span>
            {ALL_TYPES.map(t => (
              <button key={t} type="button"
                onClick={() => toggleFilter(t)}
                style={{ fontFamily: HZ_BODY, fontSize: 11, borderRadius: 7, padding: "3px 10px", cursor: "pointer",
                  border: `1px solid ${filter.has(t) ? evtColor(t) : HZ.border}`,
                  background: filter.has(t) ? `${evtColor(t)}22` : "none",
                  color: filter.has(t) ? evtColor(t) : HZ.textMuted }}>
                {TYPE_LABELS[t]}
              </button>
            ))}
          </div>
          <button type="button" onClick={exportCsv}
            style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted, background: "none",
              border: `1px solid ${HZ.border}`, borderRadius: 7, padding: "4px 12px", cursor: "pointer",
              display: "inline-flex", alignItems: "center", gap: 4 }}>
            <IconArrowDown size={11} />CSV
          </button>
        </div>

        {/* Table */}
        {loading ? (
          <div style={{ padding: 24, textAlign: "center", fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted }}>Loading…</div>
        ) : visible.length === 0 ? (
          <div style={{ padding: 24, textAlign: "center", fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted, fontStyle: "italic" }}>
            No events recorded yet.
          </div>
        ) : (
          <div style={{ border: `1px solid ${HZ.border}`, borderRadius: 8, overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", padding: "6px 16px",
              background: HZ.bg, borderBottom: `1px solid ${HZ.border}` }}>
              <div style={{ ...th, width: 150, flexShrink: 0 }}>Time</div>
              <div style={{ ...th, width: 100, flexShrink: 0 }}>Event</div>
              <div style={{ ...th, flex: 1 }}>Item</div>
              <div style={{ ...th, width: 110, flexShrink: 0 }}>Field</div>
              <div style={{ ...th, width: 130, flexShrink: 0 }}>Old Value</div>
              <div style={{ ...th, width: 130, flexShrink: 0 }}>New Value</div>
            </div>
            <div style={{ maxHeight: 460, overflowY: "auto" }}>
              {visible.map(ev => {
                const charge = resolveLabel(ev);
                const fieldLabel = CL_FIELD_LABELS[ev.field] || ev.field || null;
                const isUpdate = ev.event_type === "UPDATED";
                return (
                  <div key={ev.id}
                    style={{ display: "flex", alignItems: "center", padding: "9px 16px",
                      borderBottom: `1px solid ${HZ.border}` }}
                    onMouseEnter={e => e.currentTarget.style.background = HZ.surface2}
                    onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                    <div style={{ width: 150, flexShrink: 0, fontFamily: HZ_MONO, fontSize: 10, color: HZ.textMuted }}>
                      {new Date(ev.created_at).toLocaleString("en-GB", { day: "2-digit", month: "short",
                        year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                    </div>
                    <div style={{ width: 100, flexShrink: 0 }}>
                      <span style={{ fontFamily: HZ_BODY, fontSize: 10, fontWeight: 600,
                        color: evtColor(ev.event_type),
                        background: `${evtColor(ev.event_type)}22`,
                        borderRadius: 6, padding: "2px 7px" }}>
                        {TYPE_LABELS[ev.event_type] || ev.event_type}
                      </span>
                    </div>
                    <div style={{ flex: 1, fontFamily: HZ_BODY, fontSize: 12, color: HZ.text,
                      overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{charge}</div>
                    <div style={{ width: 110, flexShrink: 0, fontFamily: HZ_BODY, fontSize: 11,
                      color: isUpdate ? HZ.text : HZ.textMuted }}>
                      {fieldLabel || (isUpdate ? "—" : "")}
                    </div>
                    <div style={{ width: 130, flexShrink: 0, fontFamily: HZ_MONO, fontSize: 11,
                      color: HZ.crit, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {isUpdate ? fmtVal(ev.field, ev.old_value) : ""}
                    </div>
                    <div title={ev.event_type === "AUTO_REMOVED" ? "No charge lines remained for this invoice's scope, so it was removed automatically" : undefined}
                      style={{ width: 130, flexShrink: 0, fontFamily: HZ_MONO, fontSize: 11,
                      color: isUpdate ? HZ.good : HZ.textMuted,
                      overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {isUpdate ? fmtVal(ev.field, ev.new_value) : (
                        ev.event_type === "CREATED"      ? "Manual entry" :
                        ev.event_type === "IMPORTED"     ? "From contract" :
                        ev.event_type === "DELETED"      ? "Removed" :
                        ev.event_type === "GENERATED"    ? "Invoice generated" :
                        ev.event_type === "CONFIRMED"    ? "Marked confirmed" :
                        ev.event_type === "AUTO_REMOVED" ? "Orphaned, removed" :
                        ev.event_type === "ACTUALIZED"   ? "Actual amount recorded" :
                        ev.event_type === "POSTED"       ? "Posted — locked" :
                        ev.event_type === "ADJUSTED"     ? "Adjustment posted" : ""
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {!loading && visible.length > 0 && (
          <div style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted, textAlign: "right" }}>
            {visible.length} event{visible.length !== 1 ? "s" : ""}
          </div>
        )}
      </div>
    </Modal>
  );
};

// Single cost-line row — shared by the Cost Entry / Invoice Entry pages' full tables (their
// only two real consumers; `showActions` is always true in practice today, kept as a prop for
// shape-compatibility). Now a real <tr>/<td> row on Trade Horizon (HZ) tokens (Accounting Tabs
// Restyle, approved mockup https://claude.ai/artifact/25ygL745mmMfvYWBXZWoAE) — Badge/ActionMenu
// (both hardcoded to the base app's T tokens and shared with ~30 other pages app-wide) are
// swapped for inline HZ-styled pills and individual icon buttons rather than touched, so this
// restyle stays scoped to Accounting and can't leak into anything else using those primitives.
// TKT-83O41G status pill — accrued (default, no pill needed) is the unmarked state;
// actualized/posted get a small pill so a glance at the list shows what's still an estimate vs
// what's been reconciled against a real invoice or pushed to GL.
// Functions, not plain objects — HZ is a live-mutated object (App.jsx's theme toggle calls
// applyHzTheme in place, no reload), so a plain object built from HZ.* at module load would
// freeze whichever theme was active at import and never follow a later toggle.
const costLineStatusStyle = status => ({
  actualized: { label: "Actualized", color: HZ.info },
  posted:     { label: "Posted",     color: HZ.textMuted },
}[status]);
const costLineTypeColor = type => ({ SELL: HZ.cyan, BUY: HZ.violet }[type]);

// K1 (answer 1, 14 B; mockup XV6vQpWD "K1 · Cost Entry"): a line whose name isn't on the Charge Codes list, flagged on the line
// and corrected there, one line at a time: a name from the list (the list's suggestion picked already), then Correct. Only the
// name changes; a posted line or one on an issued invoice too (the invoice stays as issued, History keeps the old name).
// onCorrect(name) → a promise; without it (no edit rights) the flag and the reason show, nothing to pick.
const CostLineCorrection = ({ line: l, onCorrect }) => {
  const { rows } = useChargeCodes();
  const options = chargePickable(rows, l.type);
  const [pick, setPick] = useState(l.chargeSuggest || "");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setPick(l.chargeSuggest || ""); }, [l.id, l.chargeSuggest]);
  const groups = [...new Set(options.map(o => o.group || "Other"))];
  const why = l.chargeSuggest ? `The list suggests ${l.chargeSuggest}.`
    : "Not on the list: an admin or trade manager adds it in Master Data → Charge Codes, or pick Other.";
  const kept = l.billedOn ? ` Already on ${l.billedOn.kind === "statement" ? `statement ${l.billedOn.id}` : (l.billedOn.label || l.billedOn.id)}: it stays as issued; History keeps "${l.chargeCode}".`
    : l.status === "posted" ? ` Posted: only the name changes, the amount stays; History keeps "${l.chargeCode}".` : "";
  const run = async () => { if (!pick || busy) return; setBusy(true); try { await onCorrect(pick); } finally { setBusy(false); } };
  return (
    <div data-testid={`costline-${l.id}-correction`} style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6, minWidth: 260 }}>
      {onCorrect && (
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <select data-testid={`costline-${l.id}-correct-pick`} aria-label={`Pick a name for ${l.chargeCode}`} value={pick} onChange={e => setPick(e.target.value)}
            style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text, background: HZ.bg, border: `1px solid ${HZ.border}`, borderRadius: 8, padding: "5px 8px", minWidth: 200 }}>
            <option value="">Pick from the list…</option>
            {groups.map(g => (
              <optgroup key={g} label={g}>
                {options.filter(o => (o.group || "Other") === g).map(o => <option key={o.code} value={o.name}>{o.code} · {o.name}</option>)}
              </optgroup>
            ))}
          </select>
          <button type="button" data-testid={`costline-${l.id}-correct-btn`} onClick={run} disabled={!pick || busy}
            style={{ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600, borderRadius: 999, padding: "4px 12px", whiteSpace: "nowrap",
              background: HZ.tint, color: HZ.cyan, border: `1px solid color-mix(in srgb, ${HZ.cyan} 45%, transparent)`,
              cursor: !pick || busy ? "not-allowed" : "pointer", opacity: !pick || busy ? 0.5 : 1 }}>
            {busy ? "Correcting…" : "Correct"}
          </button>
        </div>
      )}
      <span style={{ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textMuted, lineHeight: 1.45, whiteSpace: "normal" }}>{why}{kept}</span>
    </div>
  );
};

// office: { key, code } — the line's responsible office once the shipment is split (the office split, §8.52).
// onCorrect(name): K1's correction of a line whose name isn't on the Charge Codes list (CostLineCorrection above).
export const CostLineRow = ({ line: l, containers = [], showActions = false, onEdit, onDelete, onActualize, onPost, onAdjust, onCorrect, office = null }) => {
  const flagged = !!l.chargeOffList;
  const ctr = l.containerId ? containers.find(c => c.id === l.containerId) : null;
  const ctrLabel = ctr ? (ctr.containerNumber || `(${ctr.size || ""}${ctr.type || ""})`) : null;
  // Mirror direction is derived from the line's own type, not stored separately: a
  // SELL line tagged 'mirror' was created BY mirroring a BUY line (Cost Entry), and
  // vice versa — that's the only way a mirrored line comes into existence.
  const src = l.source === "contract" && l.modifiedAt ? { label: "Contract (Modified)", color: HZ.warn }
    : l.source === "contract" ? { label: "Contract", color: HZ.info }
    : l.source === "mirror" ? { label: l.type === "SELL" ? "Mirrored ← Cost Entry" : "Mirrored ← Invoice Entry", color: HZ.violet }
    : l.source === "automated" ? { label: "Automated", color: HZ.good }
    : l.source === "principal_default" ? { label: "CCD", title: "Charge Cost Default", color: HZ.cyan }
    : l.source === "reversal" ? { label: "Reversal", color: HZ.crit }
    : l.source === "adjustment" ? { label: "Adjustment", color: HZ.warn }
    : l.source === "merchant_haulage" ? { label: "Merchant's Haulage", color: HZ.amber }
    : { label: "Manual", color: HZ.textMuted };
  const statusStyle = l.status && l.status !== "accrued" ? costLineStatusStyle(l.status) : null;
  const iconBtnStyle = { width: 22, height: 22, borderRadius: 6, border: `1px solid ${HZ.border}`,
    background: HZ.surface2, color: HZ.textMuted, display: "flex", alignItems: "center", justifyContent: "center",
    cursor: "pointer", flexShrink: 0, fontFamily: HZ_MONO, fontSize: 11, padding: 0 };

  return (
    <tr id={`costline-${l.id}-row`} data-testid={flagged ? "costline-flagged" : undefined}
      style={{ borderBottom: `1px solid ${HZ.border}`, verticalAlign: flagged ? "top" : undefined,
        background: flagged ? `color-mix(in srgb, ${HZ.warn} 7%, transparent)` : undefined }}>
      {/* Type */}
      <td style={{ padding: showActions ? "9px 14px" : "8px 14px", boxShadow: flagged ? `inset 3px 0 0 ${HZ.warn}` : undefined }}>
        <span style={{ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".03em",
          color: costLineTypeColor(l.type), background: costLineTypeColor(l.type) + "22",
          borderRadius: 4, padding: "2px 7px", whiteSpace: "nowrap" }}>{l.type}</span>
      </td>
      {/* Charge */}
      <td style={{ padding: "9px 14px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <span style={{ fontFamily: flagged ? HZ_MONO : HZ_BODY, fontSize: 12.5, fontWeight: flagged ? 700 : undefined, color: HZ.text,
            overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.chargeCode}</span>
          {flagged && (
            <span data-testid={`costline-${l.id}-off-list`} style={{ fontFamily: HZ_MONO, fontSize: 9, fontWeight: 700, letterSpacing: ".04em", textTransform: "uppercase",
              color: HZ.warn, background: HZ.warnBg, border: `1px solid color-mix(in srgb, ${HZ.warn} 40%, transparent)`,
              borderRadius: 4, padding: "1px 6px", whiteSpace: "nowrap", flexShrink: 0 }}>Not on the list</span>
          )}
          {office && (
            <span data-testid={`cost-line-office-${l.id}`} title="The office this line belongs to (Carrier Booking → Payment terms)"
              style={{ fontFamily: HZ_MONO, fontSize: 9, fontWeight: 700, whiteSpace: "nowrap", flexShrink: 0, borderRadius: 4, padding: "1px 5px",
                color: office.key === "export" ? HZ.cyan : office.key === "import" ? HZ.violet : office.key === "billing" ? HZ.amber : HZ.textMuted,
                background: `${office.key === "export" ? HZ.cyan : office.key === "import" ? HZ.violet : office.key === "billing" ? HZ.amber : HZ.textMuted}1f` }}>
              {office.code || office.key}
            </span>
          )}
          {(l.vatRate > 0 || (l.vatTreatment && l.vatTreatment !== "standard")) && (
            <span title={l.type === "SELL" ? "Output VAT — charged to the customer" : "Input VAT — paid to the vendor"}
              style={{ fontFamily: HZ_MONO, fontSize: 9, fontWeight: 700, color: HZ.info,
              background: HZ.infoBg, border: `1px solid ${HZ.info}44`,
              borderRadius: 4, padding: "1px 5px", whiteSpace: "nowrap", flexShrink: 0 }}>
              {l.vatTreatment === "zero_rated" ? "VAT 0% ZERO-RATED"
                : l.vatTreatment === "reverse_charge" ? "REVERSE CHARGE"
                : l.vatTreatment === "exempt" ? "VAT EXEMPT"
                : `${l.type === "BUY" ? "INPUT " : ""}VAT ${l.vatRate}%`}
            </span>
          )}
          {l.paymentIndicator === "Collect" && (
            <span title="Carrier Payment Indicator: Collect — paid at destination"
              style={{ fontFamily: HZ_MONO, fontSize: 9, fontWeight: 700, color: HZ.warn,
              background: HZ.warnBg, border: `1px solid ${HZ.warn}44`,
              borderRadius: 4, padding: "1px 5px", whiteSpace: "nowrap", flexShrink: 0 }}>
              COLLECT
            </span>
          )}
          {l.billedOn && (
            // One SELL line, one live billing document (TKT-2F19XD) — a new invoice leaves it out.
            <span data-testid={`costline-${l.id}-billed-on`}
              title={`Billed on ${l.billedOn.kind === "statement" ? `statement ${l.billedOn.id}` : (l.billedOn.label || l.billedOn.id)} (${l.billedOn.status}) — left out of new invoices`}
              style={{ fontFamily: HZ_MONO, fontSize: 9, fontWeight: 700, color: HZ.good,
              background: HZ.good + "22", border: `1px solid ${HZ.good}44`,
              borderRadius: 4, padding: "1px 5px", whiteSpace: "nowrap", flexShrink: 0 }}>
              BILLED · {l.billedOn.kind === "statement" ? l.billedOn.id : `${l.billedOn.docType}${l.billedOn.status === "draft" ? " DRAFT" : ""}`}
            </span>
          )}
        </div>
        {flagged && showActions && <CostLineCorrection line={l} onCorrect={onCorrect} />}
      </td>
      {/* Container */}
      <td style={{ padding: "9px 14px", fontFamily: HZ_MONO, fontSize: showActions ? 11 : 10,
        color: ctrLabel ? HZ.textMuted : HZ.textFaint, whiteSpace: "nowrap" }}>
        {ctrLabel || "—"}
      </td>
      {/* Source (modal only) */}
      {showActions && (
        <td style={{ padding: "9px 14px" }}>
          <span style={{ fontFamily: HZ_BODY, fontSize: 9.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".03em",
            color: src.color, background: src.color + "22",
            borderRadius: 4, padding: "2px 7px", whiteSpace: "nowrap", cursor: src.title ? "help" : undefined }}
            title={src.title}>
            {src.label}
          </span>
        </td>
      )}
      {/* Currency */}
      <td style={{ padding: "9px 14px", fontFamily: HZ_MONO, fontSize: 11, color: HZ.textMuted }}>{l.currency}</td>
      {/* Exch. Rate */}
      {showActions && (
        <td style={{ padding: "9px 14px", fontFamily: HZ_MONO, fontSize: 11, color: HZ.textFaint, textAlign: "right" }}>
          {l.exchangeRate === 1 ? "1.0000" : l.exchangeRate.toFixed(4)}
        </td>
      )}
      {/* Amount */}
      <td style={{ padding: "9px 14px", fontFamily: HZ_MONO, fontSize: 12.5, textAlign: "right", fontWeight: 700,
        color: (l.amount === 0 && l.source === 'contract' && l.type === 'BUY') ? HZ.warn : HZ.text }}>
        {l.amount === 0 && l.source === 'contract' && l.type === 'BUY'
          ? <span title="No matching rate for this container type — set manually"
              style={{ display: "inline-flex", alignItems: "center", gap: 3 }}><IconWarning size={11} />0.00</span>
          : l.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        }
      </td>
      {/* Status (TKT-83O41G) */}
      {showActions && (
        <td style={{ padding: "9px 14px" }}>
          {statusStyle && (
            <span title={l.varianceUsd != null ? `Variance: ${l.varianceUsd > 0 ? "+" : ""}$${l.varianceUsd.toFixed(2)}` : undefined}
              style={{ fontFamily: HZ_MONO, fontSize: 9, fontWeight: 700, textTransform: "uppercase",
                color: statusStyle.color, background: statusStyle.color + "22",
                borderRadius: 4, padding: "2px 7px", whiteSpace: "nowrap" }}>
              {statusStyle.label}
            </span>
          )}
        </td>
      )}
      {/* Actions — individual icon buttons rather than ActionMenu's dropdown, since ActionMenu
          is hardcoded to the base app's T tokens and shared app-wide (see file header comment) */}
      {showActions && (
        <td style={{ padding: "9px 14px" }}>
          <div style={{ display: "flex", gap: 4, justifyContent: "flex-end" }}>
            {l.status !== 'posted' && (
              <button type="button" title="Edit" aria-label="Edit" onClick={onEdit} style={iconBtnStyle}><IconPencil size={11} /></button>
            )}
            {l.status === 'accrued' && onActualize && (
              <button type="button" title="Actualize" aria-label="Actualize" onClick={onActualize} style={iconBtnStyle}>◐</button>
            )}
            {l.status !== 'posted' && onPost && !flagged && (
              <button type="button" title="Post" aria-label="Post" onClick={onPost} style={iconBtnStyle}><IconLock size={11} /></button>
            )}
            {l.status === 'posted' && l.type === 'BUY' && onAdjust && !flagged && (
              <button type="button" title="Adjust" aria-label="Adjust" onClick={onAdjust} style={iconBtnStyle}>±</button>
            )}
            {flagged && (onPost || onAdjust) && (
              <span data-testid={`costline-${l.id}-after-name`} title="Post, invoice, adjust: after a name from the Charge Codes list"
                style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.warn, whiteSpace: "nowrap", alignSelf: "center" }}>after the name</span>
            )}
            {l.status !== 'posted' && (
              <button type="button" title="Delete" aria-label="Delete" onClick={onDelete} style={{ ...iconBtnStyle, color: HZ.crit }}><IconClose size={11} /></button>
            )}
          </div>
        </td>
      )}
    </tr>
  );
};

// Shared by Cost Entry + Invoice Entry pages (TKT-83O41G) — enters the real AP/AR
// amount once an actual invoice has come in, without overwriting the original
// accrued amount/exchange_rate (kept separately so variance stays computable).
export const CostLineActualizeModal = ({ line, onSave, onClose }) => {
  const [amount, setAmount] = useState(String(line.amount));
  const [isSaving, withSaving] = useSaving();
  const parsed = parseFloat(amount);
  const valid = !isNaN(parsed) && parsed >= 0;
  return (
    <Modal title={`Actualize — ${line.chargeCode}`} onClose={onClose} width={420}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted, lineHeight: 1.5 }}>
          Accrued (estimated) amount: <strong style={{ color: HZ.text, fontFamily: HZ_MONO }}>{line.currency} {line.amount.toFixed(2)}</strong>.
          Enter the real invoiced amount — the accrued estimate is kept as-is so the variance stays visible.
        </div>
        <Inp label={`Actual Amount (${line.currency})`} value={amount} onChange={setAmount} mono required />
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Btn variant="secondary" onClick={onClose} disabled={isSaving}>Cancel</Btn>
          <Btn disabled={!valid || isSaving}
            onClick={() => withSaving(() => onSave({ actualAmount: parsed, actualExchangeRate: line.exchangeRate }))}>
            {isSaving ? "Saving…" : "Mark Actualized"}
          </Btn>
        </div>
      </div>
    </Modal>
  );
};

// Posts an offsetting entry against an already-posted BUY line (e.g. a late carrier
// credit/debit) instead of editing or deleting a locked line — the amount entered here
// is the DELTA to apply, not the corrected total, so it can be added directly to the
// original's own actual_amount without double-counting.
export const CostLineAdjustModal = ({ line, onSave, onClose }) => {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [isSaving, withSaving] = useSaving();
  const parsed = parseFloat(amount);
  const valid = !isNaN(parsed) && parsed !== 0;
  return (
    <Modal title={`Adjust — ${line.chargeCode}`} onClose={onClose} width={440}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted, lineHeight: 1.5 }}>
          Current posted amount: <strong style={{ color: HZ.text, fontFamily: HZ_MONO }}>
            {line.currency} {(line.actualAmount != null ? line.actualAmount : line.amount).toFixed(2)}
          </strong>. Enter the <strong style={{ color: HZ.text }}>difference</strong> to apply — not the new
          total — as a positive number to add a charge or a negative number to credit one back.
          This posts a new adjusting line linked to the original; the original itself is never edited.
        </div>
        <Inp label={`Adjustment Amount (${line.currency})`} value={amount} onChange={setAmount} mono required
          placeholder="e.g. 150 or -75" />
        <Inp label="Reason (optional)" value={note} onChange={setNote} placeholder="e.g. Late carrier debit note DN-1029" />
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Btn variant="secondary" onClick={onClose} disabled={isSaving}>Cancel</Btn>
          <Btn disabled={!valid || isSaving}
            onClick={() => withSaving(() => onSave({ amount: parsed, note }))}>
            {isSaving ? "Posting…" : "Post Adjustment"}
          </Btn>
        </div>
      </div>
    </Modal>
  );
};

const RECONCILE_STATUS = {
  match:   { label: "Match",                  color: "good" },
  changed: { label: "Contract rate changed",  color: "info" },
  manual:  { label: "Manual override",        color: "cyan" },
  new:     { label: "New on contract",        color: "info" },
  removed: { label: "Removed from contract",  color: "crit" },
  locked:  { label: "Locked",                 color: "warn" },
  kept:    { label: "Not on contract — kept", color: "textMuted" },
};
// Colors are HZ.* KEYS resolved at render time — HZ is mutated in place on a theme toggle, so
// resolved values captured at module import would freeze whichever theme was active then.
const RECONCILE_SOURCE_CHIP = {
  contract: { label: "Contract", color: "info" },
  manual: { label: "Manual", color: "textMuted" },
  principal_default: { label: "CCD", color: "cyan", title: "Charge Cost Default" },
  merchant_haulage: { label: "Haulage", color: "amber" },
  carrier_invoice: { label: "Carrier invoice", color: "violet" },
  adjustment: { label: "Adjustment", color: "warn" },
  reversal: { label: "Reversal", color: "crit" },
  quote: { label: "Quote", color: "info" },
  mirror: { label: "Mirrored", color: "violet" },
  posted: { label: "Posted", color: "warn" },
  actualized: { label: "Actualized", color: "good" },
};
const RECONCILE_OPTIONS = {
  changed: [["keep", "Keep existing"], ["take", "Use contract"]],
  manual:  [["keep", "Keep existing"], ["take", "Use contract"]],
  new:     [["keep", "Don't add"], ["take", "Add"]],
  removed: [["keep", "Keep line"], ["take", "Remove line"]],
};
const reconcileNote = r => {
  if (r.status === "match") return "Same rate. Nothing to do.";
  if (r.status === "kept") return "Not on the contract. Left as is.";
  if (r.reason === "posted" || r.reason === "actualized") return `${r.reason[0].toUpperCase()}${r.reason.slice(1)}. Correct it with Adjust.`;
  if (r.reason === "already invoiced") return "Already invoiced. Correct it with a credit note.";
  return `Has a line ${r.reason}. Left as is.`;
};

// ─── Reconcile Carrier Costs modal ─────────────────────────────────────────────
// Shared by "Import from Contract" (mode 'import' — the shipment's snapshot for its current
// contract, or the contract's live rates when it hasn't been applied yet) and "Update Carrier
// Costs" (mode 'update' — live rates, frozen into a new snapshot on apply). One keep/take choice
// per changeable charge (approved mockup: https://claude.ai/artifact/FkyfRCjLpjiEjoRBGHSprX),
// defaulting to the "suggested" preset; the decision logic lives in utils/reconcileChoices.js.
export const ReconcileCarrierCostsModal = ({ shipmentId, mode, containerCount = 1, firstImport = false, onClose, onApplied }) => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [rows, setRows] = useState([]);
  const [choices, setChoices] = useState({});
  const [preset, setPreset] = useState("suggested");
  const [splitPerContainer, setSplitPerContainer] = useState(containerCount > 1);
  const [isSaving, withSaving] = useSaving();

  useEffect(() => {
    api.costLines.reconcilePreview(shipmentId, mode)
      .then(d => { const r = d.rows || []; setRows(r); setChoices(presetChoices(r, "suggested")); })
      .catch(e => setLoadError(e.message))
      .finally(() => setLoading(false));
  }, [shipmentId, mode]);

  const pickPreset = p => { setPreset(p); setChoices(presetChoices(rows, p)); };
  const pick = (code, value) => { setPreset(null); setChoices(c => ({ ...c, [code]: value })); };
  const sum = summarizeChoices(rows, choices);
  const summaryText = [
    sum.updated && `${sum.updated} updated to the contract rate`,
    sum.added && `${sum.added} added`,
    sum.removed && `${sum.removed} removed`,
  ].filter(Boolean).join(" · ") || "No changes selected";

  const apply = () => withSaving(async () => {
    try {
      const fn = mode === "update" ? api.costLines.updateCarrierCosts : api.costLines.importContract;
      await fn(shipmentId, { action: "selected", take: takenCodes(rows, choices), splitPerContainer });
      toast.success(sum.total ? `Contract applied — ${summaryText}` : "Contract applied — existing lines kept as they are");
      onApplied();
    } catch (e) { toast.error(e.message); }
  });

  const th = { fontFamily: HZ_BODY, fontSize: 10, fontWeight: 600, color: HZ.textMuted, textTransform: "uppercase", letterSpacing: ".07em" };
  const grid = { display: "grid", gridTemplateColumns: "minmax(150px, 1.3fr) 1fr 1fr minmax(210px, 1.35fr)", gap: 12, alignItems: "center", padding: "10px 14px" };
  const pill = (colorKey, extra = {}) => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".03em",
    color: HZ[colorKey], background: HZ[colorKey] + "22", borderRadius: 4, padding: "2px 7px", whiteSpace: "nowrap", ...extra });
  const money = (v, c) => `${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c || ""}`.trim();

  const amountCell = (value, currency, state, chips = []) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 3, fontFamily: HZ_MONO, fontSize: 12.5, fontVariantNumeric: "tabular-nums" }}>
      {value == null ? <span style={{ color: HZ.textFaint }}>—</span> : (
        <span style={{
          color: state === "dropped" ? HZ.textFaint : HZ.text, fontWeight: state === "chosen" ? 700 : 500,
          textDecoration: state === "dropped" ? "line-through" : "none" }}>{money(value, currency)}</span>
      )}
      {chips.length > 0 && (
        <span style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {chips.map(k => { const c = RECONCILE_SOURCE_CHIP[k] || { label: k, color: "textMuted" }; return (
            <span key={k} title={c.title} style={{ ...pill(c.color, { fontFamily: HZ_BODY, fontSize: 9, padding: "1px 5px", borderRadius: 3 }), cursor: c.title ? "help" : undefined }}>{c.label}</span>
          ); })}
        </span>
      )}
    </div>
  );

  const intro = mode === "update"
    ? "Comparing your current cost lines against the contract's CURRENT live rates. Choose, per charge, whether to keep what's there or take the contract's rate."
    : firstImport
      ? "This shipment's contract hasn't been applied to its costs yet, and some of its charges already have lines. Choose, per charge, whether to keep what's there or take the contract's rate."
      : "Comparing your current cost lines against this shipment's committed rate snapshot. Choose, per charge, whether to keep what's there or take the contract's rate.";

  return (
    <Modal title="Reconcile Carrier Costs" onClose={onClose} width={780}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.textMuted, lineHeight: 1.55 }}>{intro}</div>

        {loading ? (
          <div style={{ padding: 24, textAlign: "center" }}><Spinner /></div>
        ) : loadError ? (
          <div style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.crit }}>{loadError}</div>
        ) : rows.length === 0 ? (
          <div style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted, fontStyle: "italic" }}>
            Nothing to compare — the contract has no rates.
          </div>
        ) : (
          <>
            <div role="group" aria-label="Quick choice" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
              <span style={{ ...th, marginRight: 4 }}>Quick choice</span>
              {[["suggested", "Suggested"], ["all", "Take all contract rates"], ["missing", "Only add new charges"]].map(([k, label]) => (
                <button key={k} id={`reconcile-preset-${k}`} type="button" aria-pressed={preset === k} onClick={() => pickPreset(k)}
                  style={{ fontFamily: HZ_BODY, fontSize: 11.5, fontWeight: 600, borderRadius: 999, padding: "4px 11px", cursor: "pointer",
                    color: preset === k ? HZ.cyan : HZ.text, background: preset === k ? HZ.cyanBg : HZ.surface2,
                    border: `1px solid ${preset === k ? HZ.cyan : HZ.border}` }}>{label}</button>
              ))}
            </div>

            <div style={{ border: `1px solid ${HZ.border}`, borderRadius: 8, overflow: "hidden", maxHeight: 380, overflowY: "auto" }}>
              <div style={{ ...grid, padding: "8px 14px", background: HZ.bg, borderBottom: `1px solid ${HZ.border}`, position: "sticky", top: 0, zIndex: 1 }}>
                <div style={th}>Charge</div><div style={th}>Existing</div><div style={th}>Contract</div><div style={th}>Decision</div>
              </div>
              {rows.map(r => {
                const opts = RECONCILE_OPTIONS[r.status];
                const take = choices[r.chargeCode] === "take";
                let exState = r.currentAmount != null ? "chosen" : "", ctState = "";
                if (opts) {
                  if (r.status === "removed") exState = take ? "dropped" : "chosen";
                  else if (r.status === "new") ctState = take ? "chosen" : "dropped";
                  else { exState = take ? "dropped" : "chosen"; ctState = take ? "chosen" : "dropped"; }
                }
                const accent = r.status === "removed" ? HZ.crit : HZ.cyan;
                const st = RECONCILE_STATUS[r.status];
                return (
                  <div key={r.chargeCode} data-testid={`reconcile-row-${r.chargeCode}`}
                    style={{ ...grid, borderBottom: `1px solid ${HZ.border}`, background: opts ? "transparent" : HZ.surface }}>
                    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                      <span style={{ fontFamily: HZ_BODY, fontSize: 13, fontWeight: 600, color: HZ.text }}>{r.chargeCode}</span>
                      <span style={{ ...pill(st.color), alignSelf: "flex-start" }}>{st.label}</span>
                    </div>
                    {amountCell(r.currentAmount, r.currentCurrency, exState, r.currentSources || [])}
                    {amountCell(r.contractAmount, r.contractCurrency, ctState)}
                    <div>
                      {opts ? (
                        <div role="group" aria-label={r.chargeCode} style={{ display: "inline-flex", border: `1px solid ${HZ.borderStrong}`, borderRadius: 7, overflow: "hidden" }}>
                          {opts.map(([value, label], i) => {
                            const on = (choices[r.chargeCode] || "keep") === value;
                            return (
                              <button key={value} type="button" aria-pressed={on} onClick={() => pick(r.chargeCode, value)}
                                style={{ fontFamily: HZ_BODY, fontSize: 11.5, fontWeight: 600, padding: "6px 10px", cursor: "pointer", whiteSpace: "nowrap",
                                  border: 0, borderLeft: i ? `1px solid ${HZ.borderStrong}` : 0,
                                  color: on ? HZ.text : HZ.textMuted, background: on ? HZ.surface2 : "transparent",
                                  boxShadow: on ? `inset 0 -2px 0 ${accent}` : "none" }}>{label}</button>
                            );
                          })}
                        </div>
                      ) : (
                        <div style={{ fontFamily: HZ_BODY, fontSize: 11.5, lineHeight: 1.4, color: r.status === "locked" ? HZ.warn : HZ.textMuted }}>{reconcileNote(r)}</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {containerCount > 1 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ fontFamily: HZ_BODY, fontSize: 11, fontWeight: 700, color: HZ.textMuted, textTransform: "uppercase", letterSpacing: ".06em" }}>
              Per-container rate lines — {containerCount} containers
            </div>
            {[{ v: false, label: `Aggregate (1 line × ${containerCount})` },
              { v: true,  label: `Split per container (${containerCount} lines per rate)` }].map(opt => (
              <label key={String(opt.v)} style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
                <input type="radio" checked={splitPerContainer === opt.v} onChange={() => setSplitPerContainer(opt.v)} />
                <span style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text }}>{opt.label}</span>
              </label>
            ))}
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted }}>{loading || loadError ? "" : summaryText}</span>
          <div style={{ display: "flex", gap: 8 }}>
            <Btn variant="secondary" onClick={onClose} disabled={isSaving}>Discard</Btn>
            <Btn id="reconcile-apply-btn" onClick={apply} disabled={isSaving || loading || !!loadError || rows.length === 0}>
              {isSaving ? "Working…" : sum.total ? `Apply ${sum.total} change${sum.total !== 1 ? "s" : ""}` : "Keep everything as is"}
            </Btn>
          </div>
        </div>
        {firstImport && !loading && (
          <div style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textFaint }}>
            Discard changes nothing. Cost Entry will ask again next time, until this contract has been applied.
          </div>
        )}
      </div>
    </Modal>
  );
};

// ─── Pending contract revalidation modal ──────────────────────────────────────

const ContractCard = ({ contract, selected, onSelect }) => {
  const validRange = [contract.validFrom, contract.validTo].filter(Boolean).join(" → ") || "—";
  return (
    <div
      onClick={onSelect}
      data-testid={`shipment-schedules-contract-card-${contract.id}`}
      style={{
        display: "flex", flexDirection: "column", gap: 6,
        padding: "12px 16px", borderRadius: 8, cursor: onSelect ? "pointer" : "default",
        border: `1px solid ${selected ? HZ.cyan : HZ.border}`,
        background: selected ? HZ.cyanBg : HZ.bg,
        transition: "border-color .15s, background .15s",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontFamily: HZ_MONO, fontSize: 14, fontWeight: 700, color: HZ.cyan }}>
          {contract.contractNumber}
        </span>
        {contract.contractRef && (
          <span style={{ fontFamily: HZ_MONO, fontSize: 12, color: HZ.textMuted }}>
            {contract.contractRef}
          </span>
        )}
        <Badge variant="success">{contract.status}</Badge>
      </div>
      <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
        <span style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted }}>
          Carrier <span style={{ fontFamily: HZ_MONO, color: HZ.text, fontWeight: 600 }}>{contract.carrierCode}</span>
        </span>
        {contract.namedAccount && (
          <span style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted }}>
            Account <span style={{ color: HZ.text }}>{contract.namedAccount}</span>
          </span>
        )}
        <span style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted }}>
          Valid <span style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.text }}>{validRange}</span>
        </span>
      </div>
    </div>
  );
};

export const PendingRevalidationModal = ({ matches, contractRef, onAccept, onDismiss }) => {
  const [selected, setSelected] = useState(matches.length === 1 ? matches[0].id : null);
  const single = matches.length === 1;
  const selectedContract = matches.find(c => c.id === selected) || null;

  useHorizonFonts();

  return (
    <Modal
      title={single ? "Contract Match Found" : "Multiple Contracts Found"}
      onClose={onDismiss}
      width={540}
      data-testid="shipment-schedules-pending-revalidation-modal"
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <p style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text, lineHeight: 1.6, margin: 0 }}>
          {single
            ? <>An active Central contract matching <span style={{ fontFamily: HZ_MONO, fontWeight: 700, color: HZ.cyan }}>{contractRef}</span> was found. Switch this shipment to use it, or keep the Pending status.</>
            : <>{matches.length} active contracts matching <span style={{ fontFamily: HZ_MONO, fontWeight: 700, color: HZ.cyan }}>{contractRef}</span> were found. Select one to use, or cancel to keep the Pending status.</>
          }
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {matches.map(c => (
            <ContractCard
              key={c.id}
              contract={c}
              selected={selected === c.id}
              onSelect={!single ? () => setSelected(c.id) : undefined}
            />
          ))}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, paddingTop: 4 }}>
          <Btn variant="ghost" onClick={onDismiss} data-testid="shipment-schedules-pending-revalidation-dismiss-btn">Keep Pending</Btn>
          <Btn
            variant="primary"
            disabled={!selectedContract}
            onClick={() => selectedContract && onAccept(selectedContract)}
            data-testid="shipment-schedules-pending-revalidation-accept-btn"
          >
            {single ? "Switch to Central Contract" : "Use Selected Contract"}
          </Btn>
        </div>
      </div>
    </Modal>
  );
};

// ─── Route Summary Bar ────────────────────────────────────────────────────────
// Extracted from the Overview page's old "shp-route" anchor section and moved
// exclusively to the Schedules page — self-fetching (legs + contract carrier
// fallback) so it drops in with just a `shipment` prop, same pattern as
// ScheduleHistoryPanel below.

export const RouteSummaryBar = ({ shipment }) => {
  const [legs, setLegs] = useState([]);
  const [contractCarrierCode, setContractCarrierCode] = useState("");

  // Extracted into a callback so the legsScheduleBus listener below can re-trigger it — this
  // component self-fetches legs keyed only on shipment.id, so removing a schedule/leg
  // elsewhere on the page (Contracts & Schedules' own cascade) never refetched, leaving the
  // expanded routing pill showing the old POL/POD forever. Found live: SHP-8C7JZW.
  const loadLegs = useCallback(() => {
    api.legs.list(shipment.id).then(setLegs).catch(() => {});
  }, [shipment.id]);
  useEffect(() => { loadLegs(); }, [loadLegs]);
  useEffect(() => onLegsScheduleChanged(id => { if (id === shipment.id) loadLegs(); }), [shipment.id, loadLegs]);

  useEffect(() => {
    if (!shipment.contractId) { setContractCarrierCode(""); return; }
    api.contracts.get(shipment.contractId)
      .then(c => setContractCarrierCode(c.carrierCode || ""))
      .catch(() => setContractCarrierCode(""));
  }, [shipment.contractId]);

  const transitDays = (() => {
    if (!shipment.etd || !shipment.eta) return null;
    const d1 = new Date(shipment.etd), d2 = new Date(shipment.eta);
    if (isNaN(d1) || isNaN(d2)) return null;
    return Math.round((d2 - d1) / 864e5);
  })();
  const pkuLeg = legs.find(l => l.legType === "Pick-up" && l.movementType === "Carrier's Haulage");
  const delLeg = [...legs].reverse().find(l => l.legType === "Delivery" && l.movementType === "Carrier's Haulage");
  // shipment.pol/pod are the journey's overall bookends — with a Door pickup leg (or a
  // multi-leg TSP journey) that's not the same as the actual SEA leg's own pol/pod, so the
  // Port of Loading/Discharge cells must resolve the real SEA leg or they show the door
  // location instead of the port (and duplicate the PKU/DEL door cell alongside it).
  const seaLegs = legs.filter(l => l.legType === "SEA");
  // Intermediate transshipment hubs only — built from seaLegs (not all legs), and dropping
  // the last one, so this never re-shows the Pick-up leg's pod (== the POL cell) or the
  // final SEA leg's own pod (== the POD cell) a second time in the breadcrumb.
  const tsps = seaLegs.length > 1
    ? seaLegs.slice(0, -1).map(l => ({ code: l.pod, name: l.podName })).filter(t => t.code)
    : [];
  // Same missing-name gap as portPolName/portPodName below, but for however many hub ports
  // exist — a fixed-count hook per leg doesn't fit a variable-length list, so this batch-
  // resolves every nameless hub code in one pass instead. Keyed purely on the codes themselves,
  // not the leg objects, so it doesn't refire on every unrelated leg-list re-render.
  const [resolvedTspNames, setResolvedTspNames] = useState({});
  const tspCodesKey = tsps.filter(t => !t.name).map(t => t.code).join(",");
  useEffect(() => {
    if (!tspCodesKey) return;
    let live = true;
    Promise.all(tspCodesKey.split(",").map(code =>
      api.ports.get(code).then(r => [code, r?.name || ""]).catch(() => [code, ""])))
      .then(pairs => { if (live) setResolvedTspNames(Object.fromEntries(pairs)); });
    return () => { live = false; };
  }, [tspCodesKey]);
  const firstSeaLeg = seaLegs[0];
  const lastSeaLeg = seaLegs[seaLegs.length - 1];
  const portPol = firstSeaLeg?.pol || shipment.pol;
  const portPolNameRaw = firstSeaLeg ? firstSeaLeg.polName : shipment.polName;
  const portPod = lastSeaLeg?.pod || shipment.pod;
  const portPodNameRaw = lastSeaLeg ? lastSeaLeg.podName : shipment.podName;
  const pkuPoint = pkuLeg ? formatLegPoint(pkuLeg, "pol") : { code: "", name: "" };
  const delPoint = delLeg ? formatLegPoint(delLeg, "pod") : { code: "", name: "" };
  // A leg written via Apply Sailing/Schedule Generator never carries a resolved name of its own
  // (the sailing/schedule data has none to give) — live-resolve whenever one hasn't already been
  // stored, same fallback LegRow's own locked-row rendering already uses (src/hooks/
  // useResolvedPortName.js), rather than the pill silently showing the bare code forever. Hooks
  // always run (never behind the `||`, which would call them conditionally) — the hook itself
  // already no-ops internally once a real name is passed in.
  const resolvedPolName = useResolvedPortName(!!portPol, portPol, portPolNameRaw, "Terminal");
  const resolvedPodName = useResolvedPortName(!!portPod, portPod, portPodNameRaw, "Terminal");
  const resolvedPkuName = useResolvedPortName(!!pkuLeg, pkuPoint.code, pkuPoint.name, pkuLeg?.polLocType);
  const resolvedDelName = useResolvedPortName(!!delLeg, delPoint.code, delPoint.name, delLeg?.podLocType);
  const portPolName = portPolNameRaw || resolvedPolName;
  const portPodName = portPodNameRaw || resolvedPodName;
  const gridCols = `${pkuLeg ? "auto " : ""}1fr auto 1fr${delLeg ? " auto" : ""}`;
  const doorCell = { padding: "12px 14px", display: "flex", flexDirection: "column", gap: 3, background: HZ.surface };
  // Resolved name (+ country) leads, the UN/LOCODE is the secondary/reference line below it —
  // e.g. "Rotterdam, NL" over "NLRTM". `country` is passed in already-blanked for a GPS leg
  // (its code is "GPS"/a lat-lng string, not a real UN/LOCODE) rather than derived in here, so
  // this component itself doesn't need to know about GPS legs at all. Falls back to just the
  // bare code (today's original single-line look) when no name has resolved yet.
  const LocationLines = ({ code, name, country, align = "left" }) => name ? (
    <>
      <span style={{ fontFamily: HZ_BODY, fontSize: 15, fontWeight: 700, color: HZ.text, textAlign: align }}>
        {name}{country ? `, ${country}` : ""}
      </span>
      <span style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.textMuted, textAlign: align }}>
        {code || "—"}
      </span>
    </>
  ) : (
    <span style={{ fontFamily: HZ_MONO, fontSize: 15, fontWeight: 700, color: code ? HZ.text : HZ.textFaint, textAlign: align }}>
      {code || "—"}
    </span>
  );

  useHorizonFonts();

  return (
    <div data-testid="shipment-schedules-route-summary-bar" style={{ display: "grid", gridTemplateColumns: gridCols,
      background: HZ.surface, backdropFilter: "blur(20px)", border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 12,
      overflow: "hidden", marginBottom: 22 }}>

      {/* PKU door cell */}
      {pkuLeg && (
        <div style={{ ...doorCell, borderRight: `1px dashed ${HZ.border}` }}>
          <span style={{ fontFamily: HZ_BODY, fontSize: 9, fontWeight: 700, textTransform: "uppercase",
            letterSpacing: "0.09em", color: HZ.cyan, display: "inline-flex", alignItems: "center", gap: 4 }}>
            <IconWarehouseDoor size={24} />Pick-up</span>
          {(() => {
            const name = pkuPoint.name || resolvedPkuName;
            // A GPS-coordinates leg's own "code" is "GPS" or a lat/lng string, not a real
            // UN/LOCODE — never derive a country from it.
            const country = !isGpsLeg(pkuLeg, "pol") && pkuPoint.code ? countryCodeOf(pkuPoint.code) : "";
            return <LocationLines code={pkuPoint.code} name={name} country={country} />;
          })()}
          <span style={{ fontFamily: HZ_BODY, fontSize: 10, color: HZ.textMuted, marginTop: 2 }}>
            Carrier's Haulage →
          </span>
        </div>
      )}

      {/* POL */}
      <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 3 }}>
        <span style={{ fontFamily: HZ_BODY, fontSize: 9, fontWeight: 700, textTransform: "uppercase",
          letterSpacing: "0.09em", color: HZ.textMuted, display: "inline-flex", alignItems: "center", gap: 4 }}>
          <IconCrane size={24} />Port of Loading</span>
        <LocationLines code={portPol} name={portPolName} country={portPol ? countryCodeOf(portPol) : ""} />
      </div>

      {/* Centre: ETD / transit / ETA / carrier / routing term */}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
        gap: 6, padding: "12px 24px",
        borderLeft: `1px solid ${HZ.border}`, borderRight: `1px solid ${HZ.border}`,
        background: HZ.surface2 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1 }}>
            <span style={{ fontFamily: HZ_BODY, fontSize: 9, fontWeight: 700, textTransform: "uppercase",
              letterSpacing: "0.09em", color: HZ.textMuted }}>ETD</span>
            <span style={{ fontFamily: HZ_MONO, fontSize: 12, color: shipment.etd ? HZ.text : HZ.textFaint }}>
              {shipment.etd || "—"}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            {transitDays !== null && transitDays >= 0
              ? <span style={{ fontFamily: HZ_MONO, fontSize: 11, fontWeight: 700, color: HZ.cyan,
                  background: HZ.cyanBg, border: `1px solid ${HZ.cyan}33`,
                  borderRadius: 10, padding: "2px 10px", whiteSpace: "nowrap" }}>
                  {transitDays}d transit
                </span>
              : transitDays !== null && transitDays < 0
                ? <span title="ETA is before ETD — check leg dates" style={{ fontFamily: HZ_MONO, fontSize: 11,
                    fontWeight: 700, color: HZ.warn, background: HZ.warnBg,
                    border: `1px solid ${HZ.warn}44`, borderRadius: 10,
                    padding: "2px 10px", whiteSpace: "nowrap", cursor: "default",
                    display: "inline-flex", alignItems: "center", gap: 3 }}>
                    <IconWarning size={10} />dates
                  </span>
                : <span style={{ color: HZ.textFaint, fontSize: 16 }}>→</span>}
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1 }}>
            <span style={{ fontFamily: HZ_BODY, fontSize: 9, fontWeight: 700, textTransform: "uppercase",
              letterSpacing: "0.09em", color: HZ.textMuted }}>ETA</span>
            <span style={{ fontFamily: HZ_MONO, fontSize: 12, color: shipment.eta ? HZ.text : HZ.textFaint }}>
              {shipment.eta || "—"}</span>
          </div>
        </div>
        {tsps.length > 0 && (
          <div style={{ display: "flex", alignItems: "flex-start", gap: 4, flexWrap: "wrap", justifyContent: "center" }}>
            {tsps.map((tsp, i) => (
              <div key={`${tsp.code}-${i}`} style={{ display: "flex", alignItems: "flex-start", gap: 4 }}>
                {i > 0 && <span style={{ color: HZ.textMuted, fontSize: 10, marginTop: 3 }}>›</span>}
                {/* Name+country leads, code is secondary — same pattern POL/POD use now.
                    Previously the name only reached a title tooltip, invisible on
                    hover-less/touch use. */}
                <div style={{ display: "flex", alignItems: "center", gap: 6,
                  background: HZ.bg, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 4, padding: "4px 8px" }}>
                  <IconMapPin size={16} style={{ color: HZ.textMuted, flexShrink: 0 }} />
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1 }}>
                    <LocationLines code={tsp.code} name={tsp.name || resolvedTspNames[tsp.code]}
                      country={tsp.code ? countryCodeOf(tsp.code) : ""} align="center" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
        {(() => {
          const displayCarrier = shipment.carrierCode || contractCarrierCode;
          return (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4,
              fontFamily: HZ_MONO, fontSize: 12, fontWeight: 700,
              color: displayCarrier ? HZ.cyan : HZ.textFaint }}>
              <IconShip size={24} />
              {displayCarrier || "—"}
            </span>
          );
        })()}
        {shipment.routingTerm && (
          <span style={{ fontFamily: HZ_MONO, fontSize: 11, fontWeight: 700, color: HZ.text,
            background: HZ.bg, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 4, padding: "1px 7px" }}>
            {shipment.routingTerm}
          </span>
        )}
      </div>

      {/* POD */}
      <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 3, textAlign: "right" }}>
        <span style={{ fontFamily: HZ_BODY, fontSize: 9, fontWeight: 700, textTransform: "uppercase",
          letterSpacing: "0.09em", color: HZ.textMuted, display: "inline-flex", alignItems: "center",
          gap: 4, justifyContent: "flex-end" }}>
          Port of Discharge<IconCrane size={24} style={{ transform: "scaleX(-1)" }} /></span>
        <LocationLines code={portPod} name={portPodName} country={portPod ? countryCodeOf(portPod) : ""} align="right" />
      </div>

      {/* DEL door cell */}
      {delLeg && (
        <div style={{ ...doorCell, borderLeft: `1px dashed ${HZ.border}`, textAlign: "right" }}>
          <span style={{ fontFamily: HZ_BODY, fontSize: 9, fontWeight: 700, textTransform: "uppercase",
            letterSpacing: "0.09em", color: HZ.cyan, display: "inline-flex", alignItems: "center",
            gap: 4, justifyContent: "flex-end" }}>
            Delivery<IconWarehouseDoor size={24} style={{ transform: "scaleX(-1)" }} /></span>
          {(() => {
            const name = delPoint.name || resolvedDelName;
            const country = !isGpsLeg(delLeg, "pod") && delPoint.code ? countryCodeOf(delPoint.code) : "";
            return <LocationLines code={delPoint.code} name={name} country={country} align="right" />;
          })()}
          <span style={{ fontFamily: HZ_BODY, fontSize: 10, color: HZ.textMuted, marginTop: 2 }}>
            → Carrier's Haulage
          </span>
        </div>
      )}

    </div>
  );
};

// ─── Schedules Panel ──────────────────────────────────────────────────────────

// Sailing search/apply mechanics (SailingPickerModal, applySailingToLegs, commitSailing)
// live in ShipmentSchedulesPage now, next to the Route Legs section its "Add Sailing"
// button belongs to. This panel is purely a read-only log of what changed and when —
// same entity_events idiom already used for cost lines/documents/services.
// forceOpen: skip the header/toggle/outer-card chrome and render just the body —
// used when this panel is already inside its own container (e.g. a Modal on
// ShipmentSchedulesPage) so the "Schedule History" title/toggle isn't shown twice.
// Fetch logic and the event-card rendering below are unchanged either way.
export const ScheduleHistoryPanel = ({ shipment, forceOpen = false }) => {
  const [events,   setEvents]   = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [expanded, setExpanded] = useState(forceOpen);

  useEffect(() => {
    setLoading(true);
    api.schedules.events(shipment.id)
      .then(setEvents)
      .catch(() => setEvents([]))
      .finally(() => setLoading(false));
  }, [shipment.id]);

  const EVENT_COLOR = { SAVED: HZ.good, REMOVED: HZ.crit, UPDATED: HZ.warn };
  const SCHED_FIELD_LABELS = { vessel_name: "Vessel", voyage_number: "Voyage", etd: "ETD", eta: "ETA", carrier: "Carrier", service: "Service" };

  useHorizonFonts();

  const body = (
    <>
      {loading ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8, color: HZ.textMuted,
          fontFamily: HZ_BODY, fontSize: 12 }}>
          <Spinner size="sm" /> Loading…
        </div>
      ) : events.length === 0 ? (
        <div style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted, fontStyle: "italic", padding: "8px 0" }}>
          No schedule changes yet — sailings picked via "Add Sailing" will show up here.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {events.map(ev => {
            const m = ev.meta ? JSON.parse(ev.meta) : {};
            const color = EVENT_COLOR[ev.event_type] || HZ.textMuted;
            const isUpdate = ev.event_type === "UPDATED";
            return (
              <div key={ev.id} data-testid={`shipment-schedules-history-row-${ev.id}`} style={{ display: "flex", flexDirection: "column", gap: 4,
                padding: "10px 14px", background: HZ.bg, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: "0.03em",
                    padding: "2px 8px", borderRadius: 4, textTransform: "uppercase",
                    background: color + "22", color, border: `1px solid ${color}55`, flexShrink: 0 }}>
                    {ev.event_type}
                  </span>
                  {/* Schedule's own surrogate key — omitted for sailing_leg rows, which already
                      show a friendlier "Leg POL→POD:" identifier instead of a raw leg key. */}
                  {ev.entity_type === "schedule" && ev.entity_id && (
                    <span style={{ fontFamily: HZ_MONO, fontSize: 10.5, color: HZ.textMuted }}>{ev.entity_id}</span>
                  )}
                </div>
                {isUpdate ? (
                  <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", minWidth: 0 }}>
                    {ev.entity_type === "sailing_leg" && (
                      <span style={{ fontFamily: HZ_MONO, fontSize: 10.5, color: HZ.textMuted }}>
                        Leg {m.pol || "—"}→{m.pod || "—"}:
                      </span>
                    )}
                    <span style={{ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 700, color: HZ.text, minWidth: 60 }}>
                      {SCHED_FIELD_LABELS[ev.field] || ev.field}
                    </span>
                    <span style={{ fontFamily: HZ_MONO, fontSize: 12, color: HZ.crit, textDecoration: "line-through" }}>
                      {ev.old_value || "—"}
                    </span>
                    <span style={{ color: HZ.textMuted, fontSize: 12 }}>→</span>
                    <span style={{ fontFamily: HZ_MONO, fontSize: 12, fontWeight: 700, color: HZ.good }}>
                      {ev.new_value || "—"}
                    </span>
                    <span style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted, marginLeft: "auto", whiteSpace: "nowrap" }}>
                      {new Date(ev.created_at).toLocaleDateString("en-GB")}
                      {m.actor ? ` by ${m.actor}` : ""}
                    </span>
                  </div>
                ) : (
                  <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center", minWidth: 0 }}>
                    <div style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 130 }}>
                      <span style={{ fontFamily: HZ_MONO, fontSize: 13, fontWeight: 700, color: HZ.text }}>
                        {m.vesselName || "—"}{m.vesselImo ? <span style={{ color: HZ.textMuted, fontWeight: 400 }}>{` · IMO ${m.vesselImo}`}</span> : ""}
                      </span>
                      <span style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted }}>
                        {m.service || "—"}{m.voyageNumber ? ` · Voy ${m.voyageNumber}` : ""}
                      </span>
                    </div>
                    {m.carrier && (
                      <span style={{ fontFamily: HZ_MONO, fontSize: 11, fontWeight: 700, color: HZ.cyan,
                        background: HZ.cyanBg, border: `1px solid ${HZ.cyan}33`, borderRadius: 4, padding: "1px 7px" }}>
                        {m.carrier}
                      </span>
                    )}
                    <span style={{ fontFamily: HZ_MONO, fontSize: 12, color: HZ.text }}>
                      {m.pol || "—"} → {m.pod || "—"}
                    </span>
                    {(m.etd || m.eta) ? (
                      <span style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.textMuted }}>
                        {m.etd || "—"} → {m.eta || "—"}
                      </span>
                    ) : m.etd === undefined && m.eta === undefined ? (
                      // Distinguishes genuinely-never-captured (both keys entirely absent — an
                      // older entry logged before this snapshot tracked dates at all) from a
                      // legitimately-blank ETA on an otherwise-complete recent entry (m.etd set,
                      // m.eta simply not yet known) — the latter already renders fine above.
                      <span style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted, fontStyle: "italic" }}>
                        Route dates not recorded (older entry)
                      </span>
                    ) : null}
                    {m.transitDays != null && m.transitDays !== "" && (
                      <span style={{ fontFamily: HZ_MONO, fontSize: 10.5, color: HZ.textMuted,
                        background: HZ.surface, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 4, padding: "1px 7px" }}>
                        {m.transitDays}d transit
                      </span>
                    )}
                    <span style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted, marginLeft: "auto", whiteSpace: "nowrap" }}>
                      {new Date(ev.created_at).toLocaleDateString("en-GB")}
                      {m.actor ? ` by ${m.actor}` : ""}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );

  if (forceOpen) return body;

  return (
    <div data-testid="shipment-schedules-history-panel" style={{ background: HZ.surface, backdropFilter: "blur(20px)", borderRadius: 12, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, overflow: "hidden" }}>
      <button type="button" onClick={() => setExpanded(o => !o)}
        data-testid="shipment-schedules-history-toggle"
        style={{ display: "flex", alignItems: "center", gap: 10, width: "100%",
          padding: "14px 20px", background: "none", border: "none", cursor: "pointer", textAlign: "left",
          borderBottom: expanded ? `1px solid ${HZ.border}` : "none" }}>
        <span style={{ fontFamily: HZ_MONO, fontSize: 12, fontWeight: 700, color: HZ.textMuted }}>
          {expanded ? "▾" : "▸"}
        </span>
        <span style={{ fontFamily: HZ_DISPLAY, fontSize: 15, fontWeight: 800, color: HZ.text }}>Schedule History</span>
        {events.length > 0 && (
          <span style={{ fontFamily: HZ_MONO, fontSize: 11, fontWeight: 700,
            background: HZ.cyanBg, color: HZ.cyan, border: `1px solid ${HZ.cyan}33`,
            borderRadius: 4, padding: "1px 7px" }}>{events.length}</span>
        )}
      </button>

      {expanded && <div style={{ padding: "14px 20px" }}>{body}</div>}
    </div>
  );
};

// ─── Related Tickets Panel ────────────────────────────────────────────────────

const PRIORITY_COLOR = () => ({ High: HZ.crit, Medium: HZ.warn, Low: HZ.textMuted, Critical: HZ.amber2 });
const STATUS_DOT = () => ({ Done: HZ.good, "In Progress": HZ.cyan, Ready: HZ.textMuted, Blocked: HZ.crit });

// embedded=true skips the outer card + "Related Tickets" header (used by TicketsDrawer,
// which supplies its own drawer header/title) and renders just the list body — same
// presentation-only-wrap precedent as ScheduleHistoryPanel's forceOpen prop; the fetch/
// render logic itself is untouched either way.
export const RelatedTicketsPanel = ({ shipmentId, embedded = false }) => {
  const [tickets,  setTickets]  = useState([]);
  const [loading,  setLoading]  = useState(true);

  useEffect(() => {
    api.tickets.forShipment(shipmentId)
      .then(setTickets)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [shipmentId]);

  useHorizonFonts();

  const body = (
    <div style={{ padding: embedded ? 0 : "14px 20px" }}>
      {loading ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8, color: HZ.textMuted,
          fontFamily: HZ_BODY, fontSize: 12 }}>
          <Spinner size="sm" /> Loading…
        </div>
      ) : tickets.length === 0 ? (
        <div style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted, fontStyle: "italic", padding: "8px 0" }}>
          No tickets linked to this shipment.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {tickets.map(t => (
            <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 12,
              padding: "9px 14px", background: HZ.bg,
              border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 8 }}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", flexShrink: 0,
                background: STATUS_DOT()[t.status] || HZ.textMuted }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text,
                  overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {t.title}
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 2, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ fontFamily: HZ_MONO, fontSize: 10, color: HZ.textMuted }}>{t.id}</span>
                  <span style={{ fontFamily: HZ_BODY, fontSize: 10, color: HZ.textMuted }}>{t.status}</span>
                  {t.assigneeName && (
                    <span style={{ fontFamily: HZ_BODY, fontSize: 10, color: HZ.textMuted }}>
                      → {t.assigneeName}
                    </span>
                  )}
                </div>
              </div>
              <span style={{ fontFamily: HZ_BODY, fontSize: 11, fontWeight: 600, flexShrink: 0,
                color: PRIORITY_COLOR()[t.priority] || HZ.textMuted }}>
                {t.priority}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  if (embedded) return body;

  return (
    <div style={{ background: HZ.surface, backdropFilter: "blur(20px)", borderRadius: 12, border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "14px 20px", borderBottom: `1px solid ${HZ.border}` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontFamily: HZ_DISPLAY, fontSize: 15, fontWeight: 800, color: HZ.text }}>Related Tickets</span>
          {tickets.length > 0 && (
            <span style={{ fontFamily: HZ_MONO, fontSize: 11, fontWeight: 700,
              background: HZ.cyanBg, color: HZ.cyan, border: `1px solid ${HZ.cyan}33`,
              borderRadius: 4, padding: "1px 7px" }}>{tickets.length}</span>
          )}
        </div>
      </div>
      {body}
    </div>
  );
};

// ─── Tickets Drawer ────────────────────────────────────────────────────────────
// Matches MessagesDrawer/EdiMessagesDrawer's exact shell (420px right panel, backdrop,
// header + context strip + scrollable body) — structural parity only, not a full 1:1
// behavioral match: no WS subscription here (no ticket_updated broadcast type exists
// today; inventing one is a separate feature, not implied by "move into a drawer").
// The list itself is RelatedTicketsPanel's existing fetch/render, unchanged, just
// embedded without its own card chrome (same wrap-only precedent as ScheduleHistoryPanel).
export const TicketsDrawer = ({ shipment, onClose }) => {
  useHorizonFonts();
  return (
  <>
    <div onClick={onClose}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.25)", zIndex: 1100 }} />

    <div style={{
      position: "fixed", top: 0, right: 0, bottom: 0, width: 420,
      background: HZ.surfaceSolid, backdropFilter: "blur(22px)", borderLeft: `1px solid ${HZ.border}`,
      boxShadow: "-8px 0 32px rgba(0,0,0,.5)",
      zIndex: 1101, display: "flex", flexDirection: "column",
    }}>
      {/* Header */}
      <div style={{ borderBottom: `1px solid ${HZ.border}`, flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between",
          padding: "16px 20px 12px" }}>
          <div style={{ fontFamily: HZ_DISPLAY, fontSize: 15, fontWeight: 700, color: HZ.text }}>
            ◩ Tickets
          </div>
          <button onClick={onClose}
            style={{ background: "none", border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 6,
              cursor: "pointer", color: HZ.textMuted, fontSize: 15, padding: "4px 10px",
              lineHeight: 1, display: "inline-flex", alignItems: "center" }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = HZ.crit; e.currentTarget.style.color = HZ.crit; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = HZ.border; e.currentTarget.style.color = HZ.textMuted; }}>
            <IconClose size={13} />
          </button>
        </div>
        {/* Context strip */}
        <div style={{ display: "flex", alignItems: "center", gap: 10,
          padding: "8px 20px 12px", flexWrap: "wrap" }}>
          <span style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.textMuted, fontWeight: 600 }}>
            {shipment.id}
          </span>
          <span style={{ color: HZ.textFaint }}>·</span>
          <span style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.text }}>
            {shipment.pol} → {shipment.pod}
          </span>
          <span style={{ color: HZ.textFaint }}>·</span>
          <span style={{
            fontFamily: HZ_BODY, fontSize: 10.5, fontWeight: 700,
            color: statusVariant(shipment.status).color,
            background: statusVariant(shipment.status).bg,
            border: `1px solid ${statusVariant(shipment.status).color}44`,
            borderRadius: 4, padding: "1px 7px",
          }}>
            {shipment.status}
          </span>
        </div>
      </div>

      {/* Body — scrollable */}
      <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px" }}>
        <RelatedTicketsPanel shipmentId={shipment.id} embedded />
      </div>
    </div>
  </>
  );
};

// ──────────────────────────────────────────────────────────────────────────────

const ShipmentDetailPage = ({ shipment, containers, carriers, onBack, onUpdate, onEdit, onRefresh, onAddContainer, onEditContainer, onDeleteContainer, onManageContainers, onManagePartiesOffices, onManageSchedules, onManageMilestones, onManageTickets, onManageAccountingCosts, onManageAccountingInvoices, onManageAccountingGp, detailAction = null, onDetailActionConsumed }) => {
  const { canEditShipments: canEdit, shipmentLock } = useAuth();
  const [statusLog,      setStatusLog]      = useState([]);
  const lockedByOther = shipmentLock?.locked && !shipmentLock?.ownedByMe;

  // Tab title — show shipment ID so multi-tab workflows are easy to navigate
  useEffect(() => {
    document.title = `${shipment.id} · CargoDesk`;
    return () => { document.title = "CargoDesk"; };
  }, [shipment.id]);

  useEffect(() => {
    if (!shipment?.id) return;
    api.statusLog.list(shipment.id).then(setStatusLog).catch(() => setStatusLog([]));
  }, [shipment?.id, shipment?.status]);

  useHorizonFonts();

  return (
    <div data-testid="shipment-detail-page">
      {/* Overview anchor — identity/route/actions now live in the persistent ShipmentHeaderBar
          (mounted once in App.jsx above this page), so there's nothing left to render here
          except the scroll target the sidebar's "Overview" link points at. */}
      <div id="shp-overview" />

      {isShipmentLocked(shipment) && (
        <div id="shpoverview-locked-banner" data-testid="shipment-detail-locked-banner" style={{
          display: "flex", alignItems: "center", gap: 9, padding: "9px 16px",
          borderRadius: 8, background: shipment.status === "Cancelled" ? HZ.critBg : HZ.infoBg,
          border: `1px solid ${shipment.status === "Cancelled" ? HZ.crit : HZ.info}44`,
          fontFamily: HZ_BODY, fontSize: 12, color: HZ.text, marginBottom: 16,
        }}>
          <IconLock size={14} />
          <span><strong>{shipment.status}</strong> — the shipment's details are locked. Finance, documents, messages and milestones stay open.</span>
        </div>
      )}

      {!canEdit && (
        <div id="shpoverview-viewonly-banner" data-testid="shipment-detail-viewonly-banner" style={{
          display: "flex", alignItems: "center", gap: 9, padding: "9px 16px",
          borderRadius: 8, background: HZ.infoBg, border: `1px solid ${HZ.info}44`,
          fontFamily: HZ_BODY, fontSize: 12, color: HZ.infoPillText, marginBottom: 16,
        }}>
          <IconEye size={14} />
          {lockedByOther
            ? <><strong>View Only</strong> — {shipmentLock.lockedByName} is currently editing this shipment. Your access returns to normal once they finish (or after 30 minutes of inactivity).</>
            : <><strong>View Only</strong> — your account has read-only access. Contact an admin to request edit permissions.</>}
        </div>
      )}

      <div id="shp-services" data-testid="shipment-detail-services-panel" style={{ marginBottom: 20 }}>
        <ServicesPanel shipment={shipment} />
      </div>

      {/* Modals */}

      {/* Containers — full list for selection / edit / delete */}
    </div>
  );
};

export default ShipmentDetailPage;
