"use strict";

// Stopping the whole dev stack (2026-12-16; the user, after Shutdown Dev Server stopped the monolith only: "then we have a bug
// that we are ending up with stale instances again"). `npm run dev` runs the monolith, seven services and Vite under
// concurrently, which keeps the others running when one stops: they held their ports (and the services their databases) until
// someone found the terminal. The Shutdown Dev Server button (POST /api/admin/dev-shutdown) and POST /internal/dev/shutdown?stack=1
// now ask each local service and Vite to stop cleanly (their own POST /internal/dev/shutdown, Vite's /__cargodesk/dev-shutdown,
// vite.config.js), wait until their ports close, and only then stop the monolith. A plain /internal/dev/shutdown still stops
// the monolith alone (CI and the test runners restart it that way). Only loopback addresses are ever called.

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// The processes `npm run dev` starts beside the monolith, at the addresses the monolith uses for them. → [{ name, url, origin }]
// (a service configured somewhere other than this machine is left out).
function stackTargets(env = process.env) {
  const list = [
    ["Document Distribution Service", env.DISTRIBUTION_SERVICE_URL || "http://localhost:3002"],
    ["PDF Render Service", env.PDF_RENDER_SERVICE_URL || "http://localhost:3003"],
    ["Contract Management Service", env.CONTRACT_SERVICE_URL || "http://localhost:3004"],
    ["MDM Service", env.MDM_SERVICE_URL || "http://localhost:3005"],
    ["Screening Service", env.SCREENING_SERVICE_URL || "http://localhost:3006"],
    ["Kanban Service", env.KANBAN_SERVICE_URL || "http://localhost:3007"],
    ["Customer Service", env.CUSTOMER_SERVICE_URL || "http://localhost:3008"],
    ["Vite", env.VITE_DEV_URL || "http://localhost:5173", "/__cargodesk/dev-shutdown"],
  ];
  const out = [];
  for (const [name, base, route = "/internal/dev/shutdown"] of list) {
    let u;
    try { u = new URL(base); } catch { continue; }
    if (LOOPBACK.has(u.hostname)) out.push({ name, url: new URL(route, u.origin).href, origin: u.origin });
  }
  return out;
}

// Asks each target to stop and waits (up to waitMs) until the ones that agreed stop answering. → { stopped, notRunning,
// stillRunning } (names). Not running = nothing answered at its address; still running = it refused (an older build without the
// route) or hadn't stopped in time.
async function stopStack(targets, { fetchImpl = fetch, waitMs = 10000, log = console.log } = {}) {
  const ask = async t => {
    try {
      const r = await fetchImpl(t.url, { method: "POST", signal: AbortSignal.timeout(2500) });
      return { ...t, state: r.ok ? "stopping" : "refused" };
    } catch { return { ...t, state: "absent" }; }
  };
  const asked = await Promise.all(targets.map(ask));
  const answers = async t => {
    try { await fetchImpl(t.origin, { signal: AbortSignal.timeout(700) }); return true; } catch { return false; }
  };
  let waiting = asked.filter(t => t.state === "stopping");
  const until = Date.now() + waitMs;
  while (waiting.length && Date.now() < until) {
    await sleep(250);
    const next = [];
    for (const t of waiting) if (await answers(t)) next.push(t);
    waiting = next;
  }
  const result = {
    stopped: asked.filter(t => t.state === "stopping" && !waiting.includes(t)).map(t => t.name),
    notRunning: asked.filter(t => t.state === "absent").map(t => t.name),
    stillRunning: [...asked.filter(t => t.state === "refused"), ...waiting].map(t => t.name),
  };
  log(`⚓  Dev stack: stopped ${result.stopped.join(", ") || "none"}${result.notRunning.length ? `; not running: ${result.notRunning.join(", ")}` : ""}` +
    `${result.stillRunning.length ? `; STILL RUNNING (stop them in their terminal): ${result.stillRunning.join(", ")}` : ""}`);
  return result;
}

module.exports = { stackTargets, stopStack, LOOPBACK };
