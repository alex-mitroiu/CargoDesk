/**
 * Re-check on open (validation phase 4; the approved phase 0 mockup, screens 2 and 3, "Fix It Where It's Wrong"):
 * opening a shipment page shows what no longer passes today's rules, at the field that holds it; a link goes to the field,
 * or to the page that fixes it; a fix clears it; a save the rules refuse lists what to fix first, with links there.
 *
 * The shipment is broken on purpose through the QA import (a faithful copy, exempt from the rules), as an older shipment
 * would be: no shipper, no Incoterm, a route whose legs don't meet, a saved sailing that arrives before it leaves.
 *
 * Prerequisites:
 *   - npm run dev (Express :3001, Vite :5173)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

import { ensureOffices } from "../support/offices";

const ADMIN_EMAIL    = "claudeagent@localhost";
const ADMIN_PASSWORD = "TestFixture!2026Zq";

describe("Re-check on open: what no longer passes, at the field", () => {
  let tok, shipperId, consigneeId, sourceId, brokenId;
  const stamp = Date.now();
  const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const voyage = `${String(stamp).slice(-3)}W`;

  const api = (method, path, body) =>
    cy.request({ method, url: `/api${path}`, headers: { Authorization: `Bearer ${tok}` }, failOnStatusCode: false, ...(body !== undefined && { body }) });

  before(() => {
    cy.request("POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }).then(res => { tok = res.body.token; });
  });
  before(() => {
    let offices;
    ensureOffices(api).then(res => { offices = res; })
      .then(() => api("POST", "/customers", { companyName: `Recheck Lighting ${stamp} BV`, address1: "Gustav Mahlerlaan 300", postalCode: "1082 ME", city: "Amsterdam", countryIso2: "NL" }))
      .then(res => { shipperId = res.body.id; })
      .then(() => api("POST", "/customers", { companyName: `Recheck Retail ${stamp} Inc`, address1: "500 Harbor Blvd", postalCode: "07086", city: "Weehawken", countryIso2: "US" }))
      .then(res => { consigneeId = res.body.id; })
      // An FCL export, Rotterdam to New York on MAERSK KENSINGTON, complete, its sailing saved.
      .then(() => api("POST", "/shipments", {
        pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "SPOT", contractRef: `SPOT-RCK-${stamp}`,
        etd: day(20), eta: day(34), incoterm: "FOB", commodityCode: "9999", cargoReadyDate: day(15),
        shipperId, shipperName: `Recheck Lighting ${stamp} BV`, consigneeId, consigneeName: `Recheck Retail ${stamp} Inc`,
        principalId: consigneeId, principalName: `Recheck Retail ${stamp} Inc`, emoOfficeId: offices.emoOfficeId, imoOfficeId: offices.imoOfficeId,
      }))
      .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); sourceId = res.body.id; })
      .then(() => api("POST", `/shipments/${sourceId}/legs`, { legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC", etd: day(20), eta: day(34),
        carrierCode: "MAEU", vessel: "MAERSK KENSINGTON", voyage }))
      .then(res => expect(res.status, JSON.stringify(res.body)).to.eq(201))
      .then(() => api("POST", `/shipments/${sourceId}/schedules`, { carrier: "MAEU", vesselName: "MAERSK KENSINGTON", voyageNumber: voyage,
        pol: "NLRTM", pod: "USNYC", etd: day(20), eta: day(34), transitDays: 14 }))
      .then(res => expect(res.status, JSON.stringify(res.body)).to.be.lessThan(300))
      // Its copy, broken as an older shipment would be.
      .then(() => api("POST", `/shipments/${sourceId}/qa-export`, { whatWentWrong: "Cypress: re-check on open.", steps: "1. Open it" }))
      .then(res => {
        const file = res.body;
        file.shipment.shipper_id = ""; file.shipment.shipper_name = "";
        file.shipment.incoterm = "";
        const legs = file.sections.shipment_legs.sort((x, y) => x.leg_order - y.leg_order);
        legs.push({ ...legs[0], id: `${legs[0].id}X`, leg_order: 1, pol: "SGSIN", pod: "USLAX", etd: day(36), eta: day(50) });
        file.sections.shipment_schedules[0].eta = day(10);
        return api("POST", "/shipment-import", { file });
      })
      .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); brokenId = res.body.shipmentId; });
  });

  after(() => {
    [brokenId, sourceId].forEach(id => id && api("DELETE", `/shipments/${id}`));
    [shipperId, consigneeId].forEach(id => id && api("DELETE", `/customers/${id}`));
  });

  beforeEach(() => {
    cy.loginSession(ADMIN_EMAIL, ADMIN_PASSWORD, { acceptLicense: true });
    cy.visit("/");
    cy.dismissStartupGates();
  });
  const goto = hash => { cy.window().then(win => { win.location.hash = hash; }); cy.dismissStartupGates(); };
  const summary = () => cy.get('[data-testid="shipment-check-summary"]', { timeout: 20000 });

  it("Parties & Offices: the missing shipper on its card, a link to it, and the other pages' count", () => {
    goto(`shipments/${brokenId}/parties`);
    summary().should("contain.text", "This shipment no longer passes 1 check");
    cy.get('[data-testid="shipment-parties-check-shipperId"]').should("have.attr", "data-check-state", "problem")
      .and("contain.text", "The shipper is missing");
    cy.get('[data-testid="shipment-parties-check-consigneeId"]').should("have.attr", "data-check-state", "ok");
    cy.get('[data-testid="shipment-check-elsewhere"]').should("contain.text", "Conditions (1 check)").and("contain.text", "Contracts & Schedules (2 checks)");
    cy.get('[data-testid="shipment-check-problem-shipperId"]').click();
    cy.focused().should("have.attr", "data-check-field", "shipperId");
    cy.screenshot("recheck-1-parties", { capture: "viewport" });
  });

  it("a link to another page opens it at the field; the dialog says why; a fix clears it", () => {
    goto(`shipments/${brokenId}/parties`);
    cy.get('[data-testid="shipment-check-page-shipment-conditions"]', { timeout: 20000 }).click();
    cy.hash().should("eq", `#shipments/${brokenId}/conditions`);
    cy.get('[data-testid="shipment-conditions-check-incoterm"]').should("have.attr", "data-check-state", "problem").and("contain.text", "The Incoterm is missing");
    cy.focused().should("have.attr", "data-check-field", "incoterm");
    cy.get('[data-testid="shipment-conditions-edit-btn"]').click();
    cy.get('[data-testid="shipment-conditions-form-incoterm-problem"]').should("contain.text", "The Incoterm is missing");
    cy.get('[data-testid="shipment-conditions-form-incoterm-field"] select').select("FOB");
    cy.get('[data-testid="shipment-conditions-form-incoterm-problem"]').should("not.exist");
    cy.contains("button", /^Save$/).click();
    cy.contains("Shipment updated", { timeout: 30000 });
    cy.get('[data-testid="shipment-check-cleared"]', { timeout: 30000 }).should("contain.text", "Nothing left to fix on this page; 3 on other pages.");
    cy.get('[data-testid="shipment-conditions-check-incoterm"]').should("have.attr", "data-check-state", "ok");
  });

  it("a save the rules refuse lists what to fix first, each a link to the page that fixes it", () => {
    goto(`shipments/${brokenId}/conditions`);
    cy.get('[data-testid="shipment-conditions-edit-btn"]', { timeout: 20000 }).click();
    cy.get('input[placeholder="e.g. Shipper\'s warehouse, Chicago IL"]').clear().type("Recheck Lighting warehouse, Amsterdam");
    cy.contains("button", /^Save$/).click();
    // The shipper is the one shipment field missing (the route and the sailing are checked on their own saves). A save's answer
    // took over 10 s late in a full replica run (2026-12-04): the waits on a save are 30 s.
    cy.contains(/has a problem to fix first \(a save that fixes one goes through\)/, { timeout: 30000 });
    cy.contains("button", "Cancel").click();
    summary().should("have.attr", "data-state", "refused").and("contain.text", "This change can't be saved yet");
    cy.screenshot("recheck-2-refused", { capture: "viewport" });
    cy.get('[data-testid="shipment-check-problem-shipperId"]').should("contain.text", "Parties & Offices ›").and("contain.text", "FIX IT THERE").click();
    cy.hash().should("eq", `#shipments/${brokenId}/parties`);
    cy.focused({ timeout: 10000 }).should("have.attr", "data-check-field", "shipperId");
  });

  it("Contracts & Schedules: the route that doesn't meet on the route card, the sailing on the sailing card", () => {
    goto(`shipments/${brokenId}/schedules`);
    summary().should("contain.text", "This shipment no longer passes 2 checks");
    cy.get('[data-testid="shipment-schedules-check-route"]').should("have.attr", "data-check-state", "problem");
    cy.get('[data-testid="shipment-schedules-check-sailing"]').should("have.attr", "data-check-state", "problem").and("contain.text", "MAERSK KENSINGTON");
    cy.get('[data-testid="shipment-schedules-check-contract"]').should("have.attr", "data-check-state", "ok");
  });

  it("a complete shipment shows nothing", () => {
    goto(`shipments/${sourceId}/parties`);
    cy.get('[data-testid="shipment-parties-panel"]', { timeout: 20000 });
    cy.get('[data-testid="shipment-check-summary"]').should("not.exist");
    cy.get('[data-testid="shipment-parties-check-shipperId"]').should("have.attr", "data-check-state", "ok");
  });
});
