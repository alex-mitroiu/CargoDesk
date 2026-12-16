/**
 * Space holds expire in the browser (TKT-K1RODK, Epic TKT-MPE4LK; plan board
 * https://claude.ai/artifact/1NxW2Na8KtWLVbvLTSwMSq, agreed 2026-11-17):
 *   - the space configuration form's Holds block: the fixed 5 / 7 days, and the "Own rule" switch that opens
 *     this configuration's own days and "release" or "flag only";
 *   - Contracts & Schedules: a held shipment says until when and offers the booking; one whose hold ended says
 *     its TEU went back to the pool;
 *   - Space Configurations: the Holds column.
 * Dated two years ahead (own contract, own configurations) so no other space is in the way; everything is removed afterwards.
 *
 * Prerequisites:
 *   - npm run dev (Express :3001, Vite :5173)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - NLRTM, USNYC present in port_locations
 */

import { ensureOffices } from "../support/offices";

const ADMIN_EMAIL    = "claudeagent@localhost";
const ADMIN_PASSWORD = "TestFixture!2026Zq";
// Two years ahead, worked out when the spec runs: a fixed 2028 would have run into today (TKT-WZ9QM1).
const Y = new Date().getUTCFullYear() + 2;

describe("Space holds", () => {
  let tok, shipperId, consigneeId, emoOfficeId, imoOfficeId, contract, heldSpace, releasedSpace, heldId, releasedId;
  const stamp = Date.now();

  const api = (method, path, body) =>
    cy.request({ method, url: `/api${path}`, headers: { Authorization: `Bearer ${tok}` }, failOnStatusCode: false, ...(body !== undefined && { body }) });
  const space = (extra) => api("POST", "/allocations", { contractId: contract.id, routingIds: [contract.routings[0].id], allocatedTEU: 10, ...extra })
    .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); return res.body; });
  const shipment = (allocationId, etd, n) => api("POST", "/shipments", {
    pol: "NLRTM", pod: "USNYC", carrierCode: "HLCU", status: "Active", contractType: "Central", contractId: contract.id,
    contractRef: contract.contractNumber, allocationId, etd, eta: etd.replace(/-\d\d$/, "-28"), incoterm: "FOB", commodityCode: "9999",
    shipperId, shipperName: `Space Hold UI Shipper ${stamp} BV`, consigneeId, consigneeName: `Space Hold UI Consignee ${stamp} Inc`,
    principalId: shipperId, principalName: `Space Hold UI Shipper ${stamp} BV`, emoOfficeId, imoOfficeId,
  }).then(res => {
    expect(res.status, JSON.stringify(res.body)).to.eq(201);
    const id = res.body.id;
    // A sea leg on the contract's route, so the page has nothing else to say about the contract.
    return api("POST", `/shipments/${id}/legs`, { legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC", etd,
      eta: etd.replace(/-\d\d$/, "-28"), carrierCode: "HLCU" })
      .then(() => api("POST", "/containers", { shipmentId: id, containerNumber: `SHUI${String(stamp).slice(-6)}${n}`, size: "40", type: "HC",
        hsCode: "940360", cargoDescription: "Furniture", grossWeightKg: 9000, volumeCbm: 60 }))
      .then(() => id);
  });

  before(() => {
    cy.request("POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }).then(res => { tok = res.body.token; });
  });
  before(() => {
    ensureOffices(api).then(res => { emoOfficeId = res.emoOfficeId; imoOfficeId = res.imoOfficeId; });
  });
  before(() => {
    api("POST", "/customers", { companyName: `Space Hold UI Shipper ${stamp} BV` }).then(res => { shipperId = res.body.id; })
      .then(() => api("POST", "/customers", { companyName: `Space Hold UI Consignee ${stamp} Inc` })).then(res => { consigneeId = res.body.id; })
      .then(() => api("POST", "/contracts", { contractNumber: `SH-UI-${stamp}`, carrierCode: "HLCU", status: "Active",
        validFrom: `${Y}-01-01`, validTo: `${Y}-12-31`, legs: [{ pol: "NLRTM", pod: "USNYC" }],
        rates: [{ serviceCode: "OF", amount: 1850, currency: "USD", unit: "per_container" }] }))
      .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); contract = res.body; })
      // Held: its own rule holds for 3 days. Released: 0 days, so the sweep ends it today.
      .then(() => space({ effectiveDate: `${Y}-01-01`, endDate: `${Y}-06-30`, holdOwnRule: true, holdDays: 3, holdCutoffDays: 7, holdAction: "release" }))
      .then(a => { heldSpace = a; })
      .then(() => space({ effectiveDate: `${Y}-07-01`, endDate: `${Y}-12-31`, holdOwnRule: true, holdDays: 0, holdCutoffDays: 7, holdAction: "release" }))
      .then(a => { releasedSpace = a; })
      .then(() => shipment(heldSpace.id, `${Y}-03-08`, 1)).then(id => { heldId = id; })
      .then(() => shipment(releasedSpace.id, `${Y}-09-06`, 2)).then(id => { releasedId = id; })
      .then(() => api("POST", "/space-holds/sweep", { shipmentIds: [releasedId] }))
      .then(res => expect(res.body.released, JSON.stringify(res.body)).to.eq(1));
  });

  // Space configurations change what other shipments are offered, so none of it outlives the run.
  after(() => {
    [heldId, releasedId].filter(Boolean).forEach(id => api("DELETE", `/shipments/${id}`));
    [heldSpace, releasedSpace].filter(Boolean).forEach(a => api("DELETE", `/allocations/${a.id}`));
    if (contract) api("DELETE", `/contracts/${contract.id}`);
    if (shipperId) api("DELETE", `/customers/${shipperId}`);
    if (consigneeId) api("DELETE", `/customers/${consigneeId}`);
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

  // The contract-first form (TKT-PH7H6Y): the holds sit in the folded "Alerts, minimum and holds" (the user's "fold the holds",
  // 2026-12-12), its summary saying CargoDesk's days while folded.
  it("the form says the fixed 5 and 7 days, and its own rule opens with a switch", () => {
    goto("space-configs");
    cy.contains("button", "＋ Add Configuration", { timeout: 15000 }).should("not.be.disabled").click();
    cy.get('[data-testid="scf-contract"]').type(`SH-UI-${stamp}`);
    cy.get(`[data-testid="scf-contract-option-${contract.id}"]`, { timeout: 15000 }).trigger("mousedown", { button: 0 });
    cy.get('[data-testid="scf-holds"]').scrollIntoView().should("have.attr", "data-open", "false");
    cy.get('[data-testid="scf-holds-facts"]').should("contain", "CargoDesk's: 5 days, 7 before ETD");
    cy.get('[data-testid="scf-holds-fold"]').click();
    cy.get('[data-testid="scf-holds"]').within(() => {
      cy.contains("5 days").should("be.visible");
      cy.contains("7 days before its departure").should("be.visible");
      cy.get('[data-testid="scf-hold-days"]').should("not.exist");
      cy.get('[data-testid="scf-hold-own"]').should("have.attr", "aria-pressed", "false").click().should("have.attr", "aria-pressed", "true");
      cy.get('[data-testid="scf-hold-days"]').should("have.value", "5").clear().type("2");
      cy.get('[data-testid="scf-hold-cutoff"]').should("have.value", "7");
      cy.get('[data-testid="scf-hold-action-flag"]').click().should("have.attr", "aria-pressed", "true");
    });
    cy.screenshot("space-holds-1-form", { capture: "viewport" });
    cy.get('[data-testid="space-config-form"]').contains("button", "Cancel").click();
  });

  it("Contracts & Schedules: a held shipment says until when and offers the booking", () => {
    goto(`shipments/${heldId}/schedules`);
    cy.get('[data-testid="shipment-schedules-space-hold"]', { timeout: 20000 }).should("have.attr", "data-state", "held").scrollIntoView();
    cy.get('[data-testid="shipment-schedules-space-hold-chip"]').should("contain", "Held · ends in 3 days");
    cy.get('[data-testid="shipment-schedules-space-hold-text"]').should("contain", "This shipment holds 2 TEU until").and("contain", "Send its booking request");
    cy.screenshot("space-holds-2-held", { capture: "viewport" });
    cy.get('[data-testid="shipment-schedules-space-hold-booking"]').click();
    cy.location("hash", { timeout: 15000 }).should("contain", `shipments/${heldId}/booking`);
  });

  it("Contracts & Schedules: a hold that ended says its TEU went back to the pool", () => {
    goto(`shipments/${releasedId}/schedules`);
    cy.get('[data-testid="shipment-schedules-space-hold"]', { timeout: 20000 }).should("have.attr", "data-state", "released").scrollIntoView();
    cy.get('[data-testid="shipment-schedules-space-hold-chip"]').should("contain", "Hold ended");
    cy.get('[data-testid="shipment-schedules-space-hold-text"]').should("contain", "its 2 TEU went back to the pool")
      .and("contain", "Sending the booking request takes space again: 10 TEU are free");
    cy.screenshot("space-holds-3-released", { capture: "viewport" });
  });

  it("Space Configurations: the Holds column", () => {
    goto("space-configs");
    // The list may run to several pages on a busy database: search for this run's contract.
    cy.get('input[placeholder^="Search carrier, route, contract"]', { timeout: 15000 }).clear().type(`SH-UI-${stamp}`);
    cy.get(`[data-testid="space-row-holds-${heldSpace.id}"]`, { timeout: 15000 }).scrollIntoView().should("contain", "1 held").and("contain", "ends");
    cy.get(`[data-testid="space-row-holds-${releasedSpace.id}"]`).should("contain", "1 released");
  });
});
