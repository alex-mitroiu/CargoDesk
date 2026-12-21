import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import http from "http";

// Every /api request is piped straight to the monolith instead of going through Vite's own proxy
// (2026-10-10). Vite 5.4's proxy hung on large responses: the app's startup GET /api/shipments
// (~1.2 MB) stalled about three times in four, leaving the app on "Connecting to database…",
// while the same request direct to :3001 or through a plain pipe never did. When the upstream
// connection broke after the headers were out, Vite never ended the response, so the browser
// waited forever. This pipe also covers the large-body upload it was first added for
// (/api/sanctions/import-csv). The Host header is passed through unchanged, so links the server
// builds from it (password reset, invites, share links) point at the dev frontend, not :3001.
// /ws (WebSocket) stays on Vite's proxy.
// The preview server (vite preview, the built app) has the same pipe since 2026-12-21: CI's Cypress jobs test the built app,
// and /ws reaches the monolith there too (preview.proxy defaults to server.proxy).
//
// root: on Windows, a working directory with a lower-case drive letter (c:…, as a VS Code terminal opens in) made every
// vite build fail with "[vite:html-inline-proxy] … No matching HTML proxy module found" (index.html's inline <style>); with
// C:… it built (found 2026-12-04, first taken for an intermittent failure). The project root is given with the drive
// letter in capitals, so the build works from either.
const root = process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase());
function apiPassthrough(req, res, next) {
  if (!/^\/api(\/|\?|$)/.test(req.url)) return next();
  const proxyReq = http.request(
    { hostname: "localhost", port: 3001, path: req.url, method: req.method, headers: req.headers },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode, proxyRes.headers);
      proxyRes.pipe(res);
      // A break mid-body must reach the browser as a failed request, not a hang.
      proxyRes.on("error", () => res.destroy());
      proxyRes.on("aborted", () => res.destroy());
    }
  );
  proxyReq.on("error", (e) => {
    if (res.headersSent) return res.destroy();
    res.writeHead(502, { "Content-Type": "text/plain" });
    res.end(`API proxy error: ${e.message}`);
  });
  // The browser gave up (navigation, abort): stop the upstream request too.
  res.on("close", () => { if (!res.writableFinished) proxyReq.destroy(); });
  req.pipe(proxyReq);
}
export default defineConfig({
  root,
  plugins: [
    react(),
    {
      name: "api-passthrough",
      configureServer(server) {
        server.middlewares.use(apiPassthrough);
      },
      configurePreviewServer(server) {
        server.middlewares.use(apiPassthrough);
      },
    },
    {
      // The whole dev stack stops together (2026-12-16; the user: "we are ending up with stale instances again"): the
      // monolith's Shutdown Dev Server asks Vite to stop too (lib/dev-stack.js), so `npm run dev` ends instead of leaving this
      // server running. Loopback only. Run from the vite command the process then exits; started from a script through Vite's
      // own API (the test runners), only the server closes.
      name: "dev-stack-shutdown",
      configureServer(server) {
        server.middlewares.use("/__cargodesk/dev-shutdown", (req, res, next) => {
          if (req.method !== "POST") return next();
          const ip = req.socket.remoteAddress || "";
          if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(ip)) { res.statusCode = 403; return res.end(); }
          res.setHeader("Content-Type", "application/json");
          res.end('{"ok":true}');
          const fromCli = /[\\/]vite[\\/]bin[\\/]vite\.js$/.test(process.argv[1] || "");
          setTimeout(() => { server.close().finally(() => { if (fromCli) process.exit(0); }); }, 50);
        });
      },
    },
  ],
  server: {
    port: 5173,
    proxy: {
      "/ws": { target: "ws://localhost:3001", ws: true },
    },
  },
});
