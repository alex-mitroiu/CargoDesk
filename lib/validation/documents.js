"use strict";
// What a document needs before it can be generated (validation phase 2e, D1, TKT-VP6HMB): the same rules as the browser's
// src/utils/documentBuilders.js getMissingDocRequirements, which the Documents page shows before it builds anything; on the
// server since 2026-12-04, so POST /api/shipments/:id/documents/generate refuses what the page refuses
// (src/utils/docRequirements.parity.test.js keeps the two equal). A House B/L laid out by a document template skips them,
// as on the page: the template's own placed fields are its requirements.
//
// data: { shipment (camelCase), containers [{ hsCode, isDg }], shipper, consignee (customers: companyName,
// dgEmergencyContact), costLines (the shipment's SELL lines), parties [{ role, customerName }], booking { status },
// si { status } } → [what is missing, in words]

const partyByRole = (parties, role) => (parties || []).find(p => p.role === role) || null;

function missingDocRequirements(docCode, { shipment: sh, containers = [], shipper, consignee, costLines = [], parties = [], booking, si }) {
  const missing = [];
  const hasShipper   = !!(sh.shipperName || shipper?.companyName);
  const hasConsignee = !!(sh.consigneeName || consignee?.companyName);
  if (["BL01", "CI01", "CI02", "PL01", "CO01", "CD01", "DG01"].includes(docCode)) {
    if (!hasShipper) missing.push("Shipper");
    // A House B/L "to order" (of the shipper) names no consignee (TKT-C7EBU3 gap G11).
    if (!hasConsignee && !(docCode === "BL01" && sh.blToOrder === "SHIPPER")) missing.push("Consignee");
  }
  if (["BL01", "CI01", "CI02", "PL01", "CO01", "CD01"].includes(docCode) && containers.length === 0) {
    missing.push("At least one container");
  }
  if (["BL01", "CI01", "CI02", "PL01"].includes(docCode)) {
    if (!sh.pol) missing.push("Port of Loading");
    if (!sh.pod) missing.push("Port of Discharge");
  }
  if (docCode === "MB01") missing.push("The carrier's Master B/L: print it from the carrier's data, or upload its PDF (Documents → Carrier's Master B/L)");
  if (docCode === "BR01") {
    if (containers.length === 0) missing.push("At least one container");
    if (!sh.pol) missing.push("Port of Loading");
    if (!sh.pod) missing.push("Port of Discharge");
  }
  if (docCode === "BC01") {
    if (!booking || booking.status !== "Confirmed") missing.push("A confirmed carrier booking (confirm it on Carrier Booking → Review first)");
    if (containers.length === 0) missing.push("At least one container");
    if (!sh.pol) missing.push("Port of Loading");
    if (!sh.pod) missing.push("Port of Discharge");
  }
  if (docCode === "SI01") {
    if (!si || (si.status !== "Submitted" && si.status !== "Confirmed")) missing.push("Submitted Shipping Instructions (submit them on Shipping Instructions first)");
    if (containers.length === 0) missing.push("At least one container");
  }
  if (["AN01", "DO01"].includes(docCode)) {
    if (!hasConsignee) missing.push("Consignee");
    if (!sh.pod) missing.push("Port of Discharge");
    if (containers.length === 0) missing.push("At least one container");
  }
  if (docCode === "CD01" && containers.length > 0) {
    const noHs = containers.filter(c => !c.hsCode).length;
    if (noHs > 0) missing.push(`HS Code (missing on ${noHs} of ${containers.length} container${containers.length > 1 ? "s" : ""})`);
  }
  if (docCode === "IC01") {
    const insuranceProvider = partyByRole(parties, "Insurance Provider");
    if (!insuranceProvider?.customerName && !hasShipper) missing.push("Assured Party (Shipper or an assigned Insurance Provider)");
  }
  if (docCode === "DG01") {
    if (containers.filter(c => c.isDg).length === 0) missing.push("At least one container flagged as Dangerous Goods");
    if (!shipper?.dgEmergencyContact) missing.push("The shipper's dangerous goods emergency contact (on the shipper's customer profile)");
  }
  if ((docCode === "FR01" || docCode === "FR02") && costLines.length === 0) {
    missing.push("At least one valid SELL charge line");
  }
  return missing;
}

// The 400 answer, shaped like the shipment's (lib/validation/shipment.js).
const refusal = (docCode, missing) => ({ code: "VALIDATION", error: `Cannot generate ${docCode}: missing ${missing.join("; ")}`,
  problems: missing.map(message => ({ field: "document", rule: "prerequisite", page: "Documents", message })) });

module.exports = { missingDocRequirements, refusal };
