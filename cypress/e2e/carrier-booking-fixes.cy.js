/**
 * The carrier booking fixes' screens (2026-11-24, booking audit epic TKT-K7ICYT; approved mockup
 * https://claude.ai/code/artifact/4623b3c4-3991-4c79-a3d2-c6c860be50cb, version 1):
 *  - Cargo → container → Dangerous Goods: the IMDG facts. The nine yes/no facts start "Not stated", the line at the bottom says
 *    the booking request is refused until all nine are answered, and the facts save with the container;
 *  - the booking goes with them, and Test Tools → DCSA Carrier → "What the carrier received" shows the DG facts and the reefer's
 *    set point on its own line;
 *  - the demo carrier asks for an update: the Booking & Review banner quotes it and leads to Details;
 *  - the demo carrier confirms, then rolls the booking: the banner says what changed until the carrier's version is accepted.
 *
 * Prerequisites:
 *   - npm run dev (Express :3001, Vite :5173), not in production (the built-in DCSA carrier plays MAEU)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

import { ensureOffices } from "../support/offices";
import { ensureContract } from "../support/contracts";

const ADMIN_EMAIL    = "claudeagent@localhost";
const ADMIN_PASSWORD = "TestFixture!2026Zq";
const FACTS = ["marinePollutant", "limitedQuantity", "exceptedQuantity", "salvagePackings", "emptyUncleanedResidue", "waste", "hot",
  "competentAuthorityApprovalRequired", "reportableQuantity"];

describe("Carrier booking fixes: dangerous goods facts, the carrier's update request and roll", () => {
  let tok, shipmentId, shipperId, consigneeId, dgId, reqRef, centralId;
  let emoOfficeId, imoOfficeId;
  const stamp = Date.now();
  const rand = String(stamp).slice(-6);
  const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

  const api = (method, path, body) =>
    cy.request({ method, url: `/api${path}`, headers: { Authorization: `Bearer ${tok}` }, failOnStatusCode: false, ...(body !== undefined && { body }) });

  before(() => {
    cy.request("POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }).then(res => { tok = res.body.token; });
  });
  before(() => {
    ensureOffices(api).then(res => { emoOfficeId = res.emoOfficeId; imoOfficeId = res.imoOfficeId; });
  });

  // A Rotterdam paint maker shipping solvent paint (UN 1263) and frozen fish in a 40' high-cube reefer to New York, MAEU, FOB.
  before(() => {
    cy.then(() => api("POST", "/customers", { companyName: `Van Wijk Coatings ${rand} BV`, address1: "Vlaardingweg 62", postalCode: "3044 CK",
      city: "Rotterdam", countryIso2: "NL", phone: "+31 10 437 2200", email: "export@vanwijkcoatings.example",
      dgEmergencyContact: { contact: "Van Wijk DG Desk", phone: "+31 10 437 2299", provider: "CHEMTREC", referenceNumber: "CCN-204417" } }))
      .then(res => { shipperId = res.body.id; })
      .then(() => api("POST", "/customers", { companyName: `Atlantic Paint Supply ${rand} LLC`, address1: "500 Port Jersey Blvd", postalCode: "07305",
        city: "Jersey City", countryIso2: "US", phone: "+1 201 555 0177" }))
      .then(res => { consigneeId = res.body.id; })
      // A Central shipment needs its contract (validation phase 2a, TKT-VP6HMB).
      .then(() => ensureContract(api, { carrierCode: "MAEU", contractNumber: "MAEU-SC-2026-0418", pol: "NLRTM", pod: "USNYC" })).then(c => { centralId = c.id; })
      .then(() => api("POST", "/shipments", {
        pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "Central", contractRef: "MAEU-SC-2026-0418", contractId: centralId,
        etd: day(12), eta: day(24), incoterm: "FOB", freightTerms: "Collect", commodityCode: "9999",
        shipperId, shipperName: `Van Wijk Coatings ${rand} BV`, consigneeId, consigneeName: `Atlantic Paint Supply ${rand} LLC`,
        principalId: consigneeId, principalName: `Atlantic Paint Supply ${rand} LLC`, emoOfficeId, imoOfficeId,
      }))
      .then(res => { expect(res.status).to.eq(201); shipmentId = res.body.id; })
      .then(() => api("POST", "/containers", { shipmentId, containerNumber: `MSKU${rand}1`, size: "40", type: "HC", isDg: true, dgClass: "3",
        dgUnNumber: "1263", dgProperShippingName: "PAINT", hsCode: "320890", cargoDescription: "Paint, solvent based", grossWeightKg: 16200,
        volumeCbm: 58, numberOfPackages: 80, packageCode: "DR" }))
      .then(res => { expect(res.status).to.eq(201); dgId = res.body.id; })
      .then(() => api("POST", "/containers", { shipmentId, containerNumber: `MNBU${rand}2`, size: "40", type: "RH", setTemperatureC: -18,
        hsCode: "030471", cargoDescription: "Frozen cod fillets", grossWeightKg: 24500, volumeCbm: 60, numberOfPackages: 1400, packageCode: "CT" }))
      .then(res => expect(res.status).to.eq(201))
      .then(() => api("POST", `/shipments/${shipmentId}/legs`, { legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC",
        etd: day(12), eta: day(24), carrierCode: "MAEU", vessel: "MAERSK KENSINGTON", vesselImo: "9333022", voyage: `${rand.slice(0, 3)}W` }))
      .then(res => expect(res.status).to.eq(201));
  });

  after(() => {
    if (shipmentId) api("DELETE", `/shipments/${shipmentId}`);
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
  const actAsCarrier = (action, message) => api("POST", `/test-tools/dcsa-sim/bookings/${reqRef}/${action}`, message ? { message } : {})
    .then(res => expect(res.status, JSON.stringify(res.body)).to.eq(200));

  it("Cargo: the DG facts start not stated, refuse the booking until all nine are answered, and save", () => {
    goto(`shipments/${shipmentId}/containers`);
    cy.get(`[data-testid="shipment-containers-row-${dgId}"]`, { timeout: 20000 }).click();
    cy.get('[data-testid="dg-facts-panel"]').should("be.visible");
    cy.get('[data-testid="dg-facts-count"]').should("have.text", "9 to state");
    cy.get('[data-testid="dg-readiness"]').should("contain", "Booking request: refused").and("contain", "marine pollutant");
    cy.get('[data-testid="dg-fact-marinePollutant-yes"]').click();
    FACTS.slice(1).forEach(k => cy.get(`[data-testid="dg-fact-${k}-no"]`).click());
    cy.get('[data-testid="dg-facts-count"]').should("have.text", "all stated");
    cy.get('[data-testid="dg-readiness"]').should("contain", "Booking request: ready").and("contain", "flash point (class 3)");
    cy.get('[data-testid="dg-pg-2"]').click();
    cy.get("#ctr-dg-flash-point").type("5");
    cy.get("#ctr-dg-ems").type("F-E S-E");
    cy.get('[data-testid="dg-readiness"]').should("contain", "Nothing missing");
    cy.get('[data-testid="shipment-containers-form-save-btn"]').click();
    cy.get(`[data-testid="shipment-containers-row-${dgId}"]`, { timeout: 15000 }).should("be.visible");
    api("GET", `/containers?shipmentId=${shipmentId}`).then(res => {
      const c = (Array.isArray(res.body) ? res.body : res.body.results).find(x => x.id === dgId);
      expect(c.dgDetails).to.include({ packingGroup: 2, flashPointC: 5, emsNumber: "F-E S-E", marinePollutant: true, waste: false, reportableQuantity: false });
    });
  });

  it("the booking goes with them; the demo carrier shows what it received", () => {
    api("POST", `/shipments/${shipmentId}/edi-messages/booking-request`, {}).then(res => {
      expect(res.status, JSON.stringify(res.body)).to.eq(201);
      reqRef = res.body.booking.carrierBookingRequestReference;
      expect(reqRef, "the demo carrier took the request").to.be.a("string").and.not.be.empty;
    });
    goto("test-tools");
    cy.get(`[data-testid="dcsa-carrier-row-${shipmentId}"]`, { timeout: 15000 }).click();
    cy.get('[data-testid="dcsa-carrier-held"]').should("contain", "What MAEU received");
    cy.get('[data-testid="dcsa-carrier-held-equipment"]').should("contain", "1 × 45R1 · -18 °C · Frozen cod fillets").and("contain", "1 × 45G1");
    cy.get('[data-testid="dcsa-carrier-held-dg"]').should("contain", "UN 1263 PAINT").and("contain", "PG II").and("contain", "EmS F-E S-E")
      .and("contain", "marine pollutant");
    cy.get('[data-testid="dcsa-carrier-held-missing"]').should("have.text", "nothing missing");
  });

  // The banner's action sends the update from Booking & Review itself (2026-11-25: version 1 drew "Go to Details", but Send
  // update to carrier is on this page).
  it("the carrier asks for an update: the banner quotes it, and its button sends the update", () => {
    actAsCarrier("requestUpdate", "Please confirm the flash point is measured closed-cup");
    goto(`shipments/${shipmentId}/booking/review`);
    cy.get('[data-testid="carrier-booking-banner"][data-tone="act"]', { timeout: 15000 })
      .should("contain", "MAEU asks for an update before it confirms.")
      .and("contain", "A High task is on the board");
    cy.get('[data-testid="carrier-booking-banner-quote"]').should("contain", "“Please confirm the flash point is measured closed-cup”");
    cy.get('[data-testid="carrier-booking-banner-cta"]').should("have.text", "Send update to carrier").click();
    cy.contains("Update sent to the carrier", { timeout: 15000 }).should("be.visible");
    cy.get('[data-testid="carrier-booking-banner"]', { timeout: 15000 }).should("have.attr", "data-tone", "wait");
  });

  it("the carrier confirms the update, then rolls the booking: the banner says what changed", () => {
    cy.wait(1500); // the demo carrier's UPDATE_RECEIVED notification
    actAsCarrier("confirm");
    actAsCarrier("rollOver");
    goto(`shipments/${shipmentId}/booking/review`);
    cy.get('[data-testid="carrier-booking-banner"][data-tone="act"]', { timeout: 15000 })
      .should("contain", "after confirming it")
      .and("contain", "Rolled to DEMO SUBSTITUTE")
      .and("contain", "The shipment keeps MAERSK KENSINGTON");
    cy.get('[data-testid="carrier-booking-banner-quote"]').should("contain", "Rolled to the next sailing: no space left on MAERSK KENSINGTON");
  });

  // ─── Mockup version 2 (approved 2026-11-25): L4, L3, L5 on a second shipment, P2 on a third ─────────────────────────────
  // B: two 40' high cubes of canned fish, which the carrier confirms in part. C: the same fish collected by the carrier from a
  // cold store in Vlaardingen, not the shipper's Rotterdam office.
  let shipmentB, refB, ctrB = [], shipmentC, pickUpC, coldStoreId;
  const coldStore = `Koelhuis Vlaardingen ${rand} BV`;
  const actAs = (ref, action, message) => api("POST", `/test-tools/dcsa-sim/bookings/${ref}/${action}`, message ? { message } : {})
    .then(res => expect(res.status, JSON.stringify(res.body)).to.eq(200));
  before(() => {
    const base = { carrierCode: "MAEU", status: "Active", contractType: "Central", contractRef: "MAEU-SC-2026-0418", etd: day(13), eta: day(25),
      incoterm: "FOB", freightTerms: "Collect", commodityCode: "9999", emoOfficeId, imoOfficeId };
    const sea = { legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC", etd: day(13), eta: day(25), carrierCode: "MAEU",
      vessel: "MAERSK KENSINGTON", vesselImo: "9333022", voyage: `${rand.slice(0, 3)}X` };
    cy.then(() => api("POST", "/shipments", { incoterm: "CIF", commodityCode: "9999", ...base, contractId: centralId, pol: "NLRTM", pod: "USNYC", shipperId, shipperName: `Van Wijk Coatings ${rand} BV`,
      consigneeId, consigneeName: `Atlantic Paint Supply ${rand} LLC`, principalId: consigneeId, principalName: `Atlantic Paint Supply ${rand} LLC` }))
      .then(res => { expect(res.status).to.eq(201); shipmentB = res.body.id; })
      .then(() => api("PUT", `/shipments/${shipmentB}/legs`, { legs: [sea] })).then(res => expect(res.status).to.eq(200))
      .then(() => api("POST", "/containers", { shipmentId: shipmentB, containerNumber: `MSKU${rand}3`, size: "40", type: "HC", hsCode: "160413",
        cargoDescription: "Canned sardines in olive oil", grossWeightKg: 21000, volumeCbm: 58, numberOfPackages: 1900, packageCode: "CT" }))
      .then(res => { expect(res.status).to.eq(201); ctrB.push(res.body.id); })
      .then(() => api("POST", "/containers", { shipmentId: shipmentB, containerNumber: `MSKU${rand}4`, size: "40", type: "HC", hsCode: "160553",
        cargoDescription: "Canned mussels", grossWeightKg: 20500, volumeCbm: 57, numberOfPackages: 1850, packageCode: "CT" }))
      .then(res => { expect(res.status).to.eq(201); ctrB.push(res.body.id); })
      .then(() => api("POST", "/customers", { companyName: coldStore, address1: "Koningin Wilhelminahaven NZ 2", postalCode: "3134 KH",
        city: "Vlaardingen", countryIso2: "NL", phone: "+31 10 460 3300", email: "planning@koelhuisvlaardingen.example" }))
      .then(res => { expect(res.status).to.eq(201); coldStoreId = res.body.id; })
      // A SPOT quote: the shared helper contract covers NLRTM → USNYC by sea only, not this carrier's pick-up at a door (a
      // Central shipment needs its contract since validation phase 2a; this test edits the route, it books nothing).
      .then(() => api("POST", "/shipments", { incoterm: "CIF", commodityCode: "9999", ...base, contractType: "SPOT", contractRef: `SPOT-Q-VLA-${rand}`, pol: "NLVLA", pod: "USNYC", shipperId, shipperName: `Van Wijk Coatings ${rand} BV`,
        consigneeId, consigneeName: `Atlantic Paint Supply ${rand} LLC`, principalId: consigneeId, principalName: `Atlantic Paint Supply ${rand} LLC` }))
      .then(res => { expect(res.status).to.eq(201); shipmentC = res.body.id; })
      .then(() => api("PUT", `/shipments/${shipmentC}/legs`, { legs: [
        { legType: "Pick-up", movementType: "Carrier's Haulage", movementBy: "Truck", pol: "NLVLA", polName: "Vlaardingen", polLocType: "Door",
          pod: "NLRTM", podLocType: "Terminal", etd: day(11), eta: day(12) }, sea] }))
      .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(200); pickUpC = res.body.find(l => l.legType === "Pick-up").id; });
  });
  after(() => {
    if (shipmentB) api("DELETE", `/shipments/${shipmentB}`);
    if (shipmentC) api("DELETE", `/shipments/${shipmentC}`);
    if (coldStoreId) api("DELETE", `/customers/${coldStoreId}`);
  });

  it("L4: the carrier confirms one container fewer: the banner says what it took and what space counts", () => {
    api("POST", `/shipments/${shipmentB}/edi-messages/booking-request`, {}).then(res => {
      expect(res.status, JSON.stringify(res.body)).to.eq(201);
      refB = res.body.booking.carrierBookingRequestReference;
    });
    cy.then(() => actAs(refB, "confirmPartially"));
    goto(`shipments/${shipmentB}/booking/review`);
    cy.get('[data-testid="carrier-booking-banner"][data-tone="act"]', { timeout: 15000 })
      .should("contain", "MAEU confirmed 1 of the 2 × 45G1 you asked for.")
      .and("contain", "Space counts only what MAEU confirmed (2 TEU)");
  });

  it("L3: a change after the carrier got it shows on Details; Send update to carrier sends the amendment", () => {
    api("GET", `/containers?shipmentId=${shipmentB}`).then(res => {
      const c = (Array.isArray(res.body) ? res.body : res.body.results).find(x => x.id === ctrB[0]);
      return api("PUT", `/shipments/${shipmentB}/containers/${c.id}`, { ...c, seals: undefined, grossWeightKg: 23800 });
    }).then(res => expect(res.status, JSON.stringify(res.body)).to.eq(200));
    goto(`shipments/${shipmentB}/booking/details`);
    cy.get('[data-testid="carrier-booking-drift"]', { timeout: 20000 }).should("contain", "Changed since MAEU got it");
    cy.get('[data-testid="carrier-booking-drift-equipment-and-cargo"]').should("contain", "41,500 kg").and("contain", "44,300 kg");
    cy.get('[data-testid="carrier-booking-drift"]').screenshot("cbf-l3-changed-since-sent");
    cy.get('[data-testid="carrier-booking-drift-send"]').click();
    cy.contains("Amendment sent", { timeout: 15000 }).should("be.visible");
    cy.get('[data-testid="carrier-booking-drift"]', { timeout: 15000 }).should("not.exist");
  });

  it("L5: the amendment waits for the carrier and can be withdrawn", () => {
    goto(`shipments/${shipmentB}/booking/review`);
    cy.get('[data-testid="carrier-booking-banner"]', { timeout: 15000 }).should("have.attr", "data-tone", "wait");
    cy.get('[data-testid="carrier-booking-withdraw-amendment-btn"]').click();
    cy.get('[data-testid="carrier-booking-withdraw-modal"]').should("contain", "DCSA AMENDMENT_CANCELLED");
    cy.get("#carrier-booking-withdraw-reason").type("Weight confirmed by phone");
    cy.get('[data-testid="carrier-booking-withdraw-confirm"]').click();
    cy.contains("Amendment withdrawn", { timeout: 15000 }).should("be.visible");
    cy.get('[data-testid="carrier-booking-withdraw-amendment-btn"]').should("not.exist");
    // The carrier's answer (AMENDMENT_CANCELLED) comes as its own notification, a moment after the withdrawal is sent.
    const carrierAnswered = (tries = 20) => api("GET", `/shipments/${shipmentB}/carrier-booking`).then(res => {
      if (res.body.carrierState?.amendedBookingStatus === "AMENDMENT_CANCELLED" || tries <= 1) return res;
      cy.wait(500);
      return carrierAnswered(tries - 1);
    });
    carrierAnswered().then(res => {
      expect(res.body.status).to.eq("Confirmed");
      expect(res.body.carrierState?.amendedBookingStatus).to.eq("AMENDMENT_CANCELLED");
    });
  });

  it("P2: \"Pick up at\" on the carrier's door pick-up names the cold store; the route view shows it", () => {
    goto(`shipments/${shipmentC}/schedules`);
    cy.get('[data-testid="shipment-schedules-route-edit-btn"]', { timeout: 20000 }).click();
    cy.get(`[data-testid="shipment-form-leg-${pickUpC}-door"]`).should("contain", "Empty: the shipper's address");
    cy.get(`[data-testid="shipment-form-leg-${pickUpC}-door-customer"]`).should("have.attr", "placeholder", "The shipper (default)")
      .type(`Koelhuis Vlaardingen ${rand}`);
    cy.get(`[data-testid="shipment-form-leg-${pickUpC}-door-customer-list"]`, { timeout: 10000 }).contains("button", coldStore).click();
    cy.get(`[data-testid="shipment-form-leg-${pickUpC}-door"]`).should("contain", "The carrier gets this customer's address for the pick-up");
    cy.get('[data-testid="shipment-schedules-legs-section"]').screenshot("cbf-p2-pick-up-at");
    cy.get('[data-testid="shipment-schedules-save-btn"]').click();
    cy.contains("Saved", { timeout: 15000 }).should("be.visible");
    api("GET", `/shipments/${shipmentC}/legs`).then(res => {
      const pk = res.body.find(l => l.id === pickUpC);
      expect(pk.polCustomerId).to.eq(coldStoreId);
      expect(pk.polCustomerName).to.eq(coldStore);
    });
    cy.get('[data-testid="shipment-schedules-route-view-btn"]').click();
    cy.get('[data-testid="shipment-schedules-rail-door"]').should("contain", `Pick up at ${coldStore}`);
  });

  // ─── Mockup version 3 (approved 2026-11-25 "for as long as … DCSA standardization 100%"): F1–F4's screens ───────────────
  // D: avocados in a 40' reefer and flower bulbs in the shipper's own 20' box; a contract signed by one of our legal entities.
  let shipmentD, reeferD, socD, contractV3, entityV3;
  before(() => {
    cy.then(() => api("GET", "/branches")).then(res => { entityV3 = (Array.isArray(res.body) ? res.body : res.body?.results || [])[0]; })
      // A database with no legal entity (CI's) gets one to sign with.
      .then(() => entityV3 ? null : api("POST", "/branches", { code: `TE${rand}`, name: `CargoDesk Test Entity ${rand} BV`, countryCode: "NL" })
        .then(res => { entityV3 = res.body; }))
      .then(() => api("POST", "/contracts", { contractNumber: `MAEU-SC-V3-${rand}`, carrierCode: "MAEU", status: "Active", validFrom: day(-1), validTo: day(90),
        legs: [{ pol: "NLRTM", pod: "USNYC" }], rates: [{ serviceCode: "OF", amount: 2350, currency: "USD", unit: "per_container" }] }))
      .then(res => { expect(res.status).to.eq(201); contractV3 = res.body; })
      .then(() => ensureContract(api, { carrierCode: "MAEU", contractNumber: "MAEU-SC-2026-0418", pol: "NLRTM", pod: "USNYC" })).then(c => { centralId = c.id; })
      .then(() => api("POST", "/shipments", { pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "Central", contractRef: "MAEU-SC-2026-0418", contractId: centralId,
        etd: day(15), eta: day(27), incoterm: "FOB", freightTerms: "Collect", commodityCode: "9999", shipperId, shipperName: `Van Wijk Coatings ${rand} BV`,
        consigneeId, consigneeName: `Atlantic Paint Supply ${rand} LLC`, principalId: consigneeId, principalName: `Atlantic Paint Supply ${rand} LLC`, emoOfficeId, imoOfficeId }))
      .then(res => { expect(res.status).to.eq(201); shipmentD = res.body.id; })
      .then(() => api("PUT", `/shipments/${shipmentD}/legs`, { legs: [{ legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC", etd: day(15), eta: day(27),
        carrierCode: "MAEU", vessel: "MAERSK KENSINGTON", vesselImo: "9333022", voyage: `${rand.slice(0, 3)}V` }] }))
      .then(res => expect(res.status).to.eq(200))
      .then(() => api("POST", "/containers", { shipmentId: shipmentD, containerNumber: `MNBU${rand}5`, size: "40", type: "RH", setTemperatureC: 5, hsCode: "080440",
        cargoDescription: "Fresh avocados", grossWeightKg: 18000, volumeCbm: 60, numberOfPackages: 1100, packageCode: "CT" }))
      .then(res => { expect(res.status).to.eq(201); reeferD = res.body.id; })
      .then(() => api("POST", "/containers", { shipmentId: shipmentD, containerNumber: `SOCU${rand}6`, size: "20", type: "GP", hsCode: "060110",
        cargoDescription: "Flower bulbs in crates", grossWeightKg: 9000, volumeCbm: 28, numberOfPackages: 400, packageCode: "CR" }))
      .then(res => { expect(res.status).to.eq(201); socD = res.body.id; });
  });
  after(() => {
    if (shipmentD) api("DELETE", `/shipments/${shipmentD}`);
    if (contractV3) api("DELETE", `/contracts/${contractV3.id}`);
  });

  it("F3/F4: the container form says whose container it is, and a reefer's settings", () => {
    goto(`shipments/${shipmentD}/containers`);
    cy.get(`[data-testid="shipment-containers-row-${socD}"]`, { timeout: 20000 }).click();
    cy.get('[data-testid="shipment-containers-form-tare-field"]').should("not.exist");
    cy.get('[data-testid="shipment-containers-form-owner-soc"]').click();
    cy.get("#ctr-tare-weight").type("2230");
    cy.get('[data-testid="shipment-containers-form-save-btn"]').click();
    cy.get(`[data-testid="shipment-containers-row-${reeferD}"]`, { timeout: 15000 }).click();
    cy.get('[data-testid="shipment-containers-form-reefer-running"]').should("contain", "Operating");
    cy.get('[data-testid="reefer-settings-panel"]').should("contain", "only what's filled in or ticked goes");
    cy.get("#ctr-reefer-humidity").type("85");
    cy.get("#ctr-reefer-air").type("25");
    cy.get('[data-testid="reefer-flag-generatorSet"]').click().should("have.attr", "aria-pressed", "true");
    cy.get('[data-testid="reefer-settings-panel"]').screenshot("cbf-v3-reefer-settings");
    cy.get('[data-testid="shipment-containers-form-save-btn"]').click();
    cy.get(`[data-testid="shipment-containers-row-${reeferD}"]`, { timeout: 15000 }).should("be.visible");
    api("GET", `/containers?shipmentId=${shipmentD}`).then(res => {
      const rows = Array.isArray(res.body) ? res.body : res.body.results;
      const soc = rows.find(c => c.id === socD), reefer = rows.find(c => c.id === reeferD);
      expect(soc.isShipperOwned).to.eq(true); expect(soc.tareWeightKg).to.eq(2230);
      expect(reefer.reeferSettings).to.include({ humidityPct: 85, airExchange: 25, airExchangeUnit: "MQH", generatorSet: true });
      expect(reefer.isNonOperatingReefer).to.eq(false);
    });
  });

  it("F3: a reefer goes as a dry box: no temperature, no settings", () => {
    goto(`shipments/${shipmentD}/containers`);
    cy.get(`[data-testid="shipment-containers-row-${reeferD}"]`, { timeout: 20000 }).click();
    cy.get('[data-testid="shipment-containers-form-reefer-nor"]').click();
    cy.get('[data-testid="shipment-containers-form-reefer-running"]').should("contain", "Goes to the carrier as a dry box");
    cy.get('[data-testid="reefer-settings-panel"]').should("not.exist");
    cy.get('[data-testid="shipment-containers-form-reefer-celsius-field"]').should("not.exist");
    cy.get('[data-testid="shipment-containers-form-save-btn"]').click();
    cy.get(`[data-testid="shipment-containers-row-${reeferD}"]`, { timeout: 15000 }).should("be.visible");
    api("GET", `/containers?shipmentId=${shipmentD}`).then(res => {
      const reefer = (Array.isArray(res.body) ? res.body : res.body.results).find(c => c.id === reeferD);
      expect(reefer.isNonOperatingReefer).to.eq(true);
      expect(reefer.setTemperatureC).to.eq(null);
    });
  });

  it("F1–F3: Carrier Booking → Details takes substitution, the arrival window, purchase orders and the eBL platform", () => {
    goto(`shipments/${shipmentD}/booking/details`);
    cy.get('[data-testid="td-beyond"]', { timeout: 20000 }).scrollIntoView();
    cy.get('[data-testid="td-substitution-true"]').click();
    cy.contains("Saved for the booking request", { timeout: 10000 });
    cy.get('[data-testid="td-arrival-from"]').type(day(27));
    cy.get('[data-testid="td-arrival-to"]').type(day(30));
    cy.get('[data-testid="td-po-shipper"]').type("VWC-PO-5501, VWC-PO-5502").blur();
    cy.get('[data-testid="td-po-consignee"]').type("APS-889").blur();
    cy.get('[data-testid="td-type-BOL"]').click();
    cy.get('[data-testid="td-ebl-platform"]').select("WAVE");
    cy.get('[data-testid="td-ebl-id"]').type(`CARGODESK-${rand}`).blur();
    cy.get('[data-testid="transport-document-dcsa"]', { timeout: 10000 }).should("contain", "isEquipmentSubstitutionAllowed").and("contain", "VWC-PO-5501");
    cy.get('[data-testid="td-empty-pickup"]').should("contain", "none now");
    cy.get('[data-testid="transport-document-section"]').screenshot("cbf-v3-details-card");
    api("GET", `/shipments/${shipmentD}/booking-request-options`).then(res => {
      const o = res.body.options;
      expect(o.equipmentSubstitution).to.eq(true);
      expect([o.arrivalFrom, o.arrivalTo]).to.deep.eq([day(27), day(30)]);
      expect(o.purchaseOrders).to.deep.eq({ shipper: ["VWC-PO-5501", "VWC-PO-5502"], consignee: ["APS-889"] });
      expect([o.eblPlatform, o.eblPlatformId]).to.deep.eq(["WAVE", `CARGODESK-${rand}`]);
    });
  });

  it("F1: the contract form says which of our legal entities signed it", () => {
    cy.then(() => { if (!entityV3) throw new Error("no legal entity in this database to sign a contract"); });
    goto("mdm-contracts");
    cy.get('[data-testid="contracts-search"]', { timeout: 15000 }).type(contractV3.contractNumber);
    cy.get(`[data-testid="contracts-row-${contractV3.id}"]`, { timeout: 15000 }).find("button").last().click();
    cy.contains("button", "Edit").click();
    cy.get('[data-testid="contract-signed-by"]', { timeout: 15000 }).should("have.value", "").select(entityV3.id);
    cy.get('[data-testid="contract-signed-by"]').parent().parent().screenshot("cbf-v3-contract-signed-by");
    cy.contains("button", "Save Changes").click();
    cy.contains("button", "Save Changes").should("not.exist");
    api("GET", `/contracts/${contractV3.id}`).then(res => {
      expect(res.body.signedByBranchId).to.eq(entityV3.id);
      expect(res.body.signedByName).to.eq(entityV3.name.slice(0, 70));
    });
  });
});
