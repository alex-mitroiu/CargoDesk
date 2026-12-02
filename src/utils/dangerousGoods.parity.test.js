import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import * as browser from "./dangerousGoods";

// A dangerous goods container's DCSA facts exist twice: the browser's (the Cargo form says what the booking will refuse or
// warn about) and the server's (lib/dangerous-goods.js: the booking request, the House B/L). Both must answer the same
// (2026-11-24, TKT-L1QKHY).
const server = createRequire(import.meta.url)("../../lib/dangerous-goods.js");

const SAVES = [
  {},
  { packingGroup: "II", flashPointC: "-18", emsNumber: "f-e, s-d", subsidiaryRisk1: "8", marinePollutant: "yes", limitedQuantity: false },
  { packingGroup: 3, flashPointC: 23.45, technicalName: "XYLENE", competentAuthorityApprovalRequired: true },
  { subsidiaryRisk2: "6.1", waste: "no", hot: null, reportableQuantity: "" },
  { packingGroup: "IV" }, { emsNumber: "X" }, { waste: "maybe" }, { flashPointC: "hot" }, { subsidiaryRisk1: "12" },
  // The net weight (2026-11-27, DCSA netWeight; CMA CGM requires it).
  { netWeightKg: "305,3", packingGroup: 3 }, { netWeightKg: 12800 }, { netWeightKg: -2 }, { netWeightKg: "" },
  Object.fromEntries(server.FACT_KEYS.map(k => [k, false])),
];

describe("Dangerous goods facts: the browser and the server agree", () => {
  it("normalize, missingFacts, warnings, dcsaFields and summary", () => {
    for (const body of SAVES) {
      const a = browser.normalize(body, ""), b = server.normalize(body, "");
      expect(a).toEqual(b);
      if (a.error) continue;
      expect(browser.missingFacts(a.details)).toEqual(server.missingFacts(b.details));
      for (const ctx of [{ imoClass: "3", properShippingName: "PAINT" }, { imoClass: "8", properShippingName: "CORROSIVE LIQUID, N.O.S." }, { imoClass: "2.2" }])
        expect(browser.warnings(a.details, ctx)).toEqual(server.warnings(b.details, ctx));
      expect(browser.dcsaFields(a.details)).toEqual(server.dcsaFields(b.details));
      expect(browser.summary(a.details)).toBe(server.summary(b.details));
      expect(browser.stored(a.details)).toBe(server.stored(b.details));
    }
  });
  it("the same nine facts in the same order", () => {
    expect(browser.FACTS).toEqual(server.FACTS);
  });
});
