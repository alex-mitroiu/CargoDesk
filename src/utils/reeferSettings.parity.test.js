import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import * as browser from "./reeferSettings";

// A reefer's settings exist twice: the browser's (the Cargo form) and the server's (lib/reefer-settings.js: the booking request,
// the House B/L). Both must answer the same (2026-11-25, F4, TKT-9RJLLR); every result is valid DCSA ActiveReeferSettings.
const server = createRequire(import.meta.url)("../../lib/reefer-settings.js");
const { validateOutboundSchema } = createRequire(import.meta.url)("../../lib/dcsa/validate.js");

const SAVES = [
  {},
  { humidityPct: "85", airExchange: 25, generatorSet: true, preCooling: true },
  { o2Pct: 5, co2Pct: "3,5", coldTreatment: true, airExchangeUnit: "fqh", airExchange: "900" },
  { ventilationOpen: true, drainholesOpen: false, bulbMode: true },
  { humidityPct: 120 }, { o2Pct: -1 }, { airExchangeUnit: "LPS" }, { generatorSet: "yes" },
  { humidityPct: "", airExchange: null },
];

describe("Reefer settings: the browser and the server agree, and stay within DCSA", () => {
  it("normalize, stored, dcsaFields, summary and lineKey", () => {
    for (const body of SAVES) {
      const a = browser.normalize(body, ""), b = server.normalize(body, "");
      expect(a).toEqual(b);
      if (a.error) continue;
      expect(browser.stored(a.settings)).toBe(server.stored(b.settings));
      for (const t of [null, -18, 4.5]) {
        const fields = server.dcsaFields(b.settings, t);
        expect(browser.dcsaFields(a.settings, t)).toEqual(fields);
        if (fields) expect(validateOutboundSchema("bkg", "ActiveReeferSettings", fields).ok).toBe(true);
        // The House B/L's (eBL 3.0 transport document): no genset or pre-cooling there.
        const ebl = server.dcsaFields(b.settings, t, { standard: "ebl" });
        expect(browser.dcsaFields(a.settings, t, { standard: "ebl" })).toEqual(ebl);
        if (ebl) expect(validateOutboundSchema("ebl", "ActiveReeferSettings", ebl).ok).toBe(true);
      }
      expect(browser.summary(a.settings)).toBe(server.summary(b.settings));
      expect(browser.lineKey(a.settings)).toBe(server.lineKey(b.settings));
    }
  });
  it("sends a ticked setting as true and an unticked one not at all; the air exchange unit only with an air exchange", () => {
    const { settings } = server.normalize({ generatorSet: true, ventilationOpen: false, humidityPct: 85 }, "");
    expect(server.dcsaFields(settings, -1)).toEqual({ temperatureSetpoint: -1, temperatureUnit: "CEL", humiditySetpoint: 85, isGeneratorSetRequired: true });
    expect(server.dcsaFields(server.normalize({ airExchange: 25 }, "").settings, 2)).toEqual({ temperatureSetpoint: 2, temperatureUnit: "CEL",
      airExchangeSetpoint: 25, airExchangeUnit: "MQH" });
    expect(server.dcsaFields(server.normalize({ o2Pct: 5 }, "").settings, 1)).toEqual({ temperatureSetpoint: 1, temperatureUnit: "CEL", o2Setpoint: 5,
      isControlledAtmosphereRequired: true });
    expect(server.dcsaFields("", null)).toBeNull();
  });
  it("Booking 2.0.4 requires the set point in every ActiveReeferSettings: settings without one send nothing and say so", () => {
    const { settings } = server.normalize({ humidityPct: 85, generatorSet: true }, "");
    expect(server.dcsaFields(settings, null)).toBeNull();
    expect(server.needsSetPoint(settings, null)).toBe(true);
    expect(server.needsSetPoint(settings, -18)).toBe(false);
    expect(server.needsSetPoint("", null)).toBe(false);
    expect(browser.needsSetPoint(settings, null)).toBe(true);
  });
});
