/**
 * The contract lookup (2026-12-21, ARCHITECTURE.md §8.75; mockup https://claude.ai/artifact/AEzqoSoEjAgKE1q61kfmWp, the user's three
 * changes and points 1–7 decided), in the browser on Contracts & Schedules, Shanghai → Jebel Ali with no steering line:
 *   - the table: contracts grouped by number, references and route lines, "2 references · 3 of 4 routings fit", the best buy
 *     rate for the shipment's containers, the space left on a configuration, a full reference's suggestion with the price
 *     difference, a contract whose named account isn't the principal marked;
 *   - a contract with no configuration while another row has room: Confirm waits for the skip reason, and the shipment keeps it;
 *   - past a configuration's space: "<carrier> may reject this booking", Book anyway, History logs a space overage.
 *
 * Prerequisites:
 *   - npm run dev (Express :3001, Vite :5173), or the built app (CI)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - CNSHA, SGSIN, MYPKG, CNNGB, AEJEA in port_locations (FE → ME)
 */

import { ensureOffices } from "../support/offices";

const ADMIN_EMAIL    = "claudeagent@localhost";
const ADMIN_PASSWORD = "TestFixture!2026Zq";
const inDays = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

describe("Contract lookup, no steering", () => {
  let tok, orient, gulf, arabian, emoOfficeId, imoOfficeId, maeu, mscu, megOrient, megFak, spaceMaeu, spaceOrient, spaceFak;
  const stamp = Date.now(), short = String(stamp).slice(-6);
  const contracts = [], shipments = [], spaces = [];
  let viewCase, skipCase, warnCase;
  const CMDU = `CL-CMDU-${stamp}`;

  const api = (method, path, body) =>
    cy.request({ method, url: `/api${path}`, headers: { Authorization: `Bearer ${tok}` }, failOnStatusCode: false, ...(body !== undefined && { body }) });
  const rate = (serviceCode, amount, extra = {}) => ({ serviceCode, description: extra.description || serviceCode, amount, currency: "USD", unit: "per_container", ...extra });
  const newContract = body => api("POST", "/contracts", { status: "Active", validFrom: inDays(-30), validTo: inDays(200), commodityTypes: "9999", ...body })
    .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); contracts.push(res.body.id); return res.body; });
  const newSpace = (contract, routingIds, teu, customer) => api("POST", "/allocations", { contractId: contract.id, routingIds, allocatedTEU: teu,
    effectiveDate: inDays(-7), endDate: inDays(90), commodityCode: "9999", ...(customer && { customerId: customer.id, customerName: customer.companyName }) })
    .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); spaces.push(res.body.id); return res.body; });
  let seq = 0;
  // A complete shipment, Shanghai to Jebel Ali, 2 × 40' HC of household goods for Orient; Pending unless a contract is given.
  const newShipment = (extra = {}) => api("POST", "/shipments", {
    pol: "CNSHA", pod: "AEJEA", carrierCode: "MAEU", status: "Active", contractType: "Pending", contractId: "",
    etd: inDays(20), eta: inDays(33), cargoReadyDate: inDays(15), incoterm: "FOB", commodityCode: "9999",
    shipperId: orient.id, shipperName: orient.companyName, consigneeId: gulf.id, consigneeName: gulf.companyName,
    principalId: orient.id, principalName: orient.companyName, emoOfficeId, imoOfficeId, ...extra,
  }).then(res => {
    expect(res.status, JSON.stringify(res.body)).to.eq(201);
    shipments.push(res.body.id);
    const id = res.body.id;
    return cy.wrap(["40HC", "40HC"]).each(t => api("POST", "/containers", { shipmentId: id, containerNumber: `CLKU${short}${String(++seq).padStart(1, "0")}`,
      size: t.slice(0, 2), type: t.slice(2), hsCode: "940360", cargoDescription: "Household furniture, flat-packed", grossWeightKg: 9800, volumeCbm: 64 }))
      .then(() => id);
  });

  before(() => {
    cy.request("POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }).then(res => { tok = res.body.token; });
  });
  before(() => {
    ensureOffices(api).then(res => { emoOfficeId = res.emoOfficeId; imoOfficeId = res.imoOfficeId; });
  });
  before(() => {
    api("POST", "/customers", { companyName: `Orient Commodities ${stamp} Pte Ltd`, city: "Singapore", countryIso2: "SG" }).then(res => { orient = res.body; })
      .then(() => api("POST", "/customers", { companyName: `Gulf Star Trading ${stamp} LLC`, city: "Dubai", countryIso2: "AE" })).then(res => { gulf = res.body; })
      .then(() => api("POST", "/customers", { companyName: `Arabian Gulf Trading ${stamp} LLC`, city: "Sharjah", countryIso2: "AE" })).then(res => { arabian = res.body; })
      // Maersk via Singapore for Orient (a configuration with room); MSC via Singapore for another customer (none).
      .then(() => newContract({ contractNumber: `CL-MAEU-${stamp}`, carrierCode: "MAEU", namedAccountId: orient.id, namedAccount: orient.companyName,
        routings: [{ name: "CNSHA → SGSIN → AEJEA" }],
        legs: [{ pol: "CNSHA", pod: "SGSIN", vesselService: "MGX", transitDays: 5, routingIndex: 0 }, { pol: "SGSIN", pod: "AEJEA", vesselService: "MGX", transitDays: 8, routingIndex: 0 }],
        rates: [rate("OF", 1250, { containerType: "40HC", description: "Ocean Freight 40HC" }), rate("BAF", 210, { description: "Bunker Adjustment Factor" })] })).then(c => { maeu = c; })
      .then(() => newContract({ contractNumber: `CL-MSCU-${stamp}`, carrierCode: "MSCU", namedAccountId: arabian.id, namedAccount: arabian.companyName,
        routings: [{ name: "CNSHA → SGSIN → AEJEA" }],
        legs: [{ pol: "CNSHA", pod: "SGSIN", vesselService: "MEX", transitDays: 5, routingIndex: 0 }, { pol: "SGSIN", pod: "AEJEA", vesselService: "MEX", transitDays: 8, routingIndex: 0 }],
        rates: [rate("OF", 1200, { containerType: "40HC", description: "Ocean Freight 40HC" }), rate("BAF", 200, { description: "Bunker Adjustment Factor" }),
          rate("THC", 130, { description: "THC Origin — Shanghai" }), rate("BL", 50, { unit: "per_bl", description: "Bill of Lading Fee" })] })).then(c => { mscu = c; })
      // One contract number, two references: Orient's own (direct, full) and everyone's (direct, via Port Klang, and Ningbo, which doesn't fit).
      .then(() => newContract({ contractNumber: CMDU, contractRef: `ORIENT-${short}`, carrierCode: "CMDU", namedAccountId: orient.id, namedAccount: orient.companyName,
        routings: [{ name: "Direct" }], legs: [{ pol: "CNSHA", pod: "AEJEA", vesselService: "MEG1", transitDays: 14, routingIndex: 0 }],
        rates: [rate("OF", 1090, { containerType: "40HC", description: "Ocean Freight 40HC" }), rate("BAF", 240, { description: "Bunker Adjustment Factor" }),
          rate("BL", 45, { unit: "per_bl", description: "Bill of Lading Fee" })] })).then(c => { megOrient = c; })
      .then(() => newContract({ contractNumber: CMDU, contractRef: `FAK-${short}`, carrierCode: "CMDU",
        routings: [{ name: "Direct" }, { name: "via Port Klang" }, { name: "Ningbo direct" }],
        legs: [{ pol: "CNSHA", pod: "AEJEA", vesselService: "MEG1", transitDays: 14, routingIndex: 0 },
          { pol: "CNSHA", pod: "MYPKG", vesselService: "MEG2", transitDays: 6, routingIndex: 1 }, { pol: "MYPKG", pod: "AEJEA", vesselService: "MEG2", transitDays: 11, routingIndex: 1 },
          { pol: "CNNGB", pod: "AEJEA", vesselService: "MEG1", transitDays: 15, routingIndex: 2 }],
        rates: [rate("OF", 1180, { containerType: "40HC", description: "Ocean Freight 40HC", routingIndex: 0 }),
          rate("OF", 1120, { containerType: "40HC", description: "Ocean Freight 40HC", routingIndex: 1 }),
          rate("BAF", 240, { description: "Bunker Adjustment Factor" }), rate("BL", 45, { unit: "per_bl", description: "Bill of Lading Fee" })] })).then(c => { megFak = c; })
      .then(() => newSpace(maeu, [maeu.routings[0].id], 20, orient)).then(s => { spaceMaeu = s; })
      .then(() => newSpace(megOrient, [megOrient.routings[0].id], 4, orient)).then(s => { spaceOrient = s; })
      .then(() => newSpace(megFak, [megFak.routings[0].id, megFak.routings[1].id], 40)).then(s => { spaceFak = s; })
      // Orient's 4 TEU on its own reference taken by another shipment, pending.
      .then(() => newShipment({ carrierCode: "CMDU", contractType: "Central", contractId: megOrient.id, contractRoutingId: megOrient.routings[0].id, allocationId: spaceOrient.id }))
      .then(() => newShipment()).then(id => { viewCase = id; })
      .then(() => newShipment()).then(id => { skipCase = id; })
      .then(() => newShipment()).then(id => { warnCase = id; });
  });

  after(() => {
    shipments.forEach(id => api("DELETE", `/shipments/${id}`));
    spaces.forEach(id => api("DELETE", `/allocations/${id}`));
    contracts.forEach(id => api("DELETE", `/contracts/${id}`));
    [orient, gulf, arabian].forEach(c => { if (c) api("DELETE", `/customers/${c.id}`); });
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
  // Contracts & Schedules → Add Contract → Central → Search contracts: the lookup (no steering line on FE → ME).
  const openLookup = id => {
    goto(`shipments/${id}/schedules`);
    cy.get('[data-testid="shipment-schedules-contract-btn"]', { timeout: 20000 }).should("not.be.disabled").click();
    cy.get('[data-testid="shipment-schedules-contract-assign-type-field"]').contains("button", "Central").click();
    cy.get('[data-testid="shipment-schedules-contract-assign-search-btn"]').click();
    cy.get('[data-testid="contract-lookup-table"]', { timeout: 20000 }).should("be.visible");
  };
  const T = id => `[data-testid="${id}"]`;
  // A row opens into its references or route lines; a long list (other specs' contracts on the lane) starts closed.
  const openRow = toggleId => cy.get(T(toggleId)).then($b => { if ($b.attr("aria-expanded") !== "true") cy.wrap($b).click(); });
  // Picking a contract chains into the sailing search; leave it without a sailing.
  const leaveSailingSearch = () => {
    cy.get("body").then($b => {
      if ($b.find('[data-testid="shipment-schedules-confirm-close-sailing-close-btn"]').length === 0) cy.get("body").type("{esc}");
    });
    cy.get("body").then($b => {
      if ($b.find('[data-testid="shipment-schedules-confirm-close-sailing-close-btn"]').length) cy.get('[data-testid="shipment-schedules-confirm-close-sailing-close-btn"]').click();
    });
  };

  it("lists the contracts by number with their references, routings, buy price, space and the principal mark", () => {
    openLookup(viewCase);
    cy.get(T("contract-lookup-table")).should("contain", "Best buy rate").and("contain", "Remaining");
    cy.get(T(`contract-lookup-group-${CMDU}-routings`)).should("have.text", "2 references · 3 of 4 routings fit");
    cy.get(T(`contract-lookup-group-CL-MAEU-${stamp}-routings`)).should("have.text", "1 routing");
    // 2 × 1,090 + 2 × 240 + 45 on Orient's own reference, the cheapest of the number.
    cy.get(T(`contract-lookup-group-${CMDU}-buy`)).should("contain", "$2,705");
    cy.get(T(`contract-lookup-record-${maeu.id}-space`)).should("have.attr", "data-state", "fits").and("contain", "20 TEU left");
    cy.get(T(`contract-lookup-record-${mscu.id}-not-principal`)).should("contain", "Not this shipment's principal");
    cy.get(T(`contract-lookup-record-${maeu.id}-not-principal`)).should("not.exist");
    openRow(`contract-lookup-group-${CMDU}-toggle`);
    cy.get(T(`contract-lookup-record-${megOrient.id}-space`)).should("have.attr", "data-state", "past");
    cy.get(T(`contract-lookup-record-${megOrient.id}-suggestion`)).should("contain", `FAK-${short}`).and("contain", "+$60 on this shipment");
    cy.get(T(`contract-lookup-record-${megFak.id}-suggested`)).should("be.visible");
    openRow(`contract-lookup-record-${megFak.id}-toggle`);
    cy.get(T(`contract-lookup-record-${megFak.id}-routings`)).should("have.text", "2 of 3 routings fit");
    cy.get(T(`contract-lookup-record-${megFak.id}-unfit`)).should("contain", "CNNGB → AEJEA");
    cy.get(T(`contract-lookup-line-${megFak.id}-0`)).should("contain", "via Port Klang").and("contain", "MYPKG");
    openRow(`contract-lookup-group-CL-MAEU-${stamp}-toggle`);
    cy.get(T(`contract-lookup-line-${maeu.id}-0-lines-btn`)).click();
    cy.get(T(`contract-lookup-line-${maeu.id}-0-lines`)).should("contain", "Buy for 2 × 40HC").and("contain", "$2,920");
    cy.get(T(`contract-lookup-line-${maeu.id}-0`)).should("contain", "Then: the sailing search").and("contain", "SGSIN");
    cy.screenshot("contract-lookup-1-table", { capture: "viewport" });
  });

  it("a contract with no configuration while others have room: the skip reason first, kept on the shipment", () => {
    openLookup(skipCase);
    openRow(`contract-lookup-group-CL-MSCU-${stamp}-toggle`);
    cy.get(T(`contract-lookup-line-${mscu.id}-0-use`)).click();
    cy.get(T("contract-lookup-confirm-what")).should("contain", "still have room for this shipment").and("contain", spaceMaeu.id);
    cy.get(T("contract-lookup-confirm-btn")).should("be.disabled");
    cy.get(T("contract-lookup-skip-reason-code")).select("CUSTOMER_REQUEST");
    cy.screenshot("contract-lookup-2-skip-reason", { capture: "viewport" });
    cy.get(T("contract-lookup-confirm-btn")).should("not.be.disabled").click();
    leaveSailingSearch();
    cy.get('[data-testid="shipment-schedules-contract-number"]', { timeout: 20000 }).should("contain", `CL-MSCU-${stamp}`);
    api("GET", `/shipments/${skipCase}`).then(res => {
      expect(res.body.contractId).to.eq(mscu.id);
      expect(res.body.allocationId).to.eq("");
      expect(res.body.spaceSkipReason).to.eq("CUSTOMER_REQUEST");
    });
    goto(`shipments/${skipCase}/history`);
    cy.contains("Space match skipped", { timeout: 20000 }).should("be.visible");
  });

  it("past a configuration's space: the warning, Book anyway, History logs a space overage", () => {
    openLookup(warnCase);
    openRow(`contract-lookup-group-${CMDU}-toggle`);
    openRow(`contract-lookup-record-${megOrient.id}-toggle`);
    cy.get(T(`contract-lookup-line-${megOrient.id}-0-use`)).click();
    cy.get(T("contract-lookup-confirm-what")).should("contain", "Confirm shows the warning first");
    cy.get(T("contract-lookup-confirm-btn")).click();
    cy.get('[data-testid="overage-warning"]').should("be.visible").and("contain", "CMDU may reject this booking");
    cy.get('[data-testid="overage-warning-book"]').click();
    leaveSailingSearch();
    cy.get('[data-testid="shipment-schedules-contract-number"]', { timeout: 20000 }).should("contain", CMDU);
    api("GET", `/shipments/${warnCase}`).then(res => {
      expect(res.body.contractId).to.eq(megOrient.id);
      expect(res.body.allocationId).to.eq(spaceOrient.id);
    });
    goto(`shipments/${warnCase}/history`);
    cy.contains("Space overage", { timeout: 20000 }).should("be.visible");
  });
});
