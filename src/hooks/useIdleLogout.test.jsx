import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import useIdleLogout from "./useIdleLogout";
import { TOKEN_KEY } from "../api";

// Idle sign-out (src/hooks/useIdleLogout.js). The session ends at the timeout, not at the next 15-second check: activity
// that comes in after the timeout but before a check (a laptop waking from sleep, a background tab whose timers the browser
// slowed) signs out instead of writing a fresh time and keeping the session open (fixed 2026-12-21).

const ACTIVITY_KEY = "cargodesk_last_activity";
const MINUTE = 60_000;
const START = new Date("2026-12-21T09:00:00Z").getTime();

const mount = (onIdle, timeoutMinutes = 30) =>
  renderHook(props => useIdleLogout(props), { initialProps: { enabled: true, timeoutMinutes, onIdle } });
const move = () => act(() => { document.dispatchEvent(new Event("mousemove")); });
const later = ms => act(() => { vi.advanceTimersByTime(ms); });
// The computer slept, or the tab sat in the background with its timers held back: the clock moves on, no check ran.
const sleep = ms => vi.setSystemTime(Date.now() + ms);
const lastActivity = () => Number(localStorage.getItem(ACTIVITY_KEY));

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => { vi.useRealTimers(); });

describe("useIdleLogout: the timeout", () => {
  it("a fresh sign-in counts as activity, so an old time from an earlier session doesn't sign out at once", () => {
    localStorage.setItem(ACTIVITY_KEY, String(START - 5 * 60 * MINUTE));
    const onIdle = vi.fn();
    mount(onIdle);
    expect(lastActivity()).toBe(START);
    later(15_000);
    expect(onIdle).not.toHaveBeenCalled();
  });

  it("the 15-second check signs out once the timeout has passed with no activity", () => {
    const onIdle = vi.fn();
    mount(onIdle);
    later(29 * MINUTE);
    expect(onIdle).not.toHaveBeenCalled();
    later(MINUTE + 15_000);
    expect(onIdle).toHaveBeenCalledTimes(1);
    expect(onIdle).toHaveBeenCalledWith();
  });

  it("activity before the timeout keeps the session open", () => {
    const onIdle = vi.fn();
    mount(onIdle);
    later(20 * MINUTE);
    move();
    expect(lastActivity()).toBe(START + 20 * MINUTE);
    later(20 * MINUTE);
    expect(onIdle).not.toHaveBeenCalled();
  });

  it("activity in another tab keeps this one open too (the time is shared)", () => {
    const onIdle = vi.fn();
    mount(onIdle);
    later(25 * MINUTE);
    localStorage.setItem(ACTIVITY_KEY, String(Date.now())); // the other tab writes
    later(20 * MINUTE);
    expect(onIdle).not.toHaveBeenCalled();
  });
});

describe("useIdleLogout: activity after the timeout", () => {
  it("signs out at once instead of keeping the session open, and writes no fresh time", () => {
    const onIdle = vi.fn();
    mount(onIdle);
    sleep(45 * MINUTE);
    move();
    expect(onIdle).toHaveBeenCalledTimes(1);
    expect(lastActivity()).toBe(START);
    later(15_000); // the check, when it comes round, doesn't sign out a second time
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("counts from the last activity anywhere: a tab idle for an hour stays open while another tab is in use", () => {
    const onIdle = vi.fn();
    mount(onIdle);
    sleep(60 * MINUTE);
    localStorage.setItem(ACTIVITY_KEY, String(Date.now() - 2 * MINUTE)); // the other tab, two minutes ago
    move();
    expect(onIdle).not.toHaveBeenCalled();
    expect(lastActivity()).toBe(Date.now());
  });

  it("further activity while the sign-out is under way doesn't call it again", () => {
    const onIdle = vi.fn();
    mount(onIdle);
    sleep(31 * MINUTE);
    move();
    move();
    act(() => { document.dispatchEvent(new Event("keydown")); });
    expect(onIdle).toHaveBeenCalledTimes(1);
  });
});

describe("useIdleLogout: coming back to the tab", () => {
  it("a tab that becomes visible again checks at once", () => {
    const onIdle = vi.fn();
    mount(onIdle);
    sleep(40 * MINUTE);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("a window that gets the focus back checks at once", () => {
    const onIdle = vi.fn();
    mount(onIdle);
    sleep(40 * MINUTE);
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("coming back before the timeout doesn't sign out", () => {
    const onIdle = vi.fn();
    mount(onIdle);
    sleep(10 * MINUTE);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("focus")); });
    expect(onIdle).not.toHaveBeenCalled();
  });
});

describe("useIdleLogout: switched off and cleaned up", () => {
  it("signed out (enabled false), activity and checks do nothing", () => {
    const onIdle = vi.fn();
    renderHook(() => useIdleLogout({ enabled: false, timeoutMinutes: 30, onIdle }));
    sleep(60 * MINUTE);
    move();
    later(15_000);
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(onIdle).not.toHaveBeenCalled();
  });

  it("after unmounting, nothing is listening any more", () => {
    const onIdle = vi.fn();
    const { unmount } = mount(onIdle);
    unmount();
    sleep(60 * MINUTE);
    move();
    act(() => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("focus")); });
    later(15_000);
    expect(onIdle).not.toHaveBeenCalled();
  });
});

describe("useIdleLogout: another tab signed out for inactivity", () => {
  const tokenCleared = () => act(() => { window.dispatchEvent(new StorageEvent("storage", { key: TOKEN_KEY, newValue: null })); });

  it("this tab follows, as a broadcast", () => {
    const onIdle = vi.fn();
    mount(onIdle);
    localStorage.setItem("cargodesk_logout_reason", "inactivity");
    tokenCleared();
    expect(onIdle).toHaveBeenCalledWith({ broadcastOnly: true });
  });

  it("a plain sign-out or a 401 in another tab isn't taken for inactivity", () => {
    const onIdle = vi.fn();
    mount(onIdle);
    tokenCleared();
    expect(onIdle).not.toHaveBeenCalled();
  });
});
