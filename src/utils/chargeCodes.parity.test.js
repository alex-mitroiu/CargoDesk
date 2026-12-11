import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import * as browser from "./chargeCodes";

// The Charge Codes list's rules exist twice (K1): the browser's (the charge picker says why a typed name is refused) and the
// server's (lib/charge-codes.js: every cost line save, the correction route). Both must answer alike.
const server = createRequire(import.meta.url)("../../lib/charge-codes.js");

const rows = server.SEED.map(([code, name, group, aliases]) => ({ code, name, sides: "both", group, aliases, retired: false }));
rows.push({ code: "FUM", name: "Fumigation", sides: "BUY", group: "Origin", aliases: ["FUMI"], retired: false });
rows.push({ code: "OLD", name: "Old Surcharge", sides: "both", group: "Surcharge", aliases: [], retired: true });
const b = browser.indexOf(rows), s = server.indexOf(rows);

describe("Charge Codes: browser and server agree", () => {
  const typed = ["Ocean Freight", "ocean freight", "OFR", "OF", "ofr", "Documentation", "DOC", "THC", "Terminal Handling", "Storage", "",
    "  Customs ", "Fumigation", "FUMI", "Old Surcharge", "BLF", "B/L Fee", "Other"];
  it("checkTyped, for buy, sell and no type", () => {
    for (const t of typed) for (const type of ["", "BUY", "SELL"])
      expect(browser.checkTyped(b, t, { type }), `${t} ${type}`).toEqual(server.checkTyped(s, t, { type }));
  });
  it("isListed and suggestFor, by side", () => {
    for (const t of typed) {
      expect(browser.isListed(b, t), t).toBe(server.isListed(s, t));
      for (const side of ["", "Export", "Import"]) expect(browser.suggestFor(b, t, { side }), `${t} ${side}`).toBe(server.suggestFor(s, t, { side }));
    }
  });
  it("the cases the mockup names", () => {
    expect(browser.checkTyped(b, "OFR")).toEqual({ error: "OFR is Ocean Freight's code: pick Ocean Freight", suggest: "Ocean Freight" });
    expect(browser.checkTyped(b, "Fumigation", { type: "SELL" }).error).toBe("Fumigation is for buy lines only");
    expect(browser.suggestFor(b, "THC", { side: "Import" })).toBe("Destination THC");
    expect(browser.suggestFor(b, "Documentation")).toBe("Documentation Fee");
  });
});

describe("The picker's search", () => {
  it("an exact code or alias first, retired and wrong-side codes left out", () => {
    const pick = browser.pickable(rows, "SELL");
    expect(pick.some(r => r.code === "FUM")).toBe(false);
    expect(pick.some(r => r.code === "OLD")).toBe(false);
    expect(browser.pickable(rows, "SELL", "Old Surcharge").some(r => r.code === "OLD")).toBe(true);
    expect(browser.searchCodes(pick, "ofr")[0].name).toBe("Ocean Freight");
    expect(browser.searchCodes(pick, "thc").map(r => r.code).slice(0, 2).sort()).toEqual(["THC-D", "THC-O"]);
    expect(browser.searchCodes(pick, "surch").every(r => r.group === "Surcharge")).toBe(true);
    expect(browser.searchCodes(pick, "zzz")).toEqual([]);
  });
});
