import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";

// The carrier offices audit, F7 (TKT-FZCDNN): screenShipmentById screens the names of the carrier offices a shipment holds (lib/
// carrier-offices.js screeningNames: [role label, office name]), and the Compliance panel lists them as their own phase, so a hit
// on one says which. The panel matches a hit by its field, the role's label; tests/carrier-offices.test.js checks the server
// names each office under the label GET …/carrier-offices gives it.

// Mirror the REAL api.js's shape (every leaf resolves []), so a wrong method name fails here as it would in the app.
vi.mock("../../api", async () => {
  const actual = await vi.importActual("../../api");
  const mockDeep = obj => Object.fromEntries(Object.entries(obj).map(([k, v]) => [
    k, typeof v === "function" ? vi.fn().mockResolvedValue([]) : (v && typeof v === "object") ? mockDeep(v) : v,
  ]));
  return { ...actual, api: mockDeep(actual.api) };
});
vi.mock("../../AuthContext", () => ({ useAuth: () => ({ user: { id: "USR-TEST", role: "admin" }, canEditShipments: true, isAdmin: true,
  activeRoles: ["admin"], allOffices: true, activeOffice: null }) }));
vi.mock("../../toast", () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

import { ComplianceModal } from "./ShipmentDetailPage";
import { api } from "../../api";

const shipment = { id: "SHP-CO7F7X", pol: "ESBCN", polName: "Barcelona", pod: "USNYC", podName: "New York",
  shipperName: "Ceramicas del Llobregat SA", consigneeName: "Hudson Tile Distributors Inc", principalName: "Ceramicas del Llobregat SA", notifyName: "" };
// GET /api/shipments/:id/carrier-offices as lib/carrier-offices.js view() answers it (labels from SHIPMENT_ROLES).
const VIEW = { roles: {
  booking: { role: "booking", label: "Carrier booking office", source: "auto", fallback: false, office: { id: "COF-MAD", name: "Gulf Star Shipping Agency SL", unlocode: "ESMAD" } },
  billing_origin: { role: "billing_origin", label: "Carrier billing · origin", source: "auto", fallback: false, office: { id: "COF-BCN", name: "Hapag-Lloyd Spain Barcelona", unlocode: "ESBCN" } },
  import: { role: "import", label: "Carrier import office", source: "auto", fallback: false, office: { id: "COF-USA", name: "Hapag-Lloyd USA", unlocode: "USNYC" } },
  // The import office billing by fallback is that same office: not a second check.
  billing_destination: { role: "billing_destination", label: "Carrier billing · destination", source: "fallback", fallback: true, office: { id: "COF-USA", name: "Hapag-Lloyd USA", unlocode: "USNYC" } },
} };

describe("Compliance panel: the carrier offices' phase (audit F7)", () => {
  beforeEach(() => { api.shipments.carrierOffices.get.mockResolvedValue(VIEW); });

  it("lists the offices the shipment holds, with their places, and no fallback twice", async () => {
    render(<ComplianceModal shipment={shipment} screening={{ result: "CLEAR", hits: [] }} onChange={vi.fn()} onClose={vi.fn()} />);
    expect(await screen.findByText("Carrier Offices")).toBeTruthy();
    expect(api.shipments.carrierOffices.get).toHaveBeenCalledWith("SHP-CO7F7X");
    expect(screen.getByText("Gulf Star Shipping Agency SL")).toBeTruthy();
    expect(screen.getByText("ESMAD")).toBeTruthy();
    expect(screen.getByText("Hapag-Lloyd Spain Barcelona")).toBeTruthy();
    expect(screen.getAllByText("Hapag-Lloyd USA")).toHaveLength(1);
    expect(screen.queryByText("Carrier billing · destination")).toBeNull();
  });

  it("a screening hit on an office shows on that office's row, and the phase reads HIT", async () => {
    const screening = { result: "HIT", hits: [{ field: "Carrier booking office", value: "Gulf Star Shipping Agency SL", matchedName: "GULF STAR SHIPPING AGENCY",
      source: "OFAC-SDN", score: 1 }] };
    render(<ComplianceModal shipment={shipment} screening={screening} onChange={vi.fn()} onClose={vi.fn()} />);
    const title = await screen.findByText("Carrier Offices");
    const header = title.parentElement, phase = header.parentElement;
    expect(within(header).getByText("HIT")).toBeTruthy(); // the phase's roll-up
    // the row: icon, label, value, status in one grid
    const row = within(phase).getByText("Gulf Star Shipping Agency SL").closest("div");
    expect(within(row).getByText("Carrier booking office")).toBeTruthy();
    expect(within(row).getByText("HIT")).toBeTruthy();
    // the other offices stay clear
    const bcn = within(phase).getByText("Hapag-Lloyd Spain Barcelona").closest("div");
    expect(within(bcn).getByText("Clear")).toBeTruthy();
  });

  it("no offices held: no phase", async () => {
    api.shipments.carrierOffices.get.mockResolvedValue({ roles: {} });
    render(<ComplianceModal shipment={shipment} screening={{ result: "CLEAR", hits: [] }} onChange={vi.fn()} onClose={vi.fn()} />);
    await waitFor(() => expect(api.shipments.carrierOffices.get).toHaveBeenCalled());
    expect(screen.queryByText("Carrier Offices")).toBeNull();
  });
});
