import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { useState } from "react";
import { registerEditor, runNavigationGuard, hasUnsavedChanges, unsavedEditors, dropAllEditors, trackSave } from "./navigationGuard";
import useUnsavedChanges from "./hooks/useUnsavedChanges";

// Leaving a page asks every editor with unsaved edits (validation phase 3, TKT-A5T5YD): valid edits are saved and the
// user moves on; the first editor that can't be saved keeps the page, shows its errors (reveal) and says why.
describe("the editor registry", () => {
  beforeEach(() => { cleanup(); dropAllEditors(); });

  it("lets the user go when nothing is unsaved", async () => {
    registerEditor("a", { label: "Conditions", isDirty: () => false, save: vi.fn() });
    expect(hasUnsavedChanges()).toBe(false);
    expect(await runNavigationGuard()).toEqual({ proceed: true, saved: [] });
  });

  it("saves every editor with unsaved edits, in the order they registered, and only those", async () => {
    const order = [];
    registerEditor("a", { label: "Conditions", isDirty: () => true, save: async () => { order.push("a"); return { ok: true }; } });
    const clean = vi.fn();
    registerEditor("b", { label: "Notes", isDirty: () => false, save: clean });
    registerEditor("c", { label: "VGM", isDirty: () => true, save: async () => { order.push("c"); return { ok: true }; } });
    expect(unsavedEditors()).toEqual(["Conditions", "VGM"]);
    expect(await runNavigationGuard()).toEqual({ proceed: true, saved: ["Conditions", "VGM"] });
    expect(order).toEqual(["a", "c"]);
    expect(clean).not.toHaveBeenCalled();
  });

  it("stops at the first editor that can't be saved: it shows its errors, the page stays, and the message says which and why", async () => {
    const reveal = vi.fn(), later = vi.fn();
    registerEditor("a", { label: "Conditions", isDirty: () => true, save: async () => ({ ok: true }) });
    registerEditor("b", { label: "VGM", isDirty: () => true, reveal,
      save: async () => ({ ok: false, error: "a VGM method is required before marking VGM as Submitted" }) });
    registerEditor("c", { label: "Notes", isDirty: () => true, save: later });
    const r = await runNavigationGuard();
    expect(r).toEqual({ proceed: false, label: "VGM", saved: ["Conditions"], shown: false,
      error: "VGM: a VGM method is required before marking VGM as Submitted" });
    expect(reveal).toHaveBeenCalledOnce();
    expect(later).not.toHaveBeenCalled();
  });

  it("treats a save that throws as refused, with the error's own words", async () => {
    registerEditor("a", { label: "Parties", isDirty: () => true, save: async () => { throw new Error("Consignee is required"); } });
    expect(await runNavigationGuard()).toMatchObject({ proceed: false, error: "Parties: Consignee is required" });
  });

  it("idle sign-out (keepGoing) tries every editor, saves what passes, reveals nothing and lists what goes (nothing is kept)", async () => {
    const stored = () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    const before = stored();
    const reveal = vi.fn(), later = vi.fn(async () => ({ ok: true }));
    registerEditor("a", { label: "Container form", isDirty: () => true, reveal, save: async () => ({ ok: false, error: "container number incomplete" }) });
    registerEditor("b", { label: "VGM details", isDirty: () => true, save: later });
    registerEditor("c", { label: "New shipment", isDirty: () => true, save: async () => { throw new Error("missing required fields"); } });
    expect(await runNavigationGuard({ keepGoing: true })).toEqual({ proceed: false, saved: ["VGM details"], failed: ["Container form", "New shipment"] });
    expect(later).toHaveBeenCalledOnce();
    expect(reveal).not.toHaveBeenCalled();
    expect(stored()).toBe(before); // nothing written to this computer
  });

  it("forgets an editor once it unregisters", async () => {
    const off = registerEditor("a", { label: "Conditions", isDirty: () => true, save: async () => ({ ok: false, error: "x" }) });
    expect(hasUnsavedChanges()).toBe(true);
    off();
    expect(hasUnsavedChanges()).toBe(false);
    expect((await runNavigationGuard()).proceed).toBe(true);
  });
});

// A field that saves itself when it's left (the transport document card, the carrier extensions, a Pickup time…) holds
// its one unsaved value while it has focus: leaving takes the focus off it, so it saves, and waits for that save.
describe("fields that save when they're left", () => {
  beforeEach(() => { cleanup(); dropAllEditors(); });

  function PlaceOfIssue({ onSave }) {
    const [v, setV] = useState("");
    return <input aria-label="Place of B/L issue" value={v} onChange={e => setV(e.target.value)} onBlur={() => trackSave(onSave(v))} />;
  }

  it("takes the focus off the field, so it saves, and waits for the save before letting the user go", async () => {
    let finish;
    const onSave = vi.fn(() => new Promise(r => { finish = r; }));
    const { getByLabelText } = render(<PlaceOfIssue onSave={onSave} />);
    const input = getByLabelText("Place of B/L issue");
    input.focus();
    fireEvent.change(input, { target: { value: "NLRTM" } });
    const leaving = runNavigationGuard();
    expect(onSave).toHaveBeenCalledWith("NLRTM");
    expect(hasUnsavedChanges()).toBe(true); // a save on its way: the tab's close warning stands
    let done = false;
    leaving.then(() => { done = true; });
    await Promise.resolve();
    expect(done).toBe(false);
    finish(true);
    expect(await leaving).toEqual({ proceed: true, saved: [] });
    expect(hasUnsavedChanges()).toBe(false);
  });

  it("keeps the page when that save is refused (the field already said why)", async () => {
    const { getByLabelText } = render(<PlaceOfIssue onSave={async () => false} />);
    const input = getByLabelText("Place of B/L issue");
    input.focus();
    fireEvent.change(input, { target: { value: "XXXXX" } });
    expect(await runNavigationGuard()).toMatchObject({ proceed: false, shown: true });
  });

  it("a save the field started earlier (clicking » blurs it first) is waited for too", async () => {
    let finish;
    trackSave(new Promise(r => { finish = r; }));
    const leaving = runNavigationGuard();
    finish(true);
    expect((await leaving).proceed).toBe(true);
  });
});

describe("useUnsavedChanges", () => {
  beforeEach(() => { cleanup(); dropAllEditors(); });

  function Editor({ enabled = true, onSave }) {
    const [value] = useState("CIF");
    useUnsavedChanges({ id: "conditions", label: "Conditions", enabled, isDirty: value !== "FOB", save: () => onSave(value) });
    return null;
  }

  it("registers while mounted and enabled, with the latest state, and unregisters on unmount", async () => {
    const onSave = vi.fn(async v => ({ ok: v === "CIF" }));
    const { unmount } = render(<Editor onSave={onSave} />);
    expect(unsavedEditors()).toEqual(["Conditions"]);
    expect(await runNavigationGuard()).toEqual({ proceed: true, saved: ["Conditions"] });
    expect(onSave).toHaveBeenCalledWith("CIF");
    unmount();
    expect(hasUnsavedChanges()).toBe(false);
  });

  it("doesn't register while the editor isn't open", () => {
    render(<Editor enabled={false} onSave={vi.fn()} />);
    expect(hasUnsavedChanges()).toBe(false);
  });
});
