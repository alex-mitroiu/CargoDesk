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

import CopyShipmentModal, { copiesOf, copyButtonText } from "./CopyShipmentModal";
import { api } from "../../api";

// C3 (2026-12-08, mockup XV6vQpWD, answers 11 A, 12 A, 13 A): SHP-AN36XZ, MAEU, NLRTM → USNYC, as the server answers.
const group = (key, label, over = {}) => ({ key, label, locked: true, on: true, summary: "", ...over });
const OPTIONS = (over = {}) => ({
  shipmentId: "SHP-AN36XZ", status: "Completed", maxCopies: 10,
  groups: [
    group("parties", "Parties", { summary: "Van Leeuwen Meubelen NP3T BV → Hudson Home Imports NP3T Inc; principal Van Leeuwen Meubelen NP3T BV" }),
    group("route", "Route and carrier", { summary: "NLRTM → USNYC by MAEU (the leg without vessel, voyage or dates)" }),
    group("contract", "Contract", { summary: "MAEU-SC-2026-0418 (Central), if it still covers the route on the new dates" }),
    group("containers", "Containers", { locked: false, available: true, summary: "2 × 40HC, wooden dining furniture, flat-packed, HS 940360 (no container numbers, seals or weights)" }),
    group("terms", "Terms", { summary: "FOB, commodity 9999" }),
    group("offices", "Offices", { summary: "Export Rotterdam Export, import New York Import" }),
    group("services", "Services", { locked: false, on: false, available: false, summary: "None on this shipment" }),
  ],
  neverCopied: "ETD, ETA, cargo-ready date, the sailing, the booking, B/L numbers, documents, cost lines (the contract's rates come in again), the space configuration, events, messages, history",
  ...over,
});

beforeEach(() => vi.clearAllMocks());

describe("copiesOf / copyButtonText", () => {
  it("1 to 10 whole copies; the button says how many", () => {
    expect(copiesOf("1")).toBe(1);
    expect(copiesOf(" 10 ")).toBe(10);
    for (const bad of ["0", "11", "2.5", "", "x"]) expect(copiesOf(bad)).toBeNull();
    expect(copyButtonText(1)).toBe("Create 1 copy");
    expect(copyButtonText(3)).toBe("Create 3 copies");
    expect(copyButtonText(3, true)).toBe("Copying…");
  });
});

describe("Copy shipment…", () => {
  it("what every shipment needs is ticked and locked; containers can be left out; services can't be ticked when there are none", async () => {
    api.shipments.copyOptions.mockResolvedValue(OPTIONS());
    render(<CopyShipmentModal shipmentId="SHP-AN36XZ" onClose={() => {}} />);
    await screen.findByTestId("copy-group-parties");
    for (const k of ["parties", "route", "contract", "terms", "offices"]) {
      const box = screen.getByTestId(`copy-group-${k}`).querySelector("input");
      expect(box).toBeChecked();
      expect(box).toBeDisabled();
    }
    expect(screen.getByTestId("copy-group-containers").querySelector("input")).not.toBeDisabled();
    expect(screen.getByTestId("copy-group-services").querySelector("input")).toBeDisabled();
    expect(screen.getByTestId("copy-group-containers-summary")).toHaveTextContent("no container numbers, seals or weights");
    expect(screen.getByTestId("copy-submit")).toHaveTextContent("Create 1 copy");
  });

  it("three copies without containers: sent as ticked, onDone gets the ids", async () => {
    api.shipments.copyOptions.mockResolvedValue(OPTIONS());
    api.shipments.copy.mockResolvedValue({ ids: ["SHP-C1AAAA", "SHP-C2BBBB", "SHP-C3CCCC"], copiedFrom: "SHP-AN36XZ", shipment: { id: "SHP-C1AAAA" } });
    const onDone = vi.fn();
    render(<CopyShipmentModal shipmentId="SHP-AN36XZ" onClose={() => {}} onDone={onDone} />);
    fireEvent.click((await screen.findByTestId("copy-group-containers")).querySelector("input"));
    fireEvent.change(screen.getByTestId("copy-count"), { target: { value: "3" } });
    expect(screen.getByTestId("copy-submit")).toHaveTextContent("Create 3 copies");
    fireEvent.click(screen.getByTestId("copy-submit"));
    await waitFor(() => expect(api.shipments.copy).toHaveBeenCalledWith("SHP-AN36XZ", { containers: false, services: false, copies: 3 }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ ids: ["SHP-C1AAAA", "SHP-C2BBBB", "SHP-C3CCCC"] })));
  });

  it("eleven copies: refused here, nothing sent", async () => {
    api.shipments.copyOptions.mockResolvedValue(OPTIONS());
    render(<CopyShipmentModal shipmentId="SHP-AN36XZ" onClose={() => {}} />);
    fireEvent.change(await screen.findByTestId("copy-count"), { target: { value: "11" } });
    expect(screen.getByTestId("copy-message")).toHaveTextContent("a whole number from 1 to 10");
    expect(screen.getByTestId("copy-submit")).toBeDisabled();
    fireEvent.click(screen.getByTestId("copy-submit"));
    expect(api.shipments.copy).not.toHaveBeenCalled();
  });

  it("a contract that ended is said in the warning colour", async () => {
    const opts = OPTIONS();
    opts.groups[2] = { ...opts.groups[2], warn: true, summary: "MAEU-SC-2025-0102 ended on 2026-11-30: Contracts & Schedules asks for another once the copy has a sailing" };
    api.shipments.copyOptions.mockResolvedValue(opts);
    render(<CopyShipmentModal shipmentId="SHP-AN36XZ" onClose={() => {}} />);
    expect(await screen.findByTestId("copy-group-contract-summary")).toHaveTextContent("ended on 2026-11-30");
  });
});
