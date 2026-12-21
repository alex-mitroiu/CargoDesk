/**
 * Leaving a page asks every editor with unsaved edits first (validation phase 3, TKT-A5T5YD; the approved mockup
 * https://claude.ai/code/artifact/59f82671-bcbb-4cf2-b5b3-5e1e3ac76acb, screen 1). One case per way out:
 *   - Back (the browser's history): edits that can't be saved keep the page, the address goes back to it, and it says why;
 *   - a change of address that isn't navigate() (the command palette sets the hash): valid edits are saved, then it moves on;
 *   - Sign Out: edits that can't be saved keep the user signed in on the page; valid ones are saved before signing out;
 *   - closing or reloading the tab: the browser's own "Leave site?" warning while something is unsaved, none once saved;
 *   - a field that saves when it's left (the Loading plan's notes): Back never blurs it, so the registry does, and waits;
 *   - a dialog (the service request): Back saves it first;
 *   - the New Shipment form: untouched it lets go, half filled it keeps the page and names what's missing, Cancel drops it.
 * The » bar and the sidebar (navigate()) are covered by shipment-advance-bar.cy.js.
 *
 * Prerequisites:
 *   - npm run dev (Express :3001, Vite :5173)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

import { ensureOffices } from "../support/offices";

const ADMIN_EMAIL    = "claudeagent@localhost";
const ADMIN_PASSWORD = "TestFixture!2026Zq";

describe("Leaving a page saves first, every way out", () => {
  let tok, shipperId, consigneeId, shipmentId, vgmServiceId, loadingServiceId, containerId, emoOfficeId, imoOfficeId;
  const stamp = Date.now();
  const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

  const api = (method, path, body) =>
    cy.request({ method, url: `/api${path}`, headers: { Authorization: `Bearer ${tok}` }, failOnStatusCode: false, ...(body !== undefined && { body }) });

  before(() => {
    cy.request("POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }).then(res => { tok = res.body.token; });
  });
  before(() => {
    ensureOffices(api).then(res => { emoOfficeId = res.emoOfficeId; imoOfficeId = res.imoOfficeId; });
  });
  before(() => {
    api("POST", "/customers", { companyName: `Leave Page Shipper ${stamp} BV` }).then(res => { shipperId = res.body.id; })
      .then(() => api("POST", "/customers", { companyName: `Leave Page Consignee ${stamp} Inc` })).then(res => { consigneeId = res.body.id; })
      // An FCL export, Rotterdam to New York, 1 × 40' HC of furniture, with an export VGM service ordered.
      .then(() => api("POST", "/shipments", {
        pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "Pending", contractId: "",
        etd: day(10), eta: day(22), incoterm: "FOB", commodityCode: "9999", cargoReadyDate: day(7),
        shipperId, shipperName: `Leave Page Shipper ${stamp} BV`, consigneeId, consigneeName: `Leave Page Consignee ${stamp} Inc`,
        principalId: shipperId, principalName: `Leave Page Shipper ${stamp} BV`, emoOfficeId, imoOfficeId,
      }))
      .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); shipmentId = res.body.id; })
      .then(() => api("POST", "/containers", { shipmentId, containerNumber: `LPRU${String(stamp).slice(-6)}4`, size: "40", type: "HC",
        hsCode: "940360", cargoDescription: "Wooden dining furniture, flat-packed", grossWeightKg: 9850, volumeCbm: 62 }))
      .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); containerId = res.body.id; })
      .then(() => api("POST", `/shipments/${shipmentId}/services`, { side: "Export", serviceType: "VGM", requestedDate: day(8) }))
      .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); vgmServiceId = res.body.id; })
      // Loading at the shipper's warehouse in Rotterdam, the day before the VGM: its plan's notes save when they're left.
      .then(() => api("POST", `/shipments/${shipmentId}/services`, { side: "Export", serviceType: "Loading", requestedDate: day(7) }))
      .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); loadingServiceId = res.body.id; });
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
  const vgmNotes = () => cy.get("#svcvgm-details-section textarea", { timeout: 20000 });
  const savedNotes = () => api("GET", `/shipments/${shipmentId}/services`).then(res => (res.body || []).find(s => s.id === vgmServiceId)?.notes || "");
  const invalidContainer = () => {
    goto(`shipments/${shipmentId}/containers`);
    cy.contains("button", "Add Container", { timeout: 20000 }).click();
    cy.get('[data-testid="shipment-containers-form-container-number-field"] input').type("AB");
  };

  it("Back with edits that can't be saved keeps the page and says why", () => {
    goto(`shipments/${shipmentId}`);
    cy.get('[data-testid="shipment-advance-bar"]', { timeout: 20000 });
    invalidContainer();
    cy.go("back");
    cy.contains(/Container form: incomplete or invalid fields/, { timeout: 10000 }).should("be.visible");
    cy.hash().should("eq", `#shipments/${shipmentId}/containers`);
    cy.get('[data-testid="shipment-containers-form"]').should("be.visible");
    cy.screenshot("leave-page-1-back-refused", { capture: "viewport" });
  });

  it("a change of address (the command palette's way) saves valid edits first, then moves on", () => {
    const text = `Shipper weighs at the depot (Method 1) — ${stamp}`;
    goto(`shipments/${shipmentId}/services/export/vgm`);
    vgmNotes().clear().type(text);
    cy.window().then(win => { win.location.hash = "kanban"; });
    cy.contains("Notes saved", { timeout: 10000 }).should("be.visible");
    cy.hash().should("eq", "#kanban");
    savedNotes().should("eq", text);
  });

  it("Sign Out with edits that can't be saved keeps the user signed in on the page", () => {
    invalidContainer();
    cy.get('[data-testid="user-avatar-btn"]').click();
    cy.contains("Sign Out").click();
    cy.contains(/Container form: incomplete or invalid fields/, { timeout: 10000 }).should("be.visible");
    cy.get('[data-testid="user-avatar-btn"]').should("be.visible");
    cy.hash().should("eq", `#shipments/${shipmentId}/containers`);
  });

  it("Sign Out saves valid edits, then signs out", () => {
    const text = `Second box calculated (Method 2) — ${stamp}`;
    goto(`shipments/${shipmentId}/services/export/vgm`);
    vgmNotes().clear().type(text);
    cy.get('[data-testid="user-avatar-btn"]').click();
    cy.contains("Sign Out").click();
    cy.hash({ timeout: 10000 }).should("eq", "#login");
    savedNotes().should("eq", text);
  });

  it("closing or reloading the tab gets the browser's warning while something is unsaved, and none once it's saved", () => {
    const unload = () => cy.window().then(win => {
      const e = new win.Event("beforeunload", { cancelable: true });
      win.dispatchEvent(e);
      return e.defaultPrevented;
    });
    goto(`shipments/${shipmentId}/services/export/vgm`);
    vgmNotes().clear().type(`Weighbridge ticket to follow — ${stamp}`);
    unload().should("eq", true);
    cy.get("#svcvgm-save-notes-btn").click();
    cy.contains("Notes saved", { timeout: 10000 }).should("be.visible");
    unload().should("eq", false);
  });

  // Idle sign-out (the user, 2026-12-04): edits that pass are saved first; the rest are discarded with the page and nothing
  // is kept on this computer. The shared last-activity time is set far back, so the app's own 15-second check signs out
  // (the first case), or the next mouse move does, at once: activity after the timeout ends the session rather than keeping
  // it open (the second case; fixed 2026-12-21).
  const goIdle = () => cy.window().then(win => { win.localStorage.setItem("cargodesk_last_activity", "1"); });
  const storedText = () => cy.window().then(win => JSON.stringify([{ ...win.localStorage }, { ...win.sessionStorage }]));

  it("idle sign-out saves edits that pass before signing out", () => {
    const text = `Weighed at the depot before gate-in (Method 1) — idle ${stamp}`;
    goto(`shipments/${shipmentId}/services/export/vgm`);
    vgmNotes().clear().type(text);
    goIdle();
    cy.contains("Logged out due to inactivity", { timeout: 30000 }).should("be.visible");
    cy.contains("Not saved, so discarded").should("not.exist");
    savedNotes().should("eq", text);
  });

  it("idle sign-out discards edits that can't be saved, says which, and keeps nothing on this computer", () => {
    const typed = `ZQX${String(stamp).slice(-5)}`; // not a container number (4 letters, 7 digits)
    goto(`shipments/${shipmentId}/containers`);
    cy.contains("button", "Add Container", { timeout: 20000 }).click();
    cy.get('[data-testid="shipment-containers-form-container-number-field"] input').type(typed);
    goIdle();
    cy.get("body").trigger("mousemove");
    cy.contains("Logged out due to inactivity. Not saved, so discarded: Container form.", { timeout: 5000 }).should("be.visible");
    storedText().should(t => expect(t).not.to.contain(typed));
    api("GET", `/containers?shipmentId=${shipmentId}`).its("body")
      .should(list => expect((Array.isArray(list) ? list : list?.results || []).some(c => String(c.containerNumber || "").includes(typed))).to.eq(false));
  });

  it("a field that saves when it's left: Back (which never takes the focus off it) saves it first", () => {
    const text = `Heaviest crates at the doors — ${stamp}`;
    goto(`shipments/${shipmentId}`);
    cy.get('[data-testid="shipment-advance-bar"]', { timeout: 20000 });
    goto(`shipments/${shipmentId}/services/export/loading`);
    cy.get(`#svcplan-row-${containerId}-notes`, { timeout: 20000 }).clear().type(text);
    cy.focused().should("have.id", `svcplan-row-${containerId}-notes`);
    cy.go("back");
    cy.hash({ timeout: 10000 }).should("eq", `#shipments/${shipmentId}`);
    api("GET", `/shipments/${shipmentId}/services/${loadingServiceId}/loading-plan`)
      .its("body").should(lines => expect((lines || []).find(l => l.containerId === containerId)?.notes).to.eq(text));
  });

  it("the service request dialog: Back saves the request first", () => {
    const note = `Customs broker at the terminal, papers by ${day(6)} — ${stamp}`;
    goto(`shipments/${shipmentId}/containers`);
    cy.contains("button", "Add Container", { timeout: 20000 });
    goto(`shipments/${shipmentId}`);
    cy.get("#svcpanel-export-request-btn", { timeout: 20000 }).click();
    cy.get("#svcform-type").select("Customs Clearance");
    cy.get("#svcform textarea").type(note);
    cy.go("back");
    cy.contains("Export service requested", { timeout: 10000 }).should("be.visible");
    cy.hash().should("eq", `#shipments/${shipmentId}/containers`);
    api("GET", `/shipments/${shipmentId}/services`)
      .its("body").should(list => expect((list || []).find(s => s.notes === note)?.serviceType).to.eq("Customs Clearance"));
  });

  it("the New Shipment form: untouched it lets the user go; half filled it keeps the page and says what's missing; Cancel drops it", () => {
    goto("shipments/new");
    cy.get('[data-testid="shipment-form-page"]', { timeout: 20000 });
    cy.window().then(win => { win.location.hash = "kanban"; });
    cy.hash({ timeout: 10000 }).should("eq", "#kanban");
    goto("shipments/new");
    cy.get('[data-testid="shipment-form-booking-ref-field"] input', { timeout: 20000 }).type(`BK-${String(stamp).slice(-6)}`);
    cy.window().then(win => { win.location.hash = "kanban"; });
    cy.contains(/New shipment: missing required fields/, { timeout: 10000 }).should("be.visible");
    cy.hash().should("eq", "#shipments/new");
    cy.get('[data-testid="shipment-form-page"]').should("be.visible");
    cy.on("window:confirm", text => { expect(text).to.eq("Discard your changes to this shipment?"); return true; });
    cy.get('[data-testid="shipment-form-cancel-btn"]').click();
    cy.hash({ timeout: 10000 }).should("eq", "#shipments");
  });
});
