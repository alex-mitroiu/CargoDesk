import { describe, it, expect, vi, afterEach } from "vitest";
import { createRequire } from "node:module";
import { dispatchDocBuilder } from "./documentBuilders";

// The Booking Confirmation (BC01) is built in two places: here, when someone generates it (GenerateDocumentModal), and on the
// server, when the carrier confirms and the shipment's recipients are e-mailed with it attached (C2, lib/booking-notices.js).
// lib/documents/booking-confirmation.js is a copy (the server can't load these modules: no extensions, api.js, no esbuild in
// production). Both must print the same document: change both together. The footer prints the time, so the clock is frozen.
const server = createRequire(import.meta.url)("../../lib/documents/booking-confirmation.js");

const SHIPMENT = { id: "SHP-AN36XZ", carrierCode: "MAEU", pol: "NLRTM", polName: "Rotterdam", pod: "USNYC", podName: "New York",
  seaPol: "NLRTM", seaPolName: "Rotterdam", seaPod: "USNYC", seaPodName: "New York",
  shipperName: "Van Leeuwen Meubelen BV", consigneeName: "Hudson Home Imports Inc", notifyName: "Hudson Home Imports Inc",
  etd: "2026-12-09", vessel: "MAERSK KENSINGTON", voyage: "450W", contractType: "Central", contractRef: "MAEU-SC-2026-0418",
  commodityCode: "9999", placeOfReceipt: "Van Leeuwen warehouse, Waalhaven", placeOfDelivery: "" };
const CASES = {
  "dangerous goods and a reefer, an NVOCC, notes": {
    shipment: SHIPMENT, invNumber: "SHP-AN36XZ-K4T7QD", invDate: "2026-12-08", notes: "Keep <dry> & cool",
    containers: [
      { size: "40", type: "HC", grossWeightKg: 12940, volumeCbm: 66, isDg: false },
      { size: "40", type: "HC", grossWeightKg: 11850, volumeCbm: 64.5, isDg: true, dgClass: "3" },
      { size: "40", type: "RF", grossWeightKg: 9800, volumeCbm: 58, setTemperatureC: -18 },
    ],
    parties: [{ role: "NVOCC", customerName: "Rijnmond Consolidators BV" }],
    booking: { bookingRef: "MAEU9614990G0", confirmedAt: "2026-12-05T10:12:00.000Z" },
    exportFilingItn: "X20261205123456", rateSnapshotId: "RSNAP-1A2B3C",
  },
  "plain, no extras": {
    shipment: { ...SHIPMENT, seaPol: "", seaPod: "", contractRef: "", commodityCode: "", placeOfReceipt: "" }, invNumber: "SHP-AN36XZ-AAAAAA", invDate: "2026-12-08",
    notes: "", containers: [{ size: "20", type: "GP", grossWeightKg: 0, volumeCbm: 0 }], parties: [], booking: { bookingRef: "", confirmedAt: null },
    exportFilingItn: null, rateSnapshotId: null,
  },
  "no containers yet": {
    shipment: SHIPMENT, invNumber: "X-1", invDate: "2026-01-01", notes: "", containers: [], parties: null, booking: null, exportFilingItn: null, rateSnapshotId: null,
  },
};

describe("BC01: the server's copy prints what the browser prints", () => {
  afterEach(() => vi.useRealTimers());
  for (const [name, data] of Object.entries(CASES)) {
    it(name, () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-08T09:30:00Z"));
      expect(server.buildBookingConfirmationHtml(data)).toBe(dispatchDocBuilder("BC01", data));
    });
  }
});
