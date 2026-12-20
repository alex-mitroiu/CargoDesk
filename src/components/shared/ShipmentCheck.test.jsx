import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import ShipmentCheckSummary, { CheckMark, FieldProblem, pageKeyOf, focusCheckField, refusalFrom, CheckCountPill, goToCheckProblem, requestCheckFocus } from "./ShipmentCheck";

// Re-check on open (validation phase 4): what the summary under the shipment header says, and where it links, for a
// shipment whose saved data no longer passes today's rules (GET /api/shipments/:id/check). Problems as the server answers.
const shipment = { id: "SHP-AQ1FIM" };
const P = {
  emo: { field: "emoOfficeId", rule: "office-inactive", page: "Parties & Offices", message: "The export office (EMO) Verify Entity Office A is no longer active: pick an active one" },
  shipper: { field: "shipperId", rule: "required", page: "Parties & Offices", message: "The shipper is missing" },
  incoterm: { field: "incoterm", rule: "required", page: "Conditions", message: "The Incoterm is missing" },
  route: { field: "route", rule: "route-handover", page: "Contracts & Schedules", message: "The sea leg ends at USNYC, but leg 2 starts at SGSIN", legIndex: 1 },
};
const check = (...problems) => ({ shipmentId: shipment.id, locked: false, checkedAt: "2026-12-04T09:00:00Z", problems });

afterEach(() => cleanup());

describe("ShipmentCheckSummary", () => {
  it("maps the server's page names to the app's pages", () => {
    expect(pageKeyOf("Parties & Offices")).toBe("shipment-parties");
    expect(pageKeyOf("Conditions")).toBe("shipment-conditions");
    expect(pageKeyOf("Contracts & Schedules")).toBe("shipment-schedules");
  });

  it("on the page that fixes them: how many, each a link to its field, and a line for the other pages", () => {
    const onNavigate = vi.fn();
    render(<ShipmentCheckSummary check={check(P.emo, P.shipper, P.incoterm, P.route)} shipment={shipment} page="shipment-parties" onNavigate={onNavigate} />);
    expect(screen.getByText("This shipment no longer passes 2 checks")).toBeTruthy();
    expect(screen.getByTestId("shipment-check-problem-emoOfficeId").textContent).toContain("is no longer active");
    expect(screen.getByTestId("shipment-check-problem-shipperId").textContent).toContain("SHOW ›");
    expect(screen.queryByTestId("shipment-check-problem-incoterm")).toBeNull();
    const elsewhere = screen.getByTestId("shipment-check-elsewhere").textContent;
    expect(elsewhere).toContain("Conditions (1 check)");
    expect(elsewhere).toContain("Contracts & Schedules (1 check)");
    fireEvent.click(screen.getByTestId("shipment-check-page-shipment-conditions"));
    expect(onNavigate).toHaveBeenCalledWith("shipment-conditions");
  });

  it("says nothing on a page with none of the problems, and nothing for a locked shipment", () => {
    const { container, rerender } = render(<ShipmentCheckSummary check={check(P.incoterm)} shipment={shipment} page="shipment-containers" />);
    expect(container.textContent).toBe("");
    rerender(<ShipmentCheckSummary check={{ ...check(P.shipper), locked: true }} shipment={shipment} page="shipment-parties" />);
    expect(container.textContent).toBe("");
  });

  it("after a save the rules refused: every problem, the other pages' as links to fix them there", () => {
    const onNavigate = vi.fn();
    render(<ShipmentCheckSummary check={check(P.shipper, P.route)} shipment={shipment} page="shipment-conditions" refusal={{ at: 1 }} onNavigate={onNavigate} />);
    expect(screen.getByTestId("shipment-check-summary").getAttribute("data-state")).toBe("refused");
    expect(screen.getByText("This change can't be saved yet")).toBeTruthy();
    expect(screen.getByText(/a save that fixes one goes through/)).toBeTruthy();
    const link = screen.getByTestId("shipment-check-problem-shipperId");
    expect(link.textContent).toContain("Parties & Offices ›");
    expect(link.textContent).toContain("FIX IT THERE ›");
    fireEvent.click(link);
    expect(onNavigate).toHaveBeenCalledWith("shipment-parties");
  });

  // Audit A1 (2026-12-04): a change refused for a problem it adds (clearing the Incoterm on a shipment that passes) isn't a
  // "fix these first": fixing the others wouldn't let it through, and the saved shipment may have nothing to list.
  it("only the server's \"has problems to fix first\" refusal turns the summary into a list to fix first", () => {
    const fixFirst = { code: "VALIDATION", body: { problems: [{ ...P.shipper, added: false }] } };
    const adds = { code: "VALIDATION", body: { problems: [{ ...P.incoterm, added: true }, { ...P.shipper, added: false }] } };
    expect(refusalFrom(fixFirst, "SHP-AQ1FIM")).toMatchObject({ shipmentId: "SHP-AQ1FIM" });
    expect(refusalFrom(adds, "SHP-AQ1FIM")).toBeNull();
    expect(refusalFrom({ code: "ACTIVE_ITEMS" }, "SHP-AQ1FIM")).toBeNull();
  });

  it("a refusal with nothing to list shows nothing", () => {
    const { container } = render(<ShipmentCheckSummary check={check()} shipment={shipment} page="shipment-conditions" refusal={{ at: 1 }} />);
    expect(container.textContent).toBe("");
  });

  it("says so once the page's last problem is fixed", () => {
    const { rerender } = render(<ShipmentCheckSummary check={check(P.incoterm)} shipment={shipment} page="shipment-conditions" />);
    rerender(<ShipmentCheckSummary check={check()} shipment={shipment} page="shipment-conditions" />);
    expect(screen.getByTestId("shipment-check-cleared").textContent).toContain("SHP-AQ1FIM passes every check again");
  });
});

describe("CheckMark and FieldProblem", () => {
  it("marks the element holding the field, with the reason under it; a clean field is left as it is", () => {
    render(<>
      <CheckMark fields={["shipperId"]} check={check(P.shipper)} testId="mark-shipper"><span>Shipper —</span></CheckMark>
      <CheckMark fields={["consigneeId"]} check={check(P.shipper)} testId="mark-consignee"><span>Consignee Harbor Point Retail Inc</span></CheckMark>
    </>);
    expect(screen.getByTestId("mark-shipper").getAttribute("data-check-state")).toBe("problem");
    expect(screen.getByTestId("mark-shipper-problem").textContent).toBe("The shipper is missing");
    expect(screen.getByTestId("mark-consignee").getAttribute("data-check-state")).toBe("ok");
    expect(screen.queryByTestId("mark-consignee-problem")).toBeNull();
  });

  it("the summary's link finds the field and moves the focus to its control", () => {
    render(<CheckMark fields={["pol", "route"]} check={check(P.route)} testId="mark-route"><button type="button">✎ Edit route</button></CheckMark>);
    expect(focusCheckField("route")).toBe(true);
    expect(document.activeElement.textContent).toBe("✎ Edit route");
    expect(focusCheckField("incoterm")).toBe(false);
  });

  it("in a dialog, the reason shows until the field is filled", () => {
    const { rerender } = render(<FieldProblem problem={P.incoterm} show testId="fp" />);
    expect(screen.getByTestId("fp").textContent).toBe("The Incoterm is missing");
    rerender(<FieldProblem problem={P.incoterm} show={false} testId="fp" />);
    expect(screen.queryByTestId("fp")).toBeNull();
  });
});

// Validation phase 5 (dependants, §8.74): the header's count and the links from outside the summary (the bell) only point at the field.
describe("the header's count and the links to a field", () => {
  afterEach(() => requestCheckFocus(null));

  it("shows how many things to fix, nothing when the shipment passes or is locked", () => {
    const { rerender } = render(<CheckCountPill check={check(P.emo, P.incoterm)} page="shipment-parties" onNavigate={vi.fn()} />);
    expect(screen.getByTestId("shipment-header-to-fix").textContent).toBe("! 2 TO FIX");
    rerender(<CheckCountPill check={check()} page="shipment-parties" onNavigate={vi.fn()} />);
    expect(screen.queryByTestId("shipment-header-to-fix")).toBeNull();
    rerender(<CheckCountPill check={{ ...check(P.emo), locked: true }} page="shipment-parties" onNavigate={vi.fn()} />);
    expect(screen.queryByTestId("shipment-header-to-fix")).toBeNull();
  });

  it("opens the first problem's page, and the summary there takes the field", () => {
    const onNavigate = vi.fn();
    render(<CheckCountPill check={check(P.incoterm, P.emo)} page="shipment-parties" onNavigate={onNavigate} />);
    fireEvent.click(screen.getByTestId("shipment-header-to-fix"));
    expect(onNavigate).toHaveBeenCalledWith("shipment-conditions");
  });

  it("a problem on the page on screen is focused there, without opening a page", () => {
    const onNavigate = vi.fn();
    render(<CheckMark fields={["emoOfficeId"]} check={check(P.emo)} testId="emo-box"><input aria-label="EMO" /></CheckMark>);
    goToCheckProblem(P.emo, "shipment-parties", onNavigate);
    expect(onNavigate).not.toHaveBeenCalled();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("EMO");
  });
});
