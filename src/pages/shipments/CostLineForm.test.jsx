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

import { api } from "../../api";
import { __resetChargeCodes } from "../../hooks/useChargeCodes";
import { CostLineForm, CostLineRow } from "./ShipmentDetailPage";

// The Charge Codes list as GET /api/charge-codes answers it (K1): a few of the seeded codes, one sell-only, one retired.
const LIST = [
  { code: "OF", name: "Ocean Freight", sides: "both", group: "Freight", aliases: ["OCF", "OFR", "OFT"], retired: false, lines: 3 },
  { code: "THC-O", name: "Origin THC", sides: "both", group: "Origin", aliases: ["THC", "OTHC", "ORI"], retired: false, lines: 1 },
  { code: "THC-D", name: "Destination THC", sides: "both", group: "Destination", aliases: ["DTHC", "DEST"], retired: false, lines: 0 },
  { code: "DOC", name: "Documentation Fee", sides: "both", group: "Documentation", aliases: ["Documentation"], retired: false, lines: 0 },
  { code: "CUS", name: "Customs", sides: "SELL", group: "Customs", aliases: ["CUST"], retired: false, lines: 0 },
  { code: "OLD", name: "Old Surcharge", sides: "both", group: "Surcharge", aliases: [], retired: true, lines: 2 },
  { code: "OTH", name: "Other", sides: "both", group: "Other", aliases: [], retired: false, lines: 0 },
];
beforeEach(() => { __resetChargeCodes(); api.chargeCodeList.list.mockResolvedValue(LIST); });

// The office split (ARCHITECTURE.md §8.52): once a shipment's payment terms are saved, a line's Prepaid/Collect is its
// category's term — the form shows it and the server sets it the same way.
const fob = { id: "SHP-SPLIT1", incoterm: "FOB", emoOfficeId: "OFF-RTM", imoOfficeId: "OFF-NYC" };
const pickCharge = async (text, code) => {
  const input = screen.getByTestId("costline-charge-input");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: text } });
  fireEvent.mouseDown(await screen.findByTestId(`costline-charge-option-${code}`));
};

describe("Cost line form: the Carrier Payment Indicator", () => {
  it("on a split FOB shipment it follows the category: Ocean freight Collect, Origin THC Prepaid, read-only", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<CostLineForm shipment={{ ...fob, paymentTerms: { followsIncoterm: true } }} lockType="SELL" onSave={onSave} onSaveAndMirror={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByTestId("costline-cpi")).toBeDisabled();
    expect(screen.getByTestId("costline-cpi")).toHaveValue("Collect");
    expect(screen.getByTestId("costline-cpi-follows")).toHaveTextContent("Ocean freight: Collect");
    await pickCharge("origin", "THC-O");
    expect(screen.getByTestId("costline-cpi")).toHaveValue("Prepaid");
    expect(screen.getByTestId("costline-cpi-follows")).toHaveTextContent("Origin port charges: Prepaid");
    fireEvent.change(screen.getByPlaceholderText("0.00"), { target: { value: "245" } });
    fireEvent.click(screen.getByText("Add Line"));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({ chargeCode: "Origin THC", paymentIndicator: "Prepaid" });
  });

  it("before the split it is chosen by hand", () => {
    render(<CostLineForm shipment={{ ...fob, paymentTerms: null }} lockType="BUY" onSave={vi.fn()} onSaveAndMirror={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByTestId("costline-cpi")).not.toBeDisabled();
    expect(screen.getByTestId("costline-cpi")).toHaveValue("Prepaid");
    expect(screen.queryByTestId("costline-cpi-follows")).toBeNull();
  });
});

describe("Cost line form: the charge comes from the Charge Codes list (K1)", () => {
  it("a carrier's code finds its name; typed and left, it is refused with the name to use, one click away (answer 2 B)", async () => {
    const onSave = vi.fn().mockResolvedValue(true);
    render(<CostLineForm shipment={fob} lockType="BUY" onSave={onSave} onSaveAndMirror={vi.fn()} onCancel={vi.fn()} />);
    const input = screen.getByTestId("costline-charge-input");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "OFR" } });
    expect(within(await screen.findByTestId("costline-charge-list")).getAllByRole("option")[0]).toHaveTextContent("Ocean Freight");
    fireEvent.blur(input);
    expect(await screen.findByTestId("costline-charge-problem")).toHaveTextContent("OFR is Ocean Freight's code: pick Ocean Freight.");
    fireEvent.change(screen.getByPlaceholderText("0.00"), { target: { value: "100" } });
    expect(screen.getByText("Add Line").closest("button")).toBeDisabled();
    fireEvent.click(screen.getByTestId("costline-charge-use-suggest"));
    expect(input).toHaveValue("Ocean Freight");
    fireEvent.click(screen.getByText("Add Line"));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({ chargeCode: "Ocean Freight", amount: 100 });
  });

  it("a name typed in any case is taken as the list writes it; a sell-only charge isn't offered on a buy line; retired ones neither", async () => {
    render(<CostLineForm shipment={fob} lockType="BUY" onSave={vi.fn()} onSaveAndMirror={vi.fn()} onCancel={vi.fn()} />);
    const input = screen.getByTestId("costline-charge-input");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "cus" } });
    await screen.findByTestId("costline-charge-list");
    expect(screen.queryByTestId("costline-charge-option-CUS")).toBeNull();
    fireEvent.change(input, { target: { value: "old" } });
    expect(screen.queryByTestId("costline-charge-option-OLD")).toBeNull();
    fireEvent.change(input, { target: { value: "destination thc" } });
    fireEvent.blur(input);
    expect(input).toHaveValue("Destination THC");
    expect(screen.queryByTestId("costline-charge-problem")).toBeNull();
  });

  it("editing a line keeps its own retired name; a line named off the list must get a name before it saves", async () => {
    const { unmount } = render(<CostLineForm init={{ id: "CL-1", type: "BUY", chargeCode: "Old Surcharge", amount: 50, currency: "USD", exchangeRate: 1 }}
      shipment={fob} lockType="BUY" onSave={vi.fn()} onSaveAndMirror={vi.fn()} onCancel={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("Save Changes").closest("button")).not.toBeDisabled());
    unmount();
    render(<CostLineForm init={{ id: "CL-2", type: "BUY", chargeCode: "THC", amount: 50, currency: "USD", exchangeRate: 1 }}
      shipment={fob} lockType="BUY" onSave={vi.fn()} onSaveAndMirror={vi.fn()} onCancel={vi.fn()} />);
    expect(await screen.findByTestId("costline-charge-problem")).toHaveTextContent("THC is Origin THC's code");
    expect(screen.getByText("Save Changes").closest("button")).toBeDisabled();
  });
});

describe("A line off the list, flagged and corrected on the line (K1 answer 1, 14 B)", () => {
  const flagged = { id: "CL-9", type: "SELL", chargeCode: "THC", chargeOffList: true, chargeSuggest: "Destination THC", currency: "EUR", exchangeRate: 1.1,
    amount: 200, amountUsd: 220, status: "accrued", source: "manual", billedOn: { kind: "invoice", id: "DOC-1", docType: "FR01", status: "confirmed", label: "FR01-EUR-SHP-1" } };
  const row = props => render(<table><tbody><CostLineRow line={flagged} showActions onEdit={vi.fn()} onDelete={vi.fn()} onPost={vi.fn()} {...props} /></tbody></table>);

  it("shows the tag, the list's suggestion picked, why, and no Post", async () => {
    const onCorrect = vi.fn().mockResolvedValue(undefined);
    row({ onCorrect });
    expect(screen.getByTestId("costline-CL-9-off-list")).toHaveTextContent("Not on the list");
    expect(screen.queryByLabelText("Post")).toBeNull();
    expect(screen.getByTestId("costline-CL-9-after-name")).toBeInTheDocument();
    expect(screen.getByTestId("costline-CL-9-correction")).toHaveTextContent("The list suggests Destination THC. Already on FR01-EUR-SHP-1: it stays as issued");
    await waitFor(() => expect(screen.getByTestId("costline-CL-9-correct-pick")).toHaveValue("Destination THC"));
    fireEvent.click(screen.getByTestId("costline-CL-9-correct-btn"));
    await waitFor(() => expect(onCorrect).toHaveBeenCalledWith("Destination THC"));
  });

  it("without edit rights: the flag and the reason, nothing to pick", () => {
    row({ onCorrect: undefined });
    expect(screen.getByTestId("costline-CL-9-off-list")).toBeInTheDocument();
    expect(screen.queryByTestId("costline-CL-9-correct-pick")).toBeNull();
  });

  it("a name unknown to the list: nothing picked, Correct waits for a pick", async () => {
    render(<table><tbody><CostLineRow line={{ ...flagged, chargeCode: "Storage", chargeSuggest: "", billedOn: null }} showActions onCorrect={vi.fn()} /></tbody></table>);
    expect(screen.getByTestId("costline-CL-9-correction")).toHaveTextContent("Not on the list: an admin or trade manager adds it");
    expect(screen.getByTestId("costline-CL-9-correct-btn")).toBeDisabled();
    await waitFor(() => expect(screen.getAllByRole("option").length).toBeGreaterThan(3));
    fireEvent.change(screen.getByTestId("costline-CL-9-correct-pick"), { target: { value: "Other" } });
    expect(screen.getByTestId("costline-CL-9-correct-btn")).not.toBeDisabled();
  });
});
