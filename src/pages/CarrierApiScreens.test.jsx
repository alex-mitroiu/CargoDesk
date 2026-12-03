import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

// The CarrierBooking API Hub's screens (story H8, 2026-12-01, mockup 77800e4c): Carrier Integrations (screen 1), Test Tools →
// Demo CMA CGM (screen 6) and "What the carrier received" in the message list (screen 6).
// Mirror the REAL api.js's shape (every leaf resolves []), so a wrong method name fails here as it would in the app.
vi.mock("../api", async () => {
  const actual = await vi.importActual("../api");
  const mockDeep = obj => Object.fromEntries(Object.entries(obj).map(([k, v]) => [
    k, typeof v === "function" ? vi.fn().mockResolvedValue([]) : (v && typeof v === "object") ? mockDeep(v) : v,
  ]));
  return { ...actual, api: mockDeep(actual.api) };
});
vi.mock("../AuthContext", () => ({ useAuth: () => ({ user: { id: "USR-TEST", role: "admin" }, isAdmin: true, canManageMdm: true }) }));
vi.mock("../toast", () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

import MdmCarrierIntegrationsPage, { signInSummary } from "./mdm/MdmCarrierIntegrationsPage";
import CmaCarrierPanel from "./CmaCarrierPanel";
import EdiMessageList from "../components/shared/EdiMessageList";
import { api } from "../api";

const ALL = ["booking", "shipping-instructions", "vgm", "tracking", "schedules", "vessel-schedules"];
const ADAPTERS = [
  { key: "dcsa-bkg-v2", carrierName: "", ownApi: false, capabilities: ALL, notifications: true },
  { key: "cmacgm-bookingrequest-v1", carrierName: "CMA CGM", ownApi: true, capabilities: ["booking"], notifications: false },
];
// The demo CMA CGM's connection as POST /api/test-tools/cma-sim/connect stores it, and a Hapag-Lloyd row with no sign-in yet.
const CMDU = { id: "CIN-CMDU", carrierCode: "CMDU", adapterKey: "cmacgm-bookingrequest-v1", isActive: true, capabilities: ["booking"],
  baseUrl: "http://localhost:3001/cma-sim", authType: "oauth2", tokenUrl: "http://localhost:3001/cma-sim/as/token.oauth2", clientId: "cargodesk-demo",
  hasClientSecret: true, oauthScopes: "", oauthClientAuth: "basic", apiKeyHeader: "KeyId", hasApiKey: true, hasCredential: false, hasWebhookSecret: false, notes: "" };
const HLCU = { id: "CIN-HLCU", carrierCode: "HLCU", adapterKey: "dcsa-bkg-v2", isActive: false, capabilities: ["booking", "tracking"], baseUrl: "",
  authType: "header", authHeaderName: "", hasCredential: false, hasApiKey: false, hasClientSecret: false, hasWebhookSecret: false, notes: "" };

beforeEach(() => { vi.clearAllMocks(); });

describe("Carrier Integrations (mockup 77800e4c screen 1)", () => {
  it("lists each connection's sign-in, never a secret", async () => {
    api.carrierIntegrations.list.mockResolvedValue([CMDU, HLCU]);
    api.carrierIntegrations.adapterDetails.mockResolvedValue(ADAPTERS);
    render(<MdmCarrierIntegrationsPage />);
    expect(await screen.findByTestId("ci-signin-CMDU")).toHaveTextContent("OAuth2 · key set");
    expect(screen.getByTestId("ci-signin-HLCU")).toHaveTextContent("Not set");
    expect(screen.getByTestId("ci-row-CMDU")).toHaveTextContent("CMA CGM's own API");
    expect(signInSummary({ authType: "header", hasCredential: true })).toEqual({ text: "Fixed header", ok: true });
  });

  it("the CMA connector: bookings only, no webhook secret, a working Test sign-in; Save keeps only what it can do", async () => {
    api.carrierIntegrations.list.mockResolvedValue([CMDU]);
    api.carrierIntegrations.adapterDetails.mockResolvedValue(ADAPTERS);
    api.carrierIntegrations.testSignIn.mockResolvedValue({ ok: true, tried: true, message: "Signed in: the carrier's token service issued a token." });
    api.carrierIntegrations.update.mockResolvedValue(CMDU);
    render(<MdmCarrierIntegrationsPage />);
    fireEvent.click(within(await screen.findByTestId("ci-row-CMDU")).getByRole("button", { name: "Edit" }));
    const form = await screen.findByTestId("carrier-integration-form");
    expect(within(form).getByLabelText(/Tracking/)).toBeDisabled();
    expect(within(form).getByLabelText(/^Booking/)).toBeChecked();
    expect(form).toHaveTextContent("CMA CGM sends no notifications through this API");
    expect(document.getElementById("ci-webhook")).toBeNull();
    expect(document.getElementById("ci-secret").value).toBe("");
    expect(form).toHaveTextContent("● Set");
    fireEvent.click(screen.getByTestId("ci-test-signin"));
    expect(await screen.findByTestId("ci-signin-result")).toHaveTextContent("SIGNED IN");
    fireEvent.click(screen.getByTestId("ci-save"));
    await waitFor(() => expect(api.carrierIntegrations.update).toHaveBeenCalled());
    const [id, body] = api.carrierIntegrations.update.mock.calls[0];
    expect(id).toBe("CIN-CMDU");
    expect(body).toMatchObject({ authType: "oauth2", clientId: "cargodesk-demo", capabilities: ["booking"], clientSecret: "", apiKey: "" });
  });

  it("a changed address asks for the saved secret again (the pre-release audit of 2026-12-03)", async () => {
    api.carrierIntegrations.list.mockResolvedValue([CMDU]);
    api.carrierIntegrations.adapterDetails.mockResolvedValue(ADAPTERS);
    render(<MdmCarrierIntegrationsPage />);
    fireEvent.click(within(await screen.findByTestId("ci-row-CMDU")).getByRole("button", { name: "Edit" }));
    const form = await screen.findByTestId("carrier-integration-form");
    const secret = document.getElementById("ci-secret"), key = document.getElementById("ci-key");
    expect(secret.placeholder).toBe("Leave blank to keep it");
    expect(form).not.toHaveTextContent("The address changed");
    // A trailing slash is the same address.
    fireEvent.change(document.getElementById("ci-token"), { target: { value: `${CMDU.tokenUrl}/` } });
    expect(secret.placeholder).toBe("Leave blank to keep it");
    fireEvent.change(document.getElementById("ci-token"), { target: { value: "https://elsewhere.example/token" } });
    expect(secret.placeholder).toBe("Enter it again");
    expect(key.placeholder).toBe("Leave blank to keep it");
    fireEvent.change(document.getElementById("ci-base"), { target: { value: "https://elsewhere.example/api" } });
    expect(key.placeholder).toBe("Enter it again");
    expect(within(form).getAllByText("The address changed: enter it again")).toHaveLength(2);
    // Typed again: the hint goes.
    fireEvent.change(secret, { target: { value: "new-secret" } });
    expect(within(form).getAllByText("The address changed: enter it again")).toHaveLength(1);
  });

  it("a DCSA connection with one fixed header asks for the header and its value, and keeps the webhook secret", async () => {
    api.carrierIntegrations.list.mockResolvedValue([HLCU]);
    api.carrierIntegrations.adapterDetails.mockResolvedValue(ADAPTERS);
    render(<MdmCarrierIntegrationsPage />);
    fireEvent.click(within(await screen.findByTestId("ci-row-HLCU")).getByRole("button", { name: "Edit" }));
    await screen.findByTestId("carrier-integration-form");
    expect(document.getElementById("ci-hname")).not.toBeNull();
    expect(document.getElementById("ci-webhook")).not.toBeNull();
    fireEvent.click(screen.getByTestId("ci-auth-oauth2"));
    expect(document.getElementById("ci-token")).not.toBeNull();
    // OAuth2 needs a token address and a client ID before it can be saved.
    expect(screen.getByTestId("ci-save")).toBeDisabled();
  });
});

describe("Test Tools → Demo CMA CGM (mockup 77800e4c screen 6)", () => {
  // DEM4815207 for SHP-48Z6A5 (SPOT-NLRTM-USNYC-CMDU, 2 × 45G1), as in the mockup.
  const row = { bookingReference: "DEM4815207", status: "Received", agreementReference: "SPOT-NLRTM-USNYC-CMDU", electronicCustomerReference: "SHP-48Z6A5",
    shipmentId: "SHP-48Z6A5", cargoDeskBooking: { status: "Pending" }, cargos: [{ iso: "45G1", quantity: 2 }] };

  it("connected: sets the next answer and makes CMA's decisions", async () => {
    api.cmaSim.status.mockResolvedValue({ available: true, connected: true, nextAnswer: null, carrierCode: "CMDU" });
    api.cmaSim.bookings.mockResolvedValue([row]);
    api.cmaSim.nextAnswer.mockResolvedValue({ nextAnswer: "AC5_ERR" });
    api.cmaSim.cancel.mockResolvedValue({ polled: { ok: true, changed: true } });
    api.cmaSim.confirm.mockResolvedValue({ polled: { ok: true, changed: true } });
    const navigate = vi.fn();
    render(<CmaCarrierPanel navigate={navigate} />);
    expect(await screen.findByTestId("cma-sim-connected")).toHaveTextContent("CONNECTED");
    const r = await screen.findByTestId("cma-sim-row-DEM4815207");
    expect(r).toHaveTextContent("SPOT-NLRTM-USNYC-CMDU");
    fireEvent.click(within(screen.getByTestId("cma-sim-next-answer")).getByRole("button", { name: "No space (AC5)" }));
    await waitFor(() => expect(api.cmaSim.nextAnswer).toHaveBeenCalledWith("AC5_ERR"));
    fireEvent.click(within(r).getByRole("button", { name: "Fewer containers…" }));
    expect(screen.getByLabelText("45G1 confirmed").value).toBe("1");
    fireEvent.click(screen.getByTestId("cma-sim-decide"));
    await waitFor(() => expect(api.cmaSim.confirm).toHaveBeenCalledWith("DEM4815207", { units: { "45G1": 1 } }));
    fireEvent.click(within(await screen.findByTestId("cma-sim-row-DEM4815207")).getByTestId("cma-sim-turn-down"));
    fireEvent.change(screen.getByLabelText("Why CMA CGM turns it down"), { target: { value: "Vessel omits Fos this week" } });
    fireEvent.click(screen.getByTestId("cma-sim-decide"));
    await waitFor(() => expect(api.cmaSim.cancel).toHaveBeenCalledWith("DEM4815207", "Vessel omits Fos this week"));
    fireEvent.click(within(screen.getByTestId("cma-sim-row-DEM4815207")).getByRole("button", { name: "SHP-48Z6A5" }));
    expect(navigate).toHaveBeenCalledWith("shipment-carrier-booking-review", "SHP-48Z6A5");
  });

  it("not connected because CMDU has its own connection: says why, and Connect waits", async () => {
    api.cmaSim.status.mockResolvedValue({ available: true, connected: false, nextAnswer: null, otherConnection: "cmacgm-bookingrequest-v1" });
    render(<CmaCarrierPanel navigate={() => {}} />);
    expect(await screen.findByTestId("cma-sim-panel")).toHaveTextContent("CMDU already has a connection of its own (cmacgm-bookingrequest-v1)");
    expect(screen.getByTestId("cma-sim-connect")).toBeDisabled();
  });
});

describe("What the carrier received (mockup 77800e4c screen 6)", () => {
  it("a message to a carrier with its own API switches between the DCSA message and what the carrier got", () => {
    const m = { id: "EDI-1", direction: "out", messageType: "booking_request", status: "received", isMock: true, createdAt: "2026-12-01T09:15:00.000Z",
      rawPayload: JSON.stringify({ carrierCode: "CMDU", references: [{ type: "CR", value: "SHP-48Z6A5" }] }),
      carrierPayload: JSON.stringify({ method: "POST", path: "/bookingRequests", query: { behalfOf: "0000342391" }, body: { shippingCompany: "0001" } }),
      carrierFormat: "cmacgm.bookingrequest.v1" };
    render(<EdiMessageList messages={[m]} />);
    fireEvent.click(screen.getByRole("button", { name: "View payload" }));
    expect(screen.getByTestId("edi-payload")).toHaveTextContent('"carrierCode": "CMDU"');
    fireEvent.click(screen.getByTestId("edi-payload-carrier"));
    expect(screen.getByTestId("edi-payload")).toHaveTextContent('"behalfOf": "0000342391"');
  });

  it("a DCSA carrier's message has one copy and no switch", () => {
    render(<EdiMessageList messages={[{ id: "EDI-2", direction: "out", messageType: "booking_request", status: "received", createdAt: "2026-12-01T09:15:00.000Z",
      rawPayload: "{\"carrierCode\":\"MAEU\"}", carrierPayload: "", carrierFormat: "" }]} />);
    fireEvent.click(screen.getByRole("button", { name: "View payload" }));
    expect(screen.queryByTestId("edi-payload-switch")).toBeNull();
  });
});
