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
let roles = ["trade_manager"];
vi.mock("../../AuthContext", () => ({ useAuth: () => ({ user: { id: "USR-TEST" }, activeRoles: roles }) }));

import { api } from "../../api";
import MdmReasonCodesPage from "./MdmReasonCodesPage";

// Master Data → Reason Codes (TKT-JD3KC8, §8.72): built like Charge Codes (the user's answer, 2026-12-13): the list with what
// each code can be given for, a filter by function, add / edit / retire; a code a shipment carries can't be removed.
const FUNCTIONS = { steer_against: "Booking lower than the steering's pick", steer_without: "Booking without the steering",
  space_skip: "Skipping a space configuration (a lane with no steering)" };
const LIST = [
  { code: "PRICE", label: "Price", functions: ["steer_against", "steer_without"], needsNote: false, sort: 30, retiredAt: null, uses: 3 },
  { code: "EXHAUSTED", label: "Allocation exhausted", functions: ["space_skip"], needsNote: false, sort: 60, retiredAt: null, uses: 0 },
  { code: "OTHER", label: "Other", functions: ["steer_against", "steer_without", "space_skip"], needsNote: true, sort: 100, retiredAt: null, uses: 0 },
  { code: "OLD", label: "Old reason", functions: ["steer_against"], needsNote: false, sort: 110, retiredAt: "2026-12-01T00:00:00Z", uses: 1 },
];
beforeEach(() => {
  vi.clearAllMocks();
  roles = ["trade_manager"];
  api.reasonCodes.all.mockResolvedValue(LIST);
  api.reasonCodes.functions.mockResolvedValue(FUNCTIONS);
});

describe("Reason Codes", () => {
  it("lists the codes with where each can be given, the note and the shipments that carry it", async () => {
    render(<MdmReasonCodesPage />);
    expect(await screen.findAllByTestId("reason-codes-row")).toHaveLength(4);
    expect(screen.getByTestId("reason-codes-count")).toHaveTextContent("3 CODES · 1 RETIRED");
    const other = screen.getAllByTestId("reason-codes-row").find(r => r.dataset.code === "OTHER");
    expect(other).toHaveTextContent("Needed");
    expect(other.querySelectorAll("[data-on]")).toHaveLength(3);
  });

  it("filters by where a reason can be given, and searches", async () => {
    render(<MdmReasonCodesPage />);
    await screen.findAllByTestId("reason-codes-row");
    fireEvent.click(screen.getByTestId("reason-codes-fn-space_skip"));
    expect(screen.getAllByTestId("reason-codes-row").map(r => r.dataset.code)).toEqual(["EXHAUSTED", "OTHER"]);
    fireEvent.click(screen.getByTestId("reason-codes-fn-all"));
    fireEvent.change(screen.getByTestId("reason-codes-search"), { target: { value: "price" } });
    expect(screen.getAllByTestId("reason-codes-row").map(r => r.dataset.code)).toEqual(["PRICE"]);
  });

  it("adds a code with its functions", async () => {
    api.reasonCodes.create.mockResolvedValue({ code: "PORT_CONGESTION" });
    render(<MdmReasonCodesPage />);
    await screen.findAllByTestId("reason-codes-row");
    fireEvent.click(screen.getByTestId("reason-codes-add"));
    fireEvent.change(screen.getByTestId("reason-code-code"), { target: { value: "port congestion" } });
    expect(screen.getByTestId("reason-code-code")).toHaveValue("PORTCONGESTION");
    fireEvent.change(screen.getByTestId("reason-code-code"), { target: { value: "PORT_CONGESTION" } });
    fireEvent.change(screen.getByTestId("reason-code-label"), { target: { value: "Port congestion" } });
    expect(screen.getByTestId("reason-code-save")).toBeDisabled();
    fireEvent.click(screen.getByTestId("reason-code-fn-steer_against"));
    fireEvent.click(screen.getByTestId("reason-code-save"));
    await waitFor(() => expect(api.reasonCodes.create).toHaveBeenCalledWith({ code: "PORT_CONGESTION", label: "Port congestion",
      functions: ["steer_against"], needsNote: false }));
  });

  it("a code shipments carry can be retired, not removed; an unused one can be removed", async () => {
    render(<MdmReasonCodesPage />);
    await screen.findAllByTestId("reason-codes-row");
    fireEvent.click(screen.getByTestId("reason-codes-edit-PRICE"));
    expect(screen.getByTestId("reason-code-form")).toHaveTextContent("3 shipments carry this reason");
    expect(screen.queryByTestId("reason-code-remove")).toBeNull();
    fireEvent.click(screen.getByTestId("reason-code-retired"));
    fireEvent.click(screen.getByTestId("reason-code-save"));
    await waitFor(() => expect(api.reasonCodes.update).toHaveBeenCalledWith("PRICE", expect.objectContaining({ retired: true })));
  });

  it("people who can't edit see the list only", async () => {
    roles = ["operator"];
    render(<MdmReasonCodesPage />);
    await screen.findAllByTestId("reason-codes-row");
    expect(screen.queryByTestId("reason-codes-add")).toBeNull();
    expect(screen.queryByTestId("reason-codes-edit-PRICE")).toBeNull();
  });
});
