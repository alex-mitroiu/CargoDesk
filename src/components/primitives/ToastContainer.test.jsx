import { describe, it, expect, afterEach } from "vitest";
import { render, screen, act, cleanup } from "@testing-library/react";
import ToastContainer from "./ToastContainer";
import { toast } from "../../toast";

// Several requests failing for one reason (a shipment deleted while open, 2026-11-17) used to stack identical toasts;
// the same message again now adds to the toast already showing.
describe("ToastContainer", () => {
  afterEach(() => cleanup());

  it("shows the same message once, counting the repeats", () => {
    render(<ToastContainer />);
    act(() => { for (let i = 0; i < 5; i++) toast.error("Shipment SHP-GJ4BGQ wasn't found."); });
    expect(screen.getAllByText(/Shipment SHP-GJ4BGQ wasn't found\./)).toHaveLength(1);
    expect(screen.getByTestId("toast-repeat")).toHaveTextContent("×5");
  });

  it("keeps different messages, and the same words of another kind, apart", () => {
    render(<ToastContainer />);
    act(() => { toast.error("A"); toast.error("B"); toast.warning("A"); });
    expect(screen.getAllByText("A")).toHaveLength(2);
    expect(screen.getByText("B")).toBeInTheDocument();
    expect(screen.queryByTestId("toast-repeat")).toBeNull();
  });
});
