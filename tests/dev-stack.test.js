/**
 * Stopping the whole dev stack (lib/dev-stack.js, 2026-12-16; the user: "then we have a bug that we are ending up with stale
 * instances again"): which local processes Shutdown Dev Server asks to stop, and how it waits for them. No CargoDesk server is
 * needed: the services are stood in for by small HTTP servers in this process (one stops when asked, one refuses as an older
 * build without the route does, one never stops, one isn't there).
 *
 * Usage:   node tests/dev-stack.test.js
 */

import http from "node:http";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { stackTargets, stopStack } = require("../lib/dev-stack.js");
let passed = 0, failed = 0;
function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}
const listen = handler => new Promise(r => { const s = http.createServer(handler); s.listen(0, "127.0.0.1", () => r(s)); });
const target = (name, server, route = "/internal/dev/shutdown") =>
  ({ name, url: `http://127.0.0.1:${server.address().port}${route}`, origin: `http://127.0.0.1:${server.address().port}` });

(async () => {
  try {
    console.log("\nWhich processes it asks");
    const all = stackTargets({});
    assert("the seven services and Vite at their dev addresses", all.length === 8 && all[0].url === "http://localhost:3002/internal/dev/shutdown"
      && all[7].name === "Vite" && all[7].url === "http://localhost:5173/__cargodesk/dev-shutdown", JSON.stringify(all.map(t => t.url)));
    const remote = stackTargets({ CONTRACT_SERVICE_URL: "https://contracts.example.com", MDM_SERVICE_URL: "not a url", KANBAN_SERVICE_URL: "http://127.0.0.1:4107" });
    assert("a service on another machine, or with no readable address, is never called", remote.length === 6 && !remote.some(t => /example|not a url/.test(t.url))
      && remote.some(t => t.url === "http://127.0.0.1:4107/internal/dev/shutdown"), JSON.stringify(remote.map(t => t.url)));

    console.log("\nHow it stops them");
    const stops = await listen((req, res) => {
      if (req.method === "POST" && req.url === "/internal/dev/shutdown") { res.end('{"ok":true}'); setTimeout(() => { stops.close(); stops.closeAllConnections?.(); }, 300); }
      else res.end("up");
    });
    const refuses = await listen((req, res) => { res.statusCode = 401; res.end("token required"); });
    const gone = await listen(() => {});
    const goneTarget = target("Gone", gone);
    await new Promise(r => gone.close(r));
    const lines = [];
    const r1 = await stopStack([target("Stops", stops), target("Refuses", refuses), goneTarget], { waitMs: 3000, log: l => lines.push(l) });
    assert("the one that agreed is waited for until its port closes: stopped", JSON.stringify(r1.stopped) === '["Stops"]', JSON.stringify(r1));
    assert("one answering without stopping (an older build) is still running", JSON.stringify(r1.stillRunning) === '["Refuses"]', JSON.stringify(r1));
    assert("nothing at an address: not running", JSON.stringify(r1.notRunning) === '["Gone"]', JSON.stringify(r1));
    assert("the log line names what is still running", /STILL RUNNING.*Refuses/.test(lines[0] || ""), lines[0]);

    const stays = await listen((req, res) => res.end('{"ok":true}'));
    const t0 = Date.now();
    const r2 = await stopStack([target("Stays", stays)], { waitMs: 800, log: () => {} });
    assert("one that agrees but never stops: waited for up to the limit, then still running", JSON.stringify(r2.stillRunning) === '["Stays"]'
      && Date.now() - t0 >= 700 && Date.now() - t0 < 4000, `${JSON.stringify(r2)} after ${Date.now() - t0} ms`);
    refuses.close(); stays.close(); stays.closeAllConnections?.(); refuses.closeAllConnections?.();
  } catch (e) {
    console.error("Fatal:", e.stack || e.message);
    failed++;
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
