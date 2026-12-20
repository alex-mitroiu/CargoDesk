import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

// Dashboard → Steering's four views (phase 3 of TKT-DSWSBQ, §8.73). The figures are the server's (lib/steering-dashboard.js);
// these tests pin what the reader sees and what each view asks for. The api names are the real ones in src/api.js.
const F = vi.hoisted(() => ({
  report: { from: "2026-11-01", to: "2026-11-30", total: 4, followed: 2, notFollowed: 2, inRate: 4, rate: 50,
    counts: { steered: 2, rebooked: 0, out_of_order: 0, other_contract: 0, other_carrier: 0, spot: 0, other_loop: 0, unsteered: 2, not_covered: 0, not_recorded: 0 },
    byLane: [{ lane: "EU-N → NAM", inRate: 4, followed: 2, notFollowed: 2, notCovered: 0, notRecorded: 0, rate: 50 }],
    byCarrier: [], notFollowedShipments: [{ id: "SHP-UNST01", etd: "2026-11-20", lane: "EU-N → NAM", carrierCode: "MAEU", contractType: "Central", contractRef: "MAEU-2026-GULF-001",
      verdict: "unsteered", rank: 1, pick: { rank: 1, carrierCode: "MAEU", freeTeu: 6 }, reason: "Price" }] },
  unsteered: { lanes: ["EU-N → NAM", "FE → EU-N"], shipments: 3, teu: 6, allTeu: 15, teuPct: 40, vsUsd: -280, priced: 2, unpriced: 1, rows: [
    { key: "MAEU|C1", carrierCode: "MAEU", contractId: "C1", contractNumber: "MAEU-2026-GULF-001", rank: 1, shipments: 1, teu: 4, reasons: ["Price"], vsUsd: 0, priced: 1, unpriced: 0,
      configs: [{ id: "ALC-FQ2PT9", space: 140, confirmedTEU: 10, pendingTEU: 2, overbookTEU: 0 }] },
    { key: "CMDU|C2", carrierCode: "CMDU", contractId: "C2", contractNumber: "CMDU-2026-MEG-007", rank: null, shipments: 2, teu: 2, reasons: ["Transit time", "Other: the shipper's call"], vsUsd: -280, priced: 1, unpriced: 1, configs: [] },
  ] },
  customers: { lanes: ["EU-N → NAM"], thresholds: { lowUsePct: 70, cancelPct: 10 },
    weeks: [["2026-09-21", "W39"], ["2026-09-28", "W40"], ["2026-10-05", "W41"], ["2026-10-12", "W42"], ["2026-10-19", "W43"], ["2026-10-26", "W44"]].map(([monday, week]) => ({ monday, week, label: monday.slice(5) })),
    rows: [
      { key: "id:CUST-1", customerId: "CUST-1", name: "Orient Commodities Pte Ltd", held: 140, used: 10, pending: 4, usePct: 7, configs: [{ id: "ALC-FQ2PT9", spaceBasis: "period", space: 140 }],
        weeklyPlan: null, shipments: 9, teu: 22, inRate: 8, followed: 7, unsteered: 1, unsteeredTeu: 4, reasons: ["Transit time"], cancelled: 2, cancelledPct: 22, rejected: 0, lowUse: true, manyCancelled: true,
        split: [{ carrierCode: "MAEU", contractNumber: "MAEU-2026-GULF-001", kind: "steered", teu: 14, pct: 78, inTheirSpace: "ALC-FQ2PT9" }, { carrierCode: "CMDU", contractNumber: "CMDU-2026-MEG-007", kind: "unsteered", teu: 4, pct: 22, inTheirSpace: "" }],
        trend: [0, 2, 0, 4, 2, 2].map((used, i) => ({ monday: `w${i}`, held: 11, used })) },
      { key: "id:CUST-2", customerId: "CUST-2", name: "Arabian Gulf Trading", held: 60, used: 48, pending: 6, usePct: 80, configs: [{ id: "ALC-W1", spaceBasis: "week", space: 60 }],
        weeklyPlan: { planned: 60, booked: 54 }, shipments: 18, teu: 54, inRate: 18, followed: 15, unsteered: 0, unsteeredTeu: 0, reasons: [], cancelled: 0, cancelledPct: 0, rejected: 1, lowUse: false, manyCancelled: false,
        split: [], trend: [12, 14, 15, 13, 16, 12].map((used, i) => ({ monday: `w${i}`, held: 15, used })) },
      { key: "id:CUST-3", customerId: "CUST-3", name: "Acme Freight B.V.", held: 0, used: 0, pending: 0, usePct: null, configs: [], weeklyPlan: null, shipments: 11, teu: 28, inRate: 0, followed: 0,
        unsteered: 0, unsteeredTeu: 0, reasons: [], cancelled: 0, cancelledPct: 0, rejected: 0, lowUse: false, manyCancelled: false, split: [], trend: [] },
    ] },
  carriers: { lanes: [], kinds: [{ key: "steered", label: "Steered" }, { key: "unsteered", label: "Unsteered" }, { key: "spot", label: "Spot" }, { key: "own", label: "Customer own" }],
    byCarrier: [{ carrierCode: "MAEU", steered: 8, unsteered: 4, spot: 0, own: 1, total: 13, pct: { steered: 62, unsteered: 31, spot: 0, own: 8 } }],
    byContract: [
      { contractId: "C1", contractNumber: "MAEU-2026-GULF-001", carrierCode: "MAEU", configId: "ALC-1", configIds: ["ALC-1", "ALC-9"], spaceBasis: "period", space: 10, overbookTEU: 2, steered: 8, outside: 0, unsteered: 4, counts: 12, usedPct: 120, state: "overbooking", left: 0, intoOverbooking: 2, pastBy: 0 },
      { contractId: "C3", contractNumber: "MSCU-2026-MEA-002", carrierCode: "MSCU", configId: "ALC-2", configIds: ["ALC-2"], spaceBasis: "period", space: 20, overbookTEU: 0, steered: 15, outside: 3, unsteered: 6, counts: 24, usedPct: 120, state: "past", left: 0, intoOverbooking: 0, pastBy: 4 },
      { contractId: "C4", contractNumber: "HLCU-2026-GULF-003", carrierCode: "HLCU", configId: "ALC-3", configIds: ["ALC-3"], spaceBasis: "period", space: 40, overbookTEU: 0, steered: 10, outside: 0, unsteered: 0, counts: 10, usedPct: 25, state: "room", left: 30, intoOverbooking: 0, pastBy: 0 },
      { contractId: "C2", contractNumber: "CMDU-2026-MEG-007", carrierCode: "CMDU", configId: "", configIds: [], space: null, overbookTEU: 0, steered: 0, outside: 0, unsteered: 2, counts: 2, usedPct: null, state: "none" },
    ] },
}));
vi.mock("../../api", () => ({ api: { reports: {
  steering: vi.fn(() => Promise.resolve(F.report)),
  steeringUnsteered: vi.fn(() => Promise.resolve(F.unsteered)),
  steeringCustomers: vi.fn(() => Promise.resolve(F.customers)),
  steeringCarriers: vi.fn(() => Promise.resolve(F.carriers)),
  saveSteeringThresholds: vi.fn(() => Promise.resolve({ thresholds: { lowUsePct: 50, cancelPct: 20 } })),
} } }));

import SteeringViews from "./SteeringViews";
import { api } from "../../api";

const hz = { surface: "#111", surfaceStrong: "#222", surfaceSolid: "#0d1220", border: "#333", borderSoft: "#2a2a2a", cardShadow: "none", ink: "#fff", inkMuted: "#aaa",
  good: "#22c55e", warning: "#fab219", critical: "#f0526b", available: "#a78bfa", gradCyan: ["#38d4e8", "#3987e5"], chartCategorical: ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181"],
  tint: "rgba(255,255,255,.03)", restFill: "rgba(255,255,255,.1)", chipText: "#06111f", fontDisplay: "Sora", fontBody: "Jakarta", fontMono: "Plex" };
const open = (view, props = {}) => {
  sessionStorage.setItem("cd_dashboard_steering_view", view);
  return render(<SteeringViews hz={hz} rangeStart="2026-11-01" rangeEnd="2026-11-30" {...props} />);
};

describe("Dashboard → Steering's views", () => {
  beforeEach(() => { Object.values(api.reports).forEach(f => f.mockClear()); sessionStorage.clear(); });

  it("opens on the steering report, which now counts the shipments booked without steering", async () => {
    render(<SteeringViews hz={hz} rangeStart="2026-11-01" rangeEnd="2026-11-30" />);
    await screen.findByTestId("steering-report");
    expect(screen.getByTestId("steering-report-count-unsteered")).toHaveTextContent("Without steering 2");
    expect(screen.getByTestId("steering-report-not-followed")).toHaveTextContent("WITHOUT STEERING");
    expect(screen.getByTestId("steering-report-not-followed")).toHaveTextContent("Price");
    expect(screen.queryByTestId("steering-report-lane")).toBeNull(); // the tab's one picker instead
  });

  it("switches views with the pills, remembers the choice and sends the tab's lane", async () => {
    render(<SteeringViews hz={hz} rangeStart="2026-11-01" rangeEnd="2026-11-30" carriers={["MAEU"]} />);
    await screen.findByTestId("steering-report");
    fireEvent.click(screen.getByTestId("steering-view-unsteered"));
    await screen.findByTestId("unsteered-bookings");
    expect(screen.getByTestId("steering-view-unsteered")).toHaveAttribute("aria-current", "page");
    expect(sessionStorage.getItem("cd_dashboard_steering_view")).toBe("unsteered");
    expect(api.reports.steeringUnsteered).toHaveBeenLastCalledWith({ from: "2026-11-01", to: "2026-11-30", carrier: "MAEU" });
    await waitFor(() => expect(within(screen.getByTestId("steering-lane")).getByRole("option", { name: "FE → EU-N" })).toBeInTheDocument());
    fireEvent.change(screen.getByTestId("steering-lane"), { target: { value: "EU-N → NAM" } });
    await waitFor(() => expect(api.reports.steeringUnsteered).toHaveBeenLastCalledWith({ from: "2026-11-01", to: "2026-11-30", carrier: "MAEU", lane: "EU-N → NAM" }));
  });

  it("Unsteered bookings: the figures, each contract beside its configuration, the reasons listed and the buy against the pick", async () => {
    open("unsteered");
    await screen.findByTestId("unsteered-bookings");
    expect(screen.getByTestId("unsteered-kpi-teu")).toHaveTextContent("6");
    expect(screen.getByTestId("unsteered-kpi-teu")).toHaveTextContent("40 % of the 15 TEU sailing");
    expect(screen.getByTestId("unsteered-kpi-vs")).toHaveTextContent("−$280");
    expect(screen.getByTestId("unsteered-kpi-vs")).toHaveTextContent("1 shipment not priced");
    const maeu = screen.getByTestId("unsteered-row-MAEU-2026-GULF-001");
    expect(maeu).toHaveTextContent("#1");
    expect(maeu).toHaveTextContent("ALC-FQ2PT9: 12 of 140 TEU used · +4 unsteered beside it");
    expect(maeu).toHaveTextContent("$0");
    const cmdu = screen.getByTestId("unsteered-row-CMDU-2026-MEG-007");
    expect(cmdu).toHaveTextContent("not on it");
    expect(cmdu).toHaveTextContent("Transit time");
    expect(cmdu).toHaveTextContent("Other: the shipper's call");
    expect(cmdu).toHaveTextContent("−$280");
  });

  it("Unsteered bookings: says so when there are none", async () => {
    api.reports.steeringUnsteered.mockResolvedValueOnce({ ...F.unsteered, shipments: 0, teu: 0, rows: [] });
    open("unsteered");
    expect(await screen.findByTestId("unsteered-empty")).toHaveTextContent("was booked without the steering");
  });

  it("Customer performance: amber under 70 % used or over 10 % cancelled, the weekly plan, and no space of their own", async () => {
    open("customers");
    await screen.findByTestId("customer-table");
    expect(screen.getByTestId("customer-use-id:CUST-1")).toHaveTextContent("7 %");
    expect(screen.getByTestId("customer-use-id:CUST-1").style.color).not.toBe(screen.getByTestId("customer-use-id:CUST-2").style.color);
    expect(screen.getByTestId("customer-cancelled-id:CUST-1")).toHaveTextContent("2 (22 %)");
    expect(screen.getByTestId("customer-row-id:CUST-1")).toHaveTextContent("7 of 8");
    expect(screen.getByTestId("customer-row-id:CUST-1")).toHaveTextContent("+4 pending");
    expect(screen.getByTestId("customer-row-id:CUST-2")).toHaveTextContent("60 planned · 54 booked");
    expect(screen.getByTestId("customer-row-id:CUST-3")).toHaveTextContent("none of their own");
    // the charts draw the customers with space of their own only
    expect(screen.getByTestId("customer-bar-id:CUST-1")).toBeInTheDocument();
    expect(screen.queryByTestId("customer-bar-id:CUST-3")).toBeNull();
    expect(screen.getByTestId("customer-trend-id:CUST-2")).toBeInTheDocument();
  });

  it("Customer performance: focusing a customer's column shows the contracts their TEU went on", async () => {
    open("customers");
    const bar = await screen.findByTestId("customer-bar-id:CUST-1");
    fireEvent.focus(bar);
    const card = await screen.findByTestId("customer-hover");
    expect(card).toHaveTextContent("Orient Commodities Pte Ltd");
    expect(card).toHaveTextContent("MAEU-2026-GULF-001");
    expect(card).toHaveTextContent("78 %");
    expect(card).toHaveTextContent("in their space ALC-FQ2PT9");
    expect(card).toHaveTextContent("Unsteered");
    fireEvent.blur(bar);
    await waitFor(() => expect(screen.queryByTestId("customer-hover")).toBeNull());
  });

  it("Customer performance: only admins and trade managers change the thresholds", async () => {
    const { unmount } = open("customers");
    await screen.findByTestId("customer-thresholds");
    expect(screen.queryByTestId("customer-thresholds-change")).toBeNull();
    unmount();
    open("customers", { canEditThresholds: true });
    fireEvent.click(await screen.findByTestId("customer-thresholds-change"));
    fireEvent.change(screen.getByTestId("customer-threshold-low"), { target: { value: "50" } });
    fireEvent.change(screen.getByTestId("customer-threshold-cancel"), { target: { value: "20" } });
    const readsBefore = api.reports.steeringCustomers.mock.calls.length;
    fireEvent.click(screen.getByTestId("customer-thresholds-save"));
    await waitFor(() => expect(api.reports.saveSteeringThresholds).toHaveBeenCalledWith({ lowUsePct: "50", cancelPct: "20" }));
    await waitFor(() => expect(api.reports.steeringCustomers).toHaveBeenCalledTimes(readsBefore + 1)); // read again after the save
  });

  it("Carrier count: the split per carrier and what the carrier counts against each allocation", async () => {
    open("carriers");
    await screen.findByTestId("carrier-count");
    const maeu = screen.getByTestId("carrier-row-MAEU");
    expect(maeu).toHaveTextContent("13");
    expect(maeu).toHaveTextContent("62 %");
    expect(maeu).toHaveTextContent("31 %");
    expect(screen.getByTestId("carrier-state-ALC-1")).toHaveTextContent("2 TEU into the overbooking");
    expect(screen.getByTestId("carrier-state-ALC-2")).toHaveTextContent("4 TEU past the space: the carrier may reject");
    expect(screen.getByTestId("carrier-contract-row-ALC-3")).toHaveTextContent("25 % used, 30 TEU left");
    expect(screen.getByTestId("carrier-contract-row-CMDU-2026-MEG-007")).toHaveTextContent("no space configuration to compare");
    expect(screen.getByTestId("carrier-contract-row-ALC-1")).toHaveTextContent("+2 overbooking");
    // One row per contract (the audit of 0.91.24, A1): its configurations listed, the bookings on none of them shown under steered.
    expect(screen.getByTestId("carrier-contract-row-ALC-1")).toHaveTextContent("ALC-1, ALC-9");
    expect(screen.getByTestId("carrier-outside-ALC-2")).toHaveTextContent("+3 outside your space");
    expect(screen.queryByTestId("carrier-outside-ALC-1")).toBeNull();
  });

  it("shows the server's error", async () => {
    api.reports.steeringCarriers.mockRejectedValueOnce(new Error("to must be on or after from"));
    open("carriers");
    expect(await screen.findByTestId("steering-view-error")).toHaveTextContent("to must be on or after from");
  });
});
