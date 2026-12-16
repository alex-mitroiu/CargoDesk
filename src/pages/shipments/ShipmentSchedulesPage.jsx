import { lineChain } from "../../utils/routingLines";
import { CheckMark } from "../../components/shared/ShipmentCheck";
import useCommodityLabel from "../../hooks/useCommodityLabel";
import { useState, useEffect, useRef } from "react";
import { useAuth } from "../../AuthContext";
import { api } from "../../api";
import { toast } from "../../toast";
import Btn from "../../components/primitives/Btn";
import Spinner from "../../components/primitives/Spinner";
import { Modal } from "../../components/primitives/Modal";
import SailingPickerModal from "../../components/shared/SailingPickerModal";
import ContractAssignModal from "../../components/shared/ContractAssignModal";
import { ScheduleHistoryPanel, PendingRevalidationModal } from "./ShipmentDetailPage";
import { LegsTable, deriveHaulageNeeds, haulageMatchParams } from "./ShipmentFormPage";
import { IconAnchor } from "../../components/primitives/Icon";
import useContractMismatch, { stillOnContract } from "../../hooks/useContractMismatch";
import { steeringChipOf } from "../../components/shared/WhereToBook";
import { deriveLoopCode } from "../../utils/scheduleLoop";
import { legChainProblems, journeyOrder, ORDER_HELP } from "../../utils/legChain";
import useContractLineHubs from "../../hooks/useContractLineHubs";
import { canEditShipmentSide } from "../../utils/officeSide";
import { isShipmentLocked } from "../../utils/shipmentLock";
import { emitLegsScheduleChanged } from "../../legsScheduleBus";
import useSaving from "../../hooks/useSaving";
import useUnsavedChanges, { revealElement } from "../../hooks/useUnsavedChanges";
import { HZ, HZ_MONO, HZ_BODY, HZ_LEGACY_THEME, useHorizonFonts } from "./shipmentDetailTheme";
import { SpotOfferCard, AddSpotOfferModal, useShipmentSpotOffer, equipmentOfContainers, removeSpotOffer } from "../../components/shared/SpotOffers";
import usePorts from "./schedules/usePorts";
import { PillNav, RouteHero, EmptyRouteHero, RouteRail, RouteCard, ContractCard, SailingCard, CarrierOfficeTile,
  sectionLabelStyle, pillBtnStyle, ctaStyle, ContractRemovedBanner } from "./schedules/SchedulesParts";

// ─── Shipment Schedules Page ──────────────────────────────────────────────
// Dedicated sub-page for carrier schedule/booking management, promoted out
// of the anchor-scroll Overview page (see ARCHITECTURE.md §8.11).
//
// "Add Sailing" lives here (next to Route Legs, the thing it actually updates)
// rather than inside a separate Sailings box — the search/apply mechanics used
// to live in SchedulesPanel, which is now the read-only ScheduleHistoryPanel.
//
// Staged-draft model (PoC, direct request): Route Legs + Add Sailing/Remove Leg no longer
// commit to the server on every click — they mutate local `draftLegs`/`draftSailing` state
// (LegsTable's own existing draft mode, the same mechanism the New Shipment form's create mode
// already uses — see ShipmentFormPage.jsx's `isDraft = !shipmentId`) until an explicit "Save"
// validates the whole picture and commits it in one pass. Concrete motivating example: removing
// the existing schedule, adding a new one, and leaving POL/POD blank used to save that
// incomplete state instantly — Save now catches this with a bulleted error modal before
// anything is written, with an explicit Discard as the only way past it besides fixing the
// issues (no silent "I'll fix it later"). Attempting to navigate away with a valid draft
// auto-saves it via the existing `navigationGuard.js` mechanism (already used by
// ShipmentContainersPage.jsx's ContainerForm for the same "validate before letting the user
// leave" purpose); an invalid draft blocks navigation the same way Save does. Deliberately
// scoped down, per direct confirmation: "Change Contract" keeps its own existing modal and
// immediate commit (just disabled while a draft is pending, so the two commit paths never
// interleave), and the old "locked schedule leg" concept (read-only until explicitly unlinked)
// is dropped entirely — every leg is always directly editable once a draft is in progress,
// exactly like the New Shipment form already behaves; Save's validation is the real safety net
// now, not a separate lock/unlock mechanic.
//
// Trade Horizon, next (2026-11-06, mockup https://claude.ai/code/artifact/402fb5b5-d3f9-45e8-ae20-e554f2f9ce1e,
// "build the Contracts & Schedule page first and see how it comes out"). Layout, top to bottom: a pill nav
// (jump links + History + Add/Change Sailing, the page's one glowing action); the hero (dotted route globe, the
// route and its figures; with no legs, the steps to a saved route); the Route legs card, where the RAIL is the
// read view and "Edit route" switches to LegsTable, the table where the routing is configured (the user's
// requirement: routing must stay changeable after shipment entry). The card opens straight in the table when
// there are no legs or the draft has unsaved changes, and its footer is the unsaved-changes bar; then the
// featured contract card (with the space configuration under it) beside the line agents and the sailing; then
// the spot offer. The pieces live in ./schedules/ (SchedulesParts.jsx, RouteGlobe.jsx, usePorts.js).

// The route's problems as a list in a dialog: Save's validation, a server refusal, and a change the route table refused
// all read the same way (one bulleted list; the order help last when the order is what's wrong).
const ProblemsDialog = ({ title, lead, items, onClose, testId, children }) => (
  <Modal title={title} onClose={onClose} width={460} hideClose data-testid={testId}>
    <p style={{ fontFamily: HZ_BODY, fontSize: 14, color: HZ.text, margin: "0 0 10px", lineHeight: 1.5 }}>{lead}</p>
    <ul style={{ margin: "0 0 20px", paddingLeft: 20, display: "flex", flexDirection: "column", gap: 6 }}>
      {items.map((e, i) => (
        <li key={i} style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text, lineHeight: 1.5 }}>{e}</li>
      ))}
    </ul>
    <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>{children}</div>
  </Modal>
);

// check: the shipment's re-check on open (validation phase 4, src/hooks/useShipmentCheck.js): its problems marked here.
const ShipmentSchedulesPage = ({ shipment, shipmentTEU = 0, containers = [], onBack, onUpdate, onRefresh, onGoToBooking, onOpenHistory = null, check = null }) => {
  const auth = useAuth();
  const { canEditShipments: canEdit, activeOffice, allOffices, isAdmin, activeRoles } = auth;
  // Change Contract's own carrier-changed cascade (below) is the one remaining multi-step async
  // operation on this page that still hits the server immediately — everything else route-leg/
  // sailing-related is now a local draft mutation with no network call until Save.
  const [isSaving, withSaving] = useSaving();
  // Bumped on every successful commit so the initial-legs-fetch effect below re-seeds
  // draftLegs/originalLegsSnapshot from the server's normalized post-save state (real ids for
  // anything created this round, etc.) instead of trusting the client-side draft forever.
  const [legsVersion, setLegsVersion] = useState(0);
  const [historyVersion, setHistoryVersion] = useState(0);

  // null (not []) until the first fetch resolves — [] is indistinguishable from "confirmed, no
  // schedule assigned", so this page briefly rendered an unlocked/"no schedule" state on every
  // load before the real data arrived (same []-vs-null gap fixed elsewhere in the app). Kept as
  // `schedules` for the loading gate; `scheduleList` below is the safe-to-index array everywhere
  // else in this component reads it — this deliberately keeps the loading gate as the LAST thing
  // computed before the JSX return (after every hook has already run this render), so no hook
  // ends up called conditionally.
  const [schedules,     setSchedules]     = useState(null);
  const scheduleList = schedules || [];
  const [pickerOpen,    setPickerOpen]    = useState(false);
  const [confirmSailing, setConfirmSailing] = useState(null); // pending replacement
  const [contractModalOpen, setContractModalOpen] = useState(false);
  // Where Change contract opens: null = as usual; the "contract came off" banner opens the contract search or the SPOT form.
  const [contractModalStart, setContractModalStart] = useState(null);
  // Why Save route takes the contract off (validation phase 2b): sent as contractRemovedWhy, shown on the banner.
  const dropWhyRef = useRef("");
  const [pendingMatches, setPendingMatches] = useState(null);
  const [histOpen, setHistOpen] = useState(false);
  // True only while the sailing picker was auto-opened right after a contract was just
  // confirmed (that contract is already saved via onUpdate) — closing without picking a
  // sailing in that case leaves the shipment in a partial state, so it needs a confirmation.
  // A plain "Add Sailing" click (no pending contract commit) can close freely, as before.
  const [chainedFromContract, setChainedFromContract] = useState(false);
  const [confirmCloseSailing, setConfirmCloseSailing] = useState(false);

  useEffect(() => {
    api.schedules.list(shipment.id).then(setSchedules).catch(() => {});
  }, [shipment.id, historyVersion]);

  // ── Staged draft: route legs + a freshly-picked sailing ────────────────────────────────
  // draftLegs/originalLegsSnapshot are seeded together from the server on mount and after
  // every successful commit (legsVersion bump) — LegsTable renders in its existing draft mode
  // (shipmentId={null}) rather than its live-CRUD mode, so every edit/add/remove only mutates
  // this local array; nothing reaches the server until commitDraft() runs (Save, or an
  // auto-save on navigating away with a valid draft).
  const [draftLegs, setDraftLegs] = useState(null);
  const [originalLegsSnapshot, setOriginalLegsSnapshot] = useState(null);
  // Set the moment a NEW sailing is picked (Add/Change Sailing) — remembered separately from
  // draftLegs because a schedule row needs the sailing's own full shape (transitDays/isMock/
  // scheduleId) that doesn't survive being flattened onto leg fields. Stays as picked even if
  // the leg is hand-edited afterward, same decoupled relationship shipment_schedules already
  // has with shipment_legs elsewhere in this app.
  const [draftSailing, setDraftSailing] = useState(null);
  const [validationErrors, setValidationErrors] = useState(null); // null = modal closed
  const [refusedChange, setRefusedChange] = useState(null); // a change the route table refused (LegsTable onRefuse)
  const [dropContractWarning, setDropContractWarning] = useState(null); // Save takes off a contract that no longer fits

  useEffect(() => {
    let live = true;
    api.legs.list(shipment.id).then(rows => {
      if (!live) return;
      // Journey order (legChain.js journeyOrder, the user's golden rule 2026-11-06): Pick-up legs first, Delivery
      // legs last. A route stored out of order (Save didn't write positions before that day) shows in the right
      // order here, and its next Save stores that order (commitDraft).
      // No legs stored (nothing was entered for the route on the New Shipment form): one blank SEA leg to fill in,
      // From and To first (the user, mockup v7). It's where the draft starts, not a change, so both hold it.
      const ordered = rows.length ? journeyOrder(rows) : [{ id: `draft_blank_${Date.now()}`, legType: "SEA", mot: "SEA", movementType: "SEA",
        movementBy: "", pol: "", pod: "", polName: "", podName: "", polLocType: "Terminal", podLocType: "Terminal", etd: null, eta: null,
        carrierCode: shipment.carrierCode || "", vessel: "", vesselImo: "", voyage: "",
        contractType: shipment.contractType || "SPOT", contractRef: shipment.contractRef || "" }];
      setDraftLegs(ordered);
      setOriginalLegsSnapshot(ordered);
      setDraftSailing(null);
    }).catch(() => {});
    return () => { live = false; };
  }, [shipment.id, legsVersion]);

  const isDirty = draftLegs !== null && originalLegsSnapshot !== null &&
    (draftSailing !== null || JSON.stringify(draftLegs) !== JSON.stringify(originalLegsSnapshot));
  // The Route legs card: the rail to read, "Edit route" for the table. Forced to the table when there are no
  // legs yet or the draft has unsaved changes (so what Save would write is always what's on screen).
  const [routeEdit, setRouteEdit] = useState(false);
  const ports = usePorts([...(draftLegs || []).flatMap(l => [l.pol, l.pod]), shipment.pol, shipment.pod]);

  // Contract rate lines — direct request for a facelift on the plain one-line contract summary
  // below: once a Central contract is actually attached, fetch its full detail (rates included)
  // so the rate table can show real type/rate id/container type/amount instead of just the
  // contract number. Only fetched for a real Central contractId — SPOT/Pending/Customer Own have
  // no contract_rates row to speak of, the table renders a dashed placeholder row for those
  // instead of attempting a fetch that has nothing to return.
  const [contractDetail, setContractDetail] = useState(null);
  const contractCommodityLabel = useCommodityLabel(contractDetail?.commodityTypes);
  useEffect(() => {
    if (shipment.contractType !== "Central" || !shipment.contractId) { setContractDetail(null); return; }
    let live = true;
    api.contracts.get(shipment.contractId).then(c => { if (live) setContractDetail(c); }).catch(() => { if (live) setContractDetail(null); });
    return () => { live = false; };
  }, [shipment.contractType, shipment.contractId]);

  // "Rate ID" (below) used to join every rate line's own id on the assigned CONTRACT — a real
  // contract legitimately carries several (one per charge type), so this always showed 2-3+ ids
  // and read as duplication (2026-09-06 audit, SHP-WKX04E). What it's meant to represent is the
  // shipment's OWN current governing rate — the latest shipment_rate_snapshots row, same
  // ORDER BY generated_at DESC LIMIT 1 "latest wins" convention already used everywhere else this
  // is resolved (routes/edi.js's booking-request payload, GenerateDocumentModal.jsx).
  const [latestRateSnapshotId, setLatestRateSnapshotId] = useState(null);
  useEffect(() => {
    if (shipment.contractType !== "Central" || !shipment.contractId) { setLatestRateSnapshotId(null); return; }
    let live = true;
    api.costLines.rateSnapshots(shipment.id).then(rows => { if (live) setLatestRateSnapshotId(rows[0]?.id || ""); }).catch(() => { if (live) setLatestRateSnapshotId(""); });
    return () => { live = false; };
  }, [shipment.id, shipment.contractType, shipment.contractId]);

  // The carrier's offices on this shipment (§8.53): booking and origin billing (export side), import office and
  // destination billing (import side), picked from the carrier's coverage; null until loaded. Reloaded when the
  // carrier or ports change (a saved route picks them again on the server).
  const [carrierOffices, setCarrierOffices] = useState(null);
  const loadCarrierOffices = () => api.shipments.carrierOffices.get(shipment.id).then(setCarrierOffices).catch(() => setCarrierOffices(null));
  useEffect(() => { loadCarrierOffices(); }, [shipment.id, shipment.carrierCode, shipment.pol, shipment.pod]); // eslint-disable-line react-hooks/exhaustive-deps

  // Client-side mirror of the server's canEditOfficeSide (routes/shipments.js) — same pattern
  // PartiesOfficesPanel (ShipmentDetailPage.jsx) already established for EMO/IMO office editing.
  // The server re-checks this on every write; this only decides what to render as editable.
  const roleBypass = isAdmin || (activeRoles || []).includes("operator");
  const canEditSideDept = dept => canEdit && (roleBypass || allOffices || activeOffice?.department === dept);
  const canEditCarrierOffice = side => canEditSideDept(side === "Export" ? "SE" : "SI");
  // Contracts & Schedules is export-edit per the Office-Side Permissions Epic (TKT-Z0LB0W) —
  // per-shipment-relative (shipment.myOfficeSide), NOT the department-wide check just above
  // (that one's scope is narrower: only who may change the carrier office tiles specifically).
  const canEditExportSide = canEditShipmentSide(auth, shipment, "export");
  // SPOT rates (2026-10-21): the carrier's spot offer this SPOT shipment is priced on.
  const spot = useShipmentSpotOffer(shipment);
  const [spotModal, setSpotModal] = useState(null);
  const spotLocked = ["Pending", "Confirmed"].includes(spot.booking?.status);
  // "Sailing + offer" in the picker: the carrier's offer for that departure, taken when the route is saved.
  const [pendingSpotOffer, setPendingSpotOffer] = useState(null);

  const handlePickCarrierOffice = async (role, body) => {
    try {
      setCarrierOffices(await api.shipments.carrierOffices.pick(shipment.id, role, body));
      toast.success(body.fromCoverage ? "Picked again from the carrier's coverage" : body.officeId ? "Carrier office changed" : "Carrier office left empty");
    } catch (e) { toast.error(e.message); }
  };

  // ── Staging a picked sailing onto draftLegs — local-only, no API call ─────────────────────
  // Adapted from ShipmentFormPage.jsx's own create-mode applySailingToLegs closure (the New
  // Shipment form's exact equivalent for staging a sailing pick before Create) rather than
  // applySailingToLegsShared, which is the *live*-mode variant that writes to the server
  // immediately — that one stays in use only by src/utils/applySailingToLegs.js's other real
  // caller (Test Tools' Schedule Generator, which does operate on an already-persisted leg).
  const applySailingToDraft = (sailing) => {
    const list = draftLegs || [];
    const firstSeaIdx = list.findIndex(l => l.legType === "SEA");
    const isTSPForCreate = sailing.legs && sailing.legs.length > 1;

    if (firstSeaIdx === -1) {
      const segments = isTSPForCreate ? sailing.legs : [{
        pol: sailing.pol, pod: sailing.pod, etd: sailing.etd, eta: sailing.eta,
        vesselName: sailing.vesselName, voyageNumber: sailing.voyageNumber,
      }];
      const newLegs = segments.map((leg, i) => ({
        id:           `draft_${Date.now() + i}`,
        legType:      "SEA",
        movementType: "SEA",
        movementBy:   "",
        polLocType:   "Terminal",
        podLocType:   "Terminal",
        pol:          leg.pol,      polName: "",
        pod:          leg.pod,      podName: "",
        etd:          leg.etd,
        eta:          leg.eta,
        carrierCode:  sailing.carrier || "",
        vessel:       leg.vesselName   || "",
        vesselImo:    "",
        voyage:       leg.voyageNumber || "",
        contractType: shipment.contractType || "SPOT",
        contractRef:  shipment.contractRef  || "",
      }));
      setDraftLegs(journeyOrder([...list, ...newLegs]));
      toast.success(isTSPForCreate
        ? `TSP sailing staged — ${newLegs.length} sea legs created`
        : "Sailing staged — SEA leg created");
      return;
    }
    const firstSeaLeg = list[firstSeaIdx];
    // Drop every SEA leg AFTER the first one — they belong to whatever routing was there
    // before (a previous TSP pick), and would otherwise sit stale alongside this new sailing.
    const base = list.filter((l, i) => i === firstSeaIdx || l.legType !== "SEA");
    const baseFirstIdx = base.indexOf(firstSeaLeg);
    const isTSP = sailing.legs && sailing.legs.length > 1;
    if (isTSP) {
      const updatedFirst = {
        ...firstSeaLeg,
        vessel:      sailing.legs[0].vesselName   || firstSeaLeg.vessel,
        voyage:      sailing.legs[0].voyageNumber || firstSeaLeg.voyage,
        etd:         sailing.legs[0].etd          || firstSeaLeg.etd,
        eta:         sailing.legs[0].eta          || firstSeaLeg.eta,
        pol:         sailing.legs[0].pol          || firstSeaLeg.pol,
        polName:     sailing.legs[0].pol !== firstSeaLeg.pol ? "" : firstSeaLeg.polName,
        pod:         sailing.legs[0].pod          || firstSeaLeg.pod,
        podName:     sailing.legs[0].pod !== firstSeaLeg.pod ? "" : firstSeaLeg.podName,
        carrierCode: sailing.carrier              || firstSeaLeg.carrierCode,
      };
      const extraLegs = sailing.legs.slice(1).map((leg, i) => ({
        id:           `draft_${Date.now() + i + 1}`,
        legType:      "SEA",
        movementType: "SEA",
        movementBy:   "",
        polLocType:   "Terminal",
        podLocType:   "Terminal",
        pol:          leg.pol,      polName: "",
        pod:          leg.pod,      podName: "",
        etd:          leg.etd,
        eta:          leg.eta,
        carrierCode:  sailing.carrier || "",
        vessel:       leg.vesselName   || "",
        vesselImo:    "",
        voyage:       leg.voyageNumber || "",
        contractType: firstSeaLeg.contractType || shipment.contractType || "SPOT",
        contractRef:  firstSeaLeg.contractRef  || shipment.contractRef  || "",
      }));
      const newLegs = [...base];
      newLegs[baseFirstIdx] = updatedFirst;
      newLegs.splice(baseFirstIdx + 1, 0, ...extraLegs);
      setDraftLegs(journeyOrder(newLegs));
      toast.success(`TSP sailing staged — ${sailing.legs.length} sea legs updated`);
    } else {
      const updatedFirst = {
        ...firstSeaLeg,
        vessel:      sailing.vesselName   || firstSeaLeg.vessel,
        voyage:      sailing.voyageNumber || firstSeaLeg.voyage,
        etd:         sailing.etd          || firstSeaLeg.etd,
        eta:         sailing.eta          || firstSeaLeg.eta,
        carrierCode: sailing.carrier      || firstSeaLeg.carrierCode,
        pol:         sailing.pol          || firstSeaLeg.pol,
        pod:         sailing.pod          || firstSeaLeg.pod,
        polName:     sailing.pol !== firstSeaLeg.pol ? "" : firstSeaLeg.polName,
        podName:     sailing.pod !== firstSeaLeg.pod ? "" : firstSeaLeg.podName,
      };
      const updated = base.map((l, i) => i === baseFirstIdx ? updatedFirst : l);
      setDraftLegs(journeyOrder(updated));
      toast.success("Sailing staged — click Save to apply");
    }
  };

  const stageSailing = (sailing) => {
    applySailingToDraft(sailing);
    setDraftSailing(sailing);
  };

  const handleSelectSailing = (sailing) => {
    setPickerOpen(false);
    setCarrierOverride(null);
    setRouteOverride(null);
    setChainedFromContract(false);
    const existingVoy = seaLegsForSearch[0]?.voyage || "";
    if (hasSchedule && existingVoy && existingVoy !== sailing.voyageNumber) {
      setConfirmSailing(sailing);
    } else {
      stageSailing(sailing);
    }
  };

  // shipment.pol/pod are the journey's overall door-to-door bookends — with a Door pickup
  // leg or a multi-leg (TSP) journey, that's not the same as the actual SEA leg(s)' own
  // pol/pod. Search on the real SEA leg(s) or the sailing picker offers routes that have
  // nothing to do with the shipment's actual ocean leg (and, since the mock/live sailing
  // search echoes the query back as the result's own pol/pod, picking one would silently
  // overwrite the real SEA leg(s) with an unrelated route). Reads from draftLegs now — the
  // page's own working set of legs, staged or not.
  const seaLegsForSearch = (draftLegs || []).filter(l => l.legType === "SEA");
  const pol = seaLegsForSearch[0]?.pol || shipment.pol || "";
  const pod = seaLegsForSearch[seaLegsForSearch.length - 1]?.pod || shipment.pod || "";
  // Overridden right after a contract is confirmed, so the chained sailing search below
  // uses the just-picked carrier immediately instead of the stale shipment.carrierCode
  // prop (onUpdate's PUT hasn't round-tripped back into this component yet).
  const [carrierOverride, setCarrierOverride] = useState(null);
  const carrier = carrierOverride ?? (seaLegsForSearch[0]?.carrierCode || shipment.carrierCode || "");
  // Set from ContractAssignModal's onDone (the specific route the just-picked contract/space
  // config actually covers) so the chained sailing search scopes to what the contract was
  // rated for, not the shipment's generic SEA-leg span — a multi-leg TSP contract or a space
  // config tied to a different transship port than the shipment's current legs would
  // otherwise surface sailings unrelated to what was just selected.
  const [routeOverride, setRouteOverride] = useState(null);
  const sailingPol = routeOverride?.pol || pol;
  const sailingPod = routeOverride?.pod || pod;
  // The sailing search follows the contract's routing line (agreed 2026-11-05): the one just picked,
  // else the shipment's own. Its transshipment ports, or [] for a direct line; null = no line known.
  const routingHubs = useContractLineHubs(
    routeOverride?.contractId ?? (shipment.contractType === "Central" ? shipment.contractId : ""),
    routeOverride?.contractId ? routeOverride.routingId : shipment.contractRoutingId);
  // Whether the draft's SEA leg currently carries real sailing data — from the original
  // committed schedule, untouched, or a freshly staged pick. No longer disables Add Sailing;
  // it only decides the button's own label/tooltip and whether picking a different sailing
  // needs the "Replace sailing?" confirmation, matching how the New Shipment form's own
  // Search Sailings/Change Sailing button already behaves.
  const hasSchedule = seaLegsForSearch.some(l => l.vessel || l.voyage);
  const canSearch = !!(pol && pod && carrier);

  // Same silent revalidation as ShipmentHeaderBar's badge — shared via useContractMismatch so
  // the two can't drift on what counts as a mismatch (they used to be independently duplicated,
  // and neither passed a validity date to the match check — see the hook's own comment). Matches
  // against the real SEA leg pol/pod (above), not shipment.pol/pod, which are door-to-door
  // bookends; a contract is always matched port-to-port against the actual ocean leg. Now reads
  // draftLegs, so the banner below reacts live while editing, before Save even runs.
  const contractMismatch = useContractMismatch(shipment, pol, pod, draftLegs || []);

  // Pending-contract revalidation — same check as ShipmentHeaderBar's badge (duplicated for
  // the same reason: cheap, and this is the page that renders the actual accept/dismiss UI).
  useEffect(() => {
    let live = true;
    if (shipment.contractType !== "Pending" || !shipment.contractRef) { setPendingMatches(null); return; }
    api.contracts.revalidate(shipment.contractRef)
      .then(matches => { if (live) setPendingMatches(matches.length > 0 ? matches : null); })
      .catch(() => { if (live) setPendingMatches(null); });
    return () => { live = false; };
  }, [shipment.id, shipment.contractType, shipment.contractRef]);

  // Linked space configuration — /api/allocations/match already computes confirmedTEU/
  // pendingTEU/rejectedTEU/remainingTEU server-side (same query SpaceConfigurationsPage uses
  // for its consumption bars), so this just picks the one entry matching shipment.allocationId
  // out of that
  // route/date-scoped result set rather than re-deriving consumption client-side.
  // The Lane Steering line that covers this shipment's lane and customer, its options in order with each one's space in
  // the shipment's week (lib/where-to-book.js forShipment), for the contract card's steering block (mockup v8–v9).
  // Null when no line covers it; then the card shows the shipment's own space configuration alone.
  const [steering, setSteering] = useState(null);
  useEffect(() => {
    let live = true;
    api.whereToBook({ shipmentId: shipment.id })
      .then(a => { if (live) setSteering(a?.line ? a : null); })
      .catch(() => { if (live) setSteering(null); });
    return () => { live = false; };
  }, [shipment.id, shipment.contractId, shipment.allocationId, shipment.carrierCode, shipment.etd, shipment.principalId, legsVersion]);

  const [linkedAlloc, setLinkedAlloc] = useState(null);
  useEffect(() => {
    let live = true;
    if (shipment.contractType !== "Central" || !shipment.allocationId) {
      setLinkedAlloc(null);
      return;
    }
    // The configuration this shipment is already on, looked up by id — /match would filter it by
    // loop, customer and commodity, which is right for choosing space but not for showing it.
    // Weekly space shows this shipment's week (its ETD's, else its cargo-ready date's).
    const date = String(shipment.etd || shipment.cargoReadyDate || "").slice(0, 10);
    api.allocations.list(date ? { date } : undefined)
      .then(all => { if (live) setLinkedAlloc(all.find(a => a.id === shipment.allocationId) || null); })
      .catch(() => { if (live) setLinkedAlloc(null); });
    return () => { live = false; };
  }, [shipment.contractType, shipment.allocationId, shipment.etd, shipment.cargoReadyDate]);

  // Its hold on that space (TKT-K1RODK): held until a day unless the booking request goes first, or ended.
  const [spaceHold, setSpaceHold] = useState(null);
  useEffect(() => {
    let live = true;
    if (!shipment.allocationId) { setSpaceHold(null); return; }
    api.spaceHolds.get(shipment.id).then(h => { if (live) setSpaceHold(h); }).catch(() => { if (live) setSpaceHold(null); });
    return () => { live = false; };
  }, [shipment.id, shipment.allocationId, shipment.etd, shipment.bookingStatus, shipment.spaceHoldOutcome]);

  // A shipment on a space configuration searches sailings by that configuration's routing
  // (decided 2026-09-30): its loop, and the routing line's first transshipment port when it has
  // one — see SailingPickerModal's requiredService/requiredHub.
  const spaceSailingFilter = (() => {
    if (!linkedAlloc) return null;
    const ids = linkedAlloc.routingIds || [];
    const rid = ids.includes(shipment.contractRoutingId) ? shipment.contractRoutingId : ids[0];
    const chain = rid && contractDetail ? lineChain((contractDetail.legs || []).filter(l => l.routingId === rid)) : null;
    const loop = linkedAlloc.loopCode || "", hub = chain?.viaOrigin || "";
    return loop || hub ? { loop, hub } : null;
  })();

  // Wraps LegsTable's own onDraftLegsChange (add/edit/remove a leg) — a multi-leg (TSP) sailing's
  // legs are one connected journey, so removing just ONE of them (whichever leg the user had
  // selected) must cascade to remove every other leg that belongs to that same sailing too,
  // exactly like the old live-mode handleLegsChange cascade did before this page moved to a
  // staged draft. "Belongs to the sailing" is the same signal that cascade used: a SEA leg
  // currently carrying real vessel/voyage data. Field edits and adding an unrelated new leg
  // pass straight through unchanged — only an actual disappearance triggers this.
  const handleDraftLegsChange = (nextLegs) => {
    const prevLegs = draftLegs || [];
    const scheduledIds = new Set(prevLegs.filter(l => l.legType === "SEA" && (l.vessel || l.voyage)).map(l => l.id));
    const nextIds = new Set(nextLegs.map(l => l.id));
    const aScheduledLegWasRemoved = [...scheduledIds].some(id => !nextIds.has(id));
    if (aScheduledLegWasRemoved && scheduledIds.size > 0) {
      const finalLegs = nextLegs.filter(l => !scheduledIds.has(l.id));
      setDraftLegs(finalLegs);
      setDraftSailing(null);
      if (scheduledIds.size > 1) {
        toast.info("A multi-leg sailing's legs are one connected journey — removing one removes the whole sailing.");
      }
    } else {
      setDraftLegs(nextLegs);
    }
  };

  // ── Validation — runs identically for the Save button and the nav-guard's auto-save ───────
  // { errors, dropContract }: errors block the save; dropContract (a sentence, or null) says the shipment's contract
  // no longer fits the route as it now stands and comes off when it's saved (the user, 2026-11-06: "If there's a
  // contract active but is no longer matching the schedule, we can simply drop it on the save action, and put the
  // warning in the pop-up that we're also using for the validation errors"). Before, that blocked Save, and Change
  // Contract is off while the route has unsaved changes, so a picked sailing the contract didn't cover could only be
  // discarded.
  const validateDraft = async () => {
    const errors = [];
    let dropContract = null;
    // Check every sea leg's OWN pol/pod/carrierCode directly here — NOT the page-level `pol`/
    // `pod` variables above, which deliberately fall back to shipment.pol/pod (needed so the
    // Add Sailing search box still has something sensible to search on before any leg data
    // exists at all). That same fallback would silently mask a genuinely blank leg during
    // validation — e.g. a second, freshly-added blank leg's empty POD hidden behind the
    // shipment's own stale, still-populated top-level pod. Found live via CDP verification.
    seaLegsForSearch.forEach((leg, i) => {
      const label = seaLegsForSearch.length > 1 ? ` (leg ${i + 1})` : "";
      if (!leg.pol) errors.push(`Port of Loading (POL) is required${label}.`);
      if (!leg.pod) errors.push(`Port of Discharge (POD) is required${label}.`);
      // A carrier is needed only once the leg carries a sailing (a vessel or voyage, picked from a carrier's
      // schedule or typed): a sailing always belongs to a carrier, and saving one sends it on. A hand-typed
      // leg with no sailing yet saves without one; the shipment keeps its own carrier (the user's call,
      // 2026-11-06, SHP-0XXN99: "the most logical path"). The server never required it.
      if (!leg.carrierCode && (leg.vessel || leg.voyage)) errors.push(`Carrier is required${label} when the leg has a vessel or voyage.`);
    });
    // Only worth checking the contract against pol/pod once we know every leg actually has
    // real values — otherwise this would be matching against the same masked/fallback data.
    if (errors.length === 0 && shipment.contractType === "Central" && shipment.contractId && pol && pod) {
      const haulage = deriveHaulageNeeds(draftLegs || []);
      const dateRef = shipment.cargoReadyDate || shipment.etd || "";
      // A contract is one carrier's: a sailing (or a leg) with another carrier doesn't fit it either.
      const legCarrier = seaLegsForSearch.find(l => l.carrierCode)?.carrierCode || "";
      try {
        const matches = await api.contracts.match({ pol, pod, ...(dateRef && { crd: dateRef }), ...(legCarrier && { carrier: legCarrier }),
          ...haulageMatchParams(haulage) });
        if (!stillOnContract(matches, shipment)) {
          const ref = shipment.contractRef || "The contract";
          const contractCarrier = contractDetail?.carrierCode || "";
          const why = legCarrier && contractCarrier && legCarrier !== contractCarrier
            ? `it's a ${contractCarrier} contract and the route now sails with ${legCarrier}`
            : `it doesn't cover ${pol} → ${pod} as the route now stands`;
          // The carrier holds a booking on this contract (sent, or confirmed): it stays, and the route can't be saved
          // while it no longer fits (pre-release audit 2026-11-07, A1 TKT-ZX70NT; PUT /api/shipments/:id refuses the same).
          const booking = await api.carrierBooking.get(shipment.id).catch(() => null);
          if (["Pending", "Confirmed"].includes(booking?.status)) {
            errors.push(`${ref} no longer fits the route (${why}), and ${booking.carrierCode || "the carrier"} has the booking on it`
              + ` (${booking.status === "Pending" ? "sent, awaiting the carrier's answer" : "confirmed"}). The contract can't come off while the carrier`
              + " has the booking: ask the carrier to amend it first (Booking & Review), or put the route back.");
          } else {
            dropWhyRef.current = why;
            dropContract = `${ref} comes off this shipment when you save: ${why}.`
              + (shipment.allocationId ? ` Its space configuration ${shipment.allocationId} goes with it.` : "")
              + " Add a contract that fits once the route is saved.";
          }
        }
      } catch { /* a validation-check network hiccup shouldn't itself block Save */ }
    }
    // Legs out of the journey's order, legs that don't meet (place + location type), dates that run backwards
    // (legChain.js); an order problem ends with what the order should be (the user, 2026-11-06).
    const chain = legChainProblems(draftLegs || []);
    for (const p of chain) errors.push(p.message);
    if (chain.some(p => p.kind === "order")) errors.push(ORDER_HELP);
    return { errors, dropContract: errors.length ? null : dropContract };
  };

  // ── Commit — id-based diff of draftLegs against originalLegsSnapshot, same reconciliation
  // shape src/utils/applySailingToLegs.js already uses for the live sailing-pick case (match
  // by real id: update in place / remove missing / create new) rather than a full delete-then-
  // reinsert — shipment_legs ids are referenced elsewhere (AIS, Command Center). ─────────────
  const commitDraft = async ({ dropContract = false } = {}) => {
    const originalById = new Map((originalLegsSnapshot || []).map(l => [l.id, l]));
    // The whole route in one call (2026-11-06): the order on screen is the order stored, legs left out are removed,
    // new ones (draft_… ids) added, and the server checks the route once against the user's rules (PKU, SEA, DEL;
    // one Carrier's Haulage per side; dates forward), all or nothing. Before, legs were written one by one and the
    // server put a new leg last: a Pick-up added in front of a saved SEA leg was stored after it (SHP-IOJNTD).
    // A refusal throws with the server's sentence, which handleSave shows.
    const updated = (draftLegs || []).filter(l => {
      const orig = originalById.get(l.id);
      return orig && JSON.stringify(l) !== JSON.stringify(orig);
    });
    await api.legs.saveRoute(shipment.id, (draftLegs || []).map(({ polName, podName, ...l }) =>
      ({ ...l, polName: polName || "", podName: podName || "" })));

    // The contract that no longer fits comes off (confirmed in the dialog): after the route (a refused route keeps it)
    // and before the sailing, so saving the sailing doesn't open a carrier booking on it (ensureBookingCreated needs
    // a contract). The same fields a contract pick sets (ContractAssignModal), cleared, and the type becomes Pending: a
    // Central shipment needs its contract on every path (validation phase 2a, the user 2026-12-04), so "no contract decided"
    // is Pending, and the card says "No contract yet" with Change. The shipment is read fresh: saving the route just
    // changed its ports and dates.
    if (dropContract) {
      const fresh = await api.shipments.get(shipment.id);
      await api.shipments.update(shipment.id, { ...fresh, contractType: "Pending", contractId: "", contractRef: "", contractRoutingId: "",
        allocationId: "", spaceSkipReason: "", spaceOverageReason: "", spaceSelection: "", steeringReason: "",
        contractRemovedWhy: { reason: "route", detail: dropWhyRef.current } });
    }

    // Schedule reconciliation: a freshly staged pick replaces whatever schedule row(s) exist;
    // if the sea leg no longer carries vessel/voyage (removed without a new pick), any existing
    // schedule row(s) no longer correspond to a real leg and are cleaned up too; otherwise, if
    // the schedule's own leg had a field hand-edited directly (e.g. a carrier-driven ETD
    // correction, with no new sailing picked), keep the schedule row's own vessel/voyage/dates
    // in sync — the same correction api.schedules.update always performed via the old dedicated
    // "Update Schedule" modal, which is gone now that every leg is directly editable, but the
    // schedule row itself (read by Schedule History, re-keyed scheduleKey, etc.) still needs
    // this same sync or it silently drifts from what the leg now actually shows.
    const seaLegsNow = (draftLegs || []).filter(l => l.legType === "SEA");
    const hasVesselNow = seaLegsNow.some(l => l.vessel || l.voyage);
    const updatedSeaLegs = updated.filter(l => l.legType === "SEA");
    // Set when the server dropped the shipment's space configuration because the sailing is on
    // another loop than the configuration's (see revalidateSpaceLoop, server.js).
    let spaceUnlinked = null;
    if (draftSailing) {
      await Promise.all(scheduleList.map(s => api.schedules.remove(shipment.id, s.id)));
      const saved = await api.schedules.save(shipment.id, { ...draftSailing, templateId: draftSailing.scheduleId ?? null });
      spaceUnlinked = saved?.spaceUnlinked || null;
    } else if (!hasVesselNow && scheduleList.length > 0) {
      await Promise.all(scheduleList.map(s => api.schedules.remove(shipment.id, s.id)));
    } else if (hasVesselNow && scheduleList.length > 0 && updatedSeaLegs.length > 0) {
      const firstSea = seaLegsNow[0];
      const lastSea = seaLegsNow[seaLegsNow.length - 1];
      const upd = await api.schedules.update(shipment.id, scheduleList[0].id, {
        vesselName: firstSea.vessel, voyageNumber: firstSea.voyage,
        etd: firstSea.etd, eta: lastSea.eta, carrier: firstSea.carrierCode,
      });
      spaceUnlinked = upd?.spaceUnlinked || null;
    }

    setLegsVersion(v => v + 1); // re-seeds draftLegs/originalLegsSnapshot from the fresh server state
    setHistoryVersion(v => v + 1); // re-fetches schedules via the effect above
    await onRefresh?.();
    emitLegsScheduleChanged(shipment.id);
    toast.success(dropContract ? `Saved. ${shipment.contractRef || "The contract"} came off: add a contract that fits.` : "Saved");
    if (pendingSpotOffer) {
      const p = pendingSpotOffer;
      setPendingSpotOffer(null);
      try {
        const offer = await api.spotOffers.takeFromCarrier(p.carrierCode, p.offerRef);
        const r = await api.spotOffers.attachToShipment(shipment.id, offer.id);
        toast.success(`Spot offer ${offer.offerRef} attached — ${r.buyLines} BUY line${r.buyLines === 1 ? "" : "s"}`);
        await onRefresh?.();
        spot.reload();
      } catch (e) { toast.error(`The sailing is saved, but spot offer ${p.offerRef} wasn't attached: ${e.message}`); }
    }
    if (spaceUnlinked) {
      toast.warning(`This sailing is on loop ${spaceUnlinked.loop}, but space configuration ${spaceUnlinked.allocationId} is for loop ${spaceUnlinked.configLoop}, so the shipment is no longer on that space. Pick space again from the contract.`);
    }
  };

  const handleSave = async () => {
    const { errors, dropContract } = await validateDraft();
    if (errors.length) { setValidationErrors(errors); return; }
    if (dropContract) { setDropContractWarning(dropContract); return; } // the dialog's Save comes back through saveDraft
    await saveDraft();
  };
  const saveDraft = async ({ dropContract = false } = {}) => {
    await withSaving(async () => {
      try {
        await commitDraft({ dropContract });
      } catch (e) {
        // The server refused the route (lib/route-rules.js): nothing was written (the route is saved all or nothing),
        // so the draft stays as it is and the dialog says what to correct and what the order should be.
        if (e.body?.code === "ROUTE_RULES") { setValidationErrors([...(e.body.problems || [e.message]), ...(e.body.help ? [e.body.help] : [])]); return; }
        // commitDraft is a sequence of independent API calls, not one server-side transaction —
        // a failure partway through (e.g. the leg diff succeeds but the schedule save doesn't)
        // must never fail silently: without this, the exception would be an unhandled rejection
        // with no toast at all, and the local draft would keep disagreeing with whatever
        // actually landed on the server. Re-syncing from the server here at least prevents that
        // second, worse failure mode — a real distributed-transaction rollback is out of scope.
        toast.error(e.message || "Save failed — reloading the current state.");
        setLegsVersion(v => v + 1);
        setHistoryVersion(v => v + 1);
      }
    }, "Saving…");
  };

  const handleDiscard = () => {
    setDraftLegs(originalLegsSnapshot);
    setDraftSailing(null);
    setPendingSpotOffer(null);
    setValidationErrors(null);
  };

  // Leaving the page (every way out: the sidebar, », Back/Forward, the command palette, signing out; validation phase 3,
  // src/hooks/useUnsavedChanges.js) while the draft is dirty: a valid draft saves and the user moves on; an invalid one
  // opens the same bulleted dialog Save route opens and the page stays.
  useUnsavedChanges({
    id: "route-draft", label: "The route",
    isDirty: () => isDirty,
    save: async () => {
      const { errors, dropContract } = await validateDraft();
      if (errors.length) { setValidationErrors(errors); return { ok: false, error: "fix the issues listed on the page before leaving it" }; }
      // Leaving never takes a contract off unasked: the same dialog, and the user saves from it.
      if (dropContract) { setDropContractWarning(dropContract); return { ok: false, error: "saving it takes the contract off: confirm that before leaving the page" }; }
      try {
        await commitDraft();
        return { ok: true };
      } catch (e) {
        if (e.body?.code === "ROUTE_RULES") {
          setValidationErrors([...(e.body.problems || [e.message]), ...(e.body.help ? [e.body.help] : [])]);
          return { ok: false, error: "it breaks the route rules: correct it before leaving the page" };
        }
        // Same partial-failure concern as handleSave above — re-sync from the server so the
        // draft never keeps disagreeing with whatever actually landed, even on failure.
        setLegsVersion(v => v + 1);
        setHistoryVersion(v => v + 1);
        return { ok: false, error: e.message || "it couldn't be saved" };
      }
    },
    reveal: () => revealElement(document.querySelector('[data-testid="shipment-schedules-legs-section"]')),
  });

  useHorizonFonts();

  // Every hook above has already run this render regardless of this branch — only what gets
  // returned/rendered is gated, so this doesn't violate the Rules of Hooks.
  if (schedules === null || draftLegs === null) {
    return (
      <div id="shpsched-page" data-testid="shipment-schedules-page" style={{ display: "flex", alignItems: "center", gap: 10, padding: "24px 0",
        fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted }}>
        <Spinner size="sm" /> Loading schedule…
      </div>
    );
  }

  const legsNow = draftLegs || [];
  // The legs that say something (the blank leg of an empty route doesn't): no such leg = no route yet, so the page opens
  // on the table and the "no legs yet" hero.
  const routeLegs = legsNow.filter(l => l.pol || l.pod || l.vessel || l.voyage || l.etd || l.eta);
  const editingRoute = routeLegs.length === 0 || isDirty || routeEdit;
  const schedForCard = draftSailing || scheduleList[0] || null;

  // Add/Change Sailing: the page's one glowing action, except while the route is being edited (then Save is).
  const addSailingBtn = canEditExportSide && (
    <button type="button" data-testid="shipment-schedules-add-sailing-btn"
      disabled={!canSearch}
      onClick={() => { if (canSearch) { setChainedFromContract(false); setPickerOpen(true); } }}
      style={editingRoute ? pillBtnStyle({ disabled: !canSearch, accent: canSearch }) : ctaStyle({ disabled: !canSearch })}
      title={canSearch ? "Search and stage a sailing" : "POL, POD and carrier must be set"}>
      <IconAnchor size={12} />{hasSchedule ? "Change Sailing" : "Add Sailing"}
    </button>
  );

  const hasSpaceConfig = shipment.contractType === "Central" && shipment.allocationId;

  // Whether the contract followed the Lane Steering, as saved when the contract was (Epic TKT-KFGL81, Story 3).
  const steeringRow = (() => {
    const chip = steeringChipOf(shipment);
    if (!chip) return null;
    const c = chip.tone === "good" ? HZ.good : chip.tone === "warn" ? HZ.warn : HZ.textMuted;
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12, paddingTop: 10, borderTop: `1px solid ${HZ.border}`, flexWrap: "wrap" }}>
        <span style={{ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, color: HZ.textMuted, textTransform: "uppercase", letterSpacing: ".08em" }}>Steering</span>
        <span data-testid="shipment-schedules-steering-chip" title={chip.title}
          style={{ fontFamily: HZ_MONO, fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 999, color: c, background: c + "1f" }}>{chip.label}</span>
        {chip.tone === "warn" && <span style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted }}>{chip.title}</span>}
      </div>
    );
  })();

  // The unsaved-changes bar is the Route card's footer: the draft is the route.
  const dirtyFooter = isDirty ? (
    <div id="shpsched-dirty-bar" data-testid="shipment-schedules-dirty-bar" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
      padding: "10px 16px", borderTop: `1px solid ${HZ.border}`, borderRadius: "0 0 16px 16px", background: `linear-gradient(90deg, ${HZ.cyanBg}, transparent 70%)` }}>
      <span style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text, flex: 1, minWidth: 220 }}>
        You have unsaved route/schedule changes on this page. Save checks that the legs meet, the dates run in order and a leg with a vessel has a carrier.
      </span>
      <button id="shpsched-discard-btn" data-testid="shipment-schedules-discard-btn" type="button" disabled={isSaving} onClick={handleDiscard} style={pillBtnStyle({ disabled: isSaving })}>Discard</button>
      <button id="shpsched-save-btn" data-testid="shipment-schedules-save-btn" type="button" disabled={isSaving} onClick={handleSave} style={ctaStyle({ disabled: isSaving })}>Save route</button>
    </div>
  ) : null;

  return (
    <div id="shpsched-page" data-testid="shipment-schedules-page" style={{ position: "relative" }}>
      {/* The horizon wash: a light source at the top of the page for the hero frame to glow against. */}
      <div aria-hidden style={{ position: "absolute", left: -36, right: -36, top: -22, height: 380, background: HZ.ground, pointerEvents: "none", zIndex: 0 }} />
      <div style={{ position: "relative", zIndex: 1, display: "flex", flexDirection: "column", gap: 20 }}>
        <PillNav />

        {shipment.contractType === "Pending" && (
          <ContractRemovedBanner removed={shipment.contractRemoved} canEdit={canEditExportSide && !isShipmentLocked(shipment)} isDirty={isDirty}
            onPick={() => { setContractModalStart({ type: "Central", step: "contract" }); setContractModalOpen(true); }}
            onSpot={() => { setContractModalStart({ type: "SPOT", step: "type" }); setContractModalOpen(true); }} />
        )}

        {routeLegs.length ? <RouteHero legs={legsNow} ports={ports} schedule={schedForCard} /> : <EmptyRouteHero shipment={shipment} ports={ports} />}

        {/* The route's problems under today's rules (ports, carrier, ETA, the legs meeting…), on the route card (phase 4). */}
        <CheckMark fields={["pol", "pod", "carrierCode", "eta", "route"]} check={check} radius={16} testId="shipment-schedules-check-route">
        <RouteCard canView={routeLegs.length > 0 && !isDirty} editing={editingRoute} canEdit={canEditExportSide} onEditChange={setRouteEdit}
          note={routeLegs.length === 0 ? "No legs yet: the routing is configured here" : isDirty ? "Unsaved changes: Save route or Discard below" : ""}
          footer={dirtyFooter}>
          {editingRoute ? (
            <LegsTable key={`legs-${legsVersion}`} shipmentId={null} draftLegs={draftLegs} onDraftLegsChange={handleDraftLegsChange}
              canEdit={canEditExportSide} showContractCols={false}
              loopCode={deriveLoopCode(draftSailing || scheduleList[0])}
              hideDraftBanner theme={HZ_LEGACY_THEME} variant="pill" onRefuse={setRefusedChange} />
          ) : (
            <RouteRail legs={legsNow} ports={ports} />
          )}
        </RouteCard>
        </CheckMark>
        {/* Under the route legs (the user, mockup v5): Add/Change Sailing and History. */}
        <div data-testid="shipment-schedules-route-actions" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: -8 }}>
          {addSailingBtn}
          <button id="shpsched-history-btn" data-testid="shipment-schedules-history-btn" type="button" onClick={() => setHistOpen(true)} style={pillBtnStyle()}>⏱ History</button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.25fr) minmax(0, 1fr)", gap: 20, alignItems: "start" }}>
          <div id="shpsched-contract-section" data-testid="shipment-schedules-contract-section" style={{ display: "flex", flexDirection: "column", gap: 14, scrollMarginTop: 90 }}>
            <CheckMark fields={["contractId"]} check={check} radius={16} testId="shipment-schedules-check-contract">
            <ContractCard shipment={shipment} contractDetail={contractDetail} commodityLabel={contractCommodityLabel} rateSnapshotId={latestRateSnapshotId}
              mismatch={!!contractMismatch} pol={pol} pod={pod} canEdit={canEditExportSide} isDirty={isDirty}
              onChange={() => setContractModalOpen(true)} steeringChip={steeringRow}
              space={hasSpaceConfig ? linkedAlloc : null} spaceMissing={!!hasSpaceConfig && !linkedAlloc} steering={steering} shipmentTeu={shipmentTEU}
              hold={spaceHold} onGoToBooking={onGoToBooking} onOpenHistory={onOpenHistory}
              onWhereToBook={() => { setContractModalStart({ type: "Central", step: "contract" }); setContractModalOpen(true); }} />
            </CheckMark>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
            <div id="shpsched-carrier-offices-section" data-testid="shipment-schedules-carrier-offices-section" style={{ scrollMarginTop: 90 }}>
              <div style={{ ...sectionLabelStyle(), marginBottom: 8 }}>Carrier offices{shipment.carrierCode ? ` · ${shipment.carrierCode}` : ""}</div>
              {carrierOffices ? (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
                  {["booking", "billing_origin", "import", "billing_destination"].map(role => carrierOffices.roles[role] && (
                    <CarrierOfficeTile key={role} entry={carrierOffices.roles[role]} offices={carrierOffices.offices}
                      canEdit={!isShipmentLocked(shipment) && canEditCarrierOffice(carrierOffices.roles[role].side)} onPick={handlePickCarrierOffice} />
                  ))}
                </div>
              ) : <div style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.textMuted }}>Loading…</div>}
            </div>
            <CheckMark fields={["sailing"]} check={check} radius={16} testId="shipment-schedules-check-sailing">
            <SailingCard schedule={schedForCard} staged={!!draftSailing} hasPorts={!!(pol && pod)}
              legVessel={legsNow.find(l => l.legType === "SEA" && (l.vessel || l.voyage)) || null} />
            </CheckMark>
          </div>
        </div>

        {shipment.contractType !== "Central" && spot.offer !== undefined && (
          <div id="shpsched-spot-offer-section" data-testid="shipment-schedules-spot-offer-section">
            <div style={{ ...sectionLabelStyle(), marginBottom: 10 }}>Spot offer</div>
            {pendingSpotOffer && (
              <div data-testid="spot-offer-pending" style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text, background: HZ.cyanBg, border: `1px solid ${HZ.cyan}55`, borderRadius: 10, padding: "9px 12px", marginBottom: 10 }}>
                On Save: {shipment.carrierCode}'s offer <b style={{ fontFamily: HZ_MONO }}>{pendingSpotOffer.offerRef}</b> (USD {Math.round(pendingSpotOffer.totalUsd).toLocaleString("en-US")}) for the new sailing{spot.offer ? " replaces the current one" : ""}.
              </div>
            )}
            <SpotOfferCard offer={spot.offer} carrierCode={shipment.carrierCode} canEdit={canEditExportSide && !isDirty}
              locked={spotLocked}
              lockedText={spotLocked ? `The booking is with ${shipment.carrierCode} (${spot.booking.status}): cancel or amend it before changing its spot offer.` : ""}
              onAdd={tab => setSpotModal(tab)}
              onRemove={async () => {
                if (!window.confirm(`Remove spot offer ${spot.offer.offerRef}? Its BUY lines go with it.`)) return;
                try { await removeSpotOffer(shipment.id); await onRefresh?.(); spot.reload(); }
                catch (e) { toast.error(e.message || "The offer wasn't removed"); }
              }} />
          </div>
        )}
      </div>
      {spotModal && (
        <AddSpotOfferModal targetLabel={shipment.id} initialTab={spotModal}
          ctx={{ carrierCode: shipment.carrierCode, pol: shipment.pol, pod: shipment.pod, equipment: equipmentOfContainers(containers), from: String(shipment.cargoReadyDate || "").slice(0, 10) }}
          onClose={() => setSpotModal(null)}
          onAttach={async offer => {
            const r = await api.spotOffers.attachToShipment(shipment.id, offer.id);
            toast.success(`Spot offer ${offer.offerRef} attached — ${r.buyLines} BUY line${r.buyLines === 1 ? "" : "s"}`);
            if (r.warning) toast.warning(r.warning);
            await onRefresh?.();
            spot.reload();
          }} />
      )}

      {histOpen && (
        <Modal title="Schedule History" onClose={() => setHistOpen(false)} width={640} data-testid="shipment-schedules-history-modal">
          <ScheduleHistoryPanel key={`history-${historyVersion}`} shipment={shipment} forceOpen />
        </Modal>
      )}

      {validationErrors && (
        <ProblemsDialog title="Can't save yet" lead="Fix the following before saving:" items={validationErrors}
          onClose={() => setValidationErrors(null)} testId="shipment-schedules-validation-errors-modal">
          <Btn variant="danger" onClick={handleDiscard} data-testid="shipment-schedules-validation-discard-btn">Discard changes</Btn>
          <Btn onClick={() => setValidationErrors(null)} data-testid="shipment-schedules-validation-fix-btn">Fix issues</Btn>
        </ProblemsDialog>
      )}

      {/* A change the route table refused (a second Carrier's Haulage leg on one side, a leg arriving before it departs):
          the same dialog, not a toast (the user, 2026-11-06). The row is already back to what it was. */}
      {refusedChange && (
        <ProblemsDialog title="That change wasn't made" lead="The route keeps what it had. What's wrong:" items={refusedChange}
          onClose={() => setRefusedChange(null)} testId="shipment-schedules-change-refused-modal">
          <Btn onClick={() => setRefusedChange(null)} data-testid="shipment-schedules-change-refused-ok-btn">Fix issues</Btn>
        </ProblemsDialog>
      )}

      {/* Save with a contract that no longer fits the route: the warning in the same dialog, and Save takes it off. */}
      {dropContractWarning && (
        <ProblemsDialog title="Save the route?" lead="Saving this route also changes the contract:" items={[dropContractWarning]}
          onClose={() => setDropContractWarning(null)} testId="shipment-schedules-drop-contract-modal">
          <Btn variant="secondary" onClick={() => setDropContractWarning(null)} data-testid="shipment-schedules-drop-contract-back-btn">Back</Btn>
          <Btn onClick={() => { setDropContractWarning(null); saveDraft({ dropContract: true }); }}
            data-testid="shipment-schedules-drop-contract-save-btn">Save and remove the contract</Btn>
        </ProblemsDialog>
      )}

      {confirmSailing && (
        <Modal title="Replace sailing?" onClose={() => setConfirmSailing(null)} width={420} data-testid="shipment-schedules-confirm-sailing-modal">
          <p style={{ fontFamily: HZ_BODY, fontSize: 14, color: HZ.text, margin: "0 0 6px", lineHeight: 1.6 }}>
            This will replace{" "}
            <strong style={{ fontFamily: HZ_MONO }}>{seaLegsForSearch[0]?.vessel || "the current sailing"}</strong>
            {" "}with{" "}
            <strong style={{ fontFamily: HZ_MONO }}>{confirmSailing.vesselName}</strong>
            {" "}· Voy {confirmSailing.voyageNumber}.
          </p>
          <p style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted, margin: "0 0 20px" }}>
            This won't be saved to the shipment until you click Save below.
          </p>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Btn variant="secondary" onClick={() => setConfirmSailing(null)} data-testid="shipment-schedules-confirm-sailing-cancel-btn">Cancel</Btn>
            <Btn onClick={() => { stageSailing(confirmSailing); setConfirmSailing(null); }} data-testid="shipment-schedules-confirm-sailing-replace-btn">Replace</Btn>
          </div>
        </Modal>
      )}

      {pickerOpen && (
        <SailingPickerModal
          pol={sailingPol} pod={sailingPod} carrierCode={carrier}
          routingTerm={shipment.routingTerm}
          expectedHub={routeOverride?.hub || null} expectedService={routeOverride?.service || null}
          requiredService={spaceSailingFilter?.loop || null} requiredHub={spaceSailingFilter?.hub || null}
          routingHubs={routingHubs}
          activeSailing={draftSailing || scheduleList[0] || null}
          onSelect={s => { setPendingSpotOffer(null); handleSelectSailing(s); }}
          spotPricing={shipment.contractType === "SPOT" && carrier === shipment.carrierCode && !spotLocked
            ? { carrierCode: shipment.carrierCode, pol: shipment.pol, pod: shipment.pod, equipment: equipmentOfContainers(containers), from: String(shipment.cargoReadyDate || "").slice(0, 10) } : null}
          onSelectWithOffer={(s, offer) => { setPendingSpotOffer({ carrierCode: shipment.carrierCode, offerRef: offer.offerRef, totalUsd: offer.totalUsd }); handleSelectSailing(s); }}
          onClose={() => {
            // A contract was just committed as part of this chained flow — closing without
            // picking a sailing leaves that partial state, so confirm instead of discarding
            // silently. A plain "Add Sailing" open (nothing pending) can just close.
            if (chainedFromContract) setConfirmCloseSailing(true);
            else { setPickerOpen(false); setCarrierOverride(null); setRouteOverride(null); }
          }}
          selectLabel="Add →" />
      )}

      {confirmCloseSailing && (
        <Modal title="Close without a sailing?" onClose={() => setConfirmCloseSailing(false)} width={440} data-testid="shipment-schedules-confirm-close-sailing-modal">
          <p style={{ fontFamily: HZ_BODY, fontSize: 14, color: HZ.text, margin: "0 0 6px", lineHeight: 1.6 }}>
            The contract <strong style={{ fontFamily: HZ_MONO }}>{shipment.contractRef || "you just picked"}</strong> has
            already been saved to this shipment, but no sailing has been selected yet.
          </p>
          <p style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted, margin: "0 0 20px" }}>
            You can add one later via "Add Sailing" — the contract selection stays either way.
          </p>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Btn variant="secondary" onClick={() => setConfirmCloseSailing(false)} data-testid="shipment-schedules-confirm-close-sailing-keep-btn">Keep searching</Btn>
            <Btn variant="danger" onClick={() => {
              setConfirmCloseSailing(false); setPickerOpen(false);
              setCarrierOverride(null); setRouteOverride(null); setChainedFromContract(false);
            }} data-testid="shipment-schedules-confirm-close-sailing-close-btn">Close without a sailing</Btn>
          </div>
        </Modal>
      )}

      {contractModalOpen && (
        <ContractAssignModal
          shipment={shipment} legs={draftLegs} pol={pol} pod={pod} shipmentTEU={shipmentTEU} containers={containers} onUpdate={onUpdate}
          loopCode={deriveLoopCode(draftSailing || scheduleList[0])} start={contractModalStart}
          onClose={() => { setContractModalOpen(false); setContractModalStart(null); }}
          onDone={async ({ isCentral, contractPicked, carrierCode, matchedRoute }) => {
            setContractModalOpen(false); setContractModalStart(null);
            // Real bug found on a live shipment (SHP-Y9E98X): changing the contract to a
            // different carrier while a schedule was already assigned used to leave the old
            // SEA leg(s)/shipment_schedules row silently in place — Route Legs kept showing
            // the OLD carrier/vessel/voyage forever, permanently disagreeing with the
            // shipment's own (now-updated) carrier/contract, since nothing here reacted to
            // it. That schedule was booked with a specific carrier; relabeling the shipment
            // around it doesn't make the old sailing valid for the new one — same "archive,
            // don't silently rewrite" principle as the carrier_bookings fix. Auto-unlink it.
            // Change Contract is only ever reachable while !isDirty (button disabled
            // otherwise), so draftLegs === originalLegsSnapshot here — safe to treat as the
            // real, currently-committed leg set.
            const carrierChanged = !!carrierCode && carrierCode !== shipment.carrierCode;
            if (carrierChanged && hasSchedule) {
              await withSaving(async () => {
                try {
                  const remainingLegs = (draftLegs || []).filter(l => l.legType !== "SEA");
                  await Promise.all((draftLegs || []).filter(l => l.legType === "SEA").map(l => api.legs.remove(shipment.id, l.id)));
                  await Promise.all(scheduleList.map(s => api.schedules.remove(shipment.id, s.id)));
                  setSchedules([]);
                  setDraftLegs(remainingLegs);
                  setOriginalLegsSnapshot(remainingLegs);
                  setDraftSailing(null);
                  setHistoryVersion(v => v + 1);
                  await onRefresh?.();
                  emitLegsScheduleChanged(shipment.id);
                  toast.info("Previous schedule unlinked — it was booked with a different carrier. Pick a new sailing below.");
                } catch (e) { toast.error(e.message); }
              });
            }
            // Contract routing already matches the request params — chain straight into
            // the sailing search rather than making the user re-open "Add Sailing" and
            // re-enter the same pol/pod/carrier that just got confirmed. Scoped to the
            // contract/space-config's own matched route (matchedRoute), not the shipment's
            // generic SEA-leg span — see routeOverride above.
            if (isCentral && contractPicked && (!hasSchedule || carrierChanged)) {
              setCarrierOverride(carrierCode || "");
              setRouteOverride(matchedRoute || null);
              setChainedFromContract(true);
              setPickerOpen(true);
            }
          }} />
      )}

      {pendingMatches && canEditExportSide && (
        <PendingRevalidationModal
          matches={pendingMatches}
          contractRef={shipment.contractRef}
          onAccept={async contract => {
            try {
              await onUpdate(shipment.id, {
                ...shipment,
                contractType: "Central",
                contractId:   contract.id,
                contractRef:  contract.contractNumber,
              });
            } finally {
              setPendingMatches(null);
            }
          }}
          onDismiss={() => setPendingMatches(null)}
        />
      )}
    </div>
  );
};

export default ShipmentSchedulesPage;
