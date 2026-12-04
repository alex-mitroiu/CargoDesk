import { useEffect, useRef } from "react";
import { registerEditor } from "../navigationGuard";

// An editor's unsaved edits, known to every way out of the page (src/navigationGuard.js; validation phase 3,
// TKT-A5T5YD). Leaving runs save() when isDirty: it validates and saves as the editor's own Save button does, and answers
// { ok: true } or { ok: false, error } (the reason in words, the same one the editor's Save shows). On a refusal the
// page stays and reveal() puts the editor in view with its errors on the fields.
//
// id: a stable name for the editor ("conditions", "vgm-details"); label: what the user calls it ("Conditions"), used in
// the message when it can't be saved; isDirty: a boolean or a function; enabled: false while the editor isn't open.
// The latest isDirty/save/reveal are always the ones called (kept in a ref), so they can close over current state.
export default function useUnsavedChanges({ id, label, isDirty, save, reveal, enabled = true }) {
  const ref = useRef(null);
  ref.current = { label, isDirty, save, reveal };
  useEffect(() => {
    if (!enabled) return undefined;
    return registerEditor(id, {
      get label() { return ref.current.label; },
      isDirty: () => (typeof ref.current.isDirty === "function" ? ref.current.isDirty() : !!ref.current.isDirty),
      save: () => ref.current.save(),
      reveal: () => ref.current.reveal?.(),
    });
  }, [id, enabled]);
}

// Scrolls an editor's element into view and moves focus into it (the first field marked invalid, else the first field),
// for reveal(). The page stays where the problem is, as the approved mockup shows (2026-11-06).
export const revealElement = el => {
  if (!el) return;
  el.scrollIntoView?.({ block: "center", behavior: "smooth" });
  const field = el.querySelector?.('[aria-invalid="true"]') || el.querySelector?.("input, select, textarea");
  field?.focus?.({ preventScroll: true });
};
