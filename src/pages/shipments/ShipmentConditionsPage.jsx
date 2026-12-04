import { useState, useRef } from "react";
import useUnsavedChanges, { revealElement } from "../../hooks/useUnsavedChanges";
import { followPrincipal, principalShape, payerOf } from "../../utils/incotermPrincipal";
import { isShipmentLocked } from "../../utils/shipmentLock";
import { INCOTERMS_2020, BL_RELEASE_TYPES } from "../../tokens";
import { useAuth } from "../../AuthContext";
import useSaving from "../../hooks/useSaving";
import Btn from "../../components/primitives/Btn";
import { Inp, Sel, Field } from "../../components/primitives/Form";
import { Modal } from "../../components/primitives/Modal";
import { IconPencil } from "../../components/primitives/Icon";
import { CommodityCombobox } from "../../components/shared/CommodityCombobox";
import { CommodityDisplay } from "./ShipmentDetailPage";
import { HZ, HZ_MONO, HZ_BODY, HZ_DISPLAY, useHorizonFonts } from "./shipmentDetailTheme";
import { PillNav, ctaStyle } from "./schedules/SchedulesParts";
import { NextFrame, Fact, RoleTag, GroundWash, factGridStyle } from "../../components/shared/NextFacts";
import { CheckMark, FieldProblem, problemsFor } from "../../components/shared/ShipmentCheck";

// ─── Shipment Conditions Page ──────────────────────────────────────────────
// Promoted out of the Overview page's "Contract & References" card + its
// "Show all details" modal — same content, now a dedicated page instead of a
// card-behind-a-modal, matching every other promoted sub-page this session.
//
// Edit form (direct request, 2026-09-25): every field below the fold — Incoterm, Commodity,
// Declared Value, Place of Receipt/Delivery, B/L Number, B/L Release Type — reuses the exact
// same widget the New Shipment form (ShipmentFormPage.jsx) uses for it, wired to the same
// generic PUT /api/shipments/:id the Parties edit modal already calls (routes/shipments.js
// already accepts every one of these fields as a true partial update — no backend change
// needed). Master B/L fields are deliberately left out — not part of the request, and they're
// governed by the House B/L lifecycle's own Surrender/Release actions, not a plain field edit.

const DECLARED_VALUE_CURRENCIES = ["USD","EUR","GBP","CNY","JPY","AUD","CAD","CHF","SGD","HKD"];
// Consignee on the House B/L (TKT-C7EBU3 gap G11, mockup https://claude.ai/artifact/CnuymDL2eUEnxnD8oDtj57).
const BL_TO_ORDER_OPTIONS = [
  { value: "", label: "Named consignee (straight B/L)" },
  { value: "CONSIGNEE", label: "To order of the consignee" },
  { value: "SHIPPER", label: "To order (blank, of the shipper)" },
];

// check: the shipment's re-check (validation phase 4): a field it finds missing says so under it until it's filled.
const ConditionsEditForm = ({ shipment, onSave, onCancel, check = null }) => {
  const initial = useRef(null);
  const [f, setF] = useState(() => (initial.current = {
    incoterm:              shipment.incoterm              || "",
    commodityCode:         shipment.commodityCode         || "",
    declaredValue:         shipment.declaredValue != null ? String(shipment.declaredValue) : "",
    declaredValueCurrency: shipment.declaredValueCurrency || "USD",
    placeOfReceipt:        shipment.placeOfReceipt        || "",
    placeOfDelivery:       shipment.placeOfDelivery       || "",
    blNumber:              shipment.blNumber              || "",
    blReleaseType:         shipment.blReleaseType         || "",
    blToOrder:             shipment.blToOrder             || "",
  }));
  const [isSaving, withSaving] = useSaving();

  const setDeclaredValue = v => {
    // Same strip-the-minus-outright sanitization as the New Shipment form's own Declared Value
    // field, for the identical reason: rejecting a negative outright leaves a stray "-"/"00"
    // artifact behind while typing "-500" character by character.
    const cleaned = v.replace(/-/g, "");
    if (cleaned !== "" && Number(cleaned) < 0) return;
    setF(p => ({ ...p, declaredValue: cleaned }));
  };

  // A new incoterm moves a principal that follows it (empty, or the party the old incoterm implied); the server applies
  // the same rule (lib/incoterm-principal.js), this shows it before saving (2026-11-13).
  const principalAfter = followPrincipal(principalShape(shipment), { ...principalShape(shipment), incoterm: f.incoterm });

  // Full-record PUT (same as PartiesEditForm) — every other field rides along unchanged.
  const payload = () => ({
    ...shipment, ...f,
    ...(principalAfter.moved && { principalId: principalAfter.id, principalName: principalAfter.name }),
    blToOrder: f.blReleaseType === "Seaway Bill" ? "" : f.blToOrder,
    declaredValue: (f.declaredValue !== "" && Number(f.declaredValue) >= 0) ? Number(f.declaredValue) : null,
  });
  const handleSave = () => withSaving(() => onSave(payload()));

  // Leaving the page with the form open (Back/Forward, signing out; validation phase 3): changed values are saved as
  // Save saves them; the server's refusal (already shown by the save) keeps the page.
  useUnsavedChanges({
    id: "conditions", label: "Conditions",
    isDirty: () => JSON.stringify(f) !== JSON.stringify(initial.current),
    save: async () => {
      let saved = false;
      await withSaving(async () => { saved = await onSave(payload()); });
      return saved ? { ok: true } : { ok: false, shown: true, error: "the change wasn't saved" };
    },
    reveal: () => revealElement(document.querySelector('[data-testid="shipment-conditions-edit-form"]')),
  });

  return (
    <div data-testid="shipment-conditions-edit-form" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div data-testid="shipment-conditions-form-incoterm-field">
          <Sel label="Incoterm" value={f.incoterm} onChange={v => setF(p => ({ ...p, incoterm: v }))}
            options={[{ value: "", label: "—" }, ...INCOTERMS_2020.map(t => ({ value: t.code, label: `${t.code} – ${t.name}` }))]} />
          {principalAfter.moved && (
            <div data-testid="conditions-principal-follows" style={{ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textMuted, marginTop: 5, lineHeight: 1.45 }}>
              The principal becomes <b style={{ color: HZ.text }}>{principalAfter.name}</b>: under {f.incoterm} the {String(payerOf(f.incoterm) || "").toLowerCase()} pays the main carriage.
            </div>
          )}
          <FieldProblem problem={problemsFor(check, ["incoterm"])[0]} show={!f.incoterm} testId="shipment-conditions-form-incoterm-problem" />
        </div>
        <div data-testid="shipment-conditions-form-commodity-field">
          <Field label="Commodity">
            <CommodityCombobox value={f.commodityCode} onChange={v => setF(p => ({ ...p, commodityCode: v }))} />
          </Field>
          <FieldProblem problem={problemsFor(check, ["commodityCode"])[0]} show={!f.commodityCode} testId="shipment-conditions-form-commodity-problem" />
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <Inp label="Place of Receipt" value={f.placeOfReceipt} onChange={v => setF(p => ({ ...p, placeOfReceipt: v }))}
          placeholder="e.g. Shipper's warehouse, Chicago IL" />
        <Inp label="Place of Delivery" value={f.placeOfDelivery} onChange={v => setF(p => ({ ...p, placeOfDelivery: v }))}
          placeholder="e.g. Consignee's dock, Antwerp" />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <Inp label="Declared Value" value={f.declaredValue} onChange={setDeclaredValue}
          placeholder="0.00" type="number" min="0" step="0.01" hint="Customs / insured value of the goods" />
        <Sel label="Currency" value={f.declaredValueCurrency} onChange={v => setF(p => ({ ...p, declaredValueCurrency: v }))}
          options={DECLARED_VALUE_CURRENCIES.map(c => ({ value: c, label: c }))} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <Inp id="shpcond-edit-bl-number" label="B/L Number" value={f.blNumber} onChange={v => setF(p => ({ ...p, blNumber: v }))}
          placeholder={shipment.emoOfficeName ? `Taken from the ${shipment.emoOfficeName} series at issue` : "Taken from the office series at issue"} mono
          hint="Leave it empty and the House B/L takes the next number from its office's series when it is issued. Type one only for a B/L already issued on paper." />
        <Sel id="shpcond-edit-bl-release-type" label="B/L Release Type" value={f.blReleaseType} onChange={v => setF(p => ({ ...p, blReleaseType: v }))}
          options={[{ value: "", label: "—" }, ...BL_RELEASE_TYPES.map(t => ({ value: t, label: t }))]} />
        <Sel id="shpcond-edit-bl-to-order" label="Consignee on the B/L" value={f.blToOrder} onChange={v => setF(p => ({ ...p, blToOrder: v }))}
          options={BL_TO_ORDER_OPTIONS} disabled={f.blReleaseType === "Seaway Bill"}
          hint={f.blReleaseType === "Seaway Bill" ? "A Sea Waybill names its consignee: it can't be to order."
            : "To order makes the B/L negotiable: the holder endorses it on. \"To order\" names no consignee."} />
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
        <Btn variant="secondary" onClick={onCancel} disabled={isSaving}>Cancel</Btn>
        <Btn onClick={handleSave} disabled={isSaving}>{isSaving ? "Saving…" : "Save"}</Btn>
      </div>
    </div>
  );
};

const BL_SOURCE_TEXT = { SERIES: "From the office series", TYPED: "Typed in" };
const fmtMoney = (v, ccy) => `${ccy || "USD"} ${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// check: the shipment's re-check on open (validation phase 4, src/hooks/useShipmentCheck.js): its problems marked here.
// Trade Horizon Next (2026-12-04, mockup 2DgaCBJh, approved): the ground wash, a pill nav to the three frames with the page's
// one glowing action (Edit conditions, today's dialog), then Terms (the hero), Transport document, and Cargo and places, each
// a grid of facts. Every field of the earlier single list is there; the commodity and the declared value always show.
const ShipmentConditionsPage = ({ shipment, onUpdate, check = null }) => {
  useHorizonFonts();
  const { canEditShipments } = useAuth();
  const canEdit = canEditShipments && !isShipmentLocked(shipment); // Completed / Cancelled: locked (TKT-SPXTGR)
  const [editing, setEditing] = useState(false);
  const incotermName = INCOTERMS_2020.find(t => t.code === shipment.incoterm)?.name || "";
  const payer = payerOf(shipment.incoterm);
  const central = shipment.contractType === "Central";
  const mark = (fields, testId, child) => (
    <CheckMark fields={fields} check={check} testId={testId} style={{ alignSelf: "start" }}>{child}</CheckMark>
  );
  return (
  <div id="shpcond-page" data-testid="shipment-conditions-page" style={{ maxWidth: 1100, margin: "0 auto", position: "relative" }}>
    <GroundWash />
    <div style={{ position: "relative", zIndex: 1, display: "flex", flexDirection: "column", gap: 18 }}>
      <PillNav testIdPrefix="shipment-conditions"
        items={[["terms", "Terms", "shpcond-terms"], ["transport", "Transport document", "shpcond-transport"], ["cargo", "Cargo and places", "shpcond-cargo"]]}
        actions={canEdit && onUpdate ? (
          <button type="button" id="shpcond-edit-btn" data-testid="shipment-conditions-edit-btn" onClick={() => setEditing(true)} style={ctaStyle()}>
            <IconPencil size={12} />Edit conditions
          </button>
        ) : null} />

      <NextFrame id="shpcond-terms" testId="shipment-conditions-terms" label="Terms" glow>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.15fr) minmax(0, 1.35fr) minmax(0, 1fr)", gap: "4px 14px" }}>
          {mark(["contractType"], "shipment-conditions-check-contractType",
            <Fact id="shpcond-contract-type" testId="shipment-conditions-contract-type" label="Contract"
              sub={<span id="shpcond-contract-id" data-testid="shipment-conditions-contract-id">Contract ID{" "}
                <span style={{ fontFamily: HZ_MONO, color: shipment.contractId ? HZ.text : HZ.textFaint }}>{shipment.contractId || "—"}</span></span>}>
              {shipment.contractType && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <RoleTag color={central ? HZ.cyan : HZ.amber}>{shipment.contractType}</RoleTag>
                  {shipment.contractRef && <span style={{ fontFamily: HZ_MONO, fontSize: 12.5 }}>{shipment.contractRef}</span>}
                </span>
              )}
            </Fact>)}
          {mark(["incoterm"], "shipment-conditions-check-incoterm",
            <Fact id="shpcond-incoterm" testId="shipment-conditions-incoterm" label="Incoterm"
              sub={shipment.incoterm && payer ? `Under ${shipment.incoterm} the ${payer.toLowerCase()} pays the main carriage.` : null}>
              {shipment.incoterm && (
                <span style={{ display: "inline-flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontFamily: HZ_DISPLAY, fontSize: 18, fontWeight: 700 }}>{shipment.incoterm}</span>
                  <span style={{ fontFamily: HZ_BODY, fontSize: 12.5, fontWeight: 500, color: HZ.textMuted }}>{incotermName}</span>
                </span>
              )}
            </Fact>)}
          <Fact id="shpcond-booking-ref" testId="shipment-conditions-booking-ref" label="Booking reference" mono>{shipment.bookingRef}</Fact>
        </div>
      </NextFrame>

      <NextFrame id="shpcond-transport" testId="shipment-conditions-transport" label="Transport document">
        <div style={factGridStyle(3)}>
          <Fact id="shpcond-bl-number" testId="shipment-conditions-bl-number" label="House B/L number" mono
            sub={shipment.blNumber ? (BL_SOURCE_TEXT[shipment.blNumberSource] || null) : null}>
            {shipment.blNumber || <span style={{ fontFamily: HZ_BODY, fontWeight: 500, color: HZ.textMuted }}>Taken from the office series at issue</span>}
          </Fact>
          <Fact id="shpcond-bl-release-type" testId="shipment-conditions-bl-release-type" label="B/L release type">{shipment.blReleaseType}</Fact>
          <Fact id="shpcond-bl-to-order" testId="shipment-conditions-bl-to-order" label="Consignee on the B/L">
            {(BL_TO_ORDER_OPTIONS.find(o => o.value === (shipment.blToOrder || "")) || BL_TO_ORDER_OPTIONS[0]).label}
          </Fact>
          <Fact id="shpcond-master-bl-number" testId="shipment-conditions-master-bl-number" label="Master B/L number" mono>{shipment.masterBlNumber}</Fact>
          <Fact id="shpcond-master-bl-release-type" testId="shipment-conditions-master-bl-release-type" label="Master B/L release type">{shipment.masterBlReleaseType}</Fact>
          {shipment.coloadTariffReference && (
            <Fact id="shpcond-coload-tariff" testId="shipment-conditions-coload-tariff" label="Co-load tariff reference" mono
              sub="Cargo moves under the assigned Co-Loading NVOCC's own tariff with the vessel operator">{shipment.coloadTariffReference}</Fact>
          )}
        </div>
      </NextFrame>

      <NextFrame id="shpcond-cargo" testId="shipment-conditions-cargo" label="Cargo and places">
        <div style={factGridStyle(2)}>
          {mark(["commodityCode"], "shipment-conditions-check-commodityCode",
            <Fact id="shpcond-commodity" testId="shipment-conditions-commodity" label="Commodity">
              {shipment.commodityCode ? <CommodityDisplay code={shipment.commodityCode} /> : null}
            </Fact>)}
          <Fact id="shpcond-declared-value" testId="shipment-conditions-declared-value" label="Declared value" mono>
            {shipment.declaredValue != null ? fmtMoney(shipment.declaredValue, shipment.declaredValueCurrency) : null}
          </Fact>
          <Fact id="shpcond-place-of-receipt" testId="shipment-conditions-place-of-receipt" label="Place of receipt">{shipment.placeOfReceipt}</Fact>
          <Fact id="shpcond-place-of-delivery" testId="shipment-conditions-place-of-delivery" label="Place of delivery">{shipment.placeOfDelivery}</Fact>
        </div>
        {shipment.contractNotes && (
          <Fact id="shpcond-notes" testId="shipment-conditions-notes" label="Notes">
            <span style={{ fontWeight: 500, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{shipment.contractNotes}</span>
          </Fact>
        )}
      </NextFrame>
    </div>

    {editing && (
      <Modal title="Edit Conditions" onClose={() => setEditing(false)} width={560} data-testid="shipment-conditions-edit-modal">
        <ConditionsEditForm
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

export default ShipmentConditionsPage;
