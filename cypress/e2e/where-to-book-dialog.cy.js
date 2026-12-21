/**
 * Where to book, the pop-up (phase 2 of the space configuration epic TKT-DSWSBQ, ARCHITECTURE.md §8.72; mockup "Space
 * configuration, contract first", S4, S7, S8, S10c, D1), in the browser on Contracts & Schedules:
 *   - a full option (overbooking off) is marked full and the pick moves down; booking it anyway shows "<carrier> may reject
 *     this booking", Book anyway books it, and History logs a space overage;
 *   - a contract that doesn't price the shipment's container type can't be booked, in the pop-up or the contract search;
 *   - "Don't use the steering" asks a reason code and opens the contract search; a contract taken there is booked unsteered,
 *     on no space configuration, and History logs "Booked without steering".
 *
 * Prerequisites:
 *   - npm run dev (Express :3001, Vite :5173)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - NLRTM, USNYC present in port_locations (EU-N → NAM)
 */

import { ensureOffices } from "../support/offices";

const ADMIN_EMAIL    = "claudeagent@localhost";
const ADMIN_PASSWORD = "TestFixture!2026Zq";
const inDays = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

describe("Where to book, the pop-up", () => {
  let tok, shipper, consignee, emoOfficeId, imoOfficeId, maeu, hlcu, space, lineId;
  const stamp = Date.now(), short = String(stamp).slice(-6);
  const contracts = [], shipments = [];
  let fullCase, unpricedCase;

  const api = (method, path, body) =>
    cy.request({ method, url: `/api${path}`, headers: { Authorization: `Bearer ${tok}` }, failOnStatusCode: false, ...(body !== undefined && { body }) });
  const newContract = (carrierCode, rates) => api("POST", "/contracts", { contractNumber: `WTBD-${carrierCode}-${stamp}`, carrierCode, status: "Active",
    validFrom: inDays(-7), validTo: inDays(120), legs: [{ pol: "NLRTM", pod: "USNYC" }], rates })
    .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); contracts.push(res.body.id); return res.body; });
  let seq = 0;
  // A complete shipment of the given containers; Pending (no contract yet) unless a contract is given.
  const newShipment = (types, extra = {}) => api("POST", "/shipments", {
    pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "Pending", contractId: "",
    etd: inDays(20), eta: inDays(31), cargoReadyDate: inDays(14), incoterm: "FOB", commodityCode: "9999",
    shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
    principalId: shipper.id, principalName: shipper.companyName, emoOfficeId, imoOfficeId, ...extra,
  }).then(res => {
    expect(res.status, JSON.stringify(res.body)).to.eq(201);
    shipments.push(res.body.id);
    const id = res.body.id;
    return cy.wrap(types).each(t => api("POST", "/containers", { shipmentId: id, containerNumber: `WTBD${short}${String(++seq).padStart(2, "0")}`,
      size: t.slice(0, 2), type: t.slice(2), hsCode: "940360", cargoDescription: "Flat-pack furniture", grossWeightKg: 9000, volumeCbm: 60 }))
      .then(() => id);
  });

  before(() => {
    cy.request("POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }).then(res => { tok = res.body.token; });
  });
  before(() => {
    ensureOffices(api).then(res => { emoOfficeId = res.emoOfficeId; imoOfficeId = res.imoOfficeId; });
  });
  before(() => {
    api("POST", "/customers", { companyName: `Where To Book Dialog Shipper ${stamp} BV`, city: "Rotterdam", countryIso2: "NL" }).then(res => { shipper = res.body; })
      .then(() => api("POST", "/customers", { companyName: `Where To Book Dialog Consignee ${stamp} Inc`, city: "Jersey City", countryIso2: "US" })).then(res => { consignee = res.body; })
      // #1 MAEU prices only 40' HC (no 20DC rate); #2 HLCU a flat ocean freight (every type), no space configured.
      .then(() => newContract("MAEU", [{ serviceCode: "OF", amount: 1250, currency: "USD", unit: "per_container", containerType: "40HC" }])).then(c => { maeu = c; })
      .then(() => newContract("HLCU", [{ serviceCode: "OF", amount: 1850, currency: "USD", unit: "per_container" }])).then(c => { hlcu = c; })
      .then(() => api("POST", "/allocations", { contractId: maeu.id, routingIds: [maeu.routings[0].id], customerId: shipper.id, customerName: shipper.companyName,
        allocatedTEU: 4, effectiveDate: inDays(-7), endDate: inDays(90), commodityCode: "9999" }))
      .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); space = res.body; })
      // The shipper's own line, so other specs' lines on EU-N → NAM don't change what it is offered.
      .then(() => api("POST", "/lane-steerings", { originLane: "EU-N", destLane: "NAM", customerId: shipper.id, customerName: shipper.companyName,
        validFrom: inDays(-7), validTo: inDays(90), note: `Dialog ${stamp}`, options: [{ carrierCode: "MAEU", contractId: maeu.id }, { carrierCode: "HLCU", contractId: hlcu.id }] }))
      .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); lineId = res.body.id; })
      // MAEU's 4 TEU taken by another shipment on its space, pending.
      .then(() => newShipment(["40HC", "40HC"], { contractType: "Central", contractId: maeu.id, contractRoutingId: maeu.routings[0].id, allocationId: space.id }))
      .then(() => newShipment(["40HC", "40HC"])).then(id => { fullCase = id; })
      .then(() => newShipment(["20DC"])).then(id => { unpricedCase = id; });
  });

  after(() => {
    if (lineId) api("DELETE", `/lane-steerings/${lineId}`);
    shipments.forEach(id => api("DELETE", `/shipments/${id}`));
    if (space) api("DELETE", `/allocations/${space.id}`);
    contracts.forEach(id => api("DELETE", `/contracts/${id}`));
    if (shipper) api("DELETE", `/customers/${shipper.id}`);
    if (consignee) api("DELETE", `/customers/${consignee.id}`);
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
  // Picking a contract chains into the sailing search; leave it without a sailing.
  const leaveSailingSearch = () => {
    cy.get("body").then($b => {
      if ($b.find('[data-testid="shipment-schedules-confirm-close-sailing-close-btn"]').length === 0) cy.get("body").type("{esc}");
    });
    cy.get("body").then($b => {
      if ($b.find('[data-testid="shipment-schedules-confirm-close-sailing-close-btn"]').length) cy.get('[data-testid="shipment-schedules-confirm-close-sailing-close-btn"]').click();
    });
  };

  it("a full option: marked full, the pick moves down; booked anyway after the warning, History logs a space overage", () => {
    goto(`shipments/${fullCase}/schedules`);
    cy.get('[data-testid="shipment-schedules-where-to-book"]', { timeout: 20000 }).click();
    cy.get('[data-testid="wtb-dialog"]', { timeout: 20000 }).should("be.visible");
    cy.get('[data-testid="wtb-option-1"]').should("have.attr", "data-status", "full").and("contain", "0 of 4 TEU free").and("contain", "overbooking off");
    cy.get('[data-testid="wtb-option-2-pick"]').should("contain", "steering pick");
    cy.get('[data-testid="wtb-option-2-radio"]').should("be.checked");
    cy.get('[data-testid="wtb-option-1-buy"]').should("contain", "$2,500");
    cy.get('[data-testid="wtb-option-2-buy"]').should("contain", "$3,700");
    cy.get('[data-testid="wtb-option-1-best"]').should("exist");

    cy.get('[data-testid="wtb-option-1-radio"]').check();
    // #1 comes first in the steering: booking it while full isn't against the steering (S4), only past its space.
    cy.get('[data-testid="wtb-verdict-against"]').should("not.exist");
    cy.get('[data-testid="wtb-verdict-over"]').should("contain", "has 0 TEU free, and overbooking is off");
    cy.screenshot("wtbd-1-full", { capture: "viewport" });
    cy.get('[data-testid="wtb-book"]').click();
    cy.get('[data-testid="overage-warning"]').should("be.visible").and("contain", "MAEU may reject this booking");
    cy.get('[data-testid="overage-warning-over"]').should("contain", "+4 TEU");
    cy.screenshot("wtbd-2-warning", { capture: "viewport" });
    cy.get('[data-testid="overage-warning-book"]').click();
    leaveSailingSearch();

    cy.get('[data-testid="shipment-schedules-steering-option-1-tag"]', { timeout: 20000 }).should("contain", "booked here");
    cy.get('[data-testid="shipment-schedules-steering-over"]').should("contain", "MAEU may reject the booking");
    api("GET", `/shipments/${fullCase}`).then(res => {
      expect(res.body.allocationId).to.eq(space.id);
      expect(res.body.steeringVerdict).to.eq("steered");
      expect(res.body.spaceBadge).to.eq("exceeded");
    });
    goto(`shipments/${fullCase}/history`);
    cy.contains("Space overage", { timeout: 20000 }).should("be.visible");
    cy.contains("Warned that MAEU may reject the booking; booked anyway").should("exist");
  });

  it("a type the contract doesn't price can't be booked; without the steering, the search books it unsteered", () => {
    goto(`shipments/${unpricedCase}/schedules`);
    cy.get('[data-testid="shipment-schedules-where-to-book"]', { timeout: 20000 }).click();
    cy.get('[data-testid="wtb-option-1"]', { timeout: 20000 }).should("have.attr", "data-status", "unpriced").and("contain", "can't be booked");
    cy.get('[data-testid="wtb-option-1-unpriced"]').should("contain", "The contract does not support the following container types: 20DC.");
    cy.get('[data-testid="wtb-option-1-radio"]').check();
    cy.get('[data-testid="wtb-verdict-blocked"]').should("be.visible");
    cy.get('[data-testid="wtb-book"]').should("be.disabled");
    cy.screenshot("wtbd-3-unpriced", { capture: "viewport" });

    cy.get('[data-testid="wtb-unsteer"]').click();
    cy.get('[data-testid="wtb-without"]').should("contain", "won't be counted against any space configuration");
    cy.get('[data-testid="wtb-without-search"]').should("be.disabled");
    cy.get('[data-testid="wtb-without-reason-code"]').select("TRANSIT_TIME");
    cy.get('[data-testid="wtb-without-search"]').click();

    // The contract lookup (§8.75): a contract number's row opens into its route lines (a long list starts closed).
    const openGroup = number => cy.get(`[data-testid="contract-lookup-group-${number}-toggle"]`).then($b => { if ($b.attr("aria-expanded") !== "true") cy.wrap($b).click(); });
    cy.get('[data-testid="contract-lookup-unsteered"]', { timeout: 20000 }).should("contain", "reason: Transit time");
    openGroup(maeu.contractNumber);
    openGroup(hlcu.contractNumber);
    cy.get(`[data-testid="contract-lookup-line-${maeu.id}-0-use"]`).should("be.disabled");
    cy.get(`[data-testid="contract-lookup-line-${maeu.id}-0-unpriced"]`).should("contain", "20DC");
    cy.get(`[data-testid="contract-lookup-line-${hlcu.id}-0-buy"]`).should("contain", "$1,850");
    cy.screenshot("wtbd-4-search", { capture: "viewport" });
    cy.get(`[data-testid="contract-lookup-line-${hlcu.id}-0-use"]`).click();
    cy.get('[data-testid="contract-lookup-confirm-btn"]').click();
    leaveSailingSearch();

    cy.get('[data-testid="shipment-schedules-steering-off"]', { timeout: 20000 }).should("contain", "Booked without the steering, from the contract search: Transit time");
    api("GET", `/shipments/${unpricedCase}`).then(res => {
      expect(res.body.contractId).to.eq(hlcu.id);
      expect(res.body.allocationId).to.eq("");
      expect(res.body.steeringMode).to.eq("unsteered");
      expect(res.body.steeringVerdict).to.eq("unsteered");
      expect(res.body.steeringReasonCode).to.eq("TRANSIT_TIME");
    });
    goto(`shipments/${unpricedCase}/history`);
    cy.contains("Booked without steering", { timeout: 20000 }).should("be.visible");
  });
});
