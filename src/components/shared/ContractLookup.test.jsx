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
import { __resetReasonCodes } from "../../hooks/useReasonCodes";
import ContractLookup from "./ContractLookup";
import { MATCHES, ALLOCS, TWO_40HC, PRINCIPAL, STEERING, price } from "../../test/contractLookupFixtures";

// The contract lookup (2026-12-21; mockup AEzqoSoE…, all seven points decided): the table, booking a routing, the skip reason only
// where another row has room, the warning past a configuration, and the search after "Don't use the steering".
const CODES = {
  space_skip: [{ code: "CUSTOMER_REQUEST", label: "Customer request", functions: ["space_skip"], needsNote: false },
    { code: "OTHER", label: "Other", functions: ["space_skip"], needsNote: true }],
};
const open = (props = {}) => {
  const onSelectContract = vi.fn(), onSelectAllocation = vi.fn(), onClose = vi.fn();
  render(<ContractLookup pol="CNSHA" pod="AEJEA" matches={MATCHES} allocs={ALLOCS} containers={TWO_40HC} containersLabel="2 × 40HC" teu={4}
    principal={PRINCIPAL} terms={[["POL", "CNSHA"], ["POD", "AEJEA"], ["Containers", "2 × 40HC"]]}
    onSelectContract={onSelectContract} onSelectAllocation={onSelectAllocation} onClose={onClose} {...props} />);
  return { onSelectContract, onSelectAllocation, onClose };
};
const use = id => fireEvent.click(screen.getByTestId(`contract-lookup-line-${id}-use`));

beforeEach(() => {
  vi.clearAllMocks();
  __resetReasonCodes();
  api.reasonCodes.list.mockImplementation(fn => Promise.resolve(CODES[fn] || []));
});

describe("Contract lookup", () => {
  it("lists the contracts cheapest first, with the routing count, best rate, the space left and the principal mark", () => {
    open();
    const table = screen.getByTestId("contract-lookup-table");
    expect(within(table).getByText("Best buy rate")).toBeInTheDocument();
    expect(within(table).getByText("Remaining")).toBeInTheDocument();
    const rows = within(table).getAllByTestId(/^contract-lookup-group-[^-]+-[^-]+-[^-]+-[^-]+$/).map(r => r.dataset.testid);
    expect(rows).toEqual(["contract-lookup-group-CMDU-2026-MEG-007", "contract-lookup-group-MAEU-2026-GULF-001", "contract-lookup-group-MSCU-2026-MEA-002"]);
    expect(screen.getByTestId("contract-lookup-group-CMDU-2026-MEG-007-routings")).toHaveTextContent("2 references · 3 of 4 routings fit");
    expect(screen.getByTestId("contract-lookup-group-MAEU-2026-GULF-001-routings")).toHaveTextContent("1 routing");
    expect(screen.getByTestId("contract-lookup-group-CMDU-2026-MEG-007-buy")).toHaveTextContent("$2,705");
    expect(screen.getByTestId("contract-lookup-group-CMDU-2026-MEG-007-buy-best")).toBeInTheDocument();
    expect(screen.getByTestId("contract-lookup-record-CNTR-MAEUGULF-space")).toHaveTextContent("130 TEU left");
    expect(screen.getByTestId("contract-lookup-record-EX-ORIENT-space")).toHaveAttribute("data-state", "past");
    expect(screen.getByTestId("contract-lookup-record-CNTR-MSCUMEA-not-principal")).toHaveTextContent("Not this shipment's principal");
    expect(screen.queryByTestId("contract-lookup-record-CNTR-MAEUGULF-not-principal")).toBeNull();
    expect(screen.getByTestId("contract-lookup-record-CNTR-MAEUGULF-rates")).toHaveTextContent("40HC1,250");
    expect(screen.getByTestId("contract-lookup-record-EX-ORIENT-suggestion")).toHaveTextContent("MEG-FAK under the same contract number has 24 TEU and fits this shipment: +$60");
  });

  it("books a routing into its space configuration with no reason", () => {
    const { onSelectAllocation } = open();
    use("CNTR-MAEUGULF-0");
    expect(screen.getByTestId("contract-lookup-confirm-what")).toHaveTextContent("Books into space configuration ALC-FQ2PT9: 4 of the 130 TEU left");
    fireEvent.click(screen.getByTestId("contract-lookup-confirm-btn"));
    expect(onSelectAllocation).toHaveBeenCalledTimes(1);
    const [alloc, booking] = onSelectAllocation.mock.calls[0];
    expect(alloc.id).toBe("ALC-FQ2PT9");
    expect(alloc.matchedRoutingId).toBe("CRTG-MAEUGULF");
    expect(booking).toMatchObject({ bookedFrom: "search", spaceSelection: "direct", spaceSkipReason: "", overageAcknowledged: false });
  });

  it("a contract with no configuration while another row has room: Confirm waits for the skip reason", async () => {
    const { onSelectContract } = open();
    use("CNTR-MSCUMEA-0");
    expect(screen.getByTestId("contract-lookup-confirm-what")).toHaveTextContent("2 space configurations still have room for this shipment");
    expect(screen.getByTestId("contract-lookup-confirm-btn")).toBeDisabled();
    await waitFor(() => expect(screen.getByTestId("contract-lookup-skip-reason-code").options.length).toBe(3));
    fireEvent.change(screen.getByTestId("contract-lookup-skip-reason-code"), { target: { value: "CUSTOMER_REQUEST" } });
    expect(screen.getByTestId("contract-lookup-confirm-btn")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("contract-lookup-confirm-btn"));
    const [c, booking] = onSelectContract.mock.calls[0];
    expect(c.id).toBe("CNTR-MSCUMEA");
    expect(booking).toMatchObject({ bookedFrom: "search", spaceSkipReason: "CUSTOMER_REQUEST", spaceSelection: "" });
  });

  it("no reason when no configuration has room for the shipment", () => {
    const { onSelectContract } = open({ allocs: [{ ...ALLOCS[0], confirmedTEU: 140 }] });
    use("CNTR-MSCUMEA-0");
    expect(screen.getByTestId("contract-lookup-confirm-what")).toHaveTextContent("a plain contract booking");
    fireEvent.click(screen.getByTestId("contract-lookup-confirm-btn"));
    expect(onSelectContract.mock.calls[0][1].spaceSkipReason).toBe("");
  });

  it("past a configuration's space and overbooking: the warning first, then Book anyway", () => {
    const { onSelectAllocation } = open();
    use("EX-ORIENT-0");
    expect(screen.getByTestId("contract-lookup-confirm-what")).toHaveTextContent("Confirm shows the warning first");
    fireEvent.click(screen.getByTestId("contract-lookup-confirm-btn"));
    expect(screen.getByTestId("overage-warning")).toHaveTextContent("CMDU may reject this booking");
    expect(onSelectAllocation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("overage-warning-book"));
    const [alloc, booking] = onSelectAllocation.mock.calls[0];
    expect(alloc.id).toBe("ALC-MEGO");
    expect(booking).toMatchObject({ overageAcknowledged: true, spaceSelection: "overbooked" });
  });

  it("the suggested reference: a routing it covers books into it as the suggestion, on that routing", () => {
    const { onSelectAllocation } = open();
    expect(screen.getByTestId("contract-lookup-record-EX-FAK-suggested")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("contract-lookup-record-EX-FAK-toggle"));
    expect(screen.getByTestId("contract-lookup-record-EX-FAK-unfit")).toHaveTextContent("1 more routing on this contract doesn't fit the shipment: CNNGB → AEJEA");
    use("EX-FAK-0"); // via Port Klang, the cheaper of its two
    fireEvent.click(screen.getByTestId("contract-lookup-confirm-btn"));
    const [alloc, booking] = onSelectAllocation.mock.calls[0];
    expect(alloc.id).toBe("ALC-MEGF");
    expect(alloc.matchedRoutingId).toBe("EX-R3");
    expect(booking.spaceSelection).toBe("suggested");
  });

  it("a routing that can't price a container type can't be used", () => {
    const matches = MATCHES.map(x => x.id === "CNTR-MSCUMEA" ? { ...x, price: price(3641, { missing: ["45HC"] }) } : x);
    open({ matches });
    expect(screen.getByTestId("contract-lookup-line-CNTR-MSCUMEA-0-unpriced")).toHaveTextContent("No 45HC rate");
    expect(screen.getByTestId("contract-lookup-line-CNTR-MSCUMEA-0-use")).toBeDisabled();
    expect(screen.getByTestId("contract-lookup-line-CNTR-MSCUMEA-0-use")).toHaveAttribute("title", "The contract does not support the following container types: 45HC.");
  });

  it("after \"Don't use the steering\": the reason, no Remaining column, the steering's ranks, booked unsteered", () => {
    const onChangeReason = vi.fn();
    const { onSelectContract } = open({ unsteered: { code: "TRANSIT_TIME", note: "", text: "Transit time" }, steering: STEERING, title: "Search contracts", onChangeReason });
    expect(screen.getByTestId("contract-lookup-unsteered-reason")).toHaveTextContent("Transit time");
    expect(within(screen.getByTestId("contract-lookup-table")).queryByText("Remaining")).toBeNull();
    expect(screen.getByTestId("contract-lookup-group-MAEU-2026-GULF-001-steering")).toHaveTextContent("#1 on the steering");
    use("CNTR-MSCUMEA-0");
    expect(screen.getByTestId("contract-lookup-confirm-what")).toHaveTextContent("Booked unsteered");
    fireEvent.click(screen.getByTestId("contract-lookup-confirm-btn"));
    expect(onSelectContract.mock.calls[0][1]).toMatchObject({ steeringReasonCode: "TRANSIT_TIME", steeringReason: "Transit time", spaceSkipReason: "" });
    fireEvent.click(screen.getByTestId("contract-lookup-unsteered-change"));
    expect(onChangeReason).toHaveBeenCalled();
  });

  it("Lines opens the buy price breakdown; on Contracts & Schedules each route line says the sailing search follows", () => {
    open({ nextStep: "sailings" });
    fireEvent.click(screen.getByTestId("contract-lookup-line-CNTR-MAEUGULF-0-lines-btn"));
    expect(screen.getByTestId("contract-lookup-line-CNTR-MAEUGULF-0-lines")).toHaveTextContent("Buy for 2 × 40HC");
    expect(screen.getByTestId("contract-lookup-line-CNTR-MAEUGULF-0")).toHaveTextContent("Then: the sailing searchCNSHA → AEJEA via SGSIN");
  });

  it("the routing the shipment is on can't be picked again; no containers yet says so", () => {
    open({ containers: [], teu: 0, matches: MATCHES.map(({ price: _p, ...x }) => x), currentSelection: { contractId: "CNTR-MAEUGULF", routingId: "CRTG-MAEUGULF", allocationId: "ALC-FQ2PT9" } });
    expect(screen.getByTestId("contract-lookup-no-containers")).toBeInTheDocument();
    expect(screen.getByTestId("contract-lookup-line-CNTR-MAEUGULF-0-current")).toHaveTextContent("Currently selected");
    expect(screen.queryByTestId("contract-lookup-line-CNTR-MAEUGULF-0-use")).toBeNull();
  });
});
