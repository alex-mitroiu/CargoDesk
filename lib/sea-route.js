"use strict";
// The sea part of a shipment's route, for every message to a carrier (2026-11-24, the booking audit epic TKT-K7ICYT: the
// gap review's B2 and the send audit after it).
//
// shipments.pol / pod follow the route's FIRST and LAST leg (syncShipmentFromLegs), which can be a pick-up town or a
// delivery place before or after the sea legs; its vessel, voyage and IMO are the MAIN sea leg's (lib/mainLeg.js). A
// carrier message wants the sea legs': the port of loading is where the cargo goes onto the first sea-going vessel, the port
// of discharge where it comes off the last one, and a VGM names that first sea-going vessel. The booking, the Shipping
// Instructions, the VGM, the House B/L and the Master B/L check all read them here. A shipment with no sea leg yet keeps
// its own pol/pod/vessel. Same sea-leg test as syncShipmentFromLegs and lib/carrier-offices.js portsOf.

const isSeaLeg = l => (l.leg_type ? l.leg_type === "SEA" : l.mot === "SEA");
const up = v => String(v || "").trim().toUpperCase();

// legs: shipment_legs rows in leg order; shipment: the shipments row.
// → { pol, pod, firstVessel: { vessel, voyage, vesselImo } }
function seaRoute(legs = [], shipment = {}) {
  const sea = (legs || []).filter(isSeaLeg);
  const first = sea[0] || null, last = sea[sea.length - 1] || null;
  return {
    pol: up(first?.pol || shipment.pol),
    pod: up(last?.pod || shipment.pod),
    firstVessel: first && first.vessel
      ? { vessel: first.vessel || "", voyage: first.voyage || "", vesselImo: first.vessel_imo || "" }
      : { vessel: shipment.vessel || "", voyage: shipment.voyage || "", vesselImo: shipment.vessel_imo || "" },
  };
}

// The same, reading the legs. query: lib/db.js query.
async function seaRouteFor(query, shipment) {
  const legs = await query("SELECT leg_type, mot, pol, pod, vessel, voyage, vessel_imo FROM shipment_legs WHERE shipment_id=$1 ORDER BY leg_order, created_at", [shipment.id]);
  return seaRoute(legs, shipment);
}

module.exports = { isSeaLeg, seaRoute, seaRouteFor };
