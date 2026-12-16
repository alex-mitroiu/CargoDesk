import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, waitFor, fireEvent } from "@testing-library/react";
import { addDays, todayIso } from "../tokens";

// Tests for the Space Configurations table. The page had no UI tests, and it is the delicate one of the
// list pages: `allocations` is the App-level array that the bell, Landing, Dashboard and Archive also read,
// and the server-computed confirmed/pending/rejected/remaining figures are authoritative — the table must
// show them as they are, never recompute them. The first two groups below were written BEFORE the table was
// moved onto the shared DataTable and pin what a row shows (the figures, the status wording, the alert
// stripe, the MQC flag, the cog menu) so that move could not quietly change any of it; the rest cover what
// the move added (the Origin/Destination Trade split, header filters, search, the Confirmed sort) and the
// form's matching Trade panel.

const PORTS = vi.hoisted(() => ({
  names: { NLRTM: "Rotterdam", USLAX: "Los Angeles", CNSHA: "Shanghai", AEJEA: "Jebel Ali", CNNGB: "Ningbo", GBFXT: "Felixstowe", USNYC: "New York" },
  // a port's primary trade lane — the same rule GET /api/port-locations/:code/lanes applies
  lanes: { NLRTM: "EU-N", USLAX: "NAM", CNSHA: "FE", AEJEA: "ME", CNNGB: "FE", GBFXT: "EU-N", USNYC: "NAM" },
  laneNames: { "EU-N": "Europe North", NAM: "North America", FE: "Far East", ME: "Middle East" },
}));
// The contract ALC-OK sits on: one routing line NLRTM → USLAX. The form (SpaceConfigurationForm)
// loads contracts through api.contracts.search() — the real name in src/api.js.
const CONTRACT = vi.hoisted(() => ({
  id: "CNTR-OK", carrierCode: "HLCU", contractNumber: "HLCU-EUN_USWC_0001", contractRef: "TEST1", namedAccountId: "", namedAccount: "",
  status: "Active", validFrom: "2020-01-01", validTo: "2099-12-31", commodityTypes: "9999",
  routings: [{ id: "R-OK", name: "" }], legs: [{ routingId: "R-OK", legOrder: 0, pol: "NLRTM", pod: "USLAX", vesselService: "", polLocType: "Terminal", podLocType: "Terminal" }],
}));
vi.mock("../AuthContext", () => ({ useAuth: () => ({ canManageConfigs: true }) }));
vi.mock("../api", () => ({
  api: {
    tradeLanes: { list: vi.fn(() => Promise.resolve(Object.entries(PORTS.laneNames).map(([code, name]) => ({ code, name })))) },
    linkedPorts: { list: vi.fn(() => Promise.resolve([])) },
    contracts: { get: vi.fn(() => Promise.resolve(null)), search: vi.fn(() => Promise.resolve([CONTRACT])) },
    commodities: { get: vi.fn(code => Promise.resolve({ code, description: code === "9999" ? "FAK (Freight All Kinds)" : "" })) },
    portLinks: vi.fn(() => Promise.resolve([])),
    portLanes: vi.fn(code => Promise.resolve(PORTS.lanes[code]
      ? { lanes: [{ code: PORTS.lanes[code], name: PORTS.laneNames[PORTS.lanes[code]] }], primary: PORTS.lanes[code] }
      : { lanes: [], primary: null })),
    // The real object is `api.ports` (src/api.js); a call to any other name must fail here as it does in the app.
    ports: {
      get: vi.fn(code => (PORTS.names[code] ? Promise.resolve({ unlocode: code, name: PORTS.names[code] }) : Promise.reject(new Error("Not found")))),
      search: vi.fn(() => Promise.resolve([])),
    },
    carriers: { list: vi.fn(() => Promise.resolve([])) },
    allocations: { conflicts: vi.fn(() => Promise.resolve({ exact: [], linked: [] })), list: vi.fn(() => Promise.resolve([])),
      contracts: vi.fn(() => Promise.resolve({ results: [{ ...CONTRACT, fits: ["R-OK"], configs: [] }], total: 1, accounts: [], carriers: ["HLCU"] })), customerGroup: vi.fn(() => Promise.resolve({ ids: [] })) },
    customers: { list: vi.fn(() => Promise.resolve({ results: [], total: 0 })) },
  },
}));

import SpaceConfigurationsPage from "./SpaceConfigurationsPage";
import { api } from "../api";

const today = todayIso();
const base = {
  effectiveDate: addDays(today, -10), endDate: addDays(today, 20), alertThreshold: 80, minimumTEU: null,
  confirmedTEU: 0, pendingTEU: 0, rejectedTEU: 0, notes: "", originLane: "", destLane: "", contractId: "",
};
const ALLOCATIONS = [
  // Under the alert threshold, with pending TEU and an unmet minimum commitment (MQC).
  { ...base, id: "ALC-OK", carrierCode: "HLCU", pol: "NLRTM", pod: "USLAX", contractNumber: "HLCU-EUN_USWC_0001",
    allocatedTEU: 50, confirmedTEU: 13, pendingTEU: 5, remainingTEU: 37, minimumTEU: 40, originLane: "EU-N", destLane: "NAM",
    contractId: "CNTR-OK", routingIds: ["R-OK"], loopCode: "", commodityCode: "9999" },
  // At the alert threshold (85% of 100, threshold 80).
  { ...base, id: "ALC-AT", carrierCode: "EGLV", pol: "CNSHA", pod: "USLAX", contractNumber: "EGLV-AT-001",
    allocatedTEU: 100, confirmedTEU: 85, remainingTEU: 15 },
  // Fully consumed, with rejected TEU.
  { ...base, id: "ALC-OVER", carrierCode: "MAEU", pol: "CNSHA", pod: "AEJEA", contractNumber: "MAEU-OVER-001",
    allocatedTEU: 100, confirmedTEU: 100, rejectedTEU: 5, remainingTEU: 0 },
  // Starts in the future.
  { ...base, id: "ALC-FUT", carrierCode: "ONEY", pol: "CNNGB", pod: "NLRTM", contractNumber: "ONEY-FUT-001",
    allocatedTEU: 160, remainingTEU: 160, effectiveDate: addDays(today, 5), endDate: addDays(today, 40) },
  // No contract selected.
  { ...base, id: "ALC-NOC", carrierCode: "HLCU", pol: "GBFXT", pod: "USNYC", contractNumber: "",
    allocatedTEU: 180, remainingTEU: 180 },
  // Already ended — belongs on the Archive page, never in this table.
  { ...base, id: "ALC-OLD", carrierCode: "CMDU", pol: "NLRTM", pod: "USNYC", contractNumber: "CMDU-OLD-001",
    allocatedTEU: 21, remainingTEU: 21, effectiveDate: addDays(today, -60), endDate: addDays(today, -1) },
];
const CARRIERS = [
  { code: "HLCU", name: "Hapag Lloyd Container Line" }, { code: "EGLV", name: "Evergreen Line" },
  { code: "MAEU", name: "Maersk Line" }, { code: "ONEY", name: "Ocean Network Express (ONE Line)" },
  { code: "CMDU", name: "CMA CGM" },
];
const PAGE_PROPS = { carriers: CARRIERS, shipments: [], containers: [], onAddAlloc() {}, onEditAlloc() {}, onDeleteAlloc() {}, navigate() {} };

const renderPage = (props = {}) => render(<SpaceConfigurationsPage allocations={ALLOCATIONS} {...PAGE_PROPS} {...props} />);

// A table row is whichever ancestor of a known cell holds the whole grid of cells.
const rowOf = node => { let el = node; while (el && el.children.length < 8) el = el.parentElement; return el; };
const rowByContract = async number => rowOf(await screen.findByText(number));

beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); });

describe("Space Configurations — which rows appear", () => {
  it("lists every active or upcoming configuration and leaves out ended ones", async () => {
    renderPage();
    for (const n of ["HLCU-EUN_USWC_0001", "EGLV-AT-001", "MAEU-OVER-001", "ONEY-FUT-001"]) {
      expect(await screen.findByText(n)).toBeInTheDocument();
    }
    expect(screen.queryByText("CMDU-OLD-001")).toBeNull();
  });

  it("counts them in the page subtitle", async () => {
    renderPage();
    expect(await screen.findByText(/5 active configurations/)).toBeInTheDocument();
  });

  it("says so when there is nothing to show", async () => {
    renderPage({ allocations: [] });
    expect(await screen.findByText(/No active configurations/)).toBeInTheDocument();
  });
});

describe("Space Configurations — what a row shows", () => {
  it("shows the carrier, its name, the route and the awarded TEU", async () => {
    renderPage();
    const row = await rowByContract("HLCU-EUN_USWC_0001");
    expect(row).toHaveTextContent("HLCU");
    expect(row).toHaveTextContent("Hapag Lloyd Container Line");
    expect(row).toHaveTextContent("NLRTM");
    expect(row).toHaveTextContent("USLAX");
    expect(row).toHaveTextContent("50 TEU");
  });

  it("shows the server's own confirmed / pending / rejected figures and the consumption percentage, unaltered", async () => {
    renderPage();
    const ok = await rowByContract("HLCU-EUN_USWC_0001");
    expect(ok).toHaveTextContent("13 TEU");            // confirmed
    expect(ok).toHaveTextContent("+5 pending");
    expect(ok).toHaveTextContent("26%");                // 13 / 50
    expect(ok).toHaveTextContent("/ 80%");              // the alert threshold beside it

    const over = await rowByContract("MAEU-OVER-001");
    expect(over).toHaveTextContent("+5 rejected");
    expect(over).toHaveTextContent("100%");
  });

  it("flags a configuration below its minimum quantity commitment", async () => {
    renderPage();
    expect(await rowByContract("HLCU-EUN_USWC_0001")).toHaveTextContent("MQC 13/40");
    expect(await rowByContract("EGLV-AT-001")).not.toHaveTextContent("MQC");
  });

  it("shows the effective period, and '— missing' when no contract is selected", async () => {
    renderPage();
    const ok = await rowByContract("HLCU-EUN_USWC_0001");
    expect(ok).toHaveTextContent(base.effectiveDate);
    expect(ok).toHaveTextContent(base.endDate);
    const noContract = rowOf(await screen.findByText(/— missing/));
    expect(noContract).toHaveTextContent("GBFXT");
  });
});

describe("Space Configurations — status wording and the alert stripe", () => {
  it("says Active, At Limit, Over Limit or Future", async () => {
    renderPage();
    expect(await rowByContract("HLCU-EUN_USWC_0001")).toHaveTextContent("Active");
    expect(await rowByContract("EGLV-AT-001")).toHaveTextContent("At Limit");
    expect(await rowByContract("MAEU-OVER-001")).toHaveTextContent("Over Limit");
    expect(await rowByContract("ONEY-FUT-001")).toHaveTextContent("Future");
  });

  it("marks rows at or past their threshold with a coloured left stripe (warning at the limit, danger over it)", async () => {
    renderPage();
    const stripe = row => row.style.borderLeft || getComputedStyle(row).borderLeft;
    expect(stripe(await rowByContract("HLCU-EUN_USWC_0001"))).toMatch(/transparent/);
    expect(stripe(await rowByContract("EGLV-AT-001"))).not.toMatch(/transparent/);
    expect(stripe(await rowByContract("MAEU-OVER-001"))).not.toMatch(/transparent/);
    // The two alerting rows get different colours: over the limit is stronger than at it.
    expect(stripe(await rowByContract("EGLV-AT-001"))).not.toEqual(stripe(await rowByContract("MAEU-OVER-001")));
  });
});

describe("Space Configurations — row actions", () => {
  it("offers Edit, Linked Shipments, History and Delete to someone who can manage configurations", async () => {
    renderPage();
    const row = await rowByContract("HLCU-EUN_USWC_0001");
    within(row).getByRole("button").click();
    for (const label of ["Edit", "Linked Shipments", "History", "Delete"]) {
      expect(await screen.findByText(label)).toBeInTheDocument();
    }
  });

  // A page since the contract-first form (TKT-PH7H6Y): the list gives way to it, Back returns.
  it("opens the new space configuration page from the header button, and Back returns to the list", async () => {
    renderPage();
    (await screen.findByText(/Add Configuration/)).click();
    await waitFor(() => expect(screen.getByText("New space configuration")).toBeInTheDocument());
    expect(screen.queryByTestId(/^space-configs-row-/)).toBeNull();
    fireEvent.click(screen.getByText("Back to the list"));
    expect(await screen.findByText(/Add Configuration/)).toBeInTheDocument();
  });
});

// ── The shared table: trade split, header filters, the Confirmed sort, search ─────────────────────────

const rowIds = () => screen.getAllByTestId(/^space-configs-row-/).map(r => r.getAttribute("data-testid").replace("space-configs-row-", ""));
const colBtn = key => within(screen.getByTestId(`space-configs-col-${key}`)).getByRole("button");
const tick = name => fireEvent.click(screen.getByRole("checkbox", { name: new RegExp(`^${name}`) }));
const sortBy = name => { fireEvent.click(colBtn("confirmed")); fireEvent.click(screen.getByRole("menuitemradio", { name })); };
const ready = () => screen.findByTestId("space-configs-row-ALC-OK");

describe("Space Configurations — Origin and Destination Trade", () => {
  it("shows Trade as one heading over separate Origin and Destination columns", async () => {
    renderPage();
    await ready();
    expect(screen.getByTestId("space-configs-group-Trade")).toHaveTextContent("Trade");
    expect(colBtn("origin")).toHaveTextContent("Origin");
    expect(colBtn("dest")).toHaveTextContent("Destination");
  });

  it("shows a stored lane as a solid pill with the lane's full name", async () => {
    renderPage();
    const row = await ready();
    await waitFor(() => expect(row).toHaveTextContent("Europe North"));
    expect(row).toHaveTextContent("EU-N");
    expect(row).toHaveTextContent("North America");
    const pills = within(row).getAllByTestId("lane-pill");
    expect(pills.map(p => p.getAttribute("data-derived"))).toEqual(["false", "false"]);
  });

  it("derives a missing lane from the port's primary lane and marks it as derived", async () => {
    renderPage();
    const row = await screen.findByTestId("space-configs-row-ALC-AT");            // CNSHA → USLAX, nothing stored
    await waitFor(() => expect(within(row).getAllByTestId("lane-pill")).toHaveLength(2));
    const [origin, dest] = within(row).getAllByTestId("lane-pill");
    expect([origin.textContent, dest.textContent]).toEqual(["FE", "NAM"]);
    expect([origin.getAttribute("data-derived"), dest.getAttribute("data-derived")]).toEqual(["true", "true"]);
    expect(row).toHaveTextContent("Far East");
  });

  it("looks a lane up only for a side that stores none, and each port only once", async () => {
    renderPage();
    await ready();
    // The four unstored rows need CNSHA×2, USLAX, AEJEA, CNNGB, NLRTM (as ALC-FUT's destination), GBFXT and USNYC;
    // CNSHA and USLAX are shared between rows and asked once each. ALC-OK stores both its lanes and adds nothing.
    const asked = api.portLanes.mock.calls.map(c => c[0]).sort();
    expect(asked).toEqual(["AEJEA", "CNNGB", "CNSHA", "GBFXT", "NLRTM", "USLAX", "USNYC"]);
  });

  it("asks for nothing when every row already stores both lanes", async () => {
    renderPage({ allocations: [ALLOCATIONS[0]] });
    await ready();
    expect(api.portLanes).not.toHaveBeenCalled();
  });

  it("still shows every row, without names or derived lanes, when the port lookups fail", async () => {
    const realGet = api.ports.get.getMockImplementation();
    const realLanes = api.portLanes.getMockImplementation();
    api.ports.get.mockImplementation(() => { throw new Error("service down"); });          // throws before returning a promise
    api.portLanes.mockImplementation(() => Promise.reject(new Error("service down")));
    try {
      renderPage();
      const row = await ready();
      expect(rowIds()).toHaveLength(5);
      expect(within(row).getAllByTestId("lane-pill")).toHaveLength(2);           // ALC-OK's stored lanes need no lookup
      const derived = await screen.findByTestId("space-configs-row-ALC-AT");
      expect(within(derived).queryAllByTestId("lane-pill")).toHaveLength(0);     // nothing to derive from
      expect(derived).toHaveTextContent("CNSHA");
    } finally {
      api.ports.get.mockImplementation(realGet);
      api.portLanes.mockImplementation(realLanes);
    }
  });

  it("leaves a side empty when its port has no lane", async () => {
    renderPage({ allocations: [{ ...ALLOCATIONS[4], id: "ALC-ZZ", pol: "ZZAUD1", pod: "ZZAUD2" }] });
    const row = await screen.findByTestId("space-configs-row-ALC-ZZ");
    await waitFor(() => expect(row).toHaveTextContent("ZZAUD1"));
    expect(within(row).queryAllByTestId("lane-pill")).toHaveLength(0);
  });
});

describe("Space Configurations — header filters and search", () => {
  it("filters by carrier from the header checklist, with the carrier's name beside each code", async () => {
    renderPage();
    await ready();
    fireEvent.click(colBtn("carrier"));
    // the checklist row for a value reads "<code><name>" — the name sits beside the code
    expect(await screen.findByRole("checkbox", { name: "EGLVEvergreen Line" })).toBeInTheDocument();
    tick("HLCU");                                          // untick HLCU → the other carriers remain
    await waitFor(() => expect(rowIds()).toEqual(["ALC-AT", "ALC-OVER", "ALC-FUT"]));
  });

  it("lists the routes with their port names, and filters by route", async () => {
    renderPage();
    await ready();
    fireEvent.click(colBtn("route"));
    expect(await screen.findByText("Rotterdam › Los Angeles")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));               // popover: show nothing
    tick("NLRTM › USLAX");
    await waitFor(() => expect(rowIds()).toEqual(["ALC-OK"]));
  });

  it("filters on the derived lane too: a row shows up under FE whether the lane is stored or looked up", async () => {
    renderPage();
    await ready();
    fireEvent.click(colBtn("origin"));
    await screen.findByRole("checkbox", { name: /^FE/ });
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    tick("FE");
    await waitFor(() => expect(rowIds()).toEqual(["ALC-AT", "ALC-OVER", "ALC-FUT"]));   // CNSHA ×2 and CNNGB
  });

  it("searches by carrier, port name or contract", async () => {
    renderPage();
    await ready();
    const box = screen.getByPlaceholderText(/Search carrier/);
    fireEvent.change(box, { target: { value: "shanghai" } });
    await waitFor(() => expect(rowIds()).toEqual(["ALC-AT", "ALC-OVER"]));            // port NAME, not just the code
    fireEvent.change(box, { target: { value: "ONEY-FUT" } });
    await waitFor(() => expect(rowIds()).toEqual(["ALC-FUT"]));
  });

  it("says when nothing matches, and Clear brings everything back", async () => {
    renderPage();
    await ready();
    fireEvent.change(screen.getByPlaceholderText(/Search carrier/), { target: { value: "zzzz nothing" } });
    expect(await screen.findByText("No configurations match your filters.")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("space-configs-clear"));
    await waitFor(() => expect(rowIds()).toHaveLength(5));
  });

  it("keeps the subtitle's count of ALL active configurations while filtered", async () => {
    renderPage();
    await ready();
    fireEvent.change(screen.getByPlaceholderText(/Search carrier/), { target: { value: "ONEY" } });
    await waitFor(() => expect(rowIds()).toEqual(["ALC-FUT"]));
    expect(screen.getByText(/5 active configurations/)).toBeInTheDocument();
  });
});

describe("Space Configurations — sorting from the Confirmed header", () => {
  it("has a sort control on Confirmed, none on TEU or Effective Period", async () => {
    renderPage();
    await ready();
    expect(within(screen.getByTestId("space-configs-col-teu")).queryByRole("button")).toBeNull();
    expect(within(screen.getByTestId("space-configs-col-period")).queryByRole("button")).toBeNull();
    expect(colBtn("confirmed")).toHaveTextContent("Confirmed");
  });

  it("sorts by awarded TEU, high to low and low to high", async () => {
    renderPage();
    await ready();
    sortBy("Awarded TEU: High to low");                    // 180, 160, 100, 100, 50
    await waitFor(() => expect(rowIds()).toEqual(["ALC-NOC", "ALC-FUT", "ALC-AT", "ALC-OVER", "ALC-OK"]));
    sortBy("Awarded TEU: Low to high");
    await waitFor(() => expect(rowIds()).toEqual(["ALC-OK", "ALC-AT", "ALC-OVER", "ALC-FUT", "ALC-NOC"]));
  });

  it("sorts by consumption (confirmed ÷ awarded), high to low and low to high", async () => {
    renderPage();
    await ready();
    sortBy("Consumption (confirmed ÷ awarded): High to low");       // OVER 100%, AT 85%, OK 26%, then the two at 0%
    await waitFor(() => expect(rowIds()).toEqual(["ALC-OVER", "ALC-AT", "ALC-OK", "ALC-FUT", "ALC-NOC"]));
    expect(screen.getByTestId("column-sort-marker")).toHaveTextContent("%");
    sortBy("Consumption (confirmed ÷ awarded): Low to high");
    await waitFor(() => expect(rowIds()).toEqual(["ALC-FUT", "ALC-NOC", "ALC-OK", "ALC-AT", "ALC-OVER"]));
  });

  it("Clear returns to the delivered order and unlights the sort", async () => {
    renderPage();
    await ready();
    sortBy("Awarded TEU: High to low");
    await waitFor(() => expect(rowIds()[0]).toBe("ALC-NOC"));
    fireEvent.click(screen.getByTestId("space-configs-clear"));
    await waitFor(() => expect(rowIds()).toEqual(["ALC-OK", "ALC-AT", "ALC-OVER", "ALC-FUT", "ALC-NOC"]));
    expect(screen.queryByTestId("column-sort-marker")).toBeNull();
  });
});

describe("Space Configurations — follows the App's allocations", () => {
  it("picks up a configuration added, and one removed, without reloading", async () => {
    const { rerender } = renderPage();
    await ready();
    const added = { ...ALLOCATIONS[4], id: "ALC-NEW", contractNumber: "NEW-001", carrierCode: "EGLV" };
    rerender(<SpaceConfigurationsPage allocations={[...ALLOCATIONS, added]} {...PAGE_PROPS} />);
    expect(await screen.findByText("NEW-001")).toBeInTheDocument();
    expect(screen.getByText(/6 active configurations/)).toBeInTheDocument();
    rerender(<SpaceConfigurationsPage allocations={ALLOCATIONS.filter(a => a.id !== "ALC-OK")} {...PAGE_PROPS} />);
    await waitFor(() => expect(screen.queryByText("HLCU-EUN_USWC_0001")).toBeNull());
  });
});

// The contract-first form (TKT-PH7H6Y, mockup 5HKaMydV): a page in place of the list. Its rules have their own unit tests
// (spaceConfigRules.test.js, spacePlan.parity.test.js); these check the page puts them together.
describe("Space Configurations — the form", () => {
  const openEdit = async id => {
    const row = await screen.findByTestId(`space-configs-row-${id}`);
    fireEvent.click(within(row).getByRole("button"));
    fireEvent.click(await screen.findByText("Edit"));
    await screen.findByTestId("space-config-form");
  };

  it("opens on the configuration's own contract, its reference, its ticked line and the ports it fixes", async () => {
    renderPage();
    await openEdit("ALC-OK");
    const line = await screen.findByTestId("scf-line-R-OK");
    expect(within(line).getByRole("checkbox")).toBeChecked();
    expect(screen.getByTestId("scf-contract")).toHaveValue("HLCU-EUN_USWC_0001");
    expect(screen.getByTestId("scf-reference")).toHaveValue("TEST1");
    expect(screen.getByTestId("scf-pol")).toHaveValue("NLRTM");
    expect(screen.getByTestId("scf-pod")).toHaveValue("USLAX");
    expect(screen.getByText(/The only line, ticked for you/)).toBeInTheDocument();
    expect(api.allocations.contracts).toHaveBeenCalledWith(expect.objectContaining({ include: "CNTR-OK" }));
  });

  it("keeps a lane that was deliberately set while the ports stay the same", async () => {
    // NLRTM's primary lane is EU-N, but this configuration was saved with FE. Saving it again must not swap that back.
    const onEditAlloc = vi.fn(() => Promise.resolve());
    renderPage({ allocations: [{ ...ALLOCATIONS[0], id: "ALC-FE", originLane: "FE" }], onEditAlloc });
    await openEdit("ALC-FE");
    await screen.findByTestId("scf-line-R-OK");
    fireEvent.click(screen.getByTestId("scf-save"));
    await waitFor(() => expect(onEditAlloc).toHaveBeenCalledWith("ALC-FE", expect.objectContaining({ originLane: "FE", destLane: "NAM" })));
  });

  it("allocated by ISO week, spreads the Confirmed TEU over the weeks and saves the planned weeks", async () => {
    const onEditAlloc = vi.fn(() => Promise.resolve());
    renderPage({ onEditAlloc });
    await openEdit("ALC-OK");
    await screen.findByTestId("scf-line-R-OK");
    fireEvent.click(screen.getByTestId("scf-basis-week"));
    expect(await screen.findByTestId("scf-weeks")).toBeInTheDocument();
    expect(screen.getByTestId("scf-reading-period")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("scf-weeks-total")).toHaveTextContent(/Planned 50 of 50 TEU/);
    fireEvent.click(screen.getByTestId("scf-save"));
    await waitFor(() => expect(onEditAlloc).toHaveBeenCalled());
    const sent = onEditAlloc.mock.calls[0][1];
    expect(sent).toMatchObject({ spaceBasis: "week", weekReading: "period", allocatedTEU: 50 });
    expect(Object.values(sent.plannedWeeks).reduce((n, v) => n + v, 0)).toBe(50);
  });

  it("refuses to save weeks planned past the confirmed TEU plus the overbooking", async () => {
    renderPage();
    await openEdit("ALC-OK");
    await screen.findByTestId("scf-line-R-OK");
    fireEvent.click(screen.getByTestId("scf-basis-week"));
    const first = (await screen.findAllByLabelText(/^TEU in week/))[0];
    fireEvent.change(first, { target: { value: "500" } });
    expect(screen.getByTestId("scf-why")).toHaveTextContent(/TEU too many/);
    expect(screen.getByTestId("scf-save")).toBeDisabled();
    fireEvent.click(screen.getByTestId("scf-respread"));
    expect(screen.queryByTestId("scf-why")).toBeNull();
  });

  it("overbooking on: a percentage of the Confirmed TEU, the note says how many TEU, and it is saved", async () => {
    const onEditAlloc = vi.fn(() => Promise.resolve());
    renderPage({ onEditAlloc });
    await openEdit("ALC-OK");
    await screen.findByTestId("scf-line-R-OK");
    fireEvent.click(screen.getByTestId("scf-ob-on"));
    expect(screen.getByTestId("scf-ob-note")).toHaveTextContent("Up to 5 TEU more: 50 + 5 = 55 TEU may be booked");
    fireEvent.click(screen.getByTestId("scf-ob-teu"));
    expect(screen.getByTestId("scf-ob-note")).toHaveTextContent("Up to 6 TEU more");
    fireEvent.click(screen.getByTestId("scf-save"));
    await waitFor(() => expect(onEditAlloc).toHaveBeenCalledWith("ALC-OK", expect.objectContaining({ overbookMode: "teu", overbookValue: 6 })));
  });

  it("adds a routing for this configuration only, checked against the reference's own line", async () => {
    const onEditAlloc = vi.fn(() => Promise.resolve());
    renderPage({ onEditAlloc });
    await openEdit("ALC-OK");
    await screen.findByTestId("scf-line-R-OK");
    fireEvent.click(screen.getByTestId("scf-add-routing-open"));
    fireEvent.change(await screen.findByTestId("scf-routing-pol"), { target: { value: "nlrtm" } });
    fireEvent.change(screen.getByTestId("scf-routing-pod"), { target: { value: "uslax" } });
    expect(await screen.findByTestId("scf-routing-problem")).toHaveTextContent(/already a routing line/);
    fireEvent.change(screen.getByTestId("scf-routing-pod"), { target: { value: "usnyc" } });
    await waitFor(() => expect(screen.getByTestId("scf-routing-save")).not.toBeDisabled());
    fireEvent.click(screen.getByTestId("scf-routing-save"));
    expect(await screen.findByTestId("scf-own-0")).toHaveTextContent("NLRTM → USNYC");
    expect(screen.getByTestId("scf-own-0")).toHaveTextContent(/this configuration only/i);
    fireEvent.click(screen.getByTestId("scf-save"));
    await waitFor(() => expect(onEditAlloc).toHaveBeenCalledWith("ALC-OK", expect.objectContaining({ routingIds: ["R-OK"], ownRoutings: [{ pol: "NLRTM", pod: "USNYC" }] })));
  });
  it("folds the alert, minimum, holds and notes, says them while folded, and saves them (the user's \"fold the holds\")", async () => {
    const onEditAlloc = vi.fn(() => Promise.resolve());
    renderPage({ onEditAlloc });
    await openEdit("ALC-OK");
    await screen.findByTestId("scf-line-R-OK");
    expect(screen.getByTestId("scf-holds")).toHaveAttribute("data-open", "false");
    expect(screen.getByTestId("scf-holds-facts")).toHaveTextContent(/Alert at 80 %.*Minimum 40 TEU.*Holds CargoDesk's: 5 days, 7 before ETD.*Notes none/);
    fireEvent.click(screen.getByTestId("scf-holds-fold"));
    fireEvent.click(screen.getByTestId("scf-hold-own"));
    fireEvent.change(screen.getByTestId("scf-hold-days"), { target: { value: "2" } });
    fireEvent.click(screen.getByTestId("scf-hold-action-flag"));
    fireEvent.change(screen.getByTestId("scf-minimum"), { target: { value: "60" } });
    expect(screen.getByTestId("scf-why")).toHaveTextContent(/minimum commitment \(60 TEU\) is above the 50 confirmed TEU/);
    fireEvent.change(screen.getByTestId("scf-minimum"), { target: { value: "45" } });
    fireEvent.change(screen.getByTestId("scf-notes"), { target: { value: "Rollover to Q1 at the same TEU" } });
    fireEvent.click(screen.getByTestId("scf-save"));
    await waitFor(() => expect(onEditAlloc).toHaveBeenCalledWith("ALC-OK", expect.objectContaining({ minimumTEU: 45, alertThreshold: 80,
      notes: "Rollover to Q1 at the same TEU", holdOwnRule: true, holdDays: 2, holdCutoffDays: 7, holdAction: "flag" })));
  });

});
