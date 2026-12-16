/**
 * The space configuration form, contract first (TKT-PH7H6Y, 2026-12-12; mockup "Space configuration, contract first",
 * https://claude.ai/artifact/5HKaMydVHNEYuwn7ULqEJK, answers 1–11):
 *   - the contract is taken only when picked (Enter on the highlighted one), then the carrier, reference, ports, service,
 *     customer and lines fill in from it;
 *   - Service = one code ticks only its lines; another customer is noted;
 *   - allocated by ISO week the Confirmed TEU spreads over the weeks, the overbooking is planned into them, and weeks planned
 *     past the cap can't be created until spread again;
 *   - a routing added to this configuration only;
 *   - Create, the list's notes, and Edit reopening it as saved.
 *
 * Prerequisites:
 *   - npm run dev (Express :3001, Vite :5173)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - CNSHA, SGSIN, AEJEA, OMSOH present in port_locations
 */

const ADMIN_EMAIL    = "claudeagent@localhost";
const ADMIN_PASSWORD = "TestFixture!2026Zq";
const inDays = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
// The Monday n days from now, as YYYY-MM-DD.
const mondayIn = n => { const d = new Date(Date.now() + n * 864e5); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const T = id => `[data-testid="${id}"]`;

describe("Space configuration form, contract first", () => {
  let tok, orient, gulf, msc;
  const stamp = String(Date.now()).slice(-6);

  const api = (method, path, body) =>
    cy.request({ method, url: `/api${path}`, headers: { Authorization: `Bearer ${tok}` }, failOnStatusCode: false, ...(body !== undefined && { body }) });

  before(() => {
    cy.request("POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }).then(res => { tok = res.body.token; });
  });
  before(() => {
    api("POST", "/customers", { companyName: `Orient Commodities ${stamp} Pte Ltd`, city: "Singapore", countryIso2: "SG" }).then(res => { orient = res.body; })
      .then(() => api("POST", "/customers", { companyName: `Gulf Star Trading ${stamp} LLC`, city: "Dubai", countryIso2: "AE" })).then(res => { gulf = res.body; })
      // Two services on one contract: EMR direct, LSX to Singapore then AMB (the user's premium-or-regular example).
      .then(() => api("POST", "/contracts", { contractNumber: `MSCU-2026-UI-${stamp}`, contractRef: `UI-${stamp}`, carrierCode: "MSCU", status: "Active",
        validFrom: inDays(-30), validTo: inDays(365), namedAccountId: orient.id, namedAccount: orient.companyName,
        routings: [{ name: "Emerald direct" }, { name: "Lone Star via Singapore" }],
        legs: [{ pol: "CNSHA", pod: "AEJEA", vesselService: "EMR", transitDays: 18, routingIndex: 0 },
          { pol: "CNSHA", pod: "SGSIN", vesselService: "LSX", transitDays: 7, routingIndex: 1 }, { pol: "SGSIN", pod: "AEJEA", vesselService: "AMB", transitDays: 12, routingIndex: 1 }],
        rates: [{ serviceCode: "OF", amount: 1500, currency: "USD", unit: "per_container" }] }))
      .then(res => { expect(res.status, JSON.stringify(res.body)).to.eq(201); msc = res.body; });
  });

  beforeEach(() => {
    cy.loginSession(ADMIN_EMAIL, ADMIN_PASSWORD, { acceptLicense: true });
    cy.visit("/");
    cy.dismissStartupGates();
    cy.window().then(win => { win.location.hash = "space-configs"; });
    cy.dismissStartupGates();
  });

  it("takes the contract only when picked, fills in from it, and creates a configuration by ISO week with an added routing", () => {
    cy.contains("button", "＋ Add Configuration", { timeout: 15000 }).should("not.be.disabled").click();
    cy.get(T("space-config-form")).should("be.visible");
    cy.get(T("scf-contract")).type(`ui-${stamp}`);
    cy.get(T(`scf-contract-option-${msc.id}`), { timeout: 15000 }).should("be.visible");
    cy.get(T("scf-summary")).should("not.exist"); // typed, not taken (answer 2)
    cy.get(T("scf-contract")).type("{enter}");
    cy.get(T("scf-summary")).should("contain", `MSCU-2026-UI-${stamp}`).and("contain", "2 routing lines");
    cy.get(T("scf-carrier")).should("have.value", "MSCU");
    cy.get(T("scf-reference")).should("have.value", `UI-${stamp}`);
    cy.get(T("scf-pol")).should("have.value", "CNSHA");
    cy.get(T("scf-customer")).should("have.value", orient.companyName);
    cy.get(T("scf-service")).find("option").first().should("have.text", "All (EMR, LSX, AMB)");

    // One service ticks only its lines; another customer is noted (answers 4 and 7).
    cy.get(T("scf-service")).select("EMR");
    cy.get(T(`scf-line-${msc.routings[0].id}`)).find("input").should("be.checked");
    cy.get(T(`scf-line-${msc.routings[1].id}`)).find("input").should("not.be.checked");
    cy.get(T("scf-customer")).clear().type(`Gulf Star Trading ${stamp}`);
    cy.contains('[role="option"]', `Gulf Star Trading ${stamp}`, { timeout: 10000 }).trigger("mousedown", { button: 0 });
    cy.get(T("scf-not-named")).should("be.visible");
    cy.get(T("scf-use-named")).should("be.visible");

    // Five ISO weeks, 40 TEU spread to 8 a week; +10 % lets them add up to 44 (answers 8 and 11).
    const mon = mondayIn(28), sun = new Date(Date.parse(`${mon}T00:00:00Z`) + 34 * 864e5).toISOString().slice(0, 10);
    cy.get(T("scf-from")).clear().type(mon);
    cy.get(T("scf-to")).clear().type(sun);
    cy.get(T("scf-teu")).clear().type("40");
    cy.get(T("scf-basis-week")).click();
    cy.get('[aria-label^="TEU in week"]').should("have.length", 5).each($i => expect($i.val()).to.eq("8"));
    cy.get(T("scf-ob-on")).click();
    cy.get(T("scf-ob-note")).should("contain", "44 TEU: 40 confirmed + 4 overbooking");
    cy.get('[aria-label^="TEU in week"]').first().clear().type("20");
    cy.get(T("scf-why")).should("contain", "TEU too many");
    cy.get(T("scf-save")).should("be.disabled");
    cy.get(T("scf-respread")).click();
    cy.get(T("scf-why")).should("not.exist");

    // A routing for this configuration only; the reference's own line is refused (answer 9).
    cy.get(T("scf-add-routing-open")).click();
    cy.get(T("scf-routing-pol")).type("CNSHA");
    cy.get(T("scf-routing-pod")).type("AEJEA");
    cy.get(T("scf-routing-problem")).should("contain", "already a routing line");
    cy.get(T("scf-routing-pod")).clear().type("OMSOH");
    cy.get(T("scf-routing-save"), { timeout: 10000 }).should("not.be.disabled").click();
    cy.get(T("scf-own-0")).should("contain", "CNSHA → OMSOH").and("contain", "this configuration only");
    cy.get(T("scf-verdict")).should("contain", "Nothing else holds these lines");
    cy.screenshot("space-config-form-1-before-create", { capture: "viewport" });

    cy.get(T("scf-save")).click();
    cy.get(T("space-config-form")).should("not.exist");
    cy.get('[data-testid^="space-row-not-named-"]', { timeout: 15000 }).should("have.length.at.least", 1);
    cy.contains('[data-testid^="space-configs-row-"]', `Gulf Star Trading ${stamp}`)
      .should("contain", "+1 added here").and("contain", "40 TEU + 10 % · by ISO week");
  });

  it("Edit reopens the configuration as it was saved", () => {
    cy.contains('[data-testid^="space-configs-row-"]', `Gulf Star Trading ${stamp}`, { timeout: 15000 }).within(() => cy.get("button").last().click());
    cy.contains("button, [role='menuitem']", /^Edit$/).click();
    cy.get(T("space-config-form")).should("contain", "Edit space configuration");
    cy.get(T("scf-contract")).should("have.value", `MSCU-2026-UI-${stamp}`);
    cy.get(T("scf-service")).should("have.value", "EMR");
    cy.get(T("scf-customer")).should("have.value", gulf.companyName);
    cy.get(T("scf-own-0")).should("contain", "CNSHA → OMSOH");
    cy.get('[aria-label^="TEU in week"]').should("have.length", 5);
    cy.get(T("scf-ob-note")).should("contain", "40 confirmed + 4 overbooking");
    cy.contains("button", "Back to the list").click();
    cy.contains("button", "＋ Add Configuration").should("be.visible");
  });
});
