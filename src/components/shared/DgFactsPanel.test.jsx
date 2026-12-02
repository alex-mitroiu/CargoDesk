import { describe, it, expect } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import DgFactsPanel, { emptyDgFacts, dgFactsFromContainer, dgReadiness } from "./DgFactsPanel";

// The container form's dangerous goods facts (2026-11-24, TKT-L1QKHY, mockup 4623b3c4 screen 1): each of the nine starts
// "Not stated" and the last line says what the booking request would do.
const Host = ({ init = emptyDgFacts(), onValue = () => {} }) => {
  const [v, setV] = useState(init);
  return <DgFactsPanel value={v} onChange={x => { setV(x); onValue(x); }} imoClass="3" properShippingName="PAINT" containerNumber="MSKU0673288" unNumber="1263" />;
};

describe("DgFactsPanel", () => {
  it("starts with nine facts to state and the booking refused, naming them", () => {
    render(<Host />);
    expect(screen.getByTestId("dg-facts-count").textContent).toBe("9 to state");
    expect(screen.getByTestId("dg-readiness").textContent).toMatch(/Booking request: refused.*container MSKU0673288 needs a yes or no for marine pollutant/);
  });
  it("answering all nine makes it ready, with the class's soft gaps as a warning", () => {
    let last = null;
    render(<Host onValue={v => { last = v; }} />);
    fireEvent.click(screen.getByTestId("dg-fact-marinePollutant-yes"));
    for (const k of ["limitedQuantity", "exceptedQuantity", "salvagePackings", "emptyUncleanedResidue", "waste", "hot", "competentAuthorityApprovalRequired", "reportableQuantity"])
      fireEvent.click(screen.getByTestId(`dg-fact-${k}-no`));
    expect(screen.getByTestId("dg-facts-count").textContent).toBe("all stated");
    expect(last.marinePollutant).toBe(true);
    expect(last.waste).toBe(false);
    // Class 3 with no flash point and no packing group: sent, with a warning.
    expect(screen.getByTestId("dg-readiness").textContent).toMatch(/Booking request: ready.*has no flash point \(class 3\), packing group \(class 3\)/);
    fireEvent.click(screen.getByTestId("dg-pg-2"));
    fireEvent.change(document.getElementById("ctr-dg-flash-point"), { target: { value: "5" } });
    expect(screen.getByTestId("dg-readiness").textContent).toMatch(/Nothing missing/);
    expect(last.packingGroup).toBe(2);
  });
  it("takes the goods' net weight, kept as text until the server reads it (DCSA netWeight; CMA CGM requires it)", () => {
    let last = null;
    render(<Host init={dgFactsFromContainer({ netWeightKg: 305.3 })} onValue={v => { last = v; }} />);
    const nw = document.getElementById("ctr-dg-net-weight");
    expect(nw.value).toBe("305.3");
    fireEvent.change(nw, { target: { value: "412,5" } });
    expect(last.netWeightKg).toBe("412,5");
    fireEvent.change(nw, { target: { value: "12kg" } });
    expect(last.netWeightKg).toBe("412,5");
    expect(emptyDgFacts().netWeightKg).toBe("");
  });
  it("asks for the approval reference only when approval is required", () => {
    render(<Host />);
    expect(document.getElementById("ctr-dg-approval")).toBeNull();
    fireEvent.click(screen.getByTestId("dg-fact-competentAuthorityApprovalRequired-yes"));
    expect(document.getElementById("ctr-dg-approval")).not.toBeNull();
  });
  it("reads a container's stored facts and says a bad value plainly", () => {
    const v = dgFactsFromContainer({ packingGroup: 3, flashPointC: 38, emsNumber: "F-E S-E" });
    expect(v.flashPointC).toBe("38");
    expect(dgReadiness({ ...v, emsNumber: "X" }).text).toMatch(/EmS is the fire and spillage schedules/);
  });
});
