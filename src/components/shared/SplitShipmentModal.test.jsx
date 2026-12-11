import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

// Split a shipment (C1, mockup c5ba86a6): the containers that move (a locked row says why), the sailing, what happens, and
// the button that waits until the choice is valid. The api mock mirrors the real api.js (every leaf resolves []), as
// App.test.jsx does; splitOptions and split get the shapes GET/POST /api/shipments/:id/split answer with (lib/shipment-split.js).
vi.mock("../../api", async () => {
  const actual = await vi.importActual("../../api");
  const mockDeep = obj => Object.fromEntries(Object.entries(obj).map(([k, v]) => [
    k, typeof v === "function" ? vi.fn().mockResolvedValue([]) : (v && typeof v === "object") ? mockDeep(v) : v,
  ]));
  return { ...actual, api: mockDeep(actual.api) };
});

import { api } from "../../api";
import SplitShipmentModal from "./SplitShipmentModal";

const CTRS = [
  { id: "C1", number: "MSKU6109294", code: "45G1", size: "40", grossWeightKg: 12940, packages: 120, packageCode: "CT", lockedReason: "Empty Pickup on 2026-12-01 under booking MAEU9614990G0: it stays" },
  { id: "C2", number: "MSKU6108282", code: "45G1", size: "40", grossWeightKg: 11850, packages: 120, packageCode: "CT", lockedReason: null },
  { id: "C3", number: "MSKU6110438", code: "45G1", size: "40", grossWeightKg: 13120, packages: 126, packageCode: "CT", lockedReason: null },
  { id: "C4", number: "MSKU6111054", code: "45G1", size: "40", grossWeightKg: 12480, packages: 118, packageCode: "CT", lockedReason: null },
];
const OPTIONS = {
  shipmentId: "SHP-AN36XZ", status: "Active", carrierCode: "MAEU", contractType: "Central", contractRef: "MAEU-SC-2026-0418", allocationId: "ALC-1", spotOfferId: "",
  shipper: "Van Leeuwen Meubelen BV", consignee: "Hudson Home Imports Inc", pol: "NLRTM", pod: "USNYC", whole: null, containers: CTRS,
  booking: { state: "confirmed", carrierCode: "MAEU", reference: "MAEU9614990G0" },
  sailings: { same: { vesselName: "MAERSK KENSINGTON", voyageNumber: "450W", etd: "2026-12-09", eta: "2026-12-21" },
    next: { vesselName: "MAERSK KINLOSS", voyageNumber: "451W", etd: "2026-12-16", eta: "2026-12-28" } },
  handEntered: [{ type: "SELL", chargeCode: "Ocean Freight", amount: 17700, currency: "USD", source: "quote" }],
  order: { rootId: "SHP-AN36XZ", parts: [] },
};
beforeEach(() => { api.shipments.splitOptions.mockResolvedValue(OPTIONS); });

describe("SplitShipmentModal", () => {
  it("lists the containers, says why one can't move, and waits for a choice", async () => {
    render(<SplitShipmentModal shipment={{ id: "SHP-AN36XZ" }} onClose={() => {}} />);
    const locked = await screen.findByTestId("split-container-C1");
    expect(locked).toHaveTextContent("Empty Pickup on 2026-12-01 under booking MAEU9614990G0: it stays.");
    expect(within(locked).getByRole("checkbox")).toBeDisabled();
    expect(screen.getByTestId("split-message")).toHaveTextContent("Pick the containers that move to the new part.");
    expect(screen.getByTestId("split-submit")).toBeDisabled();
    expect(within(screen.getByTestId("split-sailing-next")).getByRole("radio")).toBeChecked();
  });

  it("says what happens: the new part, what stays, the amendment, the space and the costs", async () => {
    render(<SplitShipmentModal shipment={{ id: "SHP-AN36XZ" }} onClose={() => {}} />);
    fireEvent.click(within(await screen.findByTestId("split-container-C4")).getByRole("checkbox"));
    const steps = screen.getByTestId("split-steps");
    expect(steps).toHaveTextContent("A new shipment, part 2 of SHP-AN36XZ, with 1 × 45G1 (MSKU6111054).");
    expect(steps).toHaveTextContent("Keeps 3 × 45G1 and becomes part 1 of 2.");
    expect(steps).toHaveTextContent("SHP-AN36XZ: ask MAEU to amend booking MAEU9614990G0, 4 → 3 containers.");
    expect(steps).toHaveTextContent("The new part sends its own booking request: 1 × 45G1 on MAERSK KINLOSS 451W.");
    expect(steps).toHaveTextContent("the new part takes 2 TEU of the same space configuration");
    expect(steps).toHaveTextContent("Not from the contract, these stay on SHP-AN36XZ: SELL Ocean Freight USD 17,700.");
    expect(screen.getByTestId("split-message")).toHaveTextContent("1 of 4 containers move.");
  });

  it("refuses to move every container", async () => {
    api.shipments.splitOptions.mockResolvedValue({ ...OPTIONS, containers: CTRS.map(c => ({ ...c, lockedReason: null })) });
    render(<SplitShipmentModal shipment={{ id: "SHP-AN36XZ" }} onClose={() => {}} />);
    for (const id of ["C1", "C2", "C3", "C4"]) fireEvent.click(within(await screen.findByTestId(`split-container-${id}`)).getByRole("checkbox"));
    expect(screen.getByTestId("split-message")).toHaveTextContent("Leave at least one container on SHP-AN36XZ.");
    expect(screen.getByTestId("split-submit")).toBeDisabled();
  });

  it("a partial confirmation's preselect takes the last containers that can move, and splits", async () => {
    api.shipments.split.mockResolvedValue({ partId: "SHP-K4T7QD", part: 2, rootId: "SHP-AN36XZ", movedIds: ["C3", "C4"], shipment: { id: "SHP-K4T7QD" } });
    const done = vi.fn();
    render(<SplitShipmentModal shipment={{ id: "SHP-AN36XZ" }} preselect={{ count: 2, sailing: "next" }} onClose={() => {}} onDone={done} />);
    await screen.findByTestId("split-container-C4");
    expect(within(screen.getByTestId("split-container-C3")).getByRole("checkbox")).toBeChecked();
    expect(within(screen.getByTestId("split-container-C2")).getByRole("checkbox")).not.toBeChecked();
    fireEvent.click(screen.getByTestId("split-submit"));
    await waitFor(() => expect(api.shipments.split).toHaveBeenCalledWith("SHP-AN36XZ", { containerIds: ["C3", "C4"], sailing: "next" }));
    await waitFor(() => expect(done).toHaveBeenCalledWith(expect.objectContaining({ partId: "SHP-K4T7QD" })));
  });
});
