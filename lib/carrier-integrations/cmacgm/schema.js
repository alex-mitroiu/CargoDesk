"use strict";
// What CargoDesk sends to CMA CGM's Booking Request API (shipping.bookingrequest.v1, version 1.12.0, read 2026-11-25 from the
// OpenAPI file behind CMA's API portal), as CargoDesk's own JSON Schema: the fields the connector fills, with CMA's types,
// required fields, enums and limits. Every object is closed (additionalProperties false), so a field CMA doesn't define is
// refused before anything is sent: the rule lib/dcsa/validate.js validateOutbound applies to DCSA messages.
//
// CMA's OpenAPI file itself is not kept in this public repository (no licence is stated on it). tests/cmacgm-spec-drift.test.js
// downloads the current file when the network allows and fails when a field below is no longer in it, or changed type.
// Fields CargoDesk never sends (value-added services, booking remarks: the user's decision of 2026-11-27) aren't listed.

const Ajv = require("ajv");
const addFormats = require("ajv-formats");

const obj = (properties, required = []) => ({ type: "object", additionalProperties: false, properties, ...(required.length ? { required } : {}) });
const str = (max) => (max ? { type: "string", maxLength: max } : { type: "string" });
const arr = (items, max) => ({ type: "array", items, ...(max ? { maxItems: max } : {}) });
const pct = { type: "integer", minimum: 0, maximum: 100 };

const codification = obj({ codificationType: { type: "string", enum: ["UN/Locode", "GLN", "Coordinate"] }, codification: str() }, ["codificationType", "codification"]);
const place = { name: str(), internalCode: str(), locationCodifications: arr(codification, 5) };
const facility = obj({ facilityType: str(), internalCode: str(), facilityCodifications: arr(obj({ codificationType: str(), codification: str() }), 5), name: str() });
const location = obj({ ...place, facility });
const address = { address1: str(), address2: str(), address3: str(), zipCode: str(), stateOrProvince: str(), city: str(), country: str() };
const contact = { name: str(), faxNumber: str(), emailAddress: str(), telephone: str(), mobilephone: str(), website: str() };
const haulage = { haulageMode: { type: "string", enum: ["Carrier", "Merchant"] }, movementType: { type: "string", enum: ["Door", "Port", "Ramp"] } };
const mean3 = { type: "string", enum: ["Road", "Rail", "Barge"] };
const weight = { type: "number", minimum: 0, maximum: 999999 };
const kgm = (req = true) => obj({ value: { type: "number", minimum: 0 }, unit: { type: "string", enum: ["KGM"] } }, req ? ["unit", "value"] : []);

const dangerousGoods = obj({
  unNumber: { type: "string", pattern: "^\\d{4}$" },
  properShippingName: str(),
  technicalName: str(250),
  packingGroup: { type: "integer", minimum: 1, maximum: 3 },
  variation: str(),
  imoClass: str(4),
  emsNumber: str(7),
  flashPoint: obj({ value: { type: "number" }, unit: { type: "string", enum: ["C"] } }),
  marinePollutant: { type: "boolean" },
  grossWeight: kgm(),
  netWeight: kgm(),
  outerPackaging: obj({ numberOfPackages: { type: "integer", minimum: 0 }, description: str(100) }, ["numberOfPackages", "description"]),
  innerPackaging: obj({ quantity: { type: "integer", minimum: 0 }, description: str(100) }, ["description", "quantity"]),
  limitedQuantity: { type: "boolean" },
  emergencyContactDetails: obj({ contact: str(), phone: str() }, ["contact", "phone"]),
  segregationGroup: str(),
  comment: str(),
}, ["unNumber", "properShippingName", "emergencyContactDetails", "grossWeight", "netWeight", "outerPackaging", "imoClass"]);

const cargo = obj({
  equipmentIsoCode: str(4),
  equipmentQuantity: { type: "integer", minimum: 1 },
  shipperOwnedContainer: { type: "boolean" },
  equipmentReferences: arr({ type: "string", pattern: "^[A-Za-z]{4}[0-9]{7}$" }),
  commodityCode: str(),
  commodityDescription: str(),
  hazardous: { type: "boolean" },
  imdgAmendment: str(),
  weight,
  weightUOM: { type: "string", enum: ["KGM", "TNE", "LBS", "TON"] },
  volume: weight,
  volumeUOM: { type: "string", enum: ["MTQ", "FTQ"] },
  outOfGaugeDetails: obj({ height: { type: "number" }, length: { type: "number" }, width: { type: "number" } }),
  cargoItems: arr(obj({
    numberOfPackages: { type: "integer", minimum: 0 },
    weight, weightUOM: { type: "string", enum: ["KGM", "TNE", "LBS", "TON"] },
    volume: weight, volumeUOM: { type: "string", enum: ["MTQ", "FTQ"] },
    dangerousGoods: arr(dangerousGoods),
  })),
  nonOperatingReefer: { type: "boolean" },
  reeferRequirement: obj({
    carriageTemperature: { type: "number" },
    temperatureUom: { type: "string", enum: ["C", "F"] },
    ventilatedOpenPercentage: pct, dehumidityPercentage: pct, carbonDioxidePercentage: pct, oxygenPercentage: pct,
    comment: str(),
    gensetRequired: { type: "boolean" },
  }, ["carriageTemperature", "temperatureUom"]),
  emptyPickupRequirements: obj({
    customerPickupLocation: obj(place),
    requiredDate: { type: "string", format: "date" },
    meanOfTransport: mean3,
    inlandOperatorName: str(),
  }),
}, ["commodityCode", "equipmentQuantity", "weight"]);

const bookingRequest = obj({
  electronicCustomerReference: str(),
  shippingCompany: str(),
  agreementReference: str(),
  portOfLoading: location,
  portOfDischarge: location,
  exportTransport: obj({
    ...haulage,
    placeOfReceipt: obj({ ...place, collectionDate: { type: "string", format: "date-time" }, address: obj({ fullName: str(), ...address }), contact: obj(contact) }),
    meanOfTransport: mean3,
  }, ["haulageMode", "movementType"]),
  importTransport: obj({
    ...haulage,
    placeOfDelivery: obj({ ...place, deliveryDate: { type: "string", format: "date-time" }, address: obj({ fullName: str(), ...address }) }),
    meanOfTransport: mean3,
  }, ["haulageMode", "movementType"]),
  shippingtype: { type: "string", enum: ["Laden"] },
  freightPayableAt: location,
  freightPaymentMode: { type: "string", enum: ["Prepaid", "Collect"] },
  parties: arr(obj({
    code: str(),
    bookingParty: { type: "boolean" },
    role: { type: "string", enum: ["CEE", "DCD", "FOR", "NOT", "NO2", "PAY", "SHP", "3BA"] },
    name: str(),
    address: obj(address),
    externalPartnerReference: str(),
    localLegalIdentifiers: arr(obj({ lliCode: str(), lliDescription: str(), lliValue: str() }, ["lliValue"])),
    vatNumber: str(),
    contact: obj(contact),
    reference: str(20),
  })),
  journeyLegs: arr(obj({
    legSequence: { type: "integer", minimum: 1 },
    pointFrom: obj({ location, callId: str(), departureDateLocal: str() }),
    pointTo: obj({ location, callId: str(), arrivalDateLocal: str() }),
    transportation: obj({
      meanOfTransport: { type: "string", enum: ["Intermodal", "Road", "Rail/Road", "Barge/Road", "Mixed", "Rail", "Barge", "Rail/Barge", "Vessel"] },
      vehicule: obj({ vehiculeType: str(), reference: str(), referenceType: { type: "string", enum: ["IMO", "SCAC", "GLN", "Other"] } }),
      voyage: obj({ voyageReference: str(), service: obj({ code: str(), internalCode: str() }) }),
    }),
  })),
  journeyDate: obj({ departureDate: { type: "string", format: "date" }, arrivalDate: { type: "string", format: "date" } }),
  cargos: arr(cargo),
}, ["agreementReference", "freightPaymentMode", "portOfDischarge", "portOfLoading", "shippingCompany"]);

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const check = ajv.compile(bookingRequest);

// → { ok, errors: ["/cargos/0/weight must be <= 999999", …] }
function validateCmaBooking(body) {
  if (check(body)) return { ok: true, errors: [] };
  return { ok: false, errors: (check.errors || []).map(e => e.keyword === "additionalProperties"
    ? `${e.instancePath || "/"}: ${e.params.additionalProperty} isn't a CMA CGM Booking Request 1.12.0 field`
    : `${e.instancePath || "/"} ${e.message}`) };
}

module.exports = { SPEC: "shipping.bookingrequest.v1", VERSION: "1.12.0", bookingRequest, validateCmaBooking };
