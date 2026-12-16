import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";

// Mirror the REAL api.js's shape (every leaf resolves []), so a wrong method name fails here as it would in the app.
vi.mock("../../api", async () => {
  const actual = await vi.importActual("../../api");
  const mockDeep = obj => Object.fromEntries(Object.entries(obj).map(([k, v]) => [
    k, typeof v === "function" ? vi.fn().mockResolvedValue([]) : (v && typeof v === "object") ? mockDeep(v) : v,
  ]));
  return { ...actual, api: mockDeep(actual.api) };
});

import { api } from "../../api";
import { __resetReasonCodes } from "../../hooks/useReasonCodes";
import WhereToBookDialog from "./WhereToBookDialog";

// Where to book (phase 2 of TKT-DSWSBQ, §8.72; mockup 5HKaMydV's steering view): the steering's options in order with their space
// and the buy price for the shipment's containers, the pick, the reason against it, the overbooking and the warning past it, and
// going without the steering. GET /api/where-to-book's answer drives it; these tests pin what the desk sees and what it books.
const CODES = {
  steer_against: [{ code: "PRICE", label: "Price", functions: ["steer_against", "steer_without"], needsNote: false },
    { code: "OTHER", label: "Other", functions: ["steer_against", "steer_without"], needsNote: true }],
  steer_without: [{ code: "TRANSIT_TIME", label: "Transit time", functions: ["steer_against", "steer_without"], needsNote: false },
    { code: "OTHER", label: "Other", functions: ["steer_against", "steer_without"], needsNote: true }],
};
const space = (over = {}) => ({ id: "ALC-FQ2PT9", allocatedTEU: 140, spaceTEU: 140, confirmedTEU: 10, pendingTEU: 0, freeTEU: 130, overbookTEU: 0,
  overbookMode: "", overbookValue: 0, spaceBasis: "period", effectiveDate: "2026-09-01", endDate: "2026-11-30", customerName: "Orient Commodities",
  loopCode: "", matchedRoutingId: "RT-A", ...over });
const price = (total, missing = []) => ({ totalUsd: total, complete: !missing.length, missing, unconverted: [],
  lines: [{ label: "Ocean Freight", detail: "2 × 40HC", usd: total, each: total / 2, qty: 2 }] });
const answer = (over = {}) => ({
  lane: "FE → ME", date: "2026-11-14", teu: 4,
  line: { id: "LST-1", customerId: "", customerName: "", validFrom: "2026-01-01", validTo: "2026-12-31", note: "" },
  options: [
    { rank: 1, carrierCode: "MAEU", contractId: "C-MAEU", contractNumber: "MAEU-2026-GULF-001", contractRef: "", status: "available", reason: "", orderOnly: false,
      freeTeu: 130, space: [space()], price: price(2920), routingId: "RT-A" },
    { rank: 2, carrierCode: "MSCU", contractId: "C-MSCU", contractNumber: "MSCU-2026-MEA-002", contractRef: "", status: "available", reason: "", orderOnly: true,
      freeTeu: null, space: [], price: price(3244), routingId: "RT-B" },
    { rank: 3, carrierCode: "CMDU", contractId: "C-CMDU", contractNumber: "CMDU-2026-MEG-007", contractRef: "", status: "unpriced", orderOnly: true,
      reason: "The contract does not support the following container types: 40HC.", freeTeu: null, space: [], price: price(0, ["40HC"]), routingId: "RT-C" },
  ],
  pick: { rank: 1, carrierCode: "MAEU", contractId: "C-MAEU", allocationId: "ALC-FQ2PT9", orderOnly: false, freeTeu: 130, overbooking: false, allFull: false },
  bestRank: 1, containers: 2,
  ...over,
});
const open = (props = {}) => {
  const onBook = vi.fn(), onSearch = vi.fn(), onClose = vi.fn();
  render(<WhereToBookDialog answer={answer()} shipmentLabel="SHP-NEW001" containersLabel="2 × 40HC" teu={4} onBook={onBook} onSearch={onSearch} onClose={onClose} {...props} />);
  return { onBook, onSearch, onClose };
};

beforeEach(() => {
  vi.clearAllMocks();
  __resetReasonCodes();
  api.reasonCodes.list.mockImplementation(fn => Promise.resolve(CODES[fn] || []));
});

describe("Where to book", () => {
  it("shows the options in order, the pick, the buy price, best rate and the option that can't be booked", () => {
    open();
    expect(screen.getByTestId("wtb-intro")).toHaveTextContent("The steering for FE → ME (for everyone");
    expect(screen.getByTestId("wtb-intro")).toHaveTextContent("4 TEU to place (2 × 40HC)");
    expect(screen.getByTestId("wtb-option-1-pick")).toHaveTextContent("steering pick");
    expect(screen.getByTestId("wtb-option-1")).toHaveTextContent("Space configuration ALC-FQ2PT9");
    expect(screen.getByTestId("wtb-option-1")).toHaveTextContent("130 of 140 TEU free");
    expect(screen.getByTestId("wtb-option-1-buy")).toHaveTextContent("$2,920");
    expect(screen.getByTestId("wtb-option-1-best")).toBeInTheDocument();
    expect(screen.getByTestId("wtb-option-2")).toHaveTextContent("No space configuration: the steering only orders the carriers here");
    expect(screen.getByTestId("wtb-option-3")).toHaveTextContent("can't be booked");
    expect(screen.getByTestId("wtb-option-3-buy")).toHaveTextContent("Incomplete");
    expect(screen.getByTestId("wtb-option-3-unpriced")).toHaveTextContent("does not support the following container types: 40HC");
  });

  it("books the pick as it opens, with its space configuration and routing line", () => {
    const { onBook } = open();
    expect(screen.getByTestId("wtb-option-1-radio")).toBeChecked();
    expect(screen.getByTestId("wtb-book")).toHaveTextContent("Book on MAEU-2026-GULF-001");
    fireEvent.click(screen.getByTestId("wtb-book"));
    expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ contractId: "C-MAEU", allocationId: "ALC-FQ2PT9", routingId: "RT-A",
      steeringReasonCode: "", overageAcknowledged: false }));
  });

  it("opens the lines of a price", () => {
    open();
    fireEvent.click(screen.getByTestId("wtb-option-1-lines-btn"));
    expect(screen.getByTestId("wtb-option-1-lines")).toHaveTextContent("Ocean Freight");
    expect(screen.getByTestId("wtb-option-1-lines")).toHaveTextContent("Buy for 2 × 40HC");
  });

  it("a lower option while the pick has the space asks why (S2), with a note for Other", async () => {
    const { onBook } = open();
    fireEvent.click(screen.getByTestId("wtb-option-2-radio"));
    expect(screen.getByTestId("wtb-verdict-against")).toHaveTextContent("Option 1 (MAEU MAEU-2026-GULF-001) has the space");
    expect(screen.getByTestId("wtb-book")).toBeDisabled();
    await waitFor(() => expect(within(screen.getByTestId("wtb-against-reason-code")).getByText("Other")).toBeInTheDocument());
    fireEvent.change(screen.getByTestId("wtb-against-reason-code"), { target: { value: "OTHER" } });
    expect(screen.getByTestId("wtb-book")).toBeDisabled();
    fireEvent.change(screen.getByTestId("wtb-against-reason-note"), { target: { value: "The consignee's bank asked for MSC" } });
    fireEvent.click(screen.getByTestId("wtb-book"));
    expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ contractId: "C-MSCU", allocationId: "", routingId: "RT-B",
      steeringReasonCode: "OTHER", steeringReasonNote: "The consignee's bank asked for MSC", steeringReason: "Other: The consignee's bank asked for MSC" }));
  });

  it("an option that can't be booked says so and Book stays off (S10c)", () => {
    open();
    fireEvent.click(screen.getByTestId("wtb-option-3-radio"));
    expect(screen.getByTestId("wtb-verdict-blocked")).toHaveTextContent("Can't be booked.");
    expect(screen.getByTestId("wtb-book")).toBeDisabled();
  });

  it("into the overbooking: allowed, no warning (S4)", () => {
    const a = answer();
    a.options[0] = { ...a.options[0], status: "overbooking", space: [space({ confirmedTEU: 138, freeTEU: 2, overbookTEU: 14, overbookMode: "pct", overbookValue: 10 })] };
    const { onBook } = open({ answer: a });
    expect(screen.getByTestId("wtb-verdict-into")).toHaveTextContent("2 of the 4 TEU go into ALC-FQ2PT9's overbooking (+14, 10 % of 140)");
    fireEvent.click(screen.getByTestId("wtb-book"));
    expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ allocationId: "ALC-FQ2PT9", overageAcknowledged: false, intoOverbooking: true }));
  });

  it("past the space with overbooking off: the warning, then Book anyway (S4, S7)", async () => {
    const a = answer();
    a.options[0] = { ...a.options[0], status: "full", space: [space({ confirmedTEU: 138, freeTEU: 2 })] };
    const { onBook } = open({ answer: a });
    fireEvent.click(screen.getByTestId("wtb-option-1-radio"));
    expect(screen.getByTestId("wtb-verdict-over")).toHaveTextContent("ALC-FQ2PT9 has 2 TEU free, and overbooking is off");
    fireEvent.click(screen.getByTestId("wtb-book"));
    expect(onBook).not.toHaveBeenCalled();
    expect(await screen.findByTestId("overage-warning")).toHaveTextContent("MAEU may reject this booking");
    expect(screen.getByTestId("overage-warning-over")).toHaveTextContent("+2 TEU");
    fireEvent.click(screen.getByTestId("overage-warning-book"));
    expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ allocationId: "ALC-FQ2PT9", overageAcknowledged: true }));
  });

  it("without the steering: a reason, then the contract search (S8)", async () => {
    const { onSearch } = open();
    fireEvent.click(screen.getByTestId("wtb-unsteer"));
    expect(screen.getByTestId("wtb-without")).toHaveTextContent("counted against any space configuration");
    expect(screen.getByTestId("wtb-without-search")).toBeDisabled();
    await waitFor(() => expect(within(screen.getByTestId("wtb-without-reason-code")).getByText("Transit time")).toBeInTheDocument());
    fireEvent.change(screen.getByTestId("wtb-without-reason-code"), { target: { value: "TRANSIT_TIME" } });
    fireEvent.click(screen.getByTestId("wtb-without-search"));
    expect(onSearch).toHaveBeenCalledWith({ code: "TRANSIT_TIME", note: "", text: "Transit time" });
    expect(api.reasonCodes.list).toHaveBeenCalledWith("steer_without");
  });

  it("no option prices the containers: points to the search", () => {
    const a = answer();
    a.options = a.options.map(o => ({ ...o, status: "unpriced", reason: "The contract does not support the following container types: 45HC." }));
    open({ answer: a });
    expect(screen.getByTestId("wtb-verdict-none-priced")).toBeInTheDocument();
  });
});
