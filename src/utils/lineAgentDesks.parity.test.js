import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import * as browser from "./lineAgentDesks";

// A line agent's desks exist twice (§8.77): the browser's (the profile page, every e-mail that fills in a desk) and the server's
// (lib/line-agent-desks.js: the profile save, the DCSA booking's contact, the e-mails sent from the server). Both must answer alike.
const server = createRequire(import.meta.url)("../../lib/line-agent-desks.js");

const samples = [
  null, {}, [], "x",
  { bookings: { email: "book@agent.example", person: "Ana", phone: "+34 1", hours: "Mon–Fri" } },
  { general: { email: "info@agent.example" }, accounts: { email: "", phone: "" } },
  { bookings: { email: "not-an-email" } },
  { documentation: { email: "docs@agent.example", cc: "a@x.example; b@x.example ,c@x.example" } },
  { documentation: { email: "docs@agent.example", cc: "a@x.example, nope" } },
  { canteen: { email: "lunch@agent.example" } },
  { import: "imports@agent.example" },
  { equipment: { person: "  Diego  ", phone: " +34 2 " } },
  { bookings: { email: "  padded@agent.example  ", person: "x".repeat(50) } },
];

describe("Line agent desks: browser and server agree", () => {
  it("the lists and maps", () => {
    expect(browser.DESKS).toEqual(server.DESKS);
    expect(browser.DESK_KEYS).toEqual(server.DESK_KEYS);
    expect(browser.SEND_DESK).toEqual(server.SEND_DESK);
  });
  it("cleanDesks, parseDesks, filledKeys, bookingContact", () => {
    for (const s of samples) {
      expect(browser.cleanDesks(s), JSON.stringify(s)).toEqual(server.cleanDesks(s));
      expect(browser.parseDesks(JSON.stringify(s)), JSON.stringify(s)).toEqual(server.parseDesks(JSON.stringify(s)));
      const d = browser.parseDesks(s);
      expect(browser.filledKeys(d)).toEqual(server.filledKeys(d));
      expect(browser.bookingContact(d)).toEqual(server.bookingContact(d));
      for (const k of [...browser.DESK_KEYS, "nope"]) expect(browser.deskFor(d, k), `${JSON.stringify(s)} ${k}`).toEqual(server.deskFor(d, k));
    }
  });
  it("taxKey", () => {
    for (const t of ["ESB46123456", "es b-46.123.456", "", null, "DE 123/456/789"]) expect(browser.taxKey(t)).toBe(server.taxKey(t));
  });
});

describe("The rules the mockup decided", () => {
  const desks = browser.parseDesks({ bookings: { email: "one.bookings@agent.example", person: "Carmen" }, general: { email: "one@agent.example", phone: "+34 960" } });
  it("a desk with an e-mail is used; an empty one falls back to General", () => {
    expect(browser.deskFor(desks, "bookings")).toMatchObject({ key: "bookings", email: "one.bookings@agent.example", fallback: false });
    expect(browser.deskFor(desks, "accounts")).toMatchObject({ key: "general", email: "one@agent.example", fallback: true, wanted: "accounts" });
    expect(browser.deskFor({}, "accounts")).toBeNull();
  });
  it("the booking office's contact is the Bookings desk, else General, named after the desk without a person", () => {
    expect(browser.bookingContact(desks)).toEqual({ name: "Carmen", email: "one.bookings@agent.example", phone: "" });
    expect(browser.bookingContact({ general: { phone: "+34 960" } })).toEqual({ name: "General desk", email: "", phone: "+34 960" });
    expect(browser.bookingContact({})).toBeNull();
  });
  it("Cc lists are kept tidy and every address checked", () => {
    expect(browser.cleanDesks({ documentation: { cc: "a@x.example; b@x.example" } }).desks.documentation.cc).toBe("a@x.example, b@x.example");
    expect(browser.cleanDesks({ documentation: { cc: "a@x.example, nope" } }).error).toMatch(/Cc isn't valid: nope/);
  });
  it("the same company is told by the tax number, whatever its spacing", () => {
    expect(browser.taxKey("ES B-46.123.456")).toBe(browser.taxKey("esb46123456"));
  });
});
