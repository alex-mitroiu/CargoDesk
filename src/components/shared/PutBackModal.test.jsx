import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// Putting a split part back (C1 question 6 A, mockup c5ba86a6 screen 4): the steps for each pair of booking states, and the
// button that says what it does. The api mock mirrors the real api.js (every leaf resolves []), as App.test.jsx does;
// putBackOptions and putBack get the shapes GET/POST /api/shipments/:id/put-back answer with (lib/shipment-split.js).
vi.mock("../../api", async () => {
  const actual = await vi.importActual("../../api");
  const mockDeep = obj => Object.fromEntries(Object.entries(obj).map(([k, v]) => [
    k, typeof v === "function" ? vi.fn().mockResolvedValue([]) : (v && typeof v === "object") ? mockDeep(v) : v,
  ]));
  return { ...actual, api: mockDeep(actual.api) };
});

import { api } from "../../api";
import PutBackModal from "./PutBackModal";

const OPT = { partId: "SHP-K4T7QD", intoId: "SHP-AN36XZ", partStatus: "Active", intoStatus: "Active", carrierCode: "MAEU", intoVessel: "MAERSK KENSINGTON 450W",
  intoContainers: 4, containers: [{ id: "C5", number: "MSKU6112467", code: "45G1", lockedReason: null }, { id: "C6", number: "MSKU6113397", code: "45G1", lockedReason: null }],
  intoBooking: { state: "confirmed", reference: "MAEU9614990G0" }, partBooking: { state: "pending", reference: "" }, open: null };
beforeEach(() => { api.shipments.putBackOptions.mockResolvedValue(OPT); });

describe("PutBackModal", () => {
  it("amends the first shipment first, then withdraws the part's request", async () => {
    render(<PutBackModal shipment={{ id: "SHP-K4T7QD" }} onClose={() => {}} />);
    const steps = await screen.findByTestId("put-back-steps");
    expect(steps).toHaveTextContent("SHP-AN36XZ: ask MAEU to amend booking MAEU9614990G0, 4 → 6 containers.");
    expect(steps).toHaveTextContent("When MAEU confirms");
    expect(steps).toHaveTextContent("SHP-K4T7QD's booking request is withdrawn (DCSA: booking request CANCELLED).");
    expect(steps).toHaveTextContent('SHP-K4T7QD becomes Cancelled, "Put back into SHP-AN36XZ".');
    expect(screen.getByTestId("put-back-submit")).toHaveTextContent("Ask MAEU");
    expect(screen.getByText(/If MAEU declines, nothing moves and both bookings stand\./)).toBeInTheDocument();
  });

  it("with nothing at the carrier, puts back at once", async () => {
    api.shipments.putBackOptions.mockResolvedValue({ ...OPT, intoBooking: { state: "none", reference: "" }, partBooking: { state: "none", reference: "" } });
    api.shipments.putBack.mockResolvedValue({ putBack: { id: "PB-1", partId: "SHP-K4T7QD", intoId: "SHP-AN36XZ", status: "done" } });
    const done = vi.fn();
    render(<PutBackModal shipment={{ id: "SHP-K4T7QD" }} onClose={() => {}} onDone={done} />);
    const steps = await screen.findByTestId("put-back-steps");
    expect(steps).toHaveTextContent("Now");
    expect(steps).toHaveTextContent("SHP-K4T7QD sent the carrier nothing, so there's nothing to cancel there.");
    fireEvent.click(screen.getByTestId("put-back-submit"));
    expect(screen.getByTestId("put-back-submit")).toBeDisabled();
    await waitFor(() => expect(done).toHaveBeenCalledWith(expect.objectContaining({ putBack: expect.objectContaining({ status: "done" }) })));
    expect(api.shipments.putBack).toHaveBeenCalledWith("SHP-K4T7QD");
  });

  it("a confirmed part is asked to cancel, after the amendment", async () => {
    api.shipments.putBackOptions.mockResolvedValue({ ...OPT, partBooking: { state: "confirmed", reference: "MAEU9620417K2" } });
    render(<PutBackModal shipment={{ id: "SHP-K4T7QD" }} onClose={() => {}} />);
    const steps = await screen.findByTestId("put-back-steps");
    expect(steps).toHaveTextContent("Ask MAEU to cancel SHP-K4T7QD's booking MAEU9620417K2.");
    expect(steps).toHaveTextContent("When MAEU confirms the cancellation");
  });

  it("says why it can't, and waits", async () => {
    api.shipments.putBackOptions.mockResolvedValue({ ...OPT, containers: [{ ...OPT.containers[0], lockedReason: "Empty Pickup on 2026-12-01: it stays" }] });
    render(<PutBackModal shipment={{ id: "SHP-K4T7QD" }} onClose={() => {}} />);
    expect(await screen.findByTestId("put-back-message")).toHaveTextContent("Its containers can't go back now: MSKU6112467: Empty Pickup on 2026-12-01: it stays.");
    expect(screen.getByTestId("put-back-submit")).toBeDisabled();
  });
});
