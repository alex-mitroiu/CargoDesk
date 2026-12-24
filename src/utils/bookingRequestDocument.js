import { api } from "../api";
import { dispatchDocBuilder, getMissingDocRequirements } from "./documentBuilders";

// The BR01 Carrier Booking Request for an e-mailed booking (2026-12-23, ARCHITECTURE.md §8.77): built from the same data the Generate
// Document dialog gathers for BR01 (containers, shipper, consignee, parties, the carrier's doors), saved to the shipment's documents
// (the server renders and signs the PDF), and attached to the e-mail. Returns { doc } or { missing: [what the document still needs] }.
export async function generateBookingRequestDocument(shipment) {
  const [ctrsRaw, shipper, consignee, parties, bookingDoors] = await Promise.all([
    api.containers.list(),
    shipment.shipperId ? api.customers.get(shipment.shipperId).catch(() => null) : Promise.resolve(null),
    shipment.consigneeId ? api.customers.get(shipment.consigneeId).catch(() => null) : Promise.resolve(null),
    api.shipmentParties.list(shipment.id).catch(() => []),
    api.carrierBooking.doors(shipment.id).catch(() => null),
  ]);
  const all = Array.isArray(ctrsRaw) ? ctrsRaw : (ctrsRaw?.results ?? []);
  const containers = all.filter(c => c.shipmentId === shipment.id);
  const missing = getMissingDocRequirements("BR01", { shipment, containers, shipper, consignee, costLines: [], parties, booking: null, si: null });
  if (missing.length) return { missing };
  const docNum = `${shipment.id}-${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const docDate = new Date().toISOString().slice(0, 10);
  const html = dispatchDocBuilder("BR01", { shipment, invNumber: docNum, invDate: docDate, notes: "", containers, shipper, consignee, costLines: [], parties,
    exportFilingItn: null, rateSnapshotId: null, booking: null, si: null, taxInfo: null, carrierArrivalNotice: null, bookingDoors, haulagePlan: null });
  const doc = await api.documents.generate(shipment.id, { html, filename: `BR01-${docNum}-${docDate}.pdf`, docType: "BR01" });
  return { doc };
}
