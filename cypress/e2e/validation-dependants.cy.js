/**
 * Dependants, validation phase 5 (TKT-YQA22N, epic TKT-H2C02L, ARCHITECTURE.md §8.74; the approved phase 0 mockup "Fix It Where
 * It's Wrong", screen 2), in the browser:
 *   - an export office deactivated: the shipment it manages is checked again in the background, nobody opening it;
 *   - the bell's "Needs a fix" lists it with the cause and opens Parties & Offices at the field;
 *   - the shipment header counts what there is to fix, and the count opens the field;
 *   - once the shipment has an active office again, the count and the bell entry go.
 *
 * Prerequisites:
 *   - npm run dev (Express :3001, Vite :5173)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

import { ensureOffices } from "../support/offices";

const ADMIN_EMAIL    = "claudeagent@localhost";
const ADMIN_PASSWORD = "TestFixture!2026Zq";
const inDays = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join("");

describe("Dependants: fix it where it's wrong", () => {
  let tok, officeA, officeB, imoOfficeId, shipper, consignee, shipmentId;
  const stamp = Date.now();
  const api = (method, path, body) =>
    cy.request({ method, url: `/api${path}`, headers: { Authorization: `Bearer ${tok}` }, failOnStatusCode: false, ...(body !== undefined && { body }) });
  const newOffice = label => api("POST", "/offices", { unlocode: `QY${letters()}`, department: "SE", name: `Dependants ${label} ${stamp}` })
    .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); return res.body; });
  // The background re-check has raised (or cleared) the shipment's office problem.
  const waitIssues = (want, tries = 40) => api("GET", `/shipments/${shipmentId}/validation-issues`).then(res => {
    const has = (res.body?.issues || []).some(i => i.field === "emoOfficeId");
    if (has === want || tries <= 0) { expect(has, "the office problem kept").to.eq(want); return; }
    cy.wait(250); waitIssues(want, tries - 1);
  });

  before(() => {
    cy.request("POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }).then(res => { tok = res.body.token; });
  });
  before(() => {
    ensureOffices(api).then(res => { imoOfficeId = res.imoOfficeId; });
    newOffice("A").then(o => { officeA = o; });
    newOffice("B").then(o => { officeB = o; });
    api("POST", "/customers", { companyName: `Dependants Shipper ${stamp} BV`, city: "Rotterdam", countryIso2: "NL" }).then(res => { shipper = res.body; });
    api("POST", "/customers", { companyName: `Dependants Consignee ${stamp} Inc`, city: "Jersey City", countryIso2: "US" }).then(res => { consignee = res.body; });
    cy.then(() => api("POST", "/shipments", { pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "Customer Own", contractRef: `OWN-${stamp}`,
      etd: inDays(30), eta: inDays(41), cargoReadyDate: inDays(25), incoterm: "FOB", commodityCode: "9999",
      shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
      principalId: shipper.id, principalName: shipper.companyName, emoOfficeId: officeA.id, imoOfficeId }))
      .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); shipmentId = res.body.id; })
      // An admin deactivates the shipment's export office; nobody opens the shipment.
      .then(() => api("PUT", `/offices/${officeA.id}`, { isActive: false })).then(res => expect(res.status).to.eq(200))
      .then(() => waitIssues(true));
  });

  after(() => {
    if (shipmentId) api("DELETE", `/shipments/${shipmentId}`);
    // Both offices end inactive, so ensureOffices (cypress/support/offices.js) never hands them to a later spec.
    if (officeB) api("PUT", `/offices/${officeB.id}`, { isActive: false });
    if (shipper) api("DELETE", `/customers/${shipper.id}`);
    if (consignee) api("DELETE", `/customers/${consignee.id}`);
  });

  beforeEach(() => {
    cy.loginSession(ADMIN_EMAIL, ADMIN_PASSWORD, { acceptLicense: true });
    cy.visit("/");
    cy.dismissStartupGates();
  });

  it("the bell's Needs a fix lists it with the cause and opens Parties & Offices at the field", () => {
    cy.get('[data-testid="topbar-bell"]', { timeout: 20000 }).click();
    cy.get(`[data-testid="bell-needs-fix-${shipmentId}"]`).should("be.visible").and("contain", "is no longer active")
      .and("contain", `Dependants A ${stamp} was deactivated`).and("contain", "Opens Parties & Offices at the field");
    cy.screenshot("dep-1-bell", { capture: "viewport" });
    cy.get(`[data-testid="bell-needs-fix-${shipmentId}"] button`).first().click();
    cy.location("hash", { timeout: 20000 }).should("contain", shipmentId);
    cy.get('[data-testid="shipment-check-summary"]', { timeout: 20000 }).should("contain", "is no longer active");
    cy.get('[data-testid="shipment-header-to-fix"]').should("have.text", "! 1 TO FIX");
    cy.screenshot("dep-2-parties", { capture: "viewport" });
  });

  it("the header's count opens the field from another page", () => {
    cy.window().then(win => { win.location.hash = `shipments/${shipmentId}/conditions`; });
    cy.dismissStartupGates();
    cy.get('[data-testid="shipment-header-to-fix"]', { timeout: 20000 }).should("have.text", "! 1 TO FIX").click();
    cy.get('[data-testid="shipment-check-summary"]', { timeout: 20000 }).should("contain", "export office (EMO)").and("contain", "is no longer active");
    cy.location("hash").should("contain", "parties");
  });

  it("once it has an active office again, the count and the bell entry go", () => {
    api("PUT", `/shipments/${shipmentId}`, { emoOfficeId: officeB.id }).then(res => expect(res.status, JSON.stringify(res.body)).to.eq(200));
    waitIssues(false);
    cy.window().then(win => { win.location.hash = `shipments/${shipmentId}/parties`; });
    cy.dismissStartupGates();
    cy.get('[data-testid="shipment-detail-header-id"]', { timeout: 20000 }).should("contain", shipmentId);
    cy.get('[data-testid="shipment-header-to-fix"]').should("not.exist");
    cy.reload();
    cy.dismissStartupGates();
    cy.get('[data-testid="topbar-bell"]', { timeout: 20000 }).then($b => {
      if ($b.css("cursor") === "pointer") { cy.wrap($b).click(); cy.get(`[data-testid="bell-needs-fix-${shipmentId}"]`).should("not.exist"); }
    });
  });
});
