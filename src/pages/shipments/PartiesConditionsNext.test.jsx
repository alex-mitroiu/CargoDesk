import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

// Parties & Offices and Conditions in Trade Horizon Next (2026-12-04, mockup 2DgaCBJh, approved): the pill nav with the page's
// one glowing action, the frames, every field of the earlier layout, and the re-check's marks (phase 4) on the new frames.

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

import ShipmentConditionsPage from "./ShipmentConditionsPage";
import ShipmentPartiesPage from "./ShipmentPartiesPage";
import { api } from "../../api";

// Shaped like SHP-AQ1FIM (read 2026-12-04): Rotterdam → New York, FOB, a Central contract, a VGM service requested.
const shipment = { id: "SHP-AQ1FIM", status: "Active", pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", incoterm: "FOB",
  contractType: "Central", contractRef: "MAEU-SC-2026-0418", contractId: "", bookingRef: "MAEU2611042", commodityCode: "9999",
  declaredValue: null, declaredValueCurrency: "USD", placeOfReceipt: "", placeOfDelivery: "", blNumber: "", blNumberSource: "", blToOrder: "",
  blReleaseType: "", masterBlNumber: "", masterBlReleaseType: "", coloadTariffReference: "", contractNotes: "",
  shipperId: "CUS-VLM", shipperName: "Van Leeuwen Meubelen BV", consigneeId: "CUS-HHI", consigneeName: "Hudson Home Imports Inc",
  notifyId: "CUS-HHI", notifyName: "Hudson Home Imports Inc", principalId: "CUS-VLM", principalName: "Van Leeuwen Meubelen BV",
  emoOfficeId: "OFF-A", emoOfficeName: "Verify Entity Office A", emoOfficeCode: "NL-NLRTM-SE",
  imoOfficeId: "OFF-NY", imoOfficeName: "New York Harbor", imoOfficeCode: "US-USNYC-SI",
  controllingOfficeId: null, billingOfficeId: "OFF-A", myOfficeSide: "export" };
const OFFICES = [
  { id: "OFF-A", code: "NL-NLRTM-SE", name: "Verify Entity Office A", department: "SE", isActive: true, managerName: "Anna de Vries" },
  { id: "OFF-NY", code: "US-USNYC-SI", name: "New York Harbor", department: "SI", isActive: true, managerName: "" },
  { id: "OFF-B", code: "NL-NLAMS-SE", name: "Amsterdam Export", department: "SE", isActive: true },
];
const CUSTOMERS = { "CUS-VLM": { id: "CUS-VLM", city: "Rotterdam", countryIso2: "NL" }, "CUS-HHI": { id: "CUS-HHI", city: "Jersey City", countryIso2: "US" } };
const check = (...problems) => ({ shipmentId: shipment.id, locked: false, problems });

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
});

describe("Conditions in Next", () => {
  it("a pill nav to Terms, Transport document, Cargo and places, and Edit conditions as the page's action", () => {
    render(<ShipmentConditionsPage shipment={shipment} onUpdate={vi.fn()} />);
    expect(screen.getByTestId("shipment-conditions-nav-terms").textContent).toContain("Terms");
    expect(screen.getByTestId("shipment-conditions-nav-transport").textContent).toContain("Transport document");
    expect(screen.getByTestId("shipment-conditions-nav-cargo").textContent).toContain("Cargo and places");
    ["terms", "transport", "cargo"].forEach(f => expect(screen.getByTestId(`shipment-conditions-${f}`)).toBeTruthy());
    fireEvent.click(screen.getByTestId("shipment-conditions-edit-btn"));
    expect(screen.getByTestId("shipment-conditions-edit-form")).toBeTruthy();
  });

  it("every field of the earlier list is there, an empty one as —", () => {
    render(<ShipmentConditionsPage shipment={shipment} onUpdate={vi.fn()} />);
    const t = id => screen.getByTestId(`shipment-conditions-${id}`).textContent;
    expect(t("contract-type")).toContain("Central");
    expect(t("contract-type")).toContain("MAEU-SC-2026-0418");
    expect(t("contract-id")).toBe("Contract ID —");
    expect(t("incoterm")).toContain("FOB");
    expect(t("incoterm")).toContain("Free On Board");
    expect(t("incoterm")).toContain("Under FOB the consignee pays the main carriage.");
    expect(t("booking-ref")).toContain("MAEU2611042");
    expect(t("bl-number")).toContain("Taken from the office series at issue");
    expect(t("bl-to-order")).toContain("Named consignee (straight B/L)");
    ["bl-release-type", "master-bl-number", "master-bl-release-type", "declared-value", "place-of-receipt", "place-of-delivery"]
      .forEach(id => expect(t(id)).toMatch(/—$/));
    expect(t("commodity")).toContain("9999");
    expect(screen.queryByTestId("shipment-conditions-coload-tariff")).toBeNull();
  });

  it("a problem the re-check finds is marked on its fact; a locked shipment has no Edit", () => {
    const { rerender } = render(<ShipmentConditionsPage shipment={{ ...shipment, incoterm: "" }} onUpdate={vi.fn()}
      check={check({ field: "incoterm", rule: "required", page: "Conditions", message: "The Incoterm is missing" })} />);
    const mark = screen.getByTestId("shipment-conditions-check-incoterm");
    expect(mark.getAttribute("data-check-state")).toBe("problem");
    expect(mark.textContent).toContain("The Incoterm is missing");
    expect(screen.getByTestId("shipment-conditions-check-commodityCode").getAttribute("data-check-state")).toBe("ok");
    rerender(<ShipmentConditionsPage shipment={{ ...shipment, status: "Completed" }} onUpdate={vi.fn()} />);
    expect(screen.queryByTestId("shipment-conditions-edit-btn")).toBeNull();
  });
});

describe("Parties & Offices in Next", () => {
  const mount = (props = {}) => {
    api.offices.list.mockResolvedValue(OFFICES);
    api.sideOffices.list.mockResolvedValue([]);
    api.services.list.mockResolvedValue([{ id: "SVC-1", shipmentId: shipment.id, side: "Export", serviceType: "VGM", vendorName: "", status: "Requested", officeId: "OFF-A" }]);
    api.shipmentParties.list.mockResolvedValue([{ id: "SP-1", role: "Customs Broker", customerId: "CUS-CB", customerName: "Harbor Customs Brokers LLC" }]);
    api.shipments.carrierOffices.get.mockResolvedValue({ roles: { booking: { office: { name: "Maersk Rotterdam", unlocode: "NLRTM" } }, import: { office: null } } });
    api.customers.get.mockImplementation(id => (CUSTOMERS[id] ? Promise.resolve(CUSTOMERS[id]) : Promise.reject(new Error("not found"))));
    return render(<ShipmentPartiesPage shipment={shipment} onUpdate={vi.fn()} onShipmentPatched={vi.fn()} {...props} />);
  };

  it("a pill nav to Parties, Offices, Additional parties, and Edit parties as the page's action", async () => {
    mount();
    await screen.findByTestId("shipment-parties-panel");
    expect(screen.getByTestId("shipment-parties-nav-parties").textContent).toContain("Parties");
    expect(screen.getByTestId("shipment-parties-nav-offices").textContent).toContain("Offices");
    expect(screen.getByTestId("shipment-parties-nav-additional").textContent).toContain("Additional parties");
    fireEvent.click(screen.getByTestId("shipment-parties-edit-btn"));
    expect(screen.getByTestId("shipment-parties-edit-form")).toBeTruthy();
  });

  it("each party with where it is; the notify party says it is the consignee; the Incoterm beside them", async () => {
    mount();
    await screen.findByTestId("shipment-parties-panel");
    await waitFor(() => expect(screen.getByTestId("shipment-parties-card-shipper").textContent).toContain("Rotterdam, NL"));
    expect(screen.getByTestId("shipment-parties-card-shipper").textContent).toContain("Van Leeuwen Meubelen BV");
    expect(screen.getByTestId("shipment-parties-card-consignee").textContent).toContain("Jersey City, US");
    expect(screen.getByTestId("shipment-parties-card-notify").textContent).toContain("Same as the consignee");
    expect(screen.getByTestId("shipment-parties-card-principal").textContent).toContain("Van Leeuwen Meubelen BV");
    expect(screen.getByTestId("shipment-parties-incoterm").textContent).toBe("Incoterm FOB");
  });

  it("one Offices frame: billing on top, Export and Import side by side with their managing office, the carrier's office and the services", async () => {
    mount();
    await screen.findByTestId("shipment-parties-panel");
    expect(screen.getByTestId("parties-billing-office").textContent).toContain("Verify Entity Office A");
    expect(screen.getByTestId("shipment-parties-controlling-office").textContent).toContain("No controlling office");
    const exp = screen.getByTestId("shipment-parties-office-column-export");
    expect(exp.textContent).toContain("EMO");
    expect(exp.textContent).toContain("Verify Entity Office A");
    expect(within(exp).getByTestId("shipment-parties-office-manager").textContent).toContain("Anna de Vries");
    expect(within(exp).getByTestId("shipment-parties-office-carrier-office").textContent).toContain("Maersk Rotterdam · NLRTM");
    expect(exp.textContent).toContain("VGM");
    expect(exp.textContent).toContain("Requested");
    expect(within(exp).getByTestId("shipment-parties-your-side-badge-export").textContent).toContain("Your side");
    const imp = screen.getByTestId("shipment-parties-office-column-import");
    expect(imp.textContent).toContain("IMO");
    expect(within(imp).getByTestId("shipment-parties-office-carrier-office").textContent).toContain("None set");
    // Adding an office to a side: the pill opens the pick, with the side's department only.
    fireEvent.click(screen.getByTestId("shipment-parties-add-export-office-btn"));
    const pick = screen.getByTestId("shipment-parties-add-export-office-select");
    expect([...pick.options].map(o => o.value)).toEqual(["", "OFF-B"]);
    expect(screen.queryByTestId("shipment-parties-add-export-office-btn")).toBeNull();
  });

  it("additional parties as rows with ＋ Add party; a missing shipper is marked on its tile", async () => {
    mount({ check: check({ field: "shipperId", rule: "required", page: "Parties & Offices", message: "The shipper is missing" }) });
    await screen.findByTestId("shipment-parties-panel");
    await screen.findByTestId("shipment-parties-additional-row-SP-1");
    expect(screen.getByTestId("shipment-parties-additional-row-SP-1").textContent).toContain("Harbor Customs Brokers LLC");
    expect(screen.getByTestId("shipment-parties-additional-add-btn").textContent).toBe("＋ Add party");
    const mark = screen.getByTestId("shipment-parties-check-shipperId");
    expect(mark.getAttribute("data-check-state")).toBe("problem");
    expect(mark.textContent).toContain("The shipper is missing");
  });
});
