import { useState, useEffect } from "react";
import { T , addDays, diffDays } from "../../tokens";
import { useAuth } from "../../AuthContext";
import { useResizableColumns, ColResizer } from "../../components/primitives/useResizableColumns.jsx";
import { api } from "../../api";
import Btn from "../../components/primitives/Btn";
import Badge from "../../components/primitives/Badge";
import {Inp, BtnToggle, Field, Sel, Textarea, ContractTypeInput} from "../../components/primitives/Form";
import CarrierCombobox from "../../components/shared/CarrierCombobox";
import { ContainerTypeField } from "../../components/shared/ContainerTypePickerModal";
import { Modal, ConfirmModal } from "../../components/primitives/Modal";
import ActionMenu from "../../components/primitives/ActionMenu";
import { IconPencil, IconClose, IconClipboard, IconBuilding } from "../../components/primitives/Icon";
import CarrierProfileModal from "../../components/carriers/CarrierProfileModal";
import EntityHistoryModal from "../../components/shared/EntityHistoryModal";
import DatePicker from "../../components/primitives/DatePicker";
import PortField from "../../components/shared/PortField";
import { VesselField } from "../../components/shared/VesselCombobox";

// ─── Carrier groups (corporate ownership) ─────────────────────────────────────

const CARRIER_GROUPS = {
  "Maersk Group":               ["MAEU", "SAFM", "MCPU", "SGCA"],
  "CMA CGM Group":              ["CMDU", "ANL", "APL", "CNC", "OOL"],
  "MSC":                        ["MSCU"],
  "Hapag-Lloyd":                ["HLCU"],
  "Ocean Network Express (ONE)":["ONEY", "KKLU", "MSLU", "NYKU"],
  "Evergreen Line":             ["EGLV"],
  "Yang Ming":                  ["YMLU"],
  "HMM (Hyundai Merchant Marine)": ["HDMU"],
  "COSCO Group":                ["COSU", "OOLU", "GETU"],
  "Zim":                        ["ZIMU"],
  "Wan Hai Lines":              ["WHLC"],
  "Pacific International Lines":["PILU"],
};

// Reverse lookup: carrier code → group name
const CARRIER_GROUP_MAP = Object.fromEntries(
  Object.entries(CARRIER_GROUPS).flatMap(([group, codes]) => codes.map(c => [c, group]))
);

const GroupMembersModal = ({ groupName, carriers, onClose }) => {
  const members = CARRIER_GROUPS[groupName] || [];
  const byCode = Object.fromEntries(carriers.map(c => [c.code, c]));

  return (
    <Modal title={groupName} onClose={onClose} width={420}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted, marginBottom: 8 }}>
          {members.length} known carrier code{members.length !== 1 ? "s" : ""} in this group
        </div>
        {members.map(code => {
          const known = byCode[code];
          return (
            <div key={code} style={{
              display: "flex", alignItems: "center", gap: 12,
              padding: "9px 14px", borderRadius: 7,
              background: known ? T.bg : "transparent",
              border: `1px solid ${known ? T.border : T.border + "44"}`,
              opacity: known ? 1 : 0.45,
            }}>
              <span style={{ fontFamily: T.mono, fontSize: 13, fontWeight: 700,
                color: known ? T.accent : T.textMuted, minWidth: 46 }}>{code}</span>
              <span style={{ fontFamily: T.body, fontSize: 13, color: known ? T.text : T.textMuted }}>
                {known ? known.name : "not in registry"}
              </span>
            </div>
          );
        })}
        <div style={{ marginTop: 8, fontFamily: T.body, fontSize: 11, color: T.textMuted,
          borderTop: `1px solid ${T.border}`, paddingTop: 10 }}>
          Greyed codes are not yet added to your carrier registry.
        </div>
      </div>
    </Modal>
  );
};

// ──────────────────────────────────────────────────────────────────────────────

const CarrierForm = ({ init = {}, onSave, onCancel, existing = [] }) => {
  const [code, setCode] = useState(init.code || "");
  const [name, setName] = useState(init.name || "");
  const isEdit = !!init.code;
  const codeClean = code.trim().toUpperCase();
  const dupCode = !isEdit && existing.some(c => c.code === codeClean);
  const valid = codeClean.length >= 2 && codeClean.length <= 6 && name.trim().length >= 2 && !dupCode;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Inp label="Carrier Code" value={code} onChange={v => setCode(v.toUpperCase())}
        placeholder="HLCU" mono maxLength={6} required hint="2–6 uppercase chars (e.g. MAEU, HLCU)" />
      {dupCode && <div style={{ fontFamily: T.body, fontSize: 12, color: T.danger }}>A carrier with code "{codeClean}" already exists.</div>}
      <Inp label="Carrier Name" value={name} onChange={setName} placeholder="Hapag-Lloyd" required />
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", paddingTop: 4 }}>
        <Btn variant="secondary" onClick={onCancel}>Cancel</Btn>
        <Btn onClick={() => valid && onSave({ code: codeClean, name: name.trim() })} disabled={!valid}>
          {isEdit ? "Save Changes" : "Add Carrier"}
        </Btn>
      </div>
    </div>
  );
};

const ShipmentForm = ({ init = {}, onSave, onCancel }) => {
  const [polPort, setPolPort] = useState(init.pol ? { unlocode: init.pol, name: "" } : null);
  const [podPort, setPodPort] = useState(init.pod ? { unlocode: init.pod, name: "" } : null);
  const [f, setF] = useState({
    carrierCode:   init.carrierCode   || "",
    contractType:  init.contractType  || "SPOT",
    contractNotes: init.contractNotes || "",
    status:        init.status        || "Active",
    etd:           init.etd           || "",
    eta:           init.eta           || "",
    bookingRef:    init.bookingRef     || "",
    blNumber:      init.blNumber      || "",
    vessel:        init.vessel        || "",
    vesselImo:     init.vesselImo     || "",
    voyage:        init.voyage        || "",
    incoterm:      init.incoterm      || "",
  });
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const valid = polPort?.unlocode?.length === 5 && podPort?.unlocode?.length === 5
    && f.carrierCode && f.contractType.trim().length > 0 && f.incoterm !== "";

  const handleSave = () => {
    if (!valid) return;
    onSave({ ...f, pol: polPort.unlocode, pod: podPort.unlocode });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Ports */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <PortField label="Port of Loading"   value={polPort} onChange={setPolPort} placeholder="Search POL (NLRTM, Rotterdam…)" required />
        <PortField label="Port of Discharge" value={podPort} onChange={setPodPort} placeholder="Search POD (CNSHA, Shanghai…)" required />
      </div>

      {/* Carrier */}
      <Field label="Carrier" required>
        <CarrierCombobox value={f.carrierCode} onChange={set("carrierCode")} />
      </Field>

      {/* Incoterm — mandatory */}
      <Sel label="Incoterm" value={f.incoterm} onChange={set("incoterm")} required
        options={[
          { value: "", label: "Select incoterm…" },
          ...INCOTERMS_2020.map(t => ({ value: t.code, label: `${t.code} – ${t.name}` })),
        ]}
      />

      {/* Dates + references */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <DatePicker label="ETD" value={f.etd} onChange={set("etd")} hint="Estimated Departure" />
        <DatePicker label="ETA" value={f.eta} onChange={set("eta")} hint="Estimated Arrival"
          minDate={f.etd || undefined} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <Inp label="Booking Reference" value={f.bookingRef} onChange={set("bookingRef")} placeholder="BK-2025-00123" mono />
        <Inp label="B/L Number"        value={f.blNumber}   onChange={set("blNumber")}   placeholder="MAEU123456789" mono />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <VesselField
          vessel={f.vesselImo ? { imo: f.vesselImo, name: f.vessel } : null}
          onSelect={v => setF(p => ({ ...p, vessel: v ? v.name : "", vesselImo: v ? v.imo : "" }))}
        />
        <Inp label="Voyage/Loop" value={f.voyage} onChange={set("voyage")} placeholder="423E" mono />
      </div>

      {/* Contract */}
      <ContractTypeInput value={f.contractType} onChange={set("contractType")} />
      <Textarea label="Contract Notes" value={f.contractNotes} onChange={set("contractNotes")}
        placeholder="Optional reference, contract IDs, remarks…" rows={2} />
      <Sel label="Status" value={f.status} onChange={set("status")}
        options={STATUSES.map(s => ({ value: s, label: s }))} />

      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", paddingTop: 4 }}>
        <Btn variant="secondary" onClick={onCancel}>Cancel</Btn>
        <Btn onClick={handleSave} disabled={!valid}>
          {init.id ? "Save Changes" : "Create Shipment"}
        </Btn>
      </div>
    </div>
  );
};

const ContainerForm = ({ init = {}, onSave, onCancel }) => {
  const [f, setF] = useState({ number: init.number || "", size: init.size || "40", type: init.type || "DC" });
  const set = k => v => setF(p => ({ ...p, [k]: v }));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <Inp label="Container Number" value={f.number}
        onChange={v => set("number")(v.toUpperCase().replace(/\s/g, ""))}
        placeholder="MAEU1234567" mono required />
      <ContainerTypeField
        size={f.size} type={f.type}
        onChange={opt => setF(p => ({ ...p, size: opt?.size || "", type: opt?.type || "" }))}
      />
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <Btn variant="secondary" onClick={onCancel}>Cancel</Btn>
        <Btn onClick={() => f.number.length >= 4 && onSave(f)} disabled={f.number.length < 4}>
          {init.id ? "Update Container" : "Add Container"}
        </Btn>
      </div>
    </div>
  );
};

const AllocationForm = ({ init = {}, onSave, onCancel }) => {
  const isEdit = !!init.id;
  const [carrierCode,    setCarrierCode]    = useState(init.carrierCode   || "");
  const [teuStr,         setTeuStr]         = useState(init.allocatedTEU  ? String(init.allocatedTEU) : "");
  const [effectiveDate,  setEffectiveDate]  = useState(init.effectiveDate || "");
  const [endDate,        setEndDate]        = useState(init.endDate       || "");
  const [serverErr,      setServerErr]      = useState("");

  const handleEffectiveChange = val => {
    setEffectiveDate(val);
    setServerErr("");
    if (endDate && val && endDate < val) setEndDate(val);
    if (endDate && val) {
      const maxEnd = addDays(val, 90);
      if (endDate > maxEnd) setEndDate(maxEnd);
    }
  };

  const teu   = parseInt(teuStr) || 0;
  const valid = carrierCode && teu > 0 && effectiveDate && endDate && endDate >= effectiveDate;

  const handleSave = async () => {
    if (!valid) return;
    try {
      await onSave({ carrierCode, allocatedTEU: teu, effectiveDate, endDate });
    } catch (e) {
      setServerErr(e.message || "Could not save — check for overlapping periods.");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Field label="Carrier" required>
        <CarrierCombobox value={carrierCode} onChange={v => { setCarrierCode(v); setServerErr(""); }} />
      </Field>
      <Inp label="Allocated Space (TEU)" value={teuStr} onChange={setTeuStr}
        type="number" placeholder="100" required hint="Total TEU awarded by this carrier for the period" />

      {/* Date range — mandatory */}
      <div style={{ background: T.bg, border: `1px solid ${T.border}`, borderRadius: 8, padding: "14px 16px" }}>
        <div style={{ fontFamily: T.body, fontSize: 10.5, color: T.textMuted, fontWeight: 600,
          textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 12 }}>
          Effective Period <span style={{ color: T.danger }}>*</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <DatePicker
            label="Effective From"
            value={effectiveDate}
            onChange={handleEffectiveChange}
            placeholder="Start date…"
          />
          <DatePicker
            label="Effective To"
            value={endDate}
            onChange={v => { setEndDate(v); setServerErr(""); }}
            minDate={effectiveDate || undefined}
            maxDate={effectiveDate ? addDays(effectiveDate, 90) : undefined}
            placeholder="End date…"
            disabled={!effectiveDate}
          />
        </div>
        {effectiveDate && endDate && (
          <div style={{ marginTop: 8, fontFamily: T.mono, fontSize: 11, color: T.textMuted }}>
            {diffDays(effectiveDate, endDate) + 1} day period
          </div>
        )}
      </div>

      {serverErr && (
        <div style={{ fontFamily: T.body, fontSize: 12, color: T.danger, background: T.dangerBg,
          border: `1px solid ${T.danger}44`, borderRadius: 6, padding: "8px 12px" }}>
          {serverErr}
        </div>
      )}

      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", paddingTop: 4 }}>
        <Btn variant="secondary" onClick={onCancel}>Cancel</Btn>
        <Btn onClick={handleSave} disabled={!valid}>
          {isEdit ? "Save Changes" : "Add Configuration"}
        </Btn>
      </div>
    </div>
  );
};

// ─── Page: Carrier Registry ───────────────────────────────────────────────────

const CarriersPage = ({ carriers, onAdd, onEdit, onDelete, onOpenLineAgent }) => {
  const { canManageMdm } = useAuth();
  const [modal,          setModal]          = useState(null);
  const [confirm,        setConfirm]        = useState(null);
  const [historyCarrier, setHistoryCarrier] = useState(null);
  const [groupModal,     setGroupModal]     = useState(null);
  // The carrier's profile (§8.53): its offices, coverage, our account numbers and connection.
  const [profileCarrier, setProfileCarrier] = useState(null);
  const { template, startResize } = useResizableColumns("mdm-carriers-v2", [130, 200, 180, 160]);
  const headers = ["Code", "Name", "Group", "Actions"];

  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 28 }}>
        <div>
          <h1 style={{ fontFamily: T.head, fontSize: 26, fontWeight: 800, color: T.text, margin: 0 }}>Carrier Registry</h1>
          <p style={{ fontFamily: T.body, fontSize: 13, color: T.textMuted, margin: "4px 0 0" }}>
            {carriers.length} carrier{carriers.length !== 1 ? "s" : ""} · reference database for shipments &amp; allocations · open a carrier for its offices, coverage and our account numbers
          </p>
        </div>
        {canManageMdm && <Btn onClick={() => setModal("add")} size="lg">＋ Add Carrier</Btn>}
      </div>

      <div style={{ background: T.surface, borderRadius: 12, border: `1px solid ${T.border}`, overflow: "hidden" }}>
        <div style={{ display: "grid", gridTemplateColumns: template,
          padding: "10px 20px", borderBottom: `1px solid ${T.border}` }}>
          {headers.map((h, i) => (
            <div key={i} style={{ position: "relative", paddingLeft: 6, fontFamily: T.body, fontSize: 10.5, fontWeight: 600, color: T.textMuted, textTransform: "uppercase", letterSpacing: ".08em" }}>
              {h}{i < headers.length - 1 && <ColResizer onStart={e => startResize(i, e)} />}
            </div>
          ))}
        </div>

        {carriers.length === 0 ? (
          <div style={{ padding: 48, textAlign: "center", color: T.textMuted, fontFamily: T.body, fontSize: 14 }}>
            No carriers yet. Add your first carrier above.
          </div>
        ) : carriers.map(c => (
          <div key={c.code} style={{ display: "grid", gridTemplateColumns: template,
            padding: "14px 20px", borderBottom: `1px solid ${T.border}22`, alignItems: "center",
            transition: "background .1s" }}
            onMouseEnter={e => e.currentTarget.style.background = T.surfaceHover}
            onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
            <button type="button" onClick={() => setProfileCarrier(c)} title={`${c.code}: offices, coverage and account numbers`}
              data-testid={`mdm-carrier-profile-${c.code}`}
              style={{ fontFamily: T.mono, fontSize: 14, color: T.accent, fontWeight: 700, background: "none", border: "none", padding: 0,
                cursor: "pointer", textAlign: "left", justifySelf: "start" }}>{c.code}</button>
            <span style={{ fontFamily: T.body, fontSize: 14, color: T.text }}>{c.name}</span>
            <div>
              {CARRIER_GROUP_MAP[c.code] ? (
                <button type="button" onClick={() => setGroupModal(CARRIER_GROUP_MAP[c.code])}
                  style={{
                    fontFamily: T.body, fontSize: 11, fontWeight: 600,
                    color: T.accent, background: T.accentBg,
                    border: `1px solid ${T.accent}44`, borderRadius: 5,
                    padding: "2px 9px", cursor: "pointer",
                  }}>
                  {CARRIER_GROUP_MAP[c.code]}
                </button>
              ) : (
                <span style={{ fontFamily: T.body, fontSize: 11, color: T.border }}>—</span>
              )}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <ActionMenu items={[
                { icon: IconBuilding, label: "Line agents & accounts", onClick: () => setProfileCarrier(c) },
                ...(canManageMdm ? [{ icon: IconPencil, label: "Edit", onClick: () => setModal(c) }] : []),
                { icon: IconClipboard, label: "History", onClick: () => setHistoryCarrier(c) },
                ...(canManageMdm ? [{ icon: IconClose, label: "Remove", variant: "danger", onClick: () => setConfirm(c.code) }] : []),
              ]} />
            </div>
          </div>
        ))}
      </div>

      {modal === "add" && (
        <Modal title="Add Carrier" onClose={() => setModal(null)}>
          <CarrierForm existing={carriers}
            onSave={data => { onAdd(data); setModal(null); }}
            onCancel={() => setModal(null)} />
        </Modal>
      )}
      {modal && modal !== "add" && (
        <Modal title="Edit Carrier" onClose={() => setModal(null)}>
          <CarrierForm init={modal} existing={carriers}
            onSave={data => { onEdit(modal.code, data); setModal(null); }}
            onCancel={() => setModal(null)} />
        </Modal>
      )}
      {confirm && (
        <ConfirmModal
          message={`Remove carrier "${confirm}" from the registry? Existing shipments referencing this code will not be deleted.`}
          onConfirm={() => { onDelete(confirm); setConfirm(null); }}
          onCancel={() => setConfirm(null)} />
      )}
      {historyCarrier && (
        <EntityHistoryModal
          entityType="carrier"
          entityId={historyCarrier.code}
          title={`History — ${historyCarrier.code}`}
          headerContent={
            <>
              <span style={{ fontFamily: T.mono, fontSize: 12, color: T.accent, fontWeight: 700 }}>{historyCarrier.code}</span>
              <span style={{ fontFamily: T.body, fontSize: 12, color: T.text }}>{historyCarrier.name}</span>
            </>
          }
          onClose={() => setHistoryCarrier(null)} />
      )}
      {profileCarrier && (
        <CarrierProfileModal carrier={profileCarrier} canEdit={canManageMdm} onClose={() => setProfileCarrier(null)} onOpenLineAgent={onOpenLineAgent} />
      )}
      {groupModal && (
        <GroupMembersModal
          groupName={groupModal}
          carriers={carriers}
          onClose={() => setGroupModal(null)} />
      )}
    </div>
  );
};

// ─── Page: Shipments List ─────────────────────────────────────────────────────

export default CarriersPage;