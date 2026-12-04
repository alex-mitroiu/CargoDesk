import { useState, useEffect, useCallback } from "react";
import { api } from "../../api";
import { PartiesOfficesPanel } from "./ShipmentDetailPage";
import AdditionalPartiesPanel from "../../components/shared/AdditionalPartiesPanel";
import { GroundWash } from "../../components/shared/NextFacts";
import { isShipmentLocked } from "../../utils/shipmentLock";

// ─── Shipment Parties & Offices Page ──────────────────────────────────────
// Dedicated sub-page for party/office details, promoted out of the
// anchor-scroll Overview page (see ARCHITECTURE.md §8.11).
// Trade Horizon Next (2026-12-04, mockup 2DgaCBJh, approved): the ground wash, then PartiesOfficesPanel's pill nav (Parties,
// Offices, Additional parties; Edit parties glows), its Parties and Offices frames, and the Additional parties frame.

// check: the shipment's re-check on open (validation phase 4, src/hooks/useShipmentCheck.js): its problems marked here.
const ShipmentPartiesPage = ({ shipment, onBack, onUpdate, onShipmentPatched, check = null }) => {
  // Single shared shipmentParties.list fetch for both panels below — they used to each fetch it
  // independently (PartiesOfficesPanel just for its Line Agent mini-grid, AdditionalPartiesPanel
  // for its own full CRUD list), a real duplicate network round-trip on every visit to this tab
  // (2026-09-25 audit finding).
  const [parties, setParties] = useState(null); // null = loading
  const reloadParties = useCallback(
    () => api.shipmentParties.list(shipment.id).then(setParties).catch(() => setParties([])),
    [shipment.id]);
  useEffect(() => { reloadParties(); }, [reloadParties]);

  return (
    <div id="shpparties-page" data-testid="shipment-parties-page" style={{ maxWidth: 1100, margin: "0 auto", position: "relative" }}>
      <GroundWash />
      <div style={{ position: "relative", zIndex: 1, display: "flex", flexDirection: "column", gap: 18 }}>
        <PartiesOfficesPanel shipment={shipment} onUpdate={onUpdate} onShipmentPatched={onShipmentPatched} parties={parties} check={check} />
        <div data-testid="shipment-parties-additional-section">
          <AdditionalPartiesPanel shipmentId={shipment.id} parties={parties} onChanged={reloadParties} locked={isShipmentLocked(shipment)} />
        </div>
      </div>
    </div>
  );
};

export default ShipmentPartiesPage;
