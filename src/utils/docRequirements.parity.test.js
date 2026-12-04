import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { getMissingDocRequirements } from "./documentBuilders";

// What a document needs before it is generated exists twice: the Documents page's (documentBuilders.js, checked before it
// builds anything) and the server's (lib/validation/documents.js, which POST /api/shipments/:id/documents/generate refuses
// with since validation phase 2e, 2026-12-04). Every case runs through both, and the two must agree, word for word.
const server = createRequire(import.meta.url)("../../lib/validation/documents.js");

const DOCS = ["BL01", "MB01", "BR01", "BC01", "SI01", "CI01", "CI02", "FR01", "FR02", "PL01", "CO01", "IC01", "DG01", "CD01", "AN01", "DO01", "LP01", "UP01"];
const full = {
  shipment: { shipperName: "Van Leeuwen Meubelen BV", consigneeName: "Hudson Home Imports Inc", pol: "NLRTM", pod: "USNYC", blToOrder: "" },
  containers: [{ hsCode: "940360", isDg: true }, { hsCode: "", isDg: false }],
  shipper: { companyName: "Van Leeuwen Meubelen BV", dgEmergencyContact: { contact: "DG Desk", phone: "+31 10 428 1100" } },
  consignee: { companyName: "Hudson Home Imports Inc" },
  costLines: [{ id: "CL-1" }],
  parties: [{ role: "Insurance Provider", customerName: "Rotterdam Marine Insurance NV" }],
  booking: { status: "Confirmed" },
  si: { status: "Submitted" },
};
const CASES = {
  "a complete shipment": full,
  "nothing at all": { shipment: {}, containers: [], shipper: null, consignee: null, costLines: [], parties: [], booking: null, si: null },
  "no consignee, a House B/L to order of the shipper": { ...full, shipment: { ...full.shipment, consigneeName: "", blToOrder: "SHIPPER" }, consignee: null },
  "no containers": { ...full, containers: [] },
  "a booking still pending, instructions in draft": { ...full, booking: { status: "Pending" }, si: { status: "Draft" } },
  "no DG container, no emergency contact": { ...full, containers: [{ hsCode: "940360", isDg: false }], shipper: { companyName: "Van Leeuwen Meubelen BV" } },
  "no ports": { ...full, shipment: { ...full.shipment, pol: "", pod: "" } },
};

describe("document prerequisites: the Documents page and the server agree", () => {
  for (const [name, data] of Object.entries(CASES)) {
    it(name, () => {
      for (const doc of DOCS) expect(server.missingDocRequirements(doc, data), `${doc}`).toEqual(getMissingDocRequirements(doc, data));
    });
  }

  it("finds what is missing, and the server's answer names it", () => {
    expect(server.missingDocRequirements("BL01", CASES["no containers"])).toEqual(["At least one container"]);
    expect(server.missingDocRequirements("CD01", full)).toEqual(["HS Code (missing on 1 of 2 containers)"]);
    expect(server.missingDocRequirements("BC01", CASES["a booking still pending, instructions in draft"])).toEqual(["A confirmed carrier booking (confirm it on Carrier Booking → Review first)"]);
    const r = server.refusal("BL01", ["Shipper", "Consignee"]);
    expect(r.code).toBe("VALIDATION");
    expect(r.error).toBe("Cannot generate BL01: missing Shipper; Consignee");
    expect(r.problems.map(p => p.rule)).toEqual(["prerequisite", "prerequisite"]);
  });
});
