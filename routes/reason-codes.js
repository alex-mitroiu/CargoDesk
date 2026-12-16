"use strict";

// Reason codes (TKT-JD3KC8, ARCHITECTURE.md §8.72; Master Data → Reason codes). Everyone reads them (every reason picker);
// admins and trade managers edit the list. GET ?function=steer_against|steer_without|space_skip gives one function's codes,
// ?all=1 the retired ones too. Rules: lib/reason-codes.js (ctx.reasonCodes).
module.exports = function reasonCodeRoutes(app, ctx) {
  const { ok, requireRole, auth } = ctx;
  const editors = requireRole(["admin", "trade_manager"]);
  const answer = (res, r, status = 200) => (r.fail ? res.status(r.fail.status).json(r.fail.body) : ok(res, r.result, status));
  const actorOf = req => req.user?.name || req.user?.email || "";

  app.get("/api/reason-codes", auth(), async (req, res) =>
    ok(res, await ctx.reasonCodes.list({ fn: String(req.query.function || ""), all: req.query.all === "1" })));
  app.get("/api/reason-codes/functions", auth(), (req, res) => ok(res, ctx.reasonCodes.FUNCTIONS));
  app.post("/api/reason-codes", editors, async (req, res) => answer(res, await ctx.reasonCodes.create(req.body || {}, actorOf(req)), 201));
  app.put("/api/reason-codes/:code", editors, async (req, res) => answer(res, await ctx.reasonCodes.update(String(req.params.code).toUpperCase(), req.body || {}, actorOf(req))));
  app.delete("/api/reason-codes/:code", editors, async (req, res) => answer(res, await ctx.reasonCodes.remove(String(req.params.code).toUpperCase())));
};
