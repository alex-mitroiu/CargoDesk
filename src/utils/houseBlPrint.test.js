import { describe, it, expect } from "vitest";
import { dispatchDocBuilder, BL_TERMS_PAGES_TOKEN, blTermsReference } from "./documentBuilders";
import { renderTemplateHtml } from "./templateRenderer";
import { houseBlTermsOf } from "./houseBlDocument";

// The printed House B/L (Epic TKT-C7EBU3, approved mockups https://claude.ai/artifact/Tr9cyqXe31HqYTxy63ap7Z and
// https://claude.ai/artifact/CnuymDL2eUEnxnD8oDtj57): on board or received for shipment with its date, packages
// and marks, the notify party's address, the place of issue and who signs for the carrier; the number or
// "assigned at issue", to order, originals and copies, freight as arranged or the charges, transshipment
// and on-carriage, reefer and dangerous goods, the version of an amended B/L.

const shipment = {
  id: "SHP-NLWJFQ", blNumber: "SHP-NLWJFQ-K6BHVR", blReleaseType: "Original", pol: "NLRTM", polName: "Rotterdam", pod: "USNYC", podName: "New York",
  vessel: "ZEUS", voyage: "test1", bookingRef: "HLCU123456789", carrierCode: "HLCU", freightTerms: "Prepaid", movementType: "FCL",
  shipperName: "Acme Freight B.V.", consigneeName: "Empire Logistics Partners (Brooklyn) Inc", notifyName: "Empire Logistics Partners (Brooklyn) Inc",
};
const containers = [{ containerNumber: "HLCU123456", sealNumber: "TEST", size: "40", type: "HC", hsCode: "940360", cargoDescription: "Flat-pack furniture",
  marksAndNumbers: "VLF/NYC 1-1200", numberOfPackages: 1200, packageCode: "CT", packageDescription: "Carton", grossWeightKg: 14412, volumeCbm: 23 }];
const notify = { companyName: "Empire Logistics Partners (Brooklyn) Inc", address1: "334 Furman St", city: "Brooklyn", state: "NY", postalCode: "11201", countryIso2: "US" };
const issuer = { entityName: "Rotterdam Branch", officeName: "Rotterdam Office", placeName: "Rotterdam", unlocode: "NLRTM", signatory: "Dana Visser" };
const html = extra => dispatchDocBuilder("BL01", { shipment, invNumber: "SHP-NLWJFQ-K6BHVR", invDate: "2026-10-21", notes: "", containers, parties: [], notify, issuer, ...extra });

describe("BL01, the printed House B/L", () => {
  it("says shipped on board with the loading date", () => {
    const h = html({ houseBl: { shippedOnBoard: true, onBoardDate: "2026-10-20" } });
    expect(h).toContain("SHIPPED ON BOARD 20 October 2026");
    expect(h).not.toContain("RECEIVED FOR SHIPMENT");
  });
  it("or received for shipment, before loading", () => {
    const h = html({ houseBl: { shippedOnBoard: false, receivedDate: "2026-10-19" } });
    expect(h).toContain("RECEIVED FOR SHIPMENT 19 October 2026");
    expect(h).not.toContain("SHIPPED ON BOARD");
  });
  it("without a statement it prints the old wording: shipped on board, no date", () => {
    const h = dispatchDocBuilder("BL01", { shipment, invNumber: "X", invDate: "2026-10-21", notes: "", containers, parties: [] });
    expect(h).toMatch(/<strong>SHIPPED ON BOARD<\/strong>/);
  });
  // The House B/L audit's fixes (2026-10-29): clauses added to the B/L (L4), the on-board notation (M4).
  it("prints the clauses added to it, under the fixed ones", () => {
    const h = html({ houseBl: { shippedOnBoard: true, onBoardDate: "2026-10-20", clauses: ["FREIGHT PREPAID AS ARRANGED", "L/C NO. 4471-2026 <ABN AMRO>"] } });
    expect(h).toContain("FREIGHT PREPAID AS ARRANGED<br>L/C NO. 4471-2026 &lt;ABN AMRO&gt;");
  });
  it("prints the on-board notation on a received-for-shipment B/L", () => {
    const h = html({ houseBl: { shippedOnBoard: false, receivedDate: "2026-10-19", onBoardNotationDate: "2026-10-22" } });
    expect(h).toContain("RECEIVED FOR SHIPMENT 19 October 2026");
    expect(h).toContain("SHIPPED ON BOARD 22 October 2026");
  });
  it("prints the packages, marks and the FCL clauses", () => {
    const h = html({ houseBl: { shippedOnBoard: true, onBoardDate: "2026-10-20" } });
    expect(h).toContain("1,200 CT");
    expect(h).toContain("VLF/NYC 1-1200");
    expect(h).toContain("SHIPPER'S LOAD, STOW AND COUNT · SAID TO CONTAIN");
  });
  it("gives the notify party's address, the place of issue, and who signs as carrier", () => {
    const h = html({ houseBl: { shippedOnBoard: true, onBoardDate: "2026-10-20" } });
    expect(h).toContain("334 Furman St");
    expect(h).toContain("Rotterdam (NLRTM) / 21 October 2026");
    expect(h).toContain("Rotterdam Branch, as carrier");
    expect(h).toContain("by Dana Visser, Rotterdam Office");
    expect(h).toContain("FREIGHT PREPAID AS ARRANGED, payable at Rotterdam");
    expect(h).toContain("3 (THREE)");
  });
});

describe("BL01, the remaining gaps", () => {
  const on = { shippedOnBoard: true, onBoardDate: "2026-10-20" };
  it("prints the number, or says it is assigned at issue (G5)", () => {
    expect(html({ houseBl: on })).toContain("SHP-NLWJFQ-K6BHVR");
    const draft = dispatchDocBuilder("BL01", { shipment: { ...shipment, blNumber: "" }, invNumber: "", invDate: "2026-10-21", notes: "", containers, parties: [], houseBl: on });
    expect(draft).toContain("Assigned at issue");
  });
  it("to order of the consignee, or to order with no consignee (G11)", () => {
    const ofConsignee = dispatchDocBuilder("BL01", { shipment: { ...shipment, blToOrder: "CONSIGNEE" }, invNumber: "X", invDate: "2026-10-21", notes: "", containers, parties: [], houseBl: on });
    expect(ofConsignee).toMatch(/TO ORDER OF<\/div>\s*<div class="party-name">Empire Logistics Partners \(Brooklyn\) Inc/);
    const blank = dispatchDocBuilder("BL01", { shipment: { ...shipment, blToOrder: "SHIPPER" }, invNumber: "X", invDate: "2026-10-21", notes: "", containers, parties: [], houseBl: on });
    expect(blank).toContain('<div class="party-name">TO ORDER</div>');
    const swb = dispatchDocBuilder("BL01", { shipment: { ...shipment, blReleaseType: "Seaway Bill", blToOrder: "SHIPPER" }, invNumber: "X", invDate: "2026-10-21", notes: "", containers, parties: [], houseBl: on });
    expect(swb).not.toContain("TO ORDER");
  });
  it("originals and copies as chosen; with charges, the charges table (G12, G14)", () => {
    const h = html({ houseBl: { ...on, originals: 2, copies: 4, withCharges: true }, charges: [
      { code: "OFR", name: "Ocean freight", currency: "USD", amount: 2450, paymentTerm: "PRE" },
      { code: "DTHC", name: "Destination THC", currency: "USD", amount: 395, paymentTerm: "COL" }] });
    expect(h).toContain("2 (TWO)");
    expect(h).toContain("4 (NOT NEGOTIABLE)");
    expect(h).toContain("Freight and Charges");
    expect(h).toContain("USD 2,450.00");
    expect(h).toContain("USD 395.00");
    expect(h).not.toContain("AS ARRANGED");
  });
  it("every sea leg: the first vessel, the transshipment onto the mother vessel, on-carriage by truck (G16)", () => {
    const h = html({ houseBl: on, routing: { preCarriageBy: "", onCarriageBy: "TRUCK", vessels: [
      { vessel: "MAERSK KENSINGTON", voyage: "443W", pol: "NLRTM", pod: "ESALG", role: "FIRST_SEA_GOING" },
      { vessel: "MAERSK EDMONTON", voyage: "445W", pol: "ESALG", pod: "USNYC", role: "MOTHER" }] } });
    expect(h).toContain("MAERSK KENSINGTON / 443W");
    expect(h).toContain("at ESALG on MAERSK EDMONTON / 445W (mother vessel)");
    expect(h).toMatch(/On-carriage By<\/div><div class="detail-val">Truck/);
  });
  it("a reefer's set temperature and the dangerous goods under their container (G17)", () => {
    const h = html({ houseBl: on, containers: [
      { ...containers[0], type: "RF", setTemperatureC: -18 },
      { ...containers[0], containerNumber: "MSKU1647203", isDg: true, dgClass: "3", dgUnNumber: "1263", dgProperShippingName: "PAINT" }] });
    expect(h).toContain("REEFER · SET AT -18.0 °C");
    expect(h).toContain("DANGEROUS GOODS · UN 1263 PAINT · CLASS 3");
  });
  it("an amended B/L says its version and what it replaces (G6)", () => {
    const h = html({ houseBl: on, version: 2, amendsIssueDate: "2026-10-21" });
    expect(h).toContain("VERSION 2 · AMENDED · REPLACES THE B/L ISSUED 21 OCTOBER 2026");
    expect(html({ houseBl: on })).not.toContain("AMENDED");
  });

  it("names the pages its terms are on (the server fills them in), and which terms (2026-11-10)", () => {
    const h = html({ houseBl: { ...on, terms: { languageName: "Dutch", ownerName: "Rotterdam Branch", version: 2 } } });
    expect(h).toContain(`for carriage subject to the terms and conditions on ${BL_TERMS_PAGES_TOKEN} of this Bill of Lading (Dutch, Rotterdam Branch, version 2), which form part of it.`);
    expect(h).not.toContain("terms and conditions of the carrier's House Bill of Lading");
    expect(html({ houseBl: on })).toContain("subject to all the terms and conditions of the carrier's House Bill of Lading");
    expect(BL_TERMS_PAGES_TOKEN).toBe("__BL_TERMS_PAGES__"); // = lib/bl-terms.js FACE_TOKEN
  });

  it("the terms a copy prints: the amendment's original ones, else the pick, else the office default", () => {
    const en = { key: "BRANCH:en" }, nl = { key: "BRANCH:nl" }, locked = { key: "BRANCH:nl", version: 1 };
    const terms = { options: [en, nl], defaultKey: "BRANCH:en", locked: null };
    expect(houseBlTermsOf(terms, null)).toBe(en);
    expect(houseBlTermsOf(terms, "BRANCH:nl")).toBe(nl);
    expect(houseBlTermsOf({ ...terms, locked }, "BRANCH:en")).toBe(locked);
    expect(houseBlTermsOf({ options: [], defaultKey: null }, null)).toBeNull();
  });

  // The pre-release audit, C7 (2026-11-12): a Document Template Editor layout prints the same sentence where its
  // "Terms reference" field sits; the server fills in the pages as on the built-in face.
  it("a template layout's Terms reference field names the terms pages", () => {
    const terms = { languageName: "Dutch", ownerName: "Rotterdam Branch", version: 2 };
    expect(blTermsReference(terms)).toBe(`Carriage is subject to the terms and conditions on ${BL_TERMS_PAGES_TOKEN} of this Bill of Lading (Dutch, Rotterdam Branch, version 2), which form part of it.`);
    expect(blTermsReference(null)).toBe("");
    const html = renderTemplateHtml({ docType: "BL01", pageSize: "A4", fields: [{ x: 40, y: 900, width: 700, height: 40, path: "termsReference" }] },
      { termsReference: blTermsReference(terms) });
    expect(html).toContain(`on ${BL_TERMS_PAGES_TOKEN} of this Bill of Lading (Dutch, Rotterdam Branch, version 2)`);
  });
});

// The send audit (2026-11-24, TKT-K7ICYT): the shipment's pol/pod are the route's first and last leg, so a Pick-up leg made
// the pick-up town the printed port of loading. GET /api/shipments/:id carries the sea legs' as seaPol/seaPod.
describe("the printed ports are the sea legs'", () => {
  it("prints the port of loading and discharge, not a pick-up or delivery place", () => {
    const h = dispatchDocBuilder("BL01", { shipment: { ...shipment, pol: "NLEIN", polName: "Eindhoven", pod: "USEWR", podName: "Newark",
      seaPol: "NLRTM", seaPolName: "Rotterdam", seaPod: "USNYC", seaPodName: "New York" }, invNumber: "SHP-NLWJFQ-K6BHVR", invDate: "2026-10-21",
      notes: "", containers, parties: [], notify, issuer });
    expect(h).toContain("NLRTM · Rotterdam");
    expect(h).toContain("USNYC · New York");
    expect(h).not.toContain("NLEIN · Eindhoven");
  });
  it("falls back to the shipment's own ports when the sea ports aren't given", () => {
    expect(html({})).toContain("NLRTM · Rotterdam");
  });
});
