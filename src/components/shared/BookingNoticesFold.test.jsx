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

import { BookingNoticesFold, officeLine } from "./BookingNoticesFold";
import OfficeBookingNotices from "./OfficeBookingNotices";
import { api } from "../../api";

// C2 (2026-12-08, mockup XV6vQpWD, answers 8 A, 9 B, 10 A): SHP-AN36XZ, Rotterdam export office.
const CHOICES = [["confirmed", "Confirmed"], ["confirmed_with_changes", "Confirmed with changes"], ["rejected", "Rejected or declined"],
  ["update_asked", "Asks for an update"], ["cancellation_confirmed", "Cancellation confirmed"], ["partly_confirmed", "Partly confirmed (some containers)"],
  ["changed_after_confirming", "Changed after confirming (rolled, another vessel or dates)", true]]
  .map(([key, label, optIn = false]) => ({ key, label, optIn }));
// As the server answers: the six usual answers picked; the change after confirming only when an office opts in.
const ALL = CHOICES.filter(c => !c.optIn).map(c => c.key);
const OFFICE = { id: "OFF-RTM", name: "Rotterdam Export", code: "NL-NLRTM-SE", hasMailAccount: true, enabled: true, events: ALL };
const shipment = { id: "SHP-AN36XZ", status: "Active", emoOfficeId: "OFF-RTM" };
const view = (recipients = [], office = OFFICE, sent = []) => ({ shipmentId: shipment.id, recipients, office, sent, choices: CHOICES });
const R1 = { id: "SNR-1", email: "bookings@vanleeuwen-meubelen.example", name: "Van Leeuwen bookings", addedBy: "Alex", addedAt: "2026-12-08T09:00:00Z" };

beforeEach(() => vi.clearAllMocks());

describe("officeLine: the export office's switch in words", () => {
  it("every answer, some answers, off, no account, no office", () => {
    expect(officeLine(OFFICE, CHOICES)).toEqual({ on: true, text: expect.stringContaining("every answer.") });
    expect(officeLine({ ...OFFICE, events: [...ALL, "changed_after_confirming"] }, CHOICES).text)
      .toContain("every answer, and changed after confirming (rolled, another vessel or dates).");
    expect(officeLine({ ...OFFICE, events: ["rejected", "update_asked"] }, CHOICES).text).toContain("rejected or declined, asks for an update");
    expect(officeLine({ ...OFFICE, enabled: false }, CHOICES)).toEqual({ on: false, text: expect.stringContaining("Off for Rotterdam Export") });
    expect(officeLine({ ...OFFICE, hasMailAccount: false }, CHOICES).text).toContain("no active mail account");
    expect(officeLine({ id: null }, CHOICES).on).toBe(false);
  });
});

describe("Carrier Booking → Details → Told when the carrier answers", () => {
  it("nobody yet: says no e-mail goes out; ＋ Add adds an address and the list comes back", async () => {
    api.shipments.notifyRecipients.mockResolvedValue(view());
    api.shipments.addNotifyRecipient.mockResolvedValue(view([R1]));
    render(<BookingNoticesFold shipment={shipment} canEdit requestedBy="Alex Mitchell" />);
    expect(await screen.findByTestId("booking-notices-empty")).toHaveTextContent("no e-mail goes out");
    expect(screen.getByTestId("booking-notices-status")).toHaveTextContent("No addresses");
    expect(screen.getByText("Alex Mitchell, who sent the booking request")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("booking-notices-add"));
    fireEvent.change(screen.getByTestId("booking-notices-email"), { target: { value: R1.email } });
    fireEvent.change(screen.getByTestId("booking-notices-name"), { target: { value: R1.name } });
    fireEvent.click(screen.getByTestId("booking-notices-save"));
    await waitFor(() => expect(api.shipments.addNotifyRecipient).toHaveBeenCalledWith("SHP-AN36XZ", { email: R1.email, name: R1.name }));
    expect(await screen.findByTestId(`booking-notices-row-${R1.email}`)).toHaveTextContent("Van Leeuwen bookings");
    expect(screen.getByTestId("booking-notices-status")).toHaveTextContent("1 told");
  });

  it("not an address: refused here, nothing sent to the server", async () => {
    api.shipments.notifyRecipients.mockResolvedValue(view());
    render(<BookingNoticesFold shipment={shipment} canEdit />);
    fireEvent.click(await screen.findByTestId("booking-notices-add"));
    fireEvent.change(screen.getByTestId("booking-notices-email"), { target: { value: "bookings at vanleeuwen" } });
    expect(screen.getByTestId("booking-notices-email")).toHaveAttribute("aria-invalid", "true");
    fireEvent.click(screen.getByTestId("booking-notices-save"));
    await new Promise(r => setTimeout(r, 0));
    expect(api.shipments.addNotifyRecipient).not.toHaveBeenCalled();
  });

  it("the office has it off: the list stays, the status says the office is off; × takes an address off", async () => {
    api.shipments.notifyRecipients.mockResolvedValue(view([R1], { ...OFFICE, enabled: false }));
    api.shipments.removeNotifyRecipient.mockResolvedValue(view([], { ...OFFICE, enabled: false }));
    render(<BookingNoticesFold shipment={shipment} canEdit />);
    expect(await screen.findByTestId("booking-notices-status")).toHaveTextContent("Office off");
    expect(screen.getByTestId("booking-notices-office")).toHaveTextContent("Organization → Offices → NL-NLRTM-SE → Email Settings");
    fireEvent.click(screen.getByTestId(`booking-notices-remove-${R1.email}`));
    await waitFor(() => expect(api.shipments.removeNotifyRecipient).toHaveBeenCalledWith("SHP-AN36XZ", "SNR-1"));
    expect(await screen.findByTestId("booking-notices-empty")).toBeInTheDocument();
  });

  it("read-only without the export side; the last sends listed, a failure with its reason", async () => {
    api.shipments.notifyRecipients.mockResolvedValue(view([R1], OFFICE, [
      { id: "BN-2", event: "rejected", status: "failed", recipients: [R1.email], cc: "", error: "connect ECONNREFUSED 127.0.0.1:25", createdAt: "2026-12-08T10:00:00Z" },
      { id: "BN-1", event: "confirmed", status: "sent", recipients: [R1.email], cc: "alex@cargodesk.example", error: "", documentId: "DOC-1", createdAt: "2026-12-08T09:00:00Z", sentAt: "2026-12-08T09:00:05Z" },
    ]));
    render(<BookingNoticesFold shipment={shipment} canEdit={false} />);
    expect(await screen.findByTestId("booking-notices-sent-BN-1")).toHaveTextContent("Confirmed · to bookings@vanleeuwen-meubelen.example, copy alex@cargodesk.example");
    expect(screen.getByTestId("booking-notices-sent-BN-2")).toHaveTextContent("Not sent");
    expect(screen.getByTestId("booking-notices-sent-BN-2")).toHaveTextContent("ECONNREFUSED");
    expect(screen.queryByTestId("booking-notices-add")).toBeNull();
    expect(screen.queryByTestId(`booking-notices-remove-${R1.email}`)).toBeNull();
  });
});

describe("Organization → Offices → Email Settings → When the carrier answers a booking", () => {
  const officeAnswer = (over = {}) => ({ id: "OFF-RTM", name: "Rotterdam Export", code: "NL-NLRTM-SE", hasMailAccount: true, enabled: false, events: ALL, choices: CHOICES, ...over });

  it("no mail account saved: the switches are off and say why", async () => {
    api.officeMail.bookingNotices.mockResolvedValue(officeAnswer({ hasMailAccount: false }));
    render(<OfficeBookingNotices officeId="OFF-RTM" accountSaved={false} accountActive={false} />);
    expect(await screen.findByTestId("office-booking-notices-state")).toHaveTextContent("Mail account first");
    expect(screen.getByTestId("office-booking-notices-enabled")).toBeDisabled();
    expect(screen.getByText(/Save the mail account above first/)).toBeInTheDocument();
  });

  it("switching it on saves at once with the answers picked; an answer switched off saves the rest", async () => {
    api.officeMail.bookingNotices.mockResolvedValue(officeAnswer());
    api.officeMail.updateBookingNotices.mockResolvedValueOnce(officeAnswer({ enabled: true }))
      .mockResolvedValueOnce(officeAnswer({ enabled: true, events: ALL.filter(k => k !== "update_asked") }));
    render(<OfficeBookingNotices officeId="OFF-RTM" accountSaved accountActive />);
    expect(await screen.findByTestId("office-booking-notices-state")).toHaveTextContent("Off");
    expect(screen.getByText("The addresses on each shipment's Carrier Booking → Details")).toBeInTheDocument();
    expect(screen.getByText(/Changed after confirming stays off unless switched on here/)).toBeInTheDocument();
    expect(screen.getByTestId("office-booking-notices-event-changed_after_confirming")).toHaveAttribute("aria-checked", "false");
    fireEvent.click(screen.getByTestId("office-booking-notices-enabled"));
    await waitFor(() => expect(api.officeMail.updateBookingNotices).toHaveBeenCalledWith("OFF-RTM", { enabled: true, events: ALL }));
    expect(await screen.findByTestId("office-booking-notices-state")).toHaveTextContent("On");
    fireEvent.click(screen.getByTestId("office-booking-notices-event-update_asked"));
    await waitFor(() => expect(api.officeMail.updateBookingNotices).toHaveBeenLastCalledWith("OFF-RTM", { enabled: true, events: ALL.filter(k => k !== "update_asked") }));
    expect(screen.getByTestId("office-booking-notices-event-update_asked")).toHaveAttribute("aria-checked", "false");
  });
});
