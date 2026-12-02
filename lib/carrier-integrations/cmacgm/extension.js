"use strict";
// The CMA CGM extension, cmacgm.bookingrequest.v1 (the CarrierBooking API Hub, 2026-11-27, epic TKT-88BNTD; the research
// document's section 5). Only what a DCSA Booking 2.0.4 body can't say and CMA CGM's Booking Request 1.12.0 can, as business
// values a person states. CMA's own codes (shipping company, location and facility codes, service internal codes, call ids)
// are looked up by the connector, never stored here.
//
// Version 1, by the user's decisions of 2026-11-27 ("let's go with your recommendations"):
//   - value-added services and booking remarks are left out (question 5);
//   - the vents' opening as a percentage is required when a reefer's vents are open (question 10): DCSA says only open or
//     closed, and CMA wants a number that is never guessed;
//   - behalfOf (the end customer's CMA partner code) defaults to the partner code kept on the customer (question 4); a value
//     here overrides it for one booking.
// Ranges and lengths are CMA's own (shipping.bookingrequest.v1 1.12.0, read 2026-11-25).

const NAME = "cmacgm.bookingrequest.v1";
const TEXT = n => ({ type: "string", minLength: 1, maxLength: n });
const PERCENT = { type: "integer", minimum: 0, maximum: 100 };
const METRES = { type: "number", exclusiveMinimum: 0, maximum: 99 };

const booking = {
  type: "object", additionalProperties: false,
  properties: {
    // The end customer we book for, as CMA knows it ("Mandatory if you are a Third Party").
    behalfOf: { type: "string", pattern: "^[A-Za-z0-9]{1,20}$" },
  },
};

const container = {
  type: "object", additionalProperties: false,
  properties: {
    // "IMDG Amendment is required if Hazardous is true" (HZ3_ERR); it must exist at CMA on the booking's date, e.g. "41".
    imdgAmendment: { type: "string", pattern: "^[0-9]{2}(-[0-9]{2})?$" },
    // Per dangerous goods item of the container, matched by UN number.
    dangerousGoods: {
      type: "array", maxItems: 50,
      items: {
        type: "object", additionalProperties: false, required: ["unNumber"],
        properties: { unNumber: { type: "string", pattern: "^\\d{4}$" }, variation: TEXT(250), comment: TEXT(500) },
      },
    },
    reefer: {
      type: "object", additionalProperties: false,
      properties: { ventilatedOpenPercentage: PERCENT, comment: TEXT(500) },
    },
    // How the merchant's trucker (railer, barge operator) collects the empty, and who it is. Only with merchant haulage at
    // origin (CMA's EPU_ERR).
    emptyPickup: {
      type: "object", additionalProperties: false,
      properties: { meanOfTransport: { type: "string", enum: ["Road", "Rail", "Barge"] }, inlandOperatorName: TEXT(100) },
    },
    // Out-of-gauge cargo, in metres (OOG_ERR when too high).
    outOfGaugeDetails: {
      type: "object", additionalProperties: false,
      properties: { height: METRES, length: METRES, width: METRES },
    },
  },
};

const labels = {
  "/behalfOf": "Book on behalf of (CMA partner code)",
  "/imdgAmendment": "IMDG amendment",
  "/dangerousGoods/[]/unNumber": "UN number",
  "/dangerousGoods/[]/variation": "Variation",
  "/dangerousGoods/[]/comment": "Dangerous goods comment",
  "/reefer/ventilatedOpenPercentage": "Vents open (%)",
  "/reefer/comment": "Reefer comment",
  "/emptyPickup/meanOfTransport": "Empty collected by",
  "/emptyPickup/inlandOperatorName": "Empty collected by (operator)",
  "/outOfGaugeDetails/height": "Out of gauge: height (m)",
  "/outOfGaugeDetails/length": "Out of gauge: length (m)",
  "/outOfGaugeDetails/width": "Out of gauge: width (m)",
};

module.exports = { NAME, definition: { name: NAME, title: "CMA CGM booking", carrierName: "CMA CGM", booking, container, labels } };
