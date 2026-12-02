import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// Mirror the REAL api.js's shape (every leaf resolves []), so a wrong method name fails here as it would in the app.
vi.mock("../../api", async () => {
  const actual = await vi.importActual("../../api");
  const mockDeep = obj => Object.fromEntries(Object.entries(obj).map(([k, v]) => [
    k, typeof v === "function" ? vi.fn().mockResolvedValue([]) : (v && typeof v === "object") ? mockDeep(v) : v,
  ]));
  return { ...actual, api: mockDeep(actual.api) };
});
vi.mock("../../toast", () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

import { CarrierExtensionFold, toState, compactValue } from "./CarrierExtensionFold";
import BeforeYouSend from "./BeforeYouSend";
import { api } from "../../api";

// SHP-48Z6A5 from the user's database: Atlantic Trading Corp, CMA CGM, NLRTM → USNYC, two 40' high cubes of flat-packed
// furniture (CMAU4815162, CMAU2342107; 18,400 + 17,950 kg). The CMA CGM view as GET …/carrier-extensions returns it (H8).
const shipment = { id: "SHP-48Z6A5", carrierCode: "CMDU" };
const furnitureLine = { index: 1, iso: "45G1", count: 2, containerIds: ["CTR-4815162", "CTR-2342107"], containerNumbers: ["CMAU4815162", "CMAU2342107"],
  description: "Wooden furniture, flat-packed", grossWeightKg: 36350, isReefer: false, setTemperatureC: null, ventsOpen: null, isDg: false, unNumbers: [],
  outOfGauge: false, value: {}, disagree: false };
const baseView = (over = {}) => ({
  carrierCode: "CMDU", connector: { adapterKey: "cmacgm-bookingrequest-v1", carrierName: "CMA CGM" }, canEdit: true,
  extension: { name: "cmacgm.bookingrequest.v1", title: "CMA CGM booking", carrierName: "CMA CGM", booking: {}, container: {}, labels: {} },
  booking: {}, containers: [], lines: [furnitureLine], originCarrierHaulage: false,
  emptyPickupOperatorDefault: { name: "Transports Durance SARL", from: "pickup" },
  bookingFor: { name: "Atlantic Trading Corp", role: "principal", customerId: "CUS-L8W3UK" }, behalfOfDefault: null, ...over });

beforeEach(() => { vi.clearAllMocks(); });

describe("CMA CGM booking details (mockup 77800e4c screen 2, the user's decisions of 1 Dec)", () => {
  it("says what is still to state, and fills the empty's operator from the Pickup service's trucker", () => {
    render(<CarrierExtensionFold shipment={shipment} view={baseView()} onSaved={() => {}} open onToggle={() => {}} />);
    expect(screen.getByTestId("carrier-ext-status")).toHaveTextContent("1 TO STATE");
    expect(screen.getByTestId("carrier-ext-readiness")).toHaveTextContent("the CMA CGM partner code of Atlantic Trading Corp");
    expect(screen.getByTestId("carrier-ext-line-1")).toHaveTextContent("2 × 45G1");
    expect(screen.getByTestId("carrier-ext-line-1")).toHaveTextContent("CMAU4815162, CMAU2342107");
    expect(screen.getByTestId("carrier-ext-line-1")).toHaveTextContent("36,350 kg");
    expect(document.getElementById("ext-l1-operator").value).toBe("Transports Durance SARL");
    expect(screen.getByTestId("carrier-ext-line-1")).toHaveTextContent("From the Pickup service's trucker");
  });

  it("one choice writes every container of the line (decision 1)", async () => {
    api.carrierExtensions.save.mockResolvedValue(baseView());
    render(<CarrierExtensionFold shipment={shipment} view={baseView()} onSaved={() => {}} open onToggle={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Road" }));
    await waitFor(() => expect(api.carrierExtensions.save).toHaveBeenCalled());
    expect(api.carrierExtensions.save).toHaveBeenCalledWith("SHP-48Z6A5", { name: "cmacgm.bookingrequest.v1",
      containers: { "CTR-4815162": { emptyPickup: { meanOfTransport: "Road" } }, "CTR-2342107": { emptyPickup: { meanOfTransport: "Road" } } } });
  });

  it("a typed operator is kept for the line; typing the trucker's name back stores nothing, so the line follows the trucker again", async () => {
    api.carrierExtensions.save.mockResolvedValue(baseView());
    const rail = { ...furnitureLine, value: { emptyPickup: { meanOfTransport: "Rail" } } };
    const { rerender } = render(<CarrierExtensionFold shipment={shipment} view={baseView({ lines: [rail] })} onSaved={() => {}} open onToggle={() => {}} />);
    let op = document.getElementById("ext-l1-operator");
    fireEvent.change(op, { target: { value: "Rhône Rail Logistique" } });
    fireEvent.blur(op);
    await waitFor(() => expect(api.carrierExtensions.save).toHaveBeenCalledTimes(1));
    expect(api.carrierExtensions.save.mock.calls[0][1].containers["CTR-4815162"]).toEqual({ emptyPickup: { meanOfTransport: "Rail", inlandOperatorName: "Rhône Rail Logistique" } });
    const typed = { ...rail, value: { emptyPickup: { meanOfTransport: "Rail", inlandOperatorName: "Rhône Rail Logistique" } } };
    rerender(<CarrierExtensionFold shipment={shipment} view={baseView({ lines: [typed] })} onSaved={() => {}} open onToggle={() => {}} />);
    expect(screen.getByTestId("carrier-ext-line-1")).toHaveTextContent("Typed for this line. The Pickup service's trucker is Transports Durance SARL.");
    op = document.getElementById("ext-l1-operator");
    fireEvent.change(op, { target: { value: "Transports Durance SARL" } });
    fireEvent.blur(op);
    await waitFor(() => expect(api.carrierExtensions.save).toHaveBeenCalledTimes(2));
    expect(api.carrierExtensions.save.mock.calls[1][1].containers["CTR-2342107"]).toEqual({ emptyPickup: { meanOfTransport: "Rail" } });
  });

  it("the partner code typed for one booking, then added to the customer: the booking follows the customer's code", async () => {
    const stated = baseView({ booking: { behalfOf: "0000342391" } });
    api.carrierExtensions.save.mockResolvedValue(stated);
    api.customers.identifiers.create.mockResolvedValue({ id: "CID-1" });
    const onSaved = vi.fn();
    const { rerender } = render(<CarrierExtensionFold shipment={shipment} view={baseView()} onSaved={onSaved} open onToggle={() => {}} />);
    const behalf = document.getElementById("ext-behalf");
    fireEvent.change(behalf, { target: { value: "0000342391" } });
    fireEvent.blur(behalf);
    await waitFor(() => expect(api.carrierExtensions.save).toHaveBeenCalledWith("SHP-48Z6A5", { name: "cmacgm.bookingrequest.v1", booking: { behalfOf: "0000342391" } }));
    rerender(<CarrierExtensionFold shipment={shipment} view={stated} onSaved={onSaved} open onToggle={() => {}} />);
    expect(screen.getByTestId("carrier-ext-status")).toHaveTextContent("READY");
    fireEvent.click(screen.getByTestId("carrier-ext-add-to-customer"));
    await waitFor(() => expect(api.customers.identifiers.create).toHaveBeenCalledWith("CUS-L8W3UK", { idType: "CMA CGM partner code", idCode: "0000342391", isPrimary: true }));
    await waitFor(() => expect(api.carrierExtensions.save).toHaveBeenLastCalledWith("SHP-48Z6A5", { name: "cmacgm.bookingrequest.v1", booking: {} }));
  });

  it("a reefer with open vents and a dangerous goods line ask for the percentage and the IMDG amendment; the carrier's haulage hides the empty pick-up", () => {
    // SHP-HUR2Z1's frozen cod (1 × 45R1 at −18 °C, MSKU7805203) and SHP-H1IDC6's paint (UN 1263, MSKU7852440), as in the mockup.
    const view = baseView({ originCarrierHaulage: true, behalfOfDefault: { code: "0000342391", from: "principal" }, lines: [
      { ...furnitureLine, index: 1, iso: "45R1", count: 1, containerIds: ["CTR-R"], containerNumbers: ["MSKU7805203"], description: "Frozen cod fillets",
        grossWeightKg: 22100, isReefer: true, setTemperatureC: -18, ventsOpen: true },
      { ...furnitureLine, index: 2, iso: "45G1", count: 1, containerIds: ["CTR-D"], containerNumbers: ["MSKU7852440"], description: "Paint, water-based, in tins",
        grossWeightKg: 14300, isDg: true, unNumbers: ["1263"] }] });
    expect(toState(view)).toEqual(["line 1 (1 × 45R1): how far the vents are open (%)", "line 2 (1 × 45G1): the IMDG amendment"]);
    render(<CarrierExtensionFold shipment={shipment} view={view} onSaved={() => {}} open onToggle={() => {}} />);
    expect(screen.getByTestId("carrier-ext-status")).toHaveTextContent("2 TO STATE");
    expect(screen.queryByText("Empty collected by")).toBeNull();
    expect(document.getElementById("ext-l1-vents")).not.toBeNull();
    expect(document.getElementById("ext-l2-imdg")).not.toBeNull();
    expect(document.getElementById("ext-l2-var-1263")).not.toBeNull();
  });

  it("shows nothing for a DCSA carrier", () => {
    const { container } = render(<CarrierExtensionFold shipment={shipment} view={{ extension: null }} onSaved={() => {}} open onToggle={() => {}} />);
    expect(container.innerHTML).toBe("");
  });

  it("compactValue keeps only what someone stated", () => {
    expect(compactValue({ emptyPickup: { meanOfTransport: undefined, inlandOperatorName: "" }, reefer: { comment: "x" }, dangerousGoods: [] })).toEqual({ reefer: { comment: "x" } });
    expect(compactValue({})).toBeUndefined();
  });
});

describe("Before you send (mockup 77800e4c screen 3, decision 3: always on the page beside Send)", () => {
  const preview = (over = {}) => ({ connector: { adapterKey: "cmacgm-bookingrequest-v1", carrierName: "CMA CGM", demo: true, ownApi: true },
    dcsaProblems: [], problems: ["CMA CGM needs the CMA partner code of the customer you book for (Atlantic Trading Corp)"],
    warnings: ["The Incoterm (FOB) isn't sent: CMA CGM's booking has no field for it"], bookingWarnings: [],
    carrierRequest: null, dcsaRequest: { carrierCode: "CMDU", incoTerms: "FOB" }, ...over });

  it("lists what stops the send and what CMA CGM can't take, and tells the page how many things are needed", async () => {
    api.carrierBooking.preview.mockResolvedValue(preview());
    const onNeeds = vi.fn();
    render(<BeforeYouSend shipmentId="SHP-48Z6A5" reloadKey={1} onNeeds={onNeeds} />);
    expect(await screen.findByTestId("before-you-send-needs")).toHaveTextContent("CMA CGM needs the CMA partner code");
    expect(screen.getByTestId("before-you-send-dropped")).toHaveTextContent("The Incoterm (FOB) isn't sent");
    await waitFor(() => expect(onNeeds).toHaveBeenLastCalledWith(1));
    expect(screen.getByTestId("before-you-send")).toHaveTextContent("CMA CGM's request is built once the items on the left are stated.");
    fireEvent.click(screen.getByTestId("before-you-send-dcsa-json"));
    expect(screen.getByTestId("before-you-send-json")).toHaveTextContent('"incoTerms": "FOB"');
  });

  it("nothing needed: CMA CGM's request is shown, and the page may send", async () => {
    api.carrierBooking.preview.mockResolvedValue(preview({ problems: [], carrierRequest: { query: { behalfOf: "0000342391" }, body: { electronicCustomerReference: "SHP-48Z6A5", shippingCompany: "0001" } } }));
    const onNeeds = vi.fn();
    render(<BeforeYouSend shipmentId="SHP-48Z6A5" reloadKey={1} onNeeds={onNeeds} />);
    expect(await screen.findByTestId("before-you-send-json")).toHaveTextContent('"behalfOf": "0000342391"');
    expect(screen.getByTestId("before-you-send-needs")).toHaveTextContent("Nothing: CMA CGM's checks pass");
    await waitFor(() => expect(onNeeds).toHaveBeenLastCalledWith(0));
  });

  it("a DCSA carrier gets no panel and blocks nothing", async () => {
    api.carrierBooking.preview.mockResolvedValue({ connector: { adapterKey: "dcsa-bkg-v2", carrierName: "", ownApi: false }, dcsaProblems: [], problems: [], warnings: [] });
    const onNeeds = vi.fn();
    const { container } = render(<BeforeYouSend shipmentId="SHP-7NJ6RI" reloadKey={1} onNeeds={onNeeds} />);
    await waitFor(() => expect(api.carrierBooking.preview).toHaveBeenCalled());
    await waitFor(() => expect(onNeeds).toHaveBeenLastCalledWith(0));
    expect(container.innerHTML).toBe("");
  });
});
