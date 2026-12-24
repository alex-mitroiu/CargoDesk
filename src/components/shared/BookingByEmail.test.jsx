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
vi.mock("../../utils/bookingRequestDocument", () => ({ generateBookingRequestDocument: vi.fn() }));

import { api } from "../../api";
import { generateBookingRequestDocument } from "../../utils/bookingRequestDocument";
import { EmailBookingSend, EmailBookingAnswer } from "./BookingByEmail";
import AgentEmailModal from "./AgentEmailModal";

// Booking by e-mail (2026-12-23, §8.77): no DCSA connection → the BR01 to the booking agent's Bookings desk, the address shown and
// changeable, a way back to the desk's; the carrier's answer recorded by a person; the desk e-mails' shared dialog.
const shipment = { id: "SHP-EML001", carrierCode: "HLCU", emoOfficeName: "Valencia Export" };
const VIEW = { connected: false, to: "bookings@vma.example", cc: "backup@vma.example", mailReady: true, changed: false,
  desk: { key: "bookings", label: "Bookings", fallback: false, email: "bookings@vma.example", cc: "backup@vma.example", person: "Carmen Navarro", phone: "+34 960" },
  agent: { id: "COF-1", name: "Valencia Maritime Agency S.L." }, booking: null };

beforeEach(() => {
  vi.clearAllMocks();
  api.carrierBooking.emailView.mockResolvedValue(VIEW);
  api.carrierBooking.emailSend.mockResolvedValue({ kind: "request", booking: { status: "Pending" } });
  generateBookingRequestDocument.mockResolvedValue({ doc: { id: "DOC-BR01" } });
});

describe("Sending the booking request by e-mail", () => {
  it("fills in the booking agent's Bookings desk and its Cc, and says whose desk it is", async () => {
    render(<EmailBookingSend shipment={shipment} booking={null} canEdit />);
    expect(await screen.findByTestId("email-booking-to")).toHaveValue("bookings@vma.example");
    expect(screen.getByTestId("email-booking-cc")).toHaveValue("backup@vma.example");
    expect(screen.getByTestId("email-booking-to-note")).toHaveTextContent("The Bookings desk of Valencia Maritime Agency S.L., the shipment's booking agent for HLCU");
    expect(screen.getByTestId("email-booking-send")).toHaveTextContent("Send booking request by e-mail");
  });

  it("a changed address is the shipment's own, with a way back to the desk's", async () => {
    render(<EmailBookingSend shipment={shipment} booking={null} canEdit />);
    fireEvent.change(await screen.findByTestId("email-booking-to"), { target: { value: "lucia@vma.example" } });
    expect(screen.getByTestId("email-booking-to-note")).toHaveTextContent("Changed for this shipment");
    fireEvent.click(screen.getByTestId("email-booking-reset"));
    expect(screen.getByTestId("email-booking-to")).toHaveValue("bookings@vma.example");
  });

  it("builds the BR01, then sends it with the address and Cc shown, after the page's own checks", async () => {
    const beforeSend = vi.fn().mockResolvedValue(true), onSent = vi.fn();
    render(<EmailBookingSend shipment={shipment} booking={null} canEdit beforeSend={beforeSend} onSent={onSent} />);
    fireEvent.click(await screen.findByTestId("email-booking-send"));
    await waitFor(() => expect(api.carrierBooking.emailSend).toHaveBeenCalledWith("SHP-EML001", { documentId: "DOC-BR01", to: "bookings@vma.example", cc: "backup@vma.example" }));
    expect(beforeSend).toHaveBeenCalled();
    expect(generateBookingRequestDocument).toHaveBeenCalledWith(shipment);
    expect(onSent).toHaveBeenCalled();
  });

  it("stops when the page's checks say no, and when the BR01 is missing something", async () => {
    const beforeSend = vi.fn().mockResolvedValue(false);
    const { unmount } = render(<EmailBookingSend shipment={shipment} booking={null} canEdit beforeSend={beforeSend} />);
    fireEvent.click(await screen.findByTestId("email-booking-send"));
    await waitFor(() => expect(beforeSend).toHaveBeenCalled());
    expect(generateBookingRequestDocument).not.toHaveBeenCalled();
    unmount();
    generateBookingRequestDocument.mockResolvedValue({ missing: ["Shipper address"] });
    render(<EmailBookingSend shipment={shipment} booking={null} canEdit />);
    fireEvent.click(await screen.findByTestId("email-booking-send"));
    await waitFor(() => expect(generateBookingRequestDocument).toHaveBeenCalled());
    expect(api.carrierBooking.emailSend).not.toHaveBeenCalled();
  });

  it("says when no agent covers the port, and when the export office has no mailbox", async () => {
    api.carrierBooking.emailView.mockResolvedValue({ ...VIEW, to: "", cc: "", desk: null, agent: null, mailReady: false });
    render(<EmailBookingSend shipment={shipment} booking={null} canEdit />);
    expect(await screen.findByTestId("email-booking-to-note")).toHaveTextContent("No line agent of HLCU covers this port of loading");
    expect(screen.getByTestId("email-booking-no-mail")).toBeInTheDocument();
    expect(screen.getByTestId("email-booking-send")).toBeDisabled();
  });

  it("once sent: Send again, and an update once confirmed", async () => {
    const pending = { channel: "email", status: "Pending", emailedTo: "bookings@vma.example", requestedAt: "2026-12-23T10:00:00Z", requestedBy: "Alex" };
    const { rerender } = render(<EmailBookingSend shipment={shipment} booking={pending} canEdit />);
    expect(await screen.findByTestId("email-booking-state")).toHaveTextContent("E-mailed to bookings@vma.example");
    expect(screen.getByTestId("email-booking-send")).toHaveTextContent("Send again by e-mail");
    rerender(<EmailBookingSend shipment={shipment} booking={{ ...pending, status: "Confirmed", bookingRef: "VLC001" }} canEdit />);
    await waitFor(() => expect(screen.getByTestId("email-booking-send")).toHaveTextContent("Send an update by e-mail"));
  });
});

describe("The carrier's answer, recorded", () => {
  const pending = { channel: "email", status: "Pending", emailedTo: "bookings@vma.example", lastResponseStatus: "emailed" };
  it("only for a booking sent by e-mail", () => {
    const { container } = render(<EmailBookingAnswer shipment={shipment} booking={{ ...pending, channel: "" }} canEdit />);
    expect(container).toBeEmptyDOMElement();
  });

  it("confirmed needs the booking number; rejected needs the reason", async () => {
    api.carrierBooking.emailAnswer.mockResolvedValue({ booking: { status: "Confirmed" } });
    const onRecorded = vi.fn();
    render(<EmailBookingAnswer shipment={shipment} booking={pending} canEdit onRecorded={onRecorded} />);
    expect(screen.getByTestId("email-answer-record")).toBeDisabled();
    fireEvent.change(screen.getByTestId("email-answer-ref"), { target: { value: "HLCUMAD2612345" } });
    fireEvent.click(screen.getByTestId("email-answer-record"));
    await waitFor(() => expect(api.carrierBooking.emailAnswer).toHaveBeenCalledWith("SHP-EML001", { answer: "confirmed", carrierBookingReference: "HLCUMAD2612345", reason: "", note: "" }));
    expect(onRecorded).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("email-answer-rejected"));
    expect(screen.getByTestId("email-answer-record")).toBeDisabled();
    fireEvent.change(screen.getByTestId("email-answer-reason"), { target: { value: "No space" } });
    expect(screen.getByTestId("email-answer-record")).not.toBeDisabled();
  });

  it("after a cancellation asked by e-mail, the answer is Cancelled", () => {
    render(<EmailBookingAnswer shipment={shipment} booking={{ ...pending, status: "Confirmed", lastResponseStatus: "cancellation_requested" }} canEdit />);
    expect(screen.getByTestId("email-booking-answer")).toHaveTextContent("The cancellation went to bookings@vma.example");
    expect(screen.queryByTestId("email-answer-ref")).toBeNull();
    expect(screen.getByTestId("email-answer-record")).not.toBeDisabled();
  });
});

describe("An e-mail to a line agent's desk", () => {
  it("shows the proposal, says when General stands in, and sends what the person kept or changed", async () => {
    const load = vi.fn().mockResolvedValue({ to: "info@vma.example", cc: "", subject: "Dispute: invoice 77", message: "We dispute…",
      desk: { key: "general", label: "General", fallback: true }, agent: { name: "Valencia Maritime Agency S.L." }, wanted: "accounts" });
    const send = vi.fn().mockResolvedValue({ to: "accounts@vma.example" });
    const onClose = vi.fn();
    render(<AgentEmailModal title="E-mail the dispute" testId="dispute-email" load={load} send={send} onClose={onClose} />);
    expect(await screen.findByTestId("dispute-email-to")).toHaveValue("info@vma.example");
    expect(screen.getByTestId("dispute-email-to-note")).toHaveTextContent("it has no Accounts desk e-mail");
    fireEvent.change(screen.getByTestId("dispute-email-to"), { target: { value: "accounts@vma.example" } });
    expect(screen.getByTestId("dispute-email-to-note")).toHaveTextContent("Back to info@vma.example");
    fireEvent.click(screen.getByTestId("dispute-email-send"));
    await waitFor(() => expect(send).toHaveBeenCalledWith({ to: "accounts@vma.example", cc: "", subject: "Dispute: invoice 77", message: "We dispute…" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("a refusal stays in the dialog", async () => {
    const load = vi.fn().mockResolvedValue({ to: "import@vma.example", subject: "Release", message: "Please release", desk: { key: "import", label: "Import & release" }, agent: { name: "VMA" }, wanted: "import" });
    const send = vi.fn().mockRejectedValue(new Error("Configure the e-mail settings of the shipment's import office first"));
    const onClose = vi.fn();
    render(<AgentEmailModal title="Ask for release" testId="release-request" load={load} send={send} onClose={onClose} />);
    fireEvent.click(await screen.findByTestId("release-request-send"));
    expect(await screen.findByTestId("release-request-problem")).toHaveTextContent("Configure the e-mail settings");
    expect(onClose).not.toHaveBeenCalled();
  });
});
