/**
 * Carrier Offices Suite (Master Data → Suppliers → Line Agents and Carriers; a shipment's Contracts & Schedules) — ARCHITECTURE.md §8.53, §8.77
 *
 * The carrier profile replaced the Carrier Agents page (2026-11-16): offices of the carrier located at any UN/LOCODE,
 * coverage per port or country × direction × role, our account numbers per legal entity; a shipment shows its four
 * carrier offices and the export side picks another office on the tile. Since 2026-12-23 (§8.77) the offices are line agents with
 * desks, added and covered on Master Data → Suppliers → Line Agents; the carrier's profile shows who covers what, read-only. The API rules are in
 * tests/carrier-offices.test.js; this drives the screens.
 *
 * Prerequisites:
 *   - npm run dev (Express :3001, Vite :5173)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - ESBCN, USNYC in port_locations; ES, US in countries (seeded MDM data)
 *
 * The carrier, its offices and coverage are removed afterwards (lookup rows: they would give other shipments offices).
 */

import { ensureOffices } from "../support/offices";
import { ensureContract } from "../support/contracts";

const ADMIN_EMAIL    = "claudeagent@localhost";
const ADMIN_PASSWORD = "TestFixture!2026Zq";

describe("Carrier Offices Suite", () => {
  let tok;
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const carrierCode = `QC${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${String.fromCharCode(65 + Math.floor(Math.random() * 26))}`;
  const madridName = `Hapag-Lloyd Spain Madrid ${rand}`;
  let barcelonaId, shipmentId, branchId;
  const created = { offices: [], coverage: [], customers: [] };

  const api = (method, path, body) =>
    cy.request({ method, url: `/api${path}`, headers: { Authorization: `Bearer ${tok}` }, failOnStatusCode: false, ...(body !== undefined && { body }) });

  before(() => {
    cy.request("POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD })
      .then(res => { tok = res.body.token; })
      // The Carriers page lists the registry, so the scratch carrier must exist there.
      .then(() => api("POST", "/carriers", { code: carrierCode, name: `Cypress Carrier ${rand}` }))
      // A second office made through the API: the coverage and shipment steps pick between the two.
      .then(() => api("POST", `/carriers/${carrierCode}/offices`, { name: `Hapag-Lloyd Spain Barcelona ${rand}`, unlocode: "ESBCN", city: "Barcelona",
        countryIso2: "ES", creditorCode: "400128" }))
      .then(res => { barcelonaId = res.body.id; created.offices.push(res.body.id); })
      // Our Spanish legal entity, for the account number (a CI database starts with none).
      .then(() => api("POST", "/branches", { code: `CYB${rand}`, name: `CargoDesk Logistica Barcelona ${rand} SL`, countryCode: "ES", city: "Barcelona",
        address: "Moll de Barcelona 21", locode: "ESBCN", currency: "EUR" }))
      .then(res => { branchId = res.body.id; });
  });

  after(() => {
    if (shipmentId) api("DELETE", `/shipments/${shipmentId}`);
    api("GET", `/carriers/${carrierCode}/profile`).then(res => {
      for (const c of res.body?.coverage || []) api("DELETE", `/carrier-coverage/${c.id}`);
      api("PUT", `/carriers/${carrierCode}/account-numbers`, { numbers: [], codeListName: "" });
      for (const o of res.body?.offices || []) api("DELETE", `/carrier-offices/${o.id}`);
    });
    for (const id of created.customers) api("DELETE", `/customers/${id}`);
    api("DELETE", `/carriers/${carrierCode}`);
    // The scratch legal entity: deleted, or set inactive if something refers to it.
    if (branchId) api("DELETE", `/branches/${branchId}`).then(r => { if (r.status !== 200) api("PUT", `/branches/${branchId}`, { isActive: false }); });
  });

  beforeEach(() => {
    cy.loginSession(ADMIN_EMAIL, ADMIN_PASSWORD, { acceptLicense: true });
  });

  it("the old Carrier Agents link opens Line Agents (Master Data → Suppliers)", () => {
    cy.visit("/#mdm-carrier-agents");
    cy.dismissStartupGates();
    cy.get('[data-testid="line-agents-page"]', { timeout: 15000 }).should("be.visible");
    cy.contains("h1", "Line Agents").should("be.visible");
  });

  it("adds a line agent based inland with its desks, covers Spain with it, checks a route and saves our account number", () => {
    // Master Data → Suppliers → Line Agents (2026-12-23, §8.77): the agent is added there, not on the carrier's profile.
    cy.visit("/#mdm-line-agents");
    cy.dismissStartupGates();
    cy.get('[data-testid="line-agents-add"]', { timeout: 15000 }).click();
    cy.get('[data-testid="la-carrier"]').select(carrierCode);
    cy.get("#la-name").type(madridName);
    cy.get("#la-unlocode").type("ESMAD");
    cy.get("#la-city").type("Madrid");
    cy.get("#la-country").type("ES");
    cy.get("#la-desk-bookings-email").type("es.bookings@hlag.example");
    cy.get("#la-desk-bookings-person").type("Ana Ortiz");
    cy.get('[data-testid="la-cap-documentation"]').check();
    cy.get('[data-testid="line-agent-save"]').click();
    // The new profile opens: its Bookings desk, and nothing covered yet.
    cy.get('[data-testid="line-agent-name"]', { timeout: 10000 }).should("have.text", madridName);
    cy.get('[data-testid="line-agent-desk-bookings"]').should("contain", "es.bookings@hlag.example").and("contain", "Ana Ortiz");
    cy.get('[data-testid="line-agent-coverage"]').should("contain", "No ports or countries yet");

    // Coverage on the profile: Spain, export, booking office.
    cy.get('[data-testid="line-agent-coverage-open"]').click();
    cy.get('[data-testid="la-cov-type"]').select("country");
    cy.get('[data-testid="la-cov-country"]').select("ES");
    cy.get('[data-testid="la-cov-direction"]').select("export");
    cy.get('[data-testid="la-cov-role"]').select("booking");
    cy.get('[data-testid="la-cov-add"]').click();
    cy.get('[data-testid="line-agent-coverage-row"][data-place="ES"]', { timeout: 8000 }).should("contain", "Booking office");

    // Barcelona (made through the API) bills ESBCN's exports: a port beats its country. Its profile, from the list.
    cy.get('[data-testid="line-agent-back"]').click();
    cy.get(`[data-testid="line-agents-row"][data-id="${barcelonaId}"]`, { timeout: 10000 }).click();
    cy.get('[data-testid="line-agent-coverage-open"]').click();
    cy.get('[data-testid="la-cov-port"]').type("ESBCN");
    cy.get('[data-testid="la-cov-direction"]').select("export");
    cy.get('[data-testid="la-cov-role"]').select("billing");
    cy.get('[data-testid="la-cov-add"]', { timeout: 8000 }).should("not.be.disabled").click();
    cy.get('[data-testid="line-agent-coverage-row"][data-place="ESBCN"]', { timeout: 8000 }).should("contain", "Billing office");

    // The carrier's profile shows who covers what, read-only, and checks a route: ESBCN → Madrid books, Barcelona bills.
    cy.visit("/#mdm-carriers");
    cy.get(`[data-testid="mdm-carrier-profile-${carrierCode}"]`, { timeout: 15000 }).click();
    cy.get('[data-testid="carrier-profile-modal"]').should("be.visible");
    cy.get('[data-testid="carrier-coverage-table"]').should("contain", "ES").and("contain", "Booking").and("contain", "ESBCN").and("contain", "Billing").and("contain", madridName);
    cy.get('[data-testid="carrier-coverage-check"]').find('input[placeholder="ESBCN…"]').type("ESBCN");
    cy.contains("button", "ESBCN", { timeout: 8000 }).click();
    cy.get('[data-testid="carrier-coverage-check"]').should("contain", madridName).and("contain", `Hapag-Lloyd Spain Barcelona ${rand}`)
      .and("contain", "row for ESBCN");

    // Our account number for one legal entity.
    cy.get('[data-testid="carrier-profile-tab-accounts"]').click();
    cy.then(() => cy.get("#acc-add-entity").select(branchId));
    cy.get('[data-testid="carrier-account-add"]').click();
    cy.get('[data-testid="carrier-accounts-table"]').find("input").first().type("ES00041207");
    cy.get('[data-testid="carrier-accounts-save"]').click();
    cy.contains("Account numbers saved", { timeout: 8000 }).should("be.visible");

    // A row of the read-only view opens the agent's profile on Line Agents.
    cy.get('[data-testid="carrier-profile-tab-agents"]').click();
    cy.get('[data-testid="carrier-coverage-table"]').contains("button", madridName).click();
    cy.get('[data-testid="line-agent-name"]', { timeout: 10000 }).should("have.text", madridName);
  });

  it("shows the shipment's four carrier offices and lets the export side pick another", () => {
    let offices, centralId;
    ensureOffices(api).then(res => { offices = res; });
    // A Central shipment needs its contract (validation phase 2a, TKT-VP6HMB).
    cy.then(() => ensureContract(api, { carrierCode, contractNumber: "HLAG-SC-2026-ES-0412", pol: "ESBCN", pod: "USNYC" })).then(c => { centralId = c.id; });
    cy.then(() => {
      return api("POST", "/customers", { companyName: `Ceramicas del Llobregat ${rand} SA`, address1: "Carrer de la Botanica 112", postalCode: "08908",
        city: "L'Hospitalet de Llobregat", countryIso2: "ES" }).then(c => {
        created.customers.push(c.body.id);
        return api("POST", "/shipments", { pol: "ESBCN", pod: "USNYC", carrierCode, status: "Active", contractType: "Central", contractRef: "HLAG-SC-2026-ES-0412", contractId: centralId,
          incoterm: "CIF", freightTerms: "Prepaid", etd: "2026-12-04", eta: "2026-12-18", commodityCode: "9999",
          shipperId: c.body.id, shipperName: c.body.companyName, principalId: c.body.id, principalName: c.body.companyName,
          consigneeName: "Hudson Tile Distributors Inc", emoOfficeId: offices.emoOfficeId, imoOfficeId: offices.imoOfficeId });
      });
    }).then(res => {
      shipmentId = res.body.id;
      // A real container on it, as every test shipment has.
      return api("POST", "/containers", { shipmentId, containerNumber: `HLXU${String(Date.now()).slice(-7)}`, size: "40", type: "HC",
        hsCode: "690721", cargoDescription: "Glazed ceramic floor tiles", grossWeightKg: 22400, numberOfPackages: 24, packageCode: "PL" });
    });
    cy.then(() => {
      cy.visit(`/#shipments/${shipmentId}/schedules`);
      cy.dismissStartupGates();
      cy.get('[data-testid="shipment-schedules-carrier-offices-section"]', { timeout: 20000 }).should("be.visible");
      cy.get('[data-testid="shipment-carrier-office-booking-name"]').should("have.text", madridName);
      cy.get('[data-testid="shipment-carrier-office-booking-why"]').should("contain", "row for ES");
      cy.get('[data-testid="shipment-carrier-office-billing_origin-name"]').should("contain", "Barcelona");
      // No import coverage: the import tiles say so, and destination billing has nothing to fall back on.
      cy.get('[data-testid="shipment-carrier-office-import-name"]').should("have.text", "None set");
      // The export side picks Barcelona as the booking office by hand.
      cy.get('[data-testid="shipment-carrier-office-booking-edit-btn"]').click();
      cy.get('[data-testid="shipment-carrier-office-booking-select"]').select(barcelonaId);
      cy.get('[data-testid="shipment-carrier-office-booking-save-btn"]').click();
      cy.get('[data-testid="shipment-carrier-office-booking-name"]').should("contain", "Barcelona");
      cy.get('[data-testid="shipment-carrier-office-booking-why"]').should("contain", "picked by");
      // …and From coverage puts Madrid back.
      cy.get('[data-testid="shipment-carrier-office-booking-coverage-btn"]').click();
      cy.get('[data-testid="shipment-carrier-office-booking-name"]').should("have.text", madridName);
    });
  });
});
