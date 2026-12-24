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
let roles = ["operator"];
vi.mock("../../AuthContext", () => ({ useAuth: () => ({ user: { id: "USR-TEST" }, activeRoles: roles }) }));

import { api } from "../../api";
import MdmLineAgentsPage from "./MdmLineAgentsPage";
import MdmSuppliersPage from "./MdmSuppliersPage";

// Master Data → Suppliers → Line Agents (2026-12-23, §8.77): one profile per agency and carrier, with desks and coverage; a row opens
// the profile as a page; "Same company" names the other carrier's profile with the same tax number.
const cov = (id, place, placeType, direction, role) => ({ id, place, placeType, placeName: place === "ES" ? "Spain" : "Valencia", direction, role, officeId: "" });
const VLC_ONE = { id: "COF-ONE", name: "Valencia Maritime Agency S.L.", carrierCode: "ONEY", carrierName: "Ocean Network Express", unlocode: "ESVLC", city: "Valencia",
  address1: "Avenida del Puerto 300", countryIso2: "ES", taxNumber: "ESB46123456", creditorCode: "C-ES-0510", isActive: true, shipments: 4,
  desks: { bookings: { email: "one.bookings@vma.example", person: "Carmen Navarro" }, general: { email: "one@vma.example" } },
  coverage: [cov("COV-1", "ES", "country", "export", "booking")], sameCompany: [{ id: "COF-HMM", carrierCode: "HDMU", name: "Valencia Maritime Agency S.L." }] };
const VLC_HMM = { ...VLC_ONE, id: "COF-HMM", carrierCode: "HDMU", carrierName: "HMM", desks: { bookings: { email: "hmm.bookings@vma.example" } },
  coverage: [], sameCompany: [{ id: "COF-ONE", carrierCode: "ONEY", name: VLC_ONE.name }], shipments: 0 };
const RCS = { id: "COF-RCS", name: "Rotterdam Cargo Services B.V.", carrierCode: "HLCU", carrierName: "Hapag Lloyd", unlocode: "NLRTM", city: "Rotterdam", taxNumber: "",
  creditorCode: "", isActive: false, shipments: 44, desks: { general: { email: "operations@rcs.example", phone: "+31 10" } }, coverage: [cov("COV-2", "NLRTM", "unlocode", "export", "booking")], sameCompany: [] };
const PROFILE = { ...VLC_ONE, hours: [], capabilities: ["port_agency", "documentation"], invoices: 1, history: [{ event: "UPDATED", field: "desks", from: "none", to: "bookings: one.bookings@vma.example", at: "2026-12-20T10:00:00Z", by: "Alex" }] };

beforeEach(() => {
  vi.clearAllMocks();
  roles = ["operator"];
  api.lineAgents.list.mockResolvedValue([VLC_ONE, VLC_HMM, RCS]);
  api.lineAgents.get.mockResolvedValue(PROFILE);
  api.lineAgents.update.mockResolvedValue(PROFILE);
});

describe("Line Agents: the list", () => {
  it("lists every profile with its carrier, coverage, desks and the Same company tag", async () => {
    render(<MdmLineAgentsPage carriers={[]} />);
    const rows = await screen.findAllByTestId("line-agents-row");
    expect(rows.map(r => r.dataset.id)).toEqual(["COF-ONE", "COF-HMM", "COF-RCS"]);
    expect(screen.getByTestId("line-agents-count")).toHaveTextContent("2 ACTIVE · 1 INACTIVE");
    expect(rows[0]).toHaveTextContent("SAME COMPANY");
    expect(rows[0]).toHaveTextContent("ESExport · booking");
    expect(within(screen.getByTestId("line-agents-desks-COF-ONE")).getAllByText(/./).filter(x => x.dataset.on)).toHaveLength(2);
    expect(rows[2]).toHaveTextContent("None yet");
  });

  it("filters by carrier, active state and text", async () => {
    render(<MdmLineAgentsPage carriers={[]} />);
    await screen.findAllByTestId("line-agents-row");
    fireEvent.change(screen.getByTestId("line-agents-carrier"), { target: { value: "HDMU" } });
    expect(screen.getAllByTestId("line-agents-row").map(r => r.dataset.id)).toEqual(["COF-HMM"]);
    fireEvent.change(screen.getByTestId("line-agents-carrier"), { target: { value: "" } });
    fireEvent.click(screen.getByTestId("line-agents-show-inactive"));
    expect(screen.getAllByTestId("line-agents-row").map(r => r.dataset.id)).toEqual(["COF-RCS"]);
    fireEvent.click(screen.getByTestId("line-agents-show-all"));
    fireEvent.change(screen.getByTestId("line-agents-search"), { target: { value: "esb46" } });
    expect(screen.getAllByTestId("line-agents-row").map(r => r.dataset.id)).toEqual(["COF-ONE", "COF-HMM"]);
  });

  it("the row's switch takes an agent off without opening it", async () => {
    render(<MdmLineAgentsPage carriers={[]} />);
    await screen.findAllByTestId("line-agents-row");
    fireEvent.click(screen.getByTestId("line-agents-active-COF-ONE"));
    await waitFor(() => expect(api.lineAgents.update).toHaveBeenCalledWith("COF-ONE", { isActive: false }));
    expect(api.lineAgents.get).not.toHaveBeenCalled();
  });

  it("a viewer sees the list without the switch or Add", async () => {
    roles = ["viewer"];
    render(<MdmLineAgentsPage carriers={[]} />);
    await screen.findAllByTestId("line-agents-row");
    expect(screen.queryByTestId("line-agents-add")).toBeNull();
    expect(screen.queryByTestId("line-agents-active-COF-ONE")).toBeNull();
  });
});

describe("Line Agents: a profile", () => {
  it("a row opens its profile: desks, what each is used for, coverage, Same company and history", async () => {
    render(<MdmLineAgentsPage carriers={[]} />);
    fireEvent.click((await screen.findAllByTestId("line-agents-row"))[0]);
    expect(await screen.findByTestId("line-agent-profile")).toBeInTheDocument();
    expect(api.lineAgents.get).toHaveBeenCalledWith("COF-ONE");
    expect(screen.getByTestId("line-agent-desk-bookings")).toHaveTextContent("one.bookings@vma.example");
    expect(screen.getByTestId("line-agent-desk-bookings")).toHaveTextContent("booking request (DCSA)");
    expect(screen.getByTestId("line-agent-desk-accounts")).toHaveTextContent("Empty: the General desk is used (one@vma.example)");
    expect(screen.getAllByTestId("line-agent-coverage-row")).toHaveLength(1);
    expect(screen.getByTestId("line-agent-history")).toHaveTextContent("Changed desks");
    expect(screen.getByTestId("line-agent-same-company")).toHaveTextContent("HDMU");
    fireEvent.click(screen.getByTestId("line-agent-twin-COF-HMM"));
    await waitFor(() => expect(api.lineAgents.get).toHaveBeenCalledWith("COF-HMM"));
  });

  it("opens on the profile it's given (from the carrier's profile), and Back returns to the list", async () => {
    const onOpened = vi.fn();
    render(<MdmLineAgentsPage carriers={[]} openId="COF-ONE" onOpened={onOpened} />);
    expect(await screen.findByTestId("line-agent-profile")).toBeInTheDocument();
    expect(onOpened).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("line-agent-back"));
    expect(await screen.findByTestId("line-agents-page")).toBeInTheDocument();
  });

  it("the edit form refuses a desk e-mail that isn't one before saving", async () => {
    render(<MdmLineAgentsPage carriers={[]} openId="COF-ONE" />);
    fireEvent.click(await screen.findByTestId("line-agent-edit"));
    const save = screen.getByTestId("line-agent-save");
    expect(save).not.toBeDisabled();
    fireEvent.change(screen.getByTestId("la-desk-accounts-email"), { target: { value: "accounts at vma" } });
    expect(save).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Accounts desk's e-mail isn't valid");
    fireEvent.change(screen.getByTestId("la-desk-accounts-email"), { target: { value: "accounts@vma.example" } });
    fireEvent.click(save);
    await waitFor(() => expect(api.lineAgents.update).toHaveBeenCalled());
    const body = api.lineAgents.update.mock.calls.at(-1)[1];
    expect(body.desks.accounts.email).toBe("accounts@vma.example");
    expect(body.desks.bookings.email).toBe("one.bookings@vma.example");
    expect(body.carrierCode).toBeUndefined();
  });
});

describe("Suppliers", () => {
  it("a card per list, with its count, each opening its page", async () => {
    const navigate = vi.fn();
    render(<MdmSuppliersPage navigate={navigate} carriers={[{ code: "HLCU" }, { code: "ONEY" }]} />);
    expect(screen.getByTestId("suppliers-card-carriers")).toHaveTextContent("2");
    await waitFor(() => expect(screen.getByTestId("suppliers-card-line-agents")).toHaveTextContent("2"));
    fireEvent.click(screen.getByTestId("suppliers-card-line-agents"));
    expect(navigate).toHaveBeenCalledWith("mdm-line-agents");
  });
});
