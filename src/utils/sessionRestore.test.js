import { describe, it, expect, vi } from "vitest";
import { sessionRefused, retryDelay, restoreSession, RETRY_DELAYS_MS, STEADY_RETRY_MS } from "./sessionRestore";

const failure = status => Object.assign(new Error(`HTTP ${status}`), status ? { status } : {});

describe("sessionRefused: only an answer that refuses the session signs out", () => {
  it("refuses on 401, 403 and 404 (an expired or revoked token, an account gone or inactive)", () => {
    for (const s of [401, 403, 404, 400]) expect(sessionRefused(failure(s))).toBe(true);
  });
  it("does not refuse when no answer came, on a server error, a timeout or a rate limit", () => {
    for (const s of [0, 500, 502, 503, 504, 408, 429]) expect(sessionRefused(failure(s))).toBe(false);
    expect(sessionRefused(new Error("Network error — check your connection and try again"))).toBe(false);
    expect(sessionRefused(undefined)).toBe(false);
  });
});

describe("retryDelay", () => {
  it("asks again after 1, 2, 4 and 8 seconds, then every 15 seconds", () => {
    expect([1, 2, 3, 4, 5, 9].map(retryDelay)).toEqual([...RETRY_DELAYS_MS, STEADY_RETRY_MS, STEADY_RETRY_MS]);
  });
});

describe("restoreSession", () => {
  const run = me => {
    const calls = { user: [], refused: [], retrying: [], unreachable: [] };
    const stop = restoreSession({
      me,
      onUser: u => calls.user.push(u),
      onRefused: e => calls.refused.push(e.status),
      onRetrying: (e, n) => calls.retrying.push(n),
      onUnreachable: (e, n) => calls.unreachable.push(n),
    });
    return { calls, stop };
  };

  it("hands over the user on the first answer", async () => {
    const { calls } = run(vi.fn().mockResolvedValue({ id: "USR-1" }));
    await vi.waitFor(() => expect(calls.user).toEqual([{ id: "USR-1" }]));
    expect(calls.retrying).toEqual([]);
  });

  it("signs out on a refusal without asking again", async () => {
    const me = vi.fn().mockRejectedValue(failure(401));
    const { calls } = run(me);
    await vi.waitFor(() => expect(calls.refused).toEqual([401]));
    expect(me).toHaveBeenCalledTimes(1);
  });

  it("retries a server it can't reach, says so after the quick retries, and recovers when it answers", async () => {
    vi.useFakeTimers();
    try {
      const me = vi.fn().mockRejectedValue(failure(502));
      const { calls } = run(me);
      await vi.advanceTimersByTimeAsync(0);
      expect(calls.retrying).toEqual([1]);
      await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000 + 8000);
      expect(calls.retrying).toEqual([1, 2, 3, 4]);
      expect(calls.unreachable).toEqual([5]);
      expect(me).toHaveBeenCalledTimes(5);
      me.mockResolvedValue({ id: "USR-1" });
      await vi.advanceTimersByTimeAsync(STEADY_RETRY_MS);
      expect(calls.user).toEqual([{ id: "USR-1" }]);
      expect(calls.refused).toEqual([]);
      await vi.advanceTimersByTimeAsync(STEADY_RETRY_MS * 3);
      expect(me).toHaveBeenCalledTimes(6);
    } finally { vi.useRealTimers(); }
  });

  it("a refusal after retries still signs out (the server came back and the token had expired)", async () => {
    vi.useFakeTimers();
    try {
      const me = vi.fn().mockRejectedValueOnce(failure(0)).mockRejectedValueOnce(failure(401));
      const { calls } = run(me);
      await vi.advanceTimersByTimeAsync(1000);
      expect(calls.retrying).toEqual([1]);
      expect(calls.refused).toEqual([401]);
    } finally { vi.useRealTimers(); }
  });

  it("stop() ends the retries and drops a late answer (the effect's cleanup, StrictMode's second run)", async () => {
    vi.useFakeTimers();
    try {
      const me = vi.fn().mockRejectedValue(failure(503));
      const { calls, stop } = run(me);
      await vi.advanceTimersByTimeAsync(0);
      stop();
      await vi.advanceTimersByTimeAsync(60000);
      expect(me).toHaveBeenCalledTimes(1);
      expect(calls.unreachable).toEqual([]);
    } finally { vi.useRealTimers(); }
  });
});
