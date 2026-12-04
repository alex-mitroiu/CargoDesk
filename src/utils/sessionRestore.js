// Restoring a stored session when the app opens (the 2026-12-03 sanity test): App.jsx used to delete the stored token on
// ANY failure of GET /api/auth/me, so a server that was restarting, busy at startup (a 502 through Vite's proxy while the
// screening lists synced) or briefly unreachable signed the user out. Only an answer that refuses the session signs out
// now; anything else keeps the token and asks again.

// The server answered and said no: an expired or revoked token (401), an account gone or deactivated (404 from
// /auth/me), any other refusal. A request that never got an answer (no status), a server error (5xx), a timeout (408)
// or a rate limit (429) says nothing about the session.
export const sessionRefused = e => {
  const status = Number(e?.status) || 0;
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
};

// Ask again after 1, 2, 4 and 8 seconds (about 15 seconds behind the loading screen), then every 15 seconds while the
// app says it can't reach the server. The first answer that settles it wins.
export const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000];
export const STEADY_RETRY_MS = 15000;
export const retryDelay = failures => RETRY_DELAYS_MS[failures - 1] ?? STEADY_RETRY_MS;

// me(): the /auth/me call. onUser(user): the session is good. onRefused(error): sign out. onRetrying(error, failures):
// still trying behind the loading screen. onUnreachable(error): the quick retries are used up (show the error screen;
// asking goes on). Returns stop(), which ends the retries (the effect's cleanup).
export function restoreSession({ me, onUser, onRefused, onRetrying, onUnreachable,
  setTimer = setTimeout, clearTimer = clearTimeout }) {
  let stopped = false;
  let timer = null;
  let failures = 0;
  const attempt = () => {
    timer = null;
    Promise.resolve().then(me).then(
      user => { if (!stopped) onUser(user); },
      error => {
        if (stopped) return;
        if (sessionRefused(error)) { onRefused(error); return; }
        failures += 1;
        if (failures <= RETRY_DELAYS_MS.length) onRetrying?.(error, failures);
        else onUnreachable?.(error, failures);
        timer = setTimer(attempt, retryDelay(failures));
      });
  };
  attempt();
  return () => { stopped = true; if (timer !== null) clearTimer(timer); };
}
