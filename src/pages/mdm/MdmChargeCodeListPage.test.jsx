import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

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
import { __resetChargeCodes } from "../../hooks/useChargeCodes";
import MdmChargeCodeListPage from "./MdmChargeCodeListPage";

// K1's Charge Codes page (mockup XV6vQpWD, second edition): the list with Edit in its own column, and Names to correct, a row
// expanding in place to its shipments (the user's choice), each opening the page its lines are on.
const LIST = [
  { code: "OF", name: "Ocean Freight", sides: "both", group: "Freight", aliases: ["OCF", "OFR", "OFT"], retired: false, lines: 841 },
  { code: "BAF", name: "Bunker Adjustment Factor", sides: "BUY", group: "Surcharge", aliases: [], retired: false, lines: 48 },
  { code: "OLD", name: "Old Surcharge", sides: "both", group: "Surcharge", aliases: [], retired: true, lines: 2 },
];
const REPORT = { lines: 879, shipments: 618, names: [
  { name: "OFR", lines: 772, shipments: 616, onInvoice: 494, posted: 123, kind: "alias", text: "An alias of Ocean Freight (OF): suggested", suggest: "Ocean Freight" },
  { name: "Storage", lines: 2, shipments: 2, onInvoice: 0, posted: 0, kind: "unknown", text: "Not on the list: add it, or pick Other", suggest: "" },
] };
beforeEach(() => {
  vi.clearAllMocks();
  roles = ["trade_manager"];
  __resetChargeCodes();
  api.chargeCodeList.list.mockResolvedValue(LIST);
  api.chargeCodeList.namesToCorrect.mockResolvedValue(REPORT);
  api.chargeCodeList.shipmentsForName.mockResolvedValue([
    { id: "SHP-VIM8HU", pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", lines: 2, buyLines: 1, sellLines: 1 },
  ]);
});

describe("Charge Codes (K1)", () => {
  it("lists the codes: side in words, carriers' codes as chips, counts, Edit in its own last column, retired faded", async () => {
    render(<MdmChargeCodeListPage navigate={vi.fn()} />);
    const rows = await screen.findAllByTestId("charge-codes-row");
    expect(rows).toHaveLength(3);
    const of = rows[0].querySelectorAll("td");
    expect([...of].map(td => td.textContent)).toEqual(["OF", "Ocean Freight", "Buy, sell", "Freight", "OCFOFROFT", "841", "Edit"]);
    expect(rows[1]).toHaveTextContent("Buy");
    expect(within(rows[2]).getByText("RETIRED")).toBeInTheDocument();
    expect(screen.getByTestId("charge-codes-count")).toHaveTextContent("2 CODES · 1 RETIRED");
    expect(screen.getByTestId("charge-codes-to-correct")).toHaveTextContent("879 LINES TO CORRECT ON 618 SHIPMENTS");
    fireEvent.change(screen.getByTestId("charge-codes-search"), { target: { value: "ofr" } });
    expect(screen.getAllByTestId("charge-codes-row")).toHaveLength(1);
  });

  it("adds a code: the code in capitals, aliases split on commas; a refusal stays in the dialog", async () => {
    api.chargeCodeList.create.mockRejectedValueOnce(new Error("FUMI already belongs to Ocean Freight"));
    api.chargeCodeList.create.mockResolvedValueOnce({ code: "FUM", name: "Fumigation" });
    render(<MdmChargeCodeListPage navigate={vi.fn()} />);
    fireEvent.click(await screen.findByTestId("charge-codes-add"));
    fireEvent.change(screen.getByTestId("charge-code-code"), { target: { value: "fum" } });
    fireEvent.change(screen.getByTestId("charge-code-name"), { target: { value: "Fumigation" } });
    fireEvent.change(screen.getByTestId("charge-code-sides"), { target: { value: "BUY" } });
    fireEvent.change(screen.getByTestId("charge-code-aliases"), { target: { value: "FUMI, fumigation fee ," } });
    fireEvent.click(screen.getByTestId("charge-code-save"));
    expect(await screen.findByTestId("charge-code-problem")).toHaveTextContent("FUMI already belongs to Ocean Freight");
    expect(api.chargeCodeList.create).toHaveBeenLastCalledWith({ code: "FUM", name: "Fumigation", sides: "BUY", group: "", aliases: ["FUMI", "fumigation fee"] });
    fireEvent.click(screen.getByTestId("charge-code-save"));
    await waitFor(() => expect(screen.queryByTestId("charge-code-form")).toBeNull());
  });

  it("editing a code in use: its name stays, it can be retired, it can't be removed", async () => {
    render(<MdmChargeCodeListPage navigate={vi.fn()} />);
    fireEvent.click(await screen.findByTestId("charge-codes-edit-BAF"));
    expect(screen.getByTestId("charge-code-code")).toBeDisabled();
    expect(screen.getByTestId("charge-code-name")).toBeDisabled();
    expect(screen.queryByTestId("charge-code-remove")).toBeNull();
    fireEvent.click(screen.getByTestId("charge-code-retired"));
    fireEvent.click(screen.getByTestId("charge-code-save"));
    await waitFor(() => expect(api.chargeCodeList.update).toHaveBeenCalledWith("BAF", expect.objectContaining({ retired: true, name: "Bunker Adjustment Factor" })));
  });

  it("Names to correct: a row expands in place to its shipments, each opening Cost Entry or Invoice Entry", async () => {
    const navigate = vi.fn();
    render(<MdmChargeCodeListPage navigate={navigate} />);
    fireEvent.click(await screen.findByTestId("charge-codes-view-names"));
    const rows = await screen.findAllByTestId("names-to-correct-row");
    expect(rows[0]).toHaveTextContent("OFR");
    expect(rows[0]).toHaveTextContent("An alias of Ocean Freight (OF): suggested");
    fireEvent.click(screen.getByTestId("names-to-correct-toggle-OFR"));
    expect(await screen.findByTestId("names-to-correct-shipments-OFR")).toHaveTextContent("SHP-VIM8HU");
    expect(api.chargeCodeList.shipmentsForName).toHaveBeenCalledWith("OFR");
    fireEvent.click(screen.getByTestId("names-to-correct-open-invoices-SHP-VIM8HU"));
    expect(navigate).toHaveBeenCalledWith("shipment-accounting-invoices", "SHP-VIM8HU");
    fireEvent.click(screen.getByTestId("names-to-correct-open-costs-SHP-VIM8HU"));
    expect(navigate).toHaveBeenCalledWith("shipment-accounting-costs", "SHP-VIM8HU");
    fireEvent.click(screen.getByTestId("names-to-correct-toggle-OFR"));
    expect(screen.queryByTestId("names-to-correct-shipments-OFR")).toBeNull();
  });

  it("a viewer reads the list: no Add, no Edit, no Names to correct", async () => {
    roles = ["viewer"];
    render(<MdmChargeCodeListPage navigate={vi.fn()} />);
    await screen.findAllByTestId("charge-codes-row");
    expect(screen.queryByTestId("charge-codes-add")).toBeNull();
    expect(screen.queryByTestId("charge-codes-edit-OF")).toBeNull();
    expect(screen.queryByTestId("charge-codes-view-names")).toBeNull();
    expect(api.chargeCodeList.namesToCorrect).not.toHaveBeenCalled();
  });
});
