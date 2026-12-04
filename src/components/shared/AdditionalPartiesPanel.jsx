import { useState } from "react";
import useUnsavedChanges, { revealElement } from "../../hooks/useUnsavedChanges";
import { ADDITIONAL_PARTY_ROLES } from "../../tokens";
import { api } from "../../api";
import { toast } from "../../toast";
import { useAuth } from "../../AuthContext";
import { inputBase } from "../primitives/Form";
import Btn from "../primitives/Btn";
import Spinner from "../primitives/Spinner";
import CustomerCombobox from "./CustomerCombobox";
import { HZ, HZ_BODY, HZ_DISPLAY, useHorizonFonts } from "../../pages/shipments/shipmentDetailTheme";
import { pillBtnStyle } from "../../pages/shipments/schedules/SchedulesParts";
import { NextFrame, factLabelStyle } from "./NextFacts";

// The Line Agent candidates modal is gone: an office of the carrier found twice via linked ports is picked on the
// shipment's carrier office tiles (Contracts & Schedules, §8.53).

// ─── Additional Parties Panel (Epic TKT-5XFCAP, Story TKT-J7BLP6) ─────────────
// Generic, extensible party-role assignment sitting alongside the 4 fixed
// shipper/consignee/notify/principal cards on PartiesOfficesPanel — a variable-
// length list (add/remove independently), so it follows ContainerEventsPanel's
// idiom (dashed add-affordance revealing an inline form) rather than either of
// that panel's own two sub-patterns (a fixed-set modal, a bare inline select).

// `parties` (null while loading) and `onChanged` (re-fetches it) come from the parent
// ShipmentPartiesPage, shared with the sibling PartiesOfficesPanel — this panel used to run its
// own independent shipmentParties.list fetch, a real duplicate request every time this tab loaded
// (2026-09-25 audit finding).
// `locked`: the shipment is Completed or Cancelled, so its parties can't change (TKT-SPXTGR).
const AdditionalPartiesPanel = ({ shipmentId, parties, onChanged, locked = false }) => {
  const { canEditShipments } = useAuth();
  const canEdit = canEditShipments && !locked;
  const [adding,       setAdding]       = useState(false);
  const [newRole,      setNewRole]      = useState("");
  const [newCustomer,  setNewCustomer]  = useState({ id: "", name: "" });
  const [editingId,    setEditingId]    = useState(null);
  const [editCustomer, setEditCustomer] = useState({ id: "", name: "" });
  const [saving,       setSaving]       = useState(false);

  const assignedRoles  = new Set((parties || []).map(p => p.role));
  const availableRoles = ADDITIONAL_PARTY_ROLES.filter(r => !assignedRoles.has(r));
  const sorted = [...(parties || [])].sort(
    (a, b) => ADDITIONAL_PARTY_ROLES.indexOf(a.role) - ADDITIONAL_PARTY_ROLES.indexOf(b.role)
  );

  // Both → true when saved; a refusal is toasted here.
  const handleAdd = async () => {
    if (!newRole || !newCustomer.id) return false;
    setSaving(true);
    let saved = false;
    try {
      await api.shipmentParties.create(shipmentId, { role: newRole, customerId: newCustomer.id, customerName: newCustomer.name });
      setAdding(false); setNewRole(""); setNewCustomer({ id: "", name: "" });
      saved = true;
      await onChanged();
    } catch (e) { toast.error(e.message); }
    setSaving(false);
    return saved;
  };

  const handleReassign = async id => {
    if (!editCustomer.id) return false;
    setSaving(true);
    let saved = false;
    try {
      await api.shipmentParties.update(shipmentId, id, { customerId: editCustomer.id, customerName: editCustomer.name });
      setEditingId(null);
      saved = true;
      await onChanged();
    } catch (e) { toast.error(e.message); }
    setSaving(false);
    return saved;
  };

  // Leaving the page with a party half added or reassigned (validation phase 3): a complete one is saved as Add Party /
  // Save saves it; a role with no party picked yet keeps the page.
  const addDirty = adding && (!!newRole || !!newCustomer.id);
  const editing = editingId ? (parties || []).find(p => p.id === editingId) : null;
  const reassignDirty = !!editing && !!editCustomer.id && editCustomer.id !== (editing.customerId || "");
  useUnsavedChanges({
    id: "additional-parties", label: "Additional parties",
    enabled: !locked,
    isDirty: () => addDirty || reassignDirty,
    save: async () => {
      if (addDirty) {
        if (!newRole || !newCustomer.id) return { ok: false, error: `pick ${newRole ? "the party" : "the role"} for the new party, or Cancel` };
        if (!(await handleAdd())) return { ok: false, shown: true, error: "the party wasn't added" };
      }
      if (reassignDirty && !(await handleReassign(editing.id))) return { ok: false, shown: true, error: "the party wasn't saved" };
      return { ok: true };
    },
    reveal: () => revealElement(document.querySelector(addDirty ? '[data-testid="shipment-parties-additional-add-form"]'
      : `[data-testid="shipment-parties-additional-row-${editingId}"]`)),
  });

  const handleRemove = async id => {
    try {
      await api.shipmentParties.remove(shipmentId, id);
      await onChanged();
    } catch (e) { toast.error(e.message); }
  };

  useHorizonFonts();

  if (parties === null) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 8, color: HZ.textMuted,
        fontFamily: HZ_BODY, fontSize: 13, padding: "20px 0" }}>
        <Spinner size="sm" /> Loading additional parties…
      </div>
    );
  }

  // Trade Horizon Next (2026-12-04, mockup 2DgaCBJh, approved): a frame with ＋ Add party on its right; each party a row
  // (its role, the party, ✎ to reassign and × to remove); the add form opens under the rows.
  const rowStyle = () => ({ display: "grid", gridTemplateColumns: "minmax(140px, 220px) minmax(0, 1fr) auto", alignItems: "center", gap: 12,
    padding: "9px 10px", borderBottom: `1px solid ${HZ.border}` });
  const iconBtn = hover => ({ width: 26, height: 26, borderRadius: 999, border: `1px solid ${HZ.border}`, background: HZ.tint, color: HZ.textMuted,
    display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0, fontSize: hover === "remove" ? 14 : 12, lineHeight: 1 });
  return (
    <NextFrame id="shpparties-additional-panel" testId="shipment-parties-additional-panel" label="Additional parties"
      right={canEdit && !adding && availableRoles.length > 0 ? (
        <button id="shpparties-additional-add-btn" data-testid="shipment-parties-additional-add-btn" type="button" onClick={() => setAdding(true)}
          style={{ ...pillBtnStyle({ accent: true }), padding: "4px 12px", fontSize: 11.5 }}>
          ＋ Add party
        </button>
      ) : null}>

      {sorted.length === 0 ? (
        <div style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.textMuted }}>No additional parties assigned yet.</div>
      ) : (
        <div>
          <div style={{ ...rowStyle(), padding: "0 10px 7px" }} aria-hidden>
            <span style={factLabelStyle()}>Role</span><span style={factLabelStyle()}>Party</span><span />
          </div>
          {sorted.map(p => (
            <div key={p.id} id={`shpparties-additional-${p.id}`} data-testid={`shipment-parties-additional-row-${p.id}`}
              style={editingId === p.id ? { padding: "10px", borderBottom: `1px solid ${HZ.border}` } : rowStyle()}>
              {editingId === p.id ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <span style={factLabelStyle()}>{p.role}</span>
                  <CustomerCombobox label="Customer" value={editCustomer} onChange={setEditCustomer} roleFilter={p.role} />
                  <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                    <Btn size="sm" variant="secondary" onClick={() => setEditingId(null)} data-testid={`shipment-parties-additional-${p.id}-cancel-btn`}>Cancel</Btn>
                    <Btn size="sm" disabled={saving || !editCustomer.id} onClick={() => handleReassign(p.id)} data-testid={`shipment-parties-additional-${p.id}-save-btn`}>
                      {saving ? "Saving…" : "Save"}
                    </Btn>
                  </div>
                </div>
              ) : (
                <>
                  <span style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.textMuted }}>{p.role}</span>
                  <span style={{ fontFamily: HZ_DISPLAY, fontSize: 14, fontWeight: 700, color: HZ.text, overflowWrap: "anywhere" }}>{p.customerName}</span>
                  {canEdit ? (
                    <span style={{ display: "inline-flex", gap: 6 }}>
                      <button type="button" title="Reassign customer" aria-label={`Reassign the ${p.role}`}
                        data-testid={`shipment-parties-additional-${p.id}-reassign-btn`}
                        onClick={() => { setEditingId(p.id); setEditCustomer({ id: p.customerId, name: p.customerName }); }}
                        style={iconBtn("reassign")}>
                        ✎
                      </button>
                      <button type="button" title="Remove" aria-label={`Remove the ${p.role}`} onClick={() => handleRemove(p.id)}
                        data-testid={`shipment-parties-additional-${p.id}-remove-btn`}
                        style={iconBtn("remove")}
                        onMouseEnter={e => { e.currentTarget.style.color = HZ.crit; }}
                        onMouseLeave={e => { e.currentTarget.style.color = HZ.textMuted; }}>
                        ×
                      </button>
                    </span>
                  ) : <span />}
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {canEdit && adding && (
        <div id="shpparties-additional-add-form" data-testid="shipment-parties-additional-add-form" style={{ display: "flex", flexDirection: "column", gap: 8, padding: 12,
          borderRadius: 12, border: `1px dashed color-mix(in srgb, ${HZ.cyan} 40%, transparent)`, background: HZ.tint }}>
          <select id="shpparties-additional-role-select" data-testid="shipment-parties-additional-role-select" value={newRole} onChange={e => setNewRole(e.target.value)}
            aria-label="Role" style={{ ...inputBase, fontFamily: HZ_BODY, fontSize: 12, cursor: "pointer" }}>
            <option value="">Select role…</option>
            {availableRoles.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
          <CustomerCombobox label="Customer" value={newCustomer} onChange={setNewCustomer} roleFilter={newRole} />
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Btn size="sm" variant="secondary" onClick={() => setAdding(false)} data-testid="shipment-parties-additional-add-cancel-btn">Cancel</Btn>
            <Btn id="shpparties-additional-save-btn" data-testid="shipment-parties-additional-save-btn" size="sm" disabled={saving || !newRole || !newCustomer.id} onClick={handleAdd}>
              {saving ? "Saving…" : "Add Party"}
            </Btn>
          </div>
        </div>
      )}
    </NextFrame>
  );
};
export default AdditionalPartiesPanel;
