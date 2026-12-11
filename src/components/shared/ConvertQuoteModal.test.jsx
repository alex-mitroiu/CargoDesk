import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// Converting a quote that lacks something (validation phase 2b, mockup 664CkMaM…): the dialog lists what the quote gives,
// asks only for what it lacks, and converts once those are filled. The api mock mirrors the real api.js (every leaf
// resolves []), as App.test.jsx does; the two calls the dialog makes get the shapes GET /api/quotes/:id/conversion and
// POST /api/quotes/:id/convert answer with (routes/quotes.js).
vi.mock("../../api", async () => {
  const actual = await vi.importActual("../../api");
  const mockDeep = obj => Object.fromEntries(Object.entries(obj).map(([k, v]) => [
    k, typeof v === "function" ? vi.fn().mockResolvedValue([]) : (v && typeof v === "object") ? mockDeep(v) : v,
  ]));
  return { ...actual, api: mockDeep(actual.api) };
});

import { api } from "../../api";
import ConvertQuoteModal from "./ConvertQuoteModal";

const QUOTE = { id: "QT-7Q2KXM", customerId: "CUS-1", customerName: "Rijnmond Export BV", consigneeId: "", consigneeName: "",
  pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", incoterm: "", commodityCode: "" };
const OFFICES = { emo: { officeId: "OFF-SE", name: "Rotterdam Export", source: "auto", reason: "The only export office at NLRTM" },
  imo: { officeId: null, name: "", source: "none", reason: "No import office at USNYC or in United States (US)" } };
const CONVERSION = {
  quoteId: QUOTE.id,
  have: [{ label: "Shipper", value: "Rijnmond Export BV" }, { label: "Route", value: "NLRTM → USNYC · MAEU" }, { label: "Contract", value: "None · SPOT" }],
  needs: [{ field: "consigneeId", message: "The consignee is missing" }, { field: "incoterm", message: "The Incoterm is missing" },
    { field: "commodityCode", message: "The commodity is missing" }, { field: "imoOfficeId", message: "The import office (IMO) is missing" }],
  blocked: [], principal: { name: "", follows: false, fromQuote: false }, offices: OFFICES,
  incoterms: ["EXW", "FCA", "FAS", "FOB", "CFR", "CIF", "CPT", "CIP", "DAP", "DPU", "DDP"],
};

beforeEach(() => {
  api.quotes.conversion.mockResolvedValue(CONVERSION);
  api.offices.list.mockResolvedValue([{ id: "OFF-SI", code: "US-USNYC-SI", name: "New York Import", department: "SI", isActive: true }]);
});

describe("ConvertQuoteModal", () => {
  it("shows what the quote gives and what a shipment still needs", async () => {
    render(<ConvertQuoteModal quote={QUOTE} onClose={() => {}} />);
    expect(await screen.findByText("Rijnmond Export BV")).toBeInTheDocument();
    expect(screen.getByText("NLRTM → USNYC · MAEU")).toBeInTheDocument();
    ["consigneeId", "incoterm", "commodityCode", "imoOfficeId"].forEach(f => expect(screen.getByTestId(`convert-quote-${f}`)).toBeInTheDocument());
    expect(screen.queryByTestId("convert-quote-carrierCode")).toBeNull();
    expect(screen.getByText("Rotterdam Export")).toBeInTheDocument();
    expect(screen.getByText(/No import office at USNYC/)).toBeInTheDocument();
    expect(screen.getByTestId("convert-quote-status")).toHaveTextContent("Still needed: consignee, incoterm, commodity, import office");
    expect(screen.getByTestId("convert-quote-submit")).toBeDisabled();
  });

  it("lets the principal follow the Incoterm once it is chosen", async () => {
    render(<ConvertQuoteModal quote={QUOTE} onClose={() => {}} />);
    await screen.findByTestId("convert-quote-incoterm");
    expect(screen.getByText("follows the Incoterm once it's set")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("convert-quote-incoterm").querySelector("select"), { target: { value: "CIF" } });
    expect(screen.getByText("Rijnmond Export BV", { selector: "b" })).toBeInTheDocument();
    expect(screen.getByText(/follows the Incoterm \(CIF: the shipper\)/)).toBeInTheDocument();
    expect(screen.getByTestId("convert-quote-status")).toHaveTextContent("Still needed: consignee, commodity, import office");
  });

  it("converts with nothing more to ask, then offers to open the shipment", async () => {
    api.quotes.conversion.mockResolvedValue({ ...CONVERSION, needs: [], offices: { ...OFFICES, imo: { ...OFFICES.emo, officeId: "OFF-SI", name: "New York Import" } },
      principal: { name: "Rijnmond Export BV", follows: false, fromQuote: true } });
    api.quotes.convert.mockResolvedValue({ shipmentId: "SHP-NEW1", shipment: { id: "SHP-NEW1", carrierCode: "MAEU" }, screening: null, creditWarning: null });
    const converted = vi.fn(), close = vi.fn();
    render(<ConvertQuoteModal quote={{ ...QUOTE, incoterm: "CIF", commodityCode: "9999", consigneeName: "Hudson Import Inc" }} onClose={close} onConverted={converted} />);
    await screen.findByText("Everything a shipment needs is on the quote.");
    expect(screen.getByTestId("convert-quote-status")).toHaveTextContent("Ready: every field a shipment needs is filled");
    fireEvent.click(screen.getByTestId("convert-quote-submit"));
    await waitFor(() => expect(api.quotes.convert).toHaveBeenCalledWith("QT-7Q2KXM", {}));
    fireEvent.click(await screen.findByTestId("convert-quote-open"));
    expect(converted).toHaveBeenCalledWith(expect.objectContaining({ shipmentId: "SHP-NEW1" }), true);
    expect(close).toHaveBeenCalled();
  });

  it("says when the quote itself has to change", async () => {
    api.quotes.conversion.mockResolvedValue({ ...CONVERSION, needs: [], blocked: [{ field: "shipperId", message: "The shipper is missing" }] });
    render(<ConvertQuoteModal quote={QUOTE} onClose={() => {}} />);
    expect(await screen.findByTestId("convert-quote-blocked")).toHaveTextContent("This quote can't become a shipment as it is: The shipper is missing.");
    expect(screen.getByTestId("convert-quote-submit")).toBeDisabled();
  });
});

describe("ConvertQuoteModal, the principal before its party is filled in", () => {
  it("names the party the Incoterm makes the principal", async () => {
    render(<ConvertQuoteModal quote={QUOTE} onClose={() => {}} />);
    await screen.findByTestId("convert-quote-incoterm");
    fireEvent.change(screen.getByTestId("convert-quote-incoterm").querySelector("select"), { target: { value: "FOB" } });
    expect(screen.getByText("follows the Incoterm (FOB: the consignee, once it's filled in)")).toBeInTheDocument();
  });
});
