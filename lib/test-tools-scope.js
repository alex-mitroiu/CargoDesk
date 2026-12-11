// Test Tools lists show only what belongs to shipments the user can see (audit R6, TKT-58E1KT, 2026-12-06). The demo
// carrier's bookings, transport documents, events, arrival notices and VGM declarations, the eBL platform's documents and
// the demo CMA CGM's bookings were listed whole to anyone allowed into Test Tools. An admin or an operator sees every
// shipment (applyShipmentAccessFilter), so nothing changes for them; an office-scoped OCC/BK user now sees only the rows
// of their own shipments. A row that can't be traced to a shipment CargoDesk still holds isn't shown to a scoped user.
// Vessel calls (a vessel's schedule, no shipment in it) stay unscoped.
module.exports = function createTestToolsScope({ query, mapShipment, applyShipmentAccessFilter }) {
  // null = the user sees every shipment; else the ids they see.
  async function visibleIds(req) {
    const rows = await query("SELECT * FROM shipments");
    const visible = await applyShipmentAccessFilter(rows.map(mapShipment), req.user, req);
    return visible.length === rows.length ? null : new Set(visible.map(s => s.id));
  }

  // Which shipment each reference belongs to, per kind of reference (the placeholder list, as the rest of CargoDesk does).
  const where = (column, refs) => `${column} IN (${refs.map((_, i) => `$${i + 1}`).join(",")})`;
  const LOOKUPS = {
    booking: async refs => [
      ...await query(`SELECT shipment_id, booking_ref AS ref FROM carrier_bookings WHERE ${where("booking_ref", refs)}`, refs),
      ...await query(`SELECT shipment_id, carrier_booking_request_reference AS ref FROM carrier_bookings WHERE ${where("carrier_booking_request_reference", refs)}`, refs)],
    td: refs => query(`SELECT shipment_id, reference AS ref FROM transport_documents WHERE ${where("reference", refs)}`, refs),
    si: refs => query(`SELECT shipment_id, si_reference AS ref FROM shipping_instructions WHERE ${where("si_reference", refs)}`, refs),
    container: refs => query(`SELECT shipment_id, container_number AS ref FROM containers WHERE ${where("container_number", refs)}`, refs),
  };

  async function byShipment(req, rows, idOf) {
    const seen = await visibleIds(req);
    return seen ? rows.filter(r => seen.has(idOf(r))) : rows;
  }

  // keys: [[kind, row => reference], …]; a row is kept when any of its references leads to a visible shipment.
  async function byReference(req, rows, keys) {
    const seen = await visibleIds(req);
    if (!seen) return rows;
    const owners = {};
    for (const [kind, refOf] of keys) {
      const refs = [...new Set(rows.map(refOf).filter(Boolean).map(String))];
      owners[kind] = new Map();
      for (const r of refs.length ? await LOOKUPS[kind](refs) : []) {
        if (!owners[kind].has(r.ref)) owners[kind].set(r.ref, new Set());
        owners[kind].get(r.ref).add(r.shipment_id);
      }
    }
    return rows.filter(row => keys.some(([kind, refOf]) => [...(owners[kind].get(String(refOf(row) || "")) || [])].some(id => seen.has(id))));
  }

  // A demo Track & Trace event names its booking (or, for a container event, the container).
  const eventBooking = ev => {
    const sd = ev?.shipmentDetails || {};
    return [sd.documentReference, ...(sd.additionalDocumentReferences || [])].find(d => d?.type === "BOOKING")?.reference || null;
  };
  const eventContainer = ev => ev?.equipmentDetails?.equipmentReference || null;

  return { visibleIds, byShipment, byReference, eventBooking, eventContainer };
};
