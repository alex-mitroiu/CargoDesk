/**
 * Dashboard → Steering's views (phase 3 of the space configuration epic TKT-DSWSBQ, story TKT-9EH01S, ARCHITECTURE.md §8.73;
 * mockup "Space configuration, contract first", D1, D2, D4–D6), in the browser:
 *   - the pills open the steering report, Unsteered bookings, Customer performance and Carrier count, one lane picker for all;
 *   - the report counts the shipments booked without steering and lists their reason;
 *   - Unsteered bookings shows each contract beside its space configuration, the reasons and the buy against the pick;
 *   - Customer performance flags the customer amber, and focusing their column lists the contracts their TEU went on;
 *   - Carrier count splits the carrier's TEU and shows what it counts against the allocation (steered + unsteered).
 * The shipments sail today, inside the Dashboard's opening week; every check reads this spec's own rows.
 *
 * Prerequisites:
 *   - npm run dev (Express :3001, Vite :5173)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - NLRTM, USNYC present in port_locations (EU-N → NAM)
 */

import { ensureOffices } from "../support/offices";

const ADMIN_EMAIL    = "claudeagent@localhost";
const ADMIN_PASSWORD = "TestFixture!2026Zq";
const pad = n => String(n).padStart(2, "0");
// Local dates, as the Dashboard's week is the browser's.
const localDay = (offset = 0) => { const d = new Date(Date.now() + offset * 864e5); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

describe("Dashboard → Steering's views", () => {
  let tok, customer, consignee, emoOfficeId, imoOfficeId, maeu, mscu, cmdu, space, lineId;
  const stamp = Date.now(), short = String(stamp).slice(-6);
  const contracts = [], shipments = [];
  const ids = {};

  const api = (method, path, body) =>
    cy.request({ method, url: `/api${path}`, headers: { Authorization: `Bearer ${tok}` }, failOnStatusCode: false, ...(body !== undefined && { body }) });
  const newContract = (carrierCode, rates) => api("POST", "/contracts", { contractNumber: `SDVC-${carrierCode}-${stamp}`, carrierCode, status: "Active",
    validFrom: localDay(-30), validTo: localDay(120), legs: [{ pol: "NLRTM", pod: "USNYC" }], rates })
    .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); contracts.push(res.body.id); return res.body; });
  let seq = 0;
  const newShipment = (types, extra = {}) => api("POST", "/shipments", {
    pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "Pending", contractId: "",
    etd: localDay(0), eta: localDay(11), cargoReadyDate: localDay(-3), incoterm: "FOB", commodityCode: "9999",
    shipperId: customer.id, shipperName: customer.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
    principalId: customer.id, principalName: customer.companyName, emoOfficeId, imoOfficeId, ...extra,
  }).then(res => {
    expect(res.status, JSON.stringify(res.body)).to.eq(201);
    shipments.push(res.body.id);
    const id = res.body.id;
    return cy.wrap(types).each(t => api("POST", "/containers", { shipmentId: id, containerNumber: `SDVC${short}${String(++seq).padStart(2, "0")}`,
      size: t.slice(0, 2), type: t.slice(2), hsCode: "940360", cargoDescription: "Flat-pack furniture", grossWeightKg: 9000, volumeCbm: 60 }))
      .then(() => id);
  });
  const book = (id, body) => api("PUT", `/shipments/${id}`, { contractType: "Central", ...body }).then(res => expect(res.status, JSON.stringify(res.body)).to.eq(200));

  before(() => {
    cy.request("POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }).then(res => { tok = res.body.token; });
  });
  before(() => {
    ensureOffices(api).then(res => { emoOfficeId = res.emoOfficeId; imoOfficeId = res.imoOfficeId; });
  });
  before(() => {
    api("POST", "/customers", { companyName: `Steering Views Shipper ${stamp} BV`, city: "Rotterdam", countryIso2: "NL" }).then(res => { customer = res.body; })
      .then(() => api("POST", "/customers", { companyName: `Steering Views Consignee ${stamp} Inc`, city: "Jersey City", countryIso2: "US" })).then(res => { consignee = res.body; })
      .then(() => newContract("MAEU", [{ serviceCode: "OF", amount: 1250, currency: "USD", unit: "per_container", containerType: "40HC" },
        { serviceCode: "BAF", amount: 210, currency: "USD", unit: "per_container" }])).then(c => { maeu = c; })
      .then(() => newContract("MSCU", [{ serviceCode: "OF", amount: 1200, currency: "USD", unit: "per_container", containerType: "40HC" }])).then(c => { mscu = c; })
      .then(() => newContract("CMDU", [{ serviceCode: "OF", amount: 1180, currency: "USD", unit: "per_container", containerType: "40HC" }])).then(c => { cmdu = c; })
      // A large space of the customer's own, so it is among the configurations the chart draws.
      .then(() => api("POST", "/allocations", { contractId: maeu.id, routingIds: [maeu.routings[0].id], customerId: customer.id, customerName: customer.companyName,
        allocatedTEU: 400, effectiveDate: localDay(-7), endDate: localDay(60), commodityCode: "9999" }))
      .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); space = res.body; })
      .then(() => api("POST", "/lane-steerings", { originLane: "EU-N", destLane: "NAM", customerId: customer.id, customerName: customer.companyName,
        validFrom: localDay(-7), validTo: localDay(60), note: `Steering views ${stamp}`, options: [{ carrierCode: "MAEU", contractId: maeu.id }, { carrierCode: "MSCU", contractId: mscu.id }] }))
      .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); lineId = res.body.id; })
      // Steered on its space twice, unsteered on MAEU (Price) and on CMDU (Transit time).
      .then(() => newShipment(["40HC", "40HC"])).then(id => { ids.s1 = id; return book(id, { contractId: maeu.id, contractRef: maeu.contractNumber, carrierCode: "MAEU", allocationId: space.id, bookedFrom: "where-to-book" }); })
      .then(() => newShipment(["40HC", "40HC"])).then(id => { ids.s6 = id; return book(id, { contractId: maeu.id, contractRef: maeu.contractNumber, carrierCode: "MAEU", allocationId: space.id, bookedFrom: "where-to-book" }); })
      .then(() => newShipment(["40HC", "40HC"])).then(id => { ids.s2 = id; return book(id, { contractId: maeu.id, contractRef: maeu.contractNumber, carrierCode: "MAEU", bookedFrom: "search", steeringReasonCode: "PRICE" }); })
      .then(() => newShipment(["40HC"])).then(id => { ids.s3 = id; return book(id, { contractId: cmdu.id, contractRef: cmdu.contractNumber, carrierCode: "CMDU", bookedFrom: "search", steeringReasonCode: "TRANSIT_TIME" }); });
  });

  after(() => {
    if (lineId) api("DELETE", `/lane-steerings/${lineId}`);
    shipments.forEach(id => api("DELETE", `/shipments/${id}`));
    if (space) api("DELETE", `/allocations/${space.id}`);
    contracts.forEach(id => api("DELETE", `/contracts/${id}`));
    if (customer) api("DELETE", `/customers/${customer.id}`);
    if (consignee) api("DELETE", `/customers/${consignee.id}`);
  });

  beforeEach(() => {
    cy.viewport(1500, 1900); // tall enough for the charts, the trend and the tables in the screenshots
    cy.loginSession(ADMIN_EMAIL, ADMIN_PASSWORD, { acceptLicense: true });
    cy.visit("/");
    cy.dismissStartupGates();
  });
  const openView = view => {
    cy.window().then(win => { win.location.hash = "dashboard"; });
    cy.dismissStartupGates();
    cy.get('[data-testid="dashboard-tab-steering"]', { timeout: 20000 }).click();
    cy.get(`[data-testid="steering-view-${view}"]`, { timeout: 20000 }).click();
  };

  it("the report counts the shipments booked without steering and lists their reason", () => {
    openView("steering");
    cy.get('[data-testid="steering-report"]', { timeout: 20000 }).should("be.visible");
    cy.get('[data-testid="steering-report-count-unsteered"]').invoke("text").should("match", /Without steering [2-9]|Without steering \d\d/);
    cy.get('[data-testid="steering-report-not-followed"]').should("contain", ids.s2).and("contain", ids.s3).and("contain", "Transit time");
    cy.get('[data-testid="steering-report-lane"]').should("not.exist");
    cy.get('[data-testid="steering-lane"]').find("option").should("contain", "EU-N → NAM");
  });

  it("Unsteered bookings: each contract beside its configuration, the reasons and the buy against the pick", () => {
    openView("unsteered");
    cy.get(`[data-testid="unsteered-row-${maeu.contractNumber}"]`, { timeout: 20000 }).should("contain", "#1").and("contain", space.id)
      .and("contain", "8 of 400 TEU used").and("contain", "+4 unsteered beside it").and("contain", "Price").and("contain", "$0");
    cy.get(`[data-testid="unsteered-row-${cmdu.contractNumber}"]`).should("contain", "not on it").and("contain", "Transit time").and("contain", "−$280");
    cy.get('[data-testid="steering-lane"]').select("EU-N → NAM");
    cy.get(`[data-testid="unsteered-row-${cmdu.contractNumber}"]`, { timeout: 20000 }).should("be.visible");
    cy.screenshot("sdv-1-unsteered", { capture: "viewport" });
  });

  it("Customer performance: amber under 70 % used, and the contracts their TEU went on", () => {
    openView("customers");
    const key = `id:${customer.id}`;
    cy.get(`[data-testid="customer-row-${key}"]`, { timeout: 20000 }).should("contain", "400 TEU").and("contain", "+8 pending").and("contain", "2 of 4")
      .and("contain", "Price").and("contain", "Transit time");
    cy.get(`[data-testid="customer-use-${key}"]`).should("contain", "0 %").and("have.css", "font-weight", "700");
    cy.get('[data-testid="customer-thresholds-change"]').should("be.visible"); // an admin may change them
    cy.get(`[data-testid="customer-bar-${key}"]`).focus();
    cy.get('[data-testid="customer-hover"]').should("be.visible").and("contain", maeu.contractNumber).and("contain", cmdu.contractNumber)
      .and("contain", `in their space ${space.id}`).and("contain", "Unsteered");
    cy.screenshot("sdv-2-customers", { capture: "viewport" });
  });

  it("Carrier count: the split, and what the carrier counts against the allocation", () => {
    openView("carriers");
    cy.get('[data-testid="carrier-row-MAEU"]', { timeout: 20000 }).should("be.visible");
    cy.get(`[data-testid="carrier-contract-row-${space.id}"]`).should("contain", "400").and("contain", "8").and("contain", "12").and("contain", "3 % used, 388 TEU left");
    cy.get(`[data-testid="carrier-contract-row-${cmdu.contractNumber}"]`).should("contain", "no space configuration to compare");
    cy.screenshot("sdv-3-carriers", { capture: "viewport" });
    cy.get('[data-testid="steering-view-steering"]').click(); // leave the tab on the report for the next spec
  });

  it("reads in the light theme too", () => {
    cy.window().then(win => { win.localStorage.setItem("cd_theme", "light"); });
    cy.reload();
    cy.dismissStartupGates();
    openView("customers");
    cy.get(`[data-testid="customer-row-id:${customer.id}"]`, { timeout: 20000 }).should("be.visible");
    cy.screenshot("sdv-4-customers-light", { capture: "viewport" });
    openView("carriers");
    cy.get(`[data-testid="carrier-contract-row-${space.id}"]`, { timeout: 20000 }).should("be.visible");
    cy.screenshot("sdv-5-carriers-light", { capture: "viewport" });
    cy.get('[data-testid="steering-view-steering"]').click();
    cy.window().then(win => { win.localStorage.setItem("cd_theme", "dark"); });
  });
});
