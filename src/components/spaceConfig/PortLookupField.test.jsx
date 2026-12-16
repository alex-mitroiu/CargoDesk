import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// The real object is `api.ports` (src/api.js): search answers { results, total }, get one port or a 404.
const PORTS = {
  VNVAG: { unlocode: "VNVAG", name: "Vung Ang", countryCode: "VN" },
  VNVRO: { unlocode: "VNVRO", name: "Vung Ro", countryCode: "VN" },
  VNVUT: { unlocode: "VNVUT", name: "Vung Tau", countryCode: "VN" },
  USSAV: { unlocode: "USSAV", name: "Savannah", countryCode: "US" },
  USTSA: { unlocode: "USTSA", name: "Savannah", countryCode: "US" },
  NLRTM: { unlocode: "NLRTM", name: "Rotterdam", countryCode: "NL" },
};
vi.mock("../../api", () => ({
  api: {
    ports: {
      search: vi.fn(({ search = "", limit = "50" }) => {
        const q = search.trim().toLowerCase();
        const all = Object.values(PORTS).filter(p => p.unlocode.toLowerCase().includes(q) || p.name.toLowerCase().includes(q));
        return Promise.resolve({ results: all.slice(0, Number(limit)), total: all.length });
      }),
      get: vi.fn(code => (PORTS[code] ? Promise.resolve(PORTS[code]) : Promise.reject(new Error("Not found")))),
    },
    linkedPorts: { list: vi.fn(() => Promise.resolve([])) },
  },
}));

const { api } = await import("../../api");
const { default: AddRoutingModal } = await import("./AddRoutingModal");
const { onePortFor, portNoteOf } = await import("./PortLookupField");

const open = (props = {}) => {
  const onSave = vi.fn();
  render(<AddRoutingModal lines={[]} own={[]} onSave={onSave} onClose={() => {}} {...props} />);
  return onSave;
};
const type = (id, value) => fireEvent.change(screen.getByTestId(id), { target: { value } });

describe("onePortFor and portNoteOf (pure)", () => {
  const vung = Object.values(PORTS).filter(p => p.name.startsWith("Vung"));
  it("resolves one match, or exactly one port with that name; several: none", () => {
    expect(onePortFor("rotter", [PORTS.NLRTM], 1)).toBe(PORTS.NLRTM);
    expect(onePortFor("vung", vung, 3)).toBeNull();
    expect(onePortFor("Vung Tau", [PORTS.VNVUT, { unlocode: "VNXXX", name: "Vung Tau Port" }], 2)).toBe(PORTS.VNVUT);
    expect(onePortFor("savannah", [PORTS.USSAV, PORTS.USTSA], 2)).toBeNull();
    expect(onePortFor("vung tau", [PORTS.VNVUT], 60)).toBeNull();          // more rows than were seen: not sure, nothing taken
    expect(onePortFor("", [PORTS.VNVUT], 1)).toBeNull();
  });
  it("says what auto-resolution will do", () => {
    expect(portNoteOf("", { state: "none" }, null).text).toMatch(/UN\/LOCODE or a place name/);
    expect(portNoteOf("VNVUT", { state: "known", name: "Vung Tau" }, null).text).toBe("✓ Vung Tau");
    expect(portNoteOf("rotter", { state: "none" }, { results: [PORTS.NLRTM], total: 1 }).text).toMatch(/One port matches, NLRTM Rotterdam: Enter, Tab/);
    expect(portNoteOf("vung", { state: "none" }, { results: vung, total: 3 })).toEqual({ tone: "warn", text: "3 ports match: pick one from the list, or look it up" });
    expect(portNoteOf("zzqq", { state: "none" }, { results: [], total: 0 }).tone).toBe("bad");
  });
});

describe("Add a routing: POL and POD as look-up fields", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lists the matching ports as you type and takes nothing on leaving while several match", async () => {
    open();
    type("scf-routing-pol", "vung");
    expect(await screen.findByTestId("scf-routing-pol-opt-VNVUT")).toHaveTextContent("Vung Tau");
    expect(screen.getByTestId("scf-routing-pol-opt-VNVAG")).toBeInTheDocument();
    expect(screen.getByTestId("scf-routing-pol-note")).toHaveTextContent("3 ports match: pick one from the list");
    fireEvent.blur(screen.getByTestId("scf-routing-pol"));
    await new Promise(r => setTimeout(r, 250));
    expect(screen.getByTestId("scf-routing-pol")).toHaveValue("vung");
    expect(screen.getByTestId("scf-routing-save")).toBeDisabled();
  });

  it("takes the one port a name stands for on leaving the field, and on Enter; an exact code as typed", async () => {
    const onSave = open();
    type("scf-routing-pol", "vung tau");
    await screen.findByText(/One port matches, VNVUT Vung Tau/);
    fireEvent.blur(screen.getByTestId("scf-routing-pol"));
    await waitFor(() => expect(screen.getByTestId("scf-routing-pol")).toHaveValue("VNVUT"));
    expect(await screen.findByText("✓ Vung Tau")).toBeInTheDocument();
    type("scf-routing-pod", "rotterdam");
    await screen.findByText(/One port matches, NLRTM Rotterdam/);
    fireEvent.keyDown(screen.getByTestId("scf-routing-pod"), { key: "Enter" });
    await waitFor(() => expect(screen.getByTestId("scf-routing-pod")).toHaveValue("NLRTM"));
    await waitFor(() => expect(screen.getByTestId("scf-routing-save")).not.toBeDisabled());
    fireEvent.click(screen.getByTestId("scf-routing-save"));
    expect(onSave).toHaveBeenCalledWith({ pol: "VNVUT", pod: "NLRTM" });
    // A lower-case code is a code: taken as typed, shown in capitals.
    type("scf-routing-pod", "ussav");
    await waitFor(() => expect(screen.getByTestId("scf-routing-pod")).toHaveValue("USSAV"));
  });

  it("picks from the list with the arrow keys and Enter when several match", async () => {
    open();
    type("scf-routing-pod", "savannah");
    await screen.findByTestId("scf-routing-pod-opt-USTSA");
    fireEvent.keyDown(screen.getByTestId("scf-routing-pod"), { key: "ArrowDown" });
    fireEvent.keyDown(screen.getByTestId("scf-routing-pod"), { key: "Enter" });
    await waitFor(() => expect(screen.getByTestId("scf-routing-pod")).toHaveValue("USTSA"));
  });

  it("opens the port lookup with the magnifier, on what was typed, and puts the pick in the field", async () => {
    open();
    type("scf-routing-pod", "rotter");
    fireEvent.click(screen.getByTestId("scf-routing-pod-look"));
    expect(await screen.findByText("Select Port")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Port name or LOCODE…")).toHaveValue("rotter");
    await waitFor(() => expect(api.ports.search).toHaveBeenCalledWith(expect.objectContaining({ search: "rotter", offset: 0 })));
    fireEvent.click(await screen.findByRole("button", { name: /NLRTM/ }));
    await waitFor(() => expect(screen.getByTestId("scf-routing-pod")).toHaveValue("NLRTM"));
    expect(screen.queryByText("Select Port")).not.toBeInTheDocument();
  });

  it("still refuses the same port twice and a pair the reference already has", async () => {
    open({ lines: [{ pol: "VNVUT", pod: "NLRTM", label: "VNVUT → NLRTM" }] });
    type("scf-routing-pol", "VNVUT");
    type("scf-routing-pod", "VNVUT");
    expect(await screen.findByTestId("scf-routing-problem")).toHaveTextContent("POL and POD are the same port");
    type("scf-routing-pod", "NLRTM");
    expect(await screen.findByTestId("scf-routing-problem")).toHaveTextContent(/already a routing line/);
    expect(screen.getByTestId("scf-routing-save")).toBeDisabled();
  });
});
