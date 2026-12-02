import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

// Carrier connection errors' screens (story TKT-CDKTEN, 2026-12-01, mockup da469eb5): the connection line, Booking & Review's
// actions (Send update only when something changed, a completed booking, a known outage), System Health's Carriers group and
// the admin's reference lookup. Real rows from the user's database: SHP-7NJ6RI (MAEU970311E0V), SHP-F8XP0N.
// Mirror the REAL api.js's shape (every leaf resolves []), so a wrong method name fails here as it would in the app.
vi.mock("../api", async () => {
  const actual = await vi.importActual("../api");
  const mockDeep = obj => Object.fromEntries(Object.entries(obj).map(([k, v]) => [
    k, typeof v === "function" ? vi.fn().mockResolvedValue([]) : (v && typeof v === "object") ? mockDeep(v) : v,
  ]));
  return { ...actual, api: mockDeep(actual.api) };
});
vi.mock("../AuthContext", () => ({ useAuth: () => ({ user: { id: "USR-TEST", role: "admin" }, isAdmin: true, canManageMdm: true }) }));
vi.mock("../utils/officeSide", () => ({ canEditShipmentSide: () => true }));
vi.mock("../toast", () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("../components/shared/CarrierBookingsTable", () => ({ default: () => <div data-testid="bookings-table-stub" /> }));
vi.mock("../components/shared/EdiMessageList", () => ({ default: () => <div />, EDI_STATUS_COLOR: {} }));
vi.mock("../components/shared/BookingEscalation", () => ({ default: () => null, EscalateModal: () => null, BookAsInstructedModal: () => null }));
vi.mock("../components/shared/CarrierComparison", () => ({ default: () => null }));

import ConnectionLine from "../components/shared/ConnectionLine";
import ShipmentCarrierBookingReviewPage from "./shipments/ShipmentCarrierBookingReviewPage";
import HealthModal from "../components/shared/HealthModal";
import ConnectionErrorsPanel from "../components/shared/ConnectionErrorsPanel";
import { api } from "../api";

class FakeWs { constructor() { setTimeout(() => this.onopen?.(), 0); } send() {} close() {} }
beforeEach(() => {
  vi.clearAllMocks();
  globalThis.WebSocket = FakeWs;
  globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}), clone() { return this; } });
});

const shipment = { id: "SHP-7NJ6RI", carrierCode: "MAEU", pol: "NLRTM", pod: "USNYC", status: "Active", emoOfficeId: "OFF-RTM" };
const confirmed = { id: "BKG-7NJ6RI", shipmentId: shipment.id, carrierCode: "MAEU", status: "Confirmed", lastResponseStatus: "confirmed", bookingRef: "MAEU970311E0V",
  carrierBookingRequestReference: "SIM-AP8NPKHV598X", isMock: true, carrierState: { bookingStatus: "CONFIRMED" } };
const auth = { ref: "CE-7K3QXM", code: "CARRIER-AUTH", at: "2026-12-01T10:42:07.311Z", lastTryAt: "2026-12-01T11:12:00.000Z", tries: 3, operation: "status-check", area: "booking",
  title: "CargoDesk can't sign in to MAEU", brief: "MAEU refused CargoDesk's credentials, so the status check didn't run. The booking itself is unchanged.",
  fix: "Your admin updates the credentials in Carrier Integrations. Nothing to do here.", received: "no", httpStatus: 401, words: "invalid_client",
  waitUntil: null, resolvedAt: null, known: { since: "2026-12-01T10:42:07.311Z", code: "CARRIER-AUTH", bookingsAffected: 4, outage: true } };

const mountReview = ({ booking = confirmed, error = null, drift = { checked: true, areas: [], sentAt: "2026-11-13T16:39:00.000Z" } } = {}) => {
  api.carrierBooking.get.mockResolvedValue(booking);
  api.carrierConnection.get.mockResolvedValue({ area: "booking", error });
  api.carrierBooking.drift.mockResolvedValue(drift);
  api.escalations.get.mockResolvedValue(null);
  return render(<ShipmentCarrierBookingReviewPage shipment={shipment} />);
};

describe("The connection line (screen 1)", () => {
  it("says what didn't work, who fixes it, the code and the reference; the admin's details folded; a known problem said once", () => {
    render(<ConnectionLine error={auth} carrier="MAEU" />);
    expect(screen.getByTestId("connection-line-title")).toHaveTextContent("CargoDesk can't sign in to MAEU");
    expect(screen.getByTestId("connection-line-ref")).toHaveTextContent("CE-7K3QXM");
    expect(screen.getByTestId("connection-line")).toHaveAttribute("data-code", "CARRIER-AUTH");
    expect(screen.getByTestId("connection-line-words")).toHaveTextContent("invalid_client");
    expect(screen.getByTestId("connection-line-known")).toHaveTextContent("it affects 4 bookings, and your admin was told");
    expect(screen.getByText("Details for your admin")).toBeInTheDocument();
    expect(screen.getByTestId("connection-line")).toHaveTextContent("HTTP 401");
  });
  it("shows nothing when nothing failed", () => {
    const { container } = render(<ConnectionLine error={null} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("Booking & Review's actions (screens 1–3)", () => {
  it("nothing changed: Send update is off, saying why; Cancel stays", async () => {
    mountReview();
    const send = await screen.findByTestId("carrier-booking-send-update-btn");
    await waitFor(() => expect(send).toBeDisabled());
    expect(screen.getByTestId("carrier-booking-actions-why")).toHaveTextContent("Send update to carrier is off: Nothing MAEU receives has changed since 13 Nov");
    expect(screen.getByTestId("carrier-booking-cancel-btn")).not.toBeDisabled();
  });
  it("a container weighed again: Send update goes", async () => {
    mountReview({ drift: { checked: true, areas: [{ area: "Equipment and cargo" }], sentAt: "2026-11-13T16:39:00.000Z" } });
    await waitFor(() => expect(screen.getByTestId("carrier-booking-send-update-btn")).not.toBeDisabled());
    expect(screen.queryByTestId("carrier-booking-actions-why")).toBeNull();
  });
  it("a known outage: the line, Check again, Send update and Cancel off (decision 5)", async () => {
    mountReview({ error: auth, drift: { checked: true, areas: [{ area: "Equipment and cargo" }] } });
    expect(await screen.findByTestId("carrier-booking-connection")).toHaveTextContent("CE-7K3QXM");
    expect(screen.getByTestId("carrier-booking-check-status-btn")).toHaveTextContent("Check again");
    expect(screen.getByTestId("carrier-booking-send-update-btn")).toBeDisabled();
    expect(screen.getByTestId("carrier-booking-cancel-btn")).toBeDisabled();
    expect(screen.getByTestId("carrier-booking-actions-why")).toHaveTextContent("Off while CargoDesk can't reach MAEU");
  });
  it("a completed booking: the banner, and no booking actions", async () => {
    mountReview({ booking: { ...confirmed, carrierStateAt: "2026-11-28T10:00:00.000Z", carrierState: { bookingStatus: "COMPLETED" } } });
    expect(await screen.findByTestId("carrier-booking-banner")).toHaveTextContent("Completed by MAEU, booking MAEU970311E0V.");
    expect(screen.queryByTestId("carrier-booking-send-update-btn")).toBeNull();
    expect(screen.queryByTestId("carrier-booking-cancel-btn")).toBeNull();
    expect(screen.queryByTestId("carrier-booking-check-status-btn")).toBeNull();
    expect(screen.getByTestId("carrier-booking-actions-why")).toHaveTextContent("No booking actions: nothing can change a completed booking.");
  });
  it("a request that timed out: waiting to hear from the carrier (B5)", async () => {
    const waitUntil = new Date(Date.now() + 25 * 60000).toISOString();
    mountReview({ booking: { ...confirmed, id: "BKG-F8XP0N", shipmentId: "SHP-F8XP0N", status: "Pending", lastResponseStatus: "send_unknown", bookingRef: "", carrierBookingRequestReference: "",
      carrierState: {} }, error: { ...auth, ref: "CE-H4WZ1P", code: "CARRIER-TIMEOUT", received: "maybe", operation: "booking-request", title: "MAEU didn't answer in time",
      brief: "The booking request went out and MAEU didn't answer in time. MAEU may still have received it.", words: "", httpStatus: null, waitUntil, known: null } });
    expect(await screen.findByTestId("carrier-booking-banner")).toHaveTextContent("Waiting to hear from MAEU.");
    expect(screen.getByTestId("carrier-booking-connection")).toHaveAttribute("data-code", "CARRIER-TIMEOUT");
    expect(screen.getByTestId("carrier-booking-connection")).toHaveTextContent("Send again is possible from");
  });
});

describe("System Health → Carriers (screen 5)", () => {
  it("each connection with its state; Check now runs the check", async () => {
    api.carrierConnection.health.mockResolvedValue([
      { key: "CIN-CMDU", label: "CMA CGM (own API)", state: "failing", failingSince: "2026-12-01T10:42:00.000Z", lastFailureCode: "CARRIER-AUTH", lastFailureRef: "CE-7K3QXM" },
      { key: "dcsa-simulator", label: "Demo carrier (DCSA, built in)", state: "ok", lastSuccessAt: "2026-12-01T11:20:00.000Z", lastSuccessOp: "status-check" },
    ]);
    api.carrierConnection.check.mockResolvedValue({ ok: false });
    render(<HealthModal onClose={() => {}} />);
    const failing = await screen.findByTestId("health-carrier-CIN-CMDU");
    expect(failing).toHaveAttribute("data-state", "failing");
    expect(failing).toHaveTextContent("CARRIER-AUTH · CE-7K3QXM");
    expect(screen.getByTestId("health-carriers")).toHaveTextContent("1 FAILING");
    expect(screen.getByTestId("health-carrier-dcsa-simulator")).toHaveTextContent("(status check)");
    fireEvent.click(within(failing).getByRole("button", { name: "Check now" }));
    await waitFor(() => expect(api.carrierConnection.check).toHaveBeenCalledWith("CIN-CMDU"));
  });
});

describe("Carrier Integrations → Connection errors (screen 4)", () => {
  it("looks a reference up, case doesn't matter: everything and the log line; an archived one says so", async () => {
    api.carrierConnection.recent.mockResolvedValue([{ ref: "CE-7K3QXM", code: "CARRIER-AUTH", at: "2026-12-01T10:42:07.311Z", carrierCode: "CMDU", operation: "status-check", shipmentId: "SHP-48Z6A5" }]);
    api.carrierConnection.codes.mockResolvedValue([{ code: "CARRIER-AUTH", what: "Sign-in refused", received: "no", who: "The admin, in Carrier Integrations" }]);
    api.carrierConnection.lookup.mockResolvedValue({ ...auth, carrierCode: "CMDU", adapterKey: "cmacgm-bookingrequest-v1", shipmentId: "SHP-48Z6A5", request: "GET booking DEM4815207",
      archived: true, archivedAt: "2027-03-01T03:00:00.000Z", carrierWords: "invalid_client",
      logLine: "2026-12-01T10:42:07.311Z ERROR carrier-call ref=CE-7K3QXM code=CARRIER-AUTH carrier=CMDU connector=cmacgm-bookingrequest-v1 op=status-check shipment=SHP-48Z6A5" });
    render(<ConnectionErrorsPanel />);
    fireEvent.change(await screen.findByTestId("ce-ref"), { target: { value: "ce-7k3qxm" } });
    fireEvent.click(screen.getByTestId("ce-look-up"));
    await waitFor(() => expect(api.carrierConnection.lookup).toHaveBeenCalledWith("CE-7K3QXM"));
    expect(await screen.findByTestId("ce-record")).toHaveTextContent("ARCHIVED");
    expect(screen.getByTestId("ce-log-line")).toHaveTextContent("ref=CE-7K3QXM code=CARRIER-AUTH");
    expect(screen.getByTestId("ce-record")).toHaveTextContent("In the archive since");
    fireEvent.change(screen.getByTestId("ce-ref"), { target: { value: "7K3QXM" } });
    fireEvent.click(screen.getByTestId("ce-look-up"));
    expect(await screen.findByTestId("ce-msg")).toHaveTextContent("A reference looks like CE-7K3QXM.");
  });
});
