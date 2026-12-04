import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { onLegsScheduleChanged } from "../legsScheduleBus";

// Re-check on open (validation phase 4, ARCHITECTURE.md §8.64): the open shipment's problems under today's rules
// (GET /api/shipments/:id/check, lib/validation/check.js). Asked again whenever a shipment page opens, a field the rules
// read changes on the shipment, or its route or sailing is saved (legsScheduleBus). → the last answer for THIS shipment,
// or null while there is none (a stale answer for another shipment or an earlier request is never shown).
// enabled: a shipment page is on screen.
const RULE_FIELDS = ["pol", "pod", "carrierCode", "contractType", "contractId", "shipperId", "shipperName", "consigneeId", "consigneeName",
  "principalId", "principalName", "incoterm", "commodityCode", "emoOfficeId", "imoOfficeId", "etd", "eta", "status"];

export default function useShipmentCheck(shipment, page, enabled = true) {
  const [check, setCheck] = useState(null);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  const id = shipment?.id || null;
  const key = shipment ? RULE_FIELDS.map(k => String(shipment[k] ?? "")).join("|") : "";

  useEffect(() => onLegsScheduleChanged(changed => { if (!changed || changed === id) setTick(t => t + 1); }), [id]);

  useEffect(() => {
    if (!id || !enabled) { seq.current++; return; }
    const n = ++seq.current;
    Promise.resolve().then(() => api.shipments.check(id))
      .then(c => { if (n === seq.current) setCheck(c); })
      .catch(() => { if (n === seq.current) setCheck(null); });
  }, [id, key, page, tick, enabled]);

  return check && check.shipmentId === id ? check : null;
}
