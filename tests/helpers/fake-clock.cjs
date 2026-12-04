// Moves this process's clock forward by FAKE_CLOCK_OFFSET_DAYS, to find tests whose fixed dates will run into today
// (TKT-WZ9QM1, 2026-12-03). Load it into the server, the services and the test files alike, e.g.
//   FAKE_CLOCK_OFFSET_DAYS=400 NODE_OPTIONS="--require ./tests/helpers/fake-clock.cjs" npm run dev
//   FAKE_CLOCK_OFFSET_DAYS=400 NODE_OPTIONS="--require ./tests/helpers/fake-clock.cjs" npm test
// on a scratch database (never one you keep: rows are written with the moved dates). Only "now" moves: new Date(),
// Date.now() and Date() as a function; a Date built from a given value is unchanged. pglite's now() follows.
const days = Number(process.env.FAKE_CLOCK_OFFSET_DAYS || 0);
if (days) {
  const RealDate = Date;
  const off = days * 86400000;
  class FakeDate extends RealDate {
    constructor(...args) { if (args.length === 0) super(RealDate.now() + off); else super(...args); }
    static now() { return RealDate.now() + off; }
  }
  // Date() called without new returns the current time as a string.
  globalThis.Date = new Proxy(FakeDate, { apply: () => new FakeDate().toString() });
}
