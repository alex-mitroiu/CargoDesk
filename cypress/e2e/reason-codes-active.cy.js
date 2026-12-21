/**
 * Master Data codes switched on and off instead of deleted (2026-12-21, ARCHITECTURE.md §8.76; mockup
 * https://claude.ai/artifact/4G5XHgZjz6m9hqnaP4c5tS, the five points decided), in the browser:
 *   - Reason Codes: a code's switch on its row deactivates it (the pickers stop offering it), the filter shows it under Inactive,
 *     the same switch activates it again;
 *   - Charge Codes: the same switch; Other's switch is locked on, and its dialog has no Remove.
 * The guard (the last active reason of a kind stays on) needs the seeded codes switched off, so it is covered by the backend test
 * (tests/reason-codes.test.js) and the page test, not here: this spec touches only codes it creates.
 *
 * Prerequisites:
 *   - npm run dev (Express :3001, Vite :5173), or the built app (CI)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

const ADMIN_EMAIL    = "claudeagent@localhost";
const ADMIN_PASSWORD = "TestFixture!2026Zq";

describe("Reason codes and charge codes, on and off", () => {
  let tok;
  const stamp = String(Date.now()).slice(-6);
  const reason = `CY_PORT_CLOSED_${stamp}`, charge = `CY${stamp}`;
  const api = (method, path, body) =>
    cy.request({ method, url: `/api${path}`, headers: { Authorization: `Bearer ${tok}` }, failOnStatusCode: false, ...(body !== undefined && { body }) });
  const T = id => `[data-testid="${id}"]`;

  before(() => {
    cy.request("POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }).then(res => { tok = res.body.token; })
      .then(() => api("POST", "/reason-codes", { code: reason, label: `Port closed by the authorities ${stamp}`, functions: ["space_skip"] }))
      .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); })
      .then(() => api("POST", "/charge-codes", { code: charge, name: `Port Closure Surcharge ${stamp}`, group: "Surcharge" }))
      .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); });
  });
  after(() => {
    api("DELETE", `/reason-codes/${reason}`);
    api("DELETE", `/charge-codes/${charge}`);
  });
  beforeEach(() => {
    cy.loginSession(ADMIN_EMAIL, ADMIN_PASSWORD, { acceptLicense: true });
    cy.visit("/");
    cy.dismissStartupGates();
  });
  const goto = hash => {
    cy.window().then(win => { win.location.hash = hash; });
    cy.dismissStartupGates();
  };

  it("a reason code is switched off on its row, leaves the pickers, and is switched on again", () => {
    goto("mdm-reason-codes");
    cy.get(T(`reason-codes-active-${reason}`), { timeout: 20000 }).should("have.attr", "aria-checked", "true").click();
    cy.get(T(`reason-codes-active-${reason}`)).should("have.attr", "aria-checked", "false").and("contain", "Inactive").and("contain", "since");
    api("GET", "/reason-codes?function=space_skip").its("body").should(list => expect(list.map(r => r.code)).not.to.include(reason));
    cy.get(T("reason-codes-show-inactive")).click();
    cy.get(`[data-testid="reason-codes-row"][data-code="${reason}"]`).should("have.attr", "data-active", "false");
    cy.get('[data-testid="reason-codes-row"][data-active="true"]').should("not.exist");
    cy.screenshot("reason-codes-active-1-inactive", { capture: "viewport" });
    cy.get(T(`reason-codes-active-${reason}`)).click();
    cy.get(T("reason-codes-show-all")).click();
    cy.get(T(`reason-codes-active-${reason}`)).should("have.attr", "aria-checked", "true");
    api("GET", "/reason-codes?function=space_skip").its("body").should(list => expect(list.map(r => r.code)).to.include(reason));
  });

  it("charge codes: the same switch; Other stays on", () => {
    goto("mdm-charge-code-list");
    cy.get(T(`charge-codes-active-${charge}`), { timeout: 20000 }).should("have.attr", "aria-checked", "true").click();
    cy.get(T(`charge-codes-active-${charge}`)).should("have.attr", "aria-checked", "false").and("contain", "Inactive");
    api("GET", "/charge-codes").its("body").should(list => expect(list.find(r => r.code === charge).active).to.eq(false));
    cy.get(T(`charge-codes-active-${charge}`)).click();
    cy.get(T(`charge-codes-active-${charge}`)).should("have.attr", "aria-checked", "true");
    cy.get(T("charge-codes-active-OTH")).should("have.attr", "aria-disabled", "true").and("contain", "Always on").click({ force: true });
    cy.get(T("charge-codes-active-OTH")).should("have.attr", "aria-checked", "true");
    cy.get(T("charge-codes-edit-OTH")).click();
    cy.get(T("charge-code-form")).should("contain", "Other stays on");
    cy.get(T("charge-code-remove")).should("not.exist");
    cy.screenshot("reason-codes-active-2-other", { capture: "viewport" });
  });
});
