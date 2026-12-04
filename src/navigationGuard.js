// ─── Leaving a page: the editor registry (TKT-OJYO71; validation phase 3, TKT-A5T5YD, 2026-12-04) ───────────────────
// Every editor holding unsaved edits registers here through useUnsavedChanges (src/hooks/useUnsavedChanges.js); a page
// can hold several. Every way out of a page asks the registry first (App.jsx): navigate() (the sidebar, the » bar, the
// top bar, in-page links), Back/Forward and anything else that changes the address (onHash: the command palette), and
// signing out. Each dirty editor is validated and saved, in the order the editors registered; the first one that can't
// be saved keeps the page: it shows its own errors on its fields (reveal) and the caller says why (the user's rule,
// 2026-11-05: valid edits are saved and the user moves on, invalid ones keep the page and say why).
// Closing or reloading the tab can't wait for a save, so the browser's own "Leave site?" warning stands in
// (hasUnsavedChanges, the plan's default 1). Idle sign-out saves what passes and discards the rest: nothing is kept on
// this computer (the user, 2026-12-04, replacing the plan's default 2).
//
// Fields that save themselves when they lose focus (the transport document card, the carrier extensions, a time on the
// Pickup page…) hold at most one unsaved value: the one in the field that still has focus. Leaving takes the focus off
// it first, so it saves the way it always does (Back by keyboard, Alt+→ and the command palette never blur it), and
// waits for every such save still on its way: the field's save reports itself with trackSave.

const editors = new Map(); // key -> { id, label, isDirty(), save(), reveal() }
const saves = new Set();   // saves on their way (trackSave): leaving waits for them
let seq = 0;

// A save a field started on its own (on blur): leaving waits for it, and stays when it answers false. → the promise.
export const trackSave = promise => {
  saves.add(promise);
  const done = () => saves.delete(promise);
  promise.then(done, done);
  return promise;
};

// Takes the focus off a field, so a field that saves when it's left saves now.
const commitFocusedField = () => {
  const el = typeof document !== "undefined" ? document.activeElement : null;
  if (el && el !== document.body && el.matches?.("input, textarea, select, [contenteditable='true']")) el.blur();
};

// → unregister. entry: { label, isDirty: () => boolean, save: () => Promise<{ ok, error? }>, reveal?: () => void }
export const registerEditor = (id, entry) => {
  const key = `${id}#${++seq}`;
  editors.set(key, { id, ...entry });
  return () => { editors.delete(key); };
};

const dirty = e => { try { return !!e.isDirty(); } catch { return false; } };

export const hasUnsavedChanges = () => saves.size > 0 || [...editors.values()].some(dirty);

// The editors holding unsaved edits, by label (for messages and tests).
export const unsavedEditors = () => [...editors.values()].filter(dirty).map(e => e.label);

// { proceed: true, saved: [labels] } when nothing is unsaved or everything saved; { proceed: false, error, label, saved, shown }
// when an editor's edits can't be saved: the caller stays and shows `error`, unless the editor already said why (shown: its
// save answered { ok: false, shown: true }, e.g. the server's refusal it toasted itself).
// keepGoing (idle sign-out, which happens either way): every dirty editor is tried, nothing is revealed, and the ones that
// couldn't be saved come back in `failed` (labels). Their edits go with the page: nothing is kept on this computer (the
// user's decision, 2026-12-04: no local draft, no cache to leak; the database is the only copy).
export const runNavigationGuard = async ({ keepGoing = false } = {}) => {
  const saved = [], failed = [];
  commitFocusedField();
  if (saves.size) {
    const answers = await Promise.all([...saves].map(p => p.catch(() => false)));
    // The field's own save said why (it toasts, as it does when the field is left any other way).
    if (answers.includes(false)) {
      if (!keepGoing) return { proceed: false, label: "", saved, shown: true, error: "a change wasn't saved" };
      failed.push("a field's change");
    }
  }
  for (const e of [...editors.values()]) {
    if (!dirty(e)) continue;
    let r;
    try { r = await e.save(); } catch (err) { r = { ok: false, error: err?.message }; }
    if (!r?.ok) {
      if (keepGoing) { failed.push(e.label || "a change"); continue; }
      try { e.reveal?.(); } catch { /* the message below still says why */ }
      const why = r?.error || "it can't be saved yet";
      return { proceed: false, label: e.label, saved, shown: !!r?.shown, error: e.label ? `${e.label}: ${why}` : why };
    }
    saved.push(e.label);
  }
  return failed.length ? { proceed: false, saved, failed } : { proceed: true, saved };
};

// The open shipment is gone (App.jsx shipmentGone): nothing on its pages can be saved any more, so nothing holds the page.
export const dropAllEditors = () => { editors.clear(); saves.clear(); };
