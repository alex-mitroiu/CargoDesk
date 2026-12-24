import { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "../../AuthContext";
import { canEditShipmentSide } from "../../utils/officeSide";
import { api } from "../../api";
import { toast } from "../../toast";
import Btn from "../../components/primitives/Btn";
import Spinner from "../../components/primitives/Spinner";
import { Modal } from "../../components/primitives/Modal";
import EdiMessageList, { EDI_STATUS_COLOR } from "../../components/shared/EdiMessageList";
import CarrierBookingsTable from "../../components/shared/CarrierBookingsTable";
import GenerateDocumentModal from "../../components/shared/GenerateDocumentModal";
import BookingEscalationPanel, { EscalateModal, BookAsInstructedModal } from "../../components/shared/BookingEscalation";
import CarrierComparison from "../../components/shared/CarrierComparison";
import SplitShipmentModal from "../../components/shared/SplitShipmentModal";
import ConnectionLine from "../../components/shared/ConnectionLine";
import { IconCheck, IconClose, IconAnchor, IconFile, IconRefresh, IconUpload } from "../../components/primitives/Icon";
import { dcsaLabel } from "../../utils/dcsaCodes";
import { bookingBanner } from "../../utils/bookingBanner";
import { HZ, HZ_MONO, HZ_BODY, HZ_DISPLAY, useHorizonFonts } from "./shipmentDetailTheme";
import { EmailBookingAnswer } from "../../components/shared/BookingByEmail";

// Only a booking answer counts as the carrier's response: the shipment's thread also carries SI, VGM and
// customs traffic and, since TKT-KG4E49, cancellation requests.
const isBookingAnswer = m => m.direction === "in" && (m.messageType || "").startsWith("booking_");

// ─── Carrier Booking — Review ─────────────────────────────────────────────────
// The inbound half: the carrier's response plus the full bidirectional message thread, and the
// actions that go to the carrier (check status, send an update, cancel). Since 2026-10-11 (DCSA
// everywhere) only the carrier confirms a booking — its DCSA CONFIRMED does it; the operator's
// Confirm button is gone. A booking answered by the built-in DCSA simulator is badged DEMO CARRIER,
// and a banner says what CargoDesk is waiting for (approved mockup https://claude.ai/artifact/YWTqiqFffgjxDPq827CdPD).
//
// Trade Horizon "New Style" pass — styling only; the live WebSocket subscription below
// (booking_status_changed / new_edi_message) is untouched. EdiMessageList/
// EDI_STATUS_COLOR/GenerateDocumentModal/Modal/Btn stay on their own styling — all
// genuinely shared with non-shipment-detail pages or already theme-neutral, same
// reasoning applied throughout this pass.

const ShipmentCarrierBookingReviewPage = ({ shipment, onBack, onRefresh, onGoToDetails = null, onSplit = null }) => {
  const auth = useAuth();
  const canEdit = canEditShipmentSide(auth, shipment, "export");
  const [booking,  setBooking]  = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [cancelModal,  setCancelModal]  = useState(null); // null | { reason }
  const [linkModal,    setLinkModal]    = useState(false);
  const [genDocOpen,   setGenDocOpen]   = useState(false);
  const [blDocs,       setBlDocs]       = useState([]);
  const masterDocs = blDocs.filter(d => d.docType === "MB01");
  const linkedHouse = blDocs.find(d => d.docType === "BL01" && d.id === booking?.blDocumentId) || null;
  const [busy, setBusy] = useState(false);
  // Booking escalations (Epic TKT-ASIYFL): the shipment's escalation, what this user may do with it.
  const [escView,      setEscView]      = useState(null);
  const [escalateOpen, setEscalateOpen] = useState(false);
  const [bookOpen,     setBookOpen]     = useState(false);
  // A partial confirmation's "Book the other N separately" (C1): the split, with those containers and the next sailing.
  const [splitOpen,    setSplitOpen]    = useState(false);
  // Carrier connection errors (story TKT-CDKTEN, 2026-12-01, mockup da469eb5): the open failure on the booking, and what changed
  // since the carrier got it (Send update goes only when the carrier would receive something new).
  const [connError, setConnError] = useState(null);
  const [drift, setDrift] = useState(null);
  const loadConnection = useCallback(() => Promise.all([
    api.carrierConnection.get(shipment.id, "booking").then(r => setConnError(r?.error || null)).catch(() => setConnError(null)),
    api.carrierBooking.drift(shipment.id).then(setDrift).catch(() => setDrift(null)),
  ]), [shipment.id]);
  const loadRef = useRef(null);
  const loadEscalation = useCallback(() => api.escalations.get(shipment.id).then(setEscView).catch(() => setEscView(null)), [shipment.id]);

  const load = useCallback(() => {
    setLoading(true);
    return Promise.all([
      api.carrierBooking.get(shipment.id).catch(() => null),
      api.ediMessages.list(shipment.id).catch(() => []),
      // The booking is the carrier's, so its B/L is the carrier's Master (MB01, TKT-C7EBU3 gap G22); a House
      // B/L linked before then still shows until it's changed.
      api.documents.list(shipment.id).then(docs => docs.filter(d => d.docType === "MB01" || d.docType === "BL01")).catch(() => []),
      api.escalations.get(shipment.id).catch(() => null),
      loadConnection(),
    ]).then(([b, m, docs, ev]) => { setBooking(b); setMessages(m); setBlDocs(docs); setEscView(ev); }).finally(() => setLoading(false));
  }, [shipment.id, loadConnection]);
  loadRef.current = load;

  useEffect(() => { load(); }, [load]);

  // Live updates — same WS pattern as the old EDI drawer (ShipmentHeaderBar.jsx), so a
  // Test Tools simulate action lands here immediately if this page is already open.
  useEffect(() => {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsHost = import.meta.env.DEV ? "localhost:3001" : window.location.host;
    const ws = new WebSocket(`${proto}//${wsHost}/ws`);
    let pollId;
    ws.onopen = () => ws.send(JSON.stringify({ type: "subscribe", shipmentId: shipment.id }));
    ws.onmessage = e => {
      try {
        const frame = JSON.parse(e.data);
        if (frame.type === "new_edi_message") {
          setMessages(prev => prev.some(m => m.id === frame.message.id) ? prev : [frame.message, ...prev]);
        } else if (frame.type === "booking_status_changed") {
          setBooking(frame.booking);
          loadEscalation();
          loadConnection();
        } else if (frame.type === "escalation_changed") {
          loadEscalation();
        }
      } catch { /* ignore */ }
    };
    ws.onerror = () => { pollId = setInterval(() => loadRef.current?.(), 10_000); };
    ws.onclose = () => { if (pollId) clearInterval(pollId); };
    return () => { ws.close(); if (pollId) clearInterval(pollId); };
  }, [shipment.id, loadEscalation, loadConnection]);

  const status = booking?.status || "Created";
  // A confirmed booking whose cancellation is waiting for the carrier's answer can't be cancelled again.
  const cancelPending = booking?.lastResponseStatus === "cancellation_requested";
  const canCancel  = canEdit && status !== "Cancelled" && !cancelPending;
  // Sent through a carrier integration (TKT-KG4E49): changes go to the carrier, and it can be asked for the status.
  const viaCarrier = !!booking?.carrierBookingRequestReference && (status === "Pending" || status === "Confirmed");
  const demoCarrier = !!booking?.isMock && !!booking?.carrierBookingRequestReference;
  const carrierName = booking?.carrierCode || "the carrier";
  const dcsaState = booking?.carrierState?.bookingStatus || "";
  const latestInbound = messages.filter(isBookingAnswer)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null;
  // Our latest amendment the carrier still holds (not withdrawn or declined): L5's "sent at".
  const latestAmendment = messages.filter(m => m.direction === "out" && m.messageType === "booking_amendment" && !["withdrawn", "declined"].includes(m.status))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null;
  // What CargoDesk is waiting for, or what the carrier asks of us (src/utils/bookingBanner.js; L1/L2/L4/L5, mockup 4623b3c4).
  const banner = bookingBanner(booking, { latestInbound, latestAmendment, connection: connError });
  // A completed booking (UC12) is closed: no action applies (mockup da469eb5 screen 3).
  const completed = dcsaState === "COMPLETED";
  // A known outage (sign-in refused, not reached): Send update and Cancel would fail too, so they wait (the user's decision 5).
  const outage = !!connError?.known?.outage;
  // Send update only when the carrier would receive something new, or when it answers the carrier's ask or change (the server
  // refuses anything else: NOTHING_CHANGED).
  const changedAreas = drift?.checked ? (drift.areas || []) : [];
  // Not checkable (a request logged before the DCSA body was kept): the server can't compare either, so it isn't held back.
  const uncheckable = !drift || drift.checked === false;
  const answersCarrier = banner?.tone === "act";
  const updateWhy = completed ? "" : outage ? `Off while CargoDesk can't reach ${carrierName}: Check again tries the connection.`
    : uncheckable || changedAreas.length || answersCarrier ? ""
    : `Nothing ${carrierName} receives has changed${drift?.sentAt ? ` since ${new Date(drift.sentAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}.`;
  const canSendUpdate = viaCarrier && !completed && !outage && (uncheckable || changedAreas.length > 0 || answersCarrier);

  // A spot offer's cancellation or no-show fee, shown before cancelling (SPOT rates, 2026-10-21).
  const openCancel  = () => {
    setCancelModal({ reason: "", fee: null });
    api.spotOffers.cancellationFee(shipment.id).then(fee => setCancelModal(m => (m ? { ...m, fee } : m))).catch(() => {});
  };

  const doCancel = async () => {
    setBusy(true);
    try {
      const after = await api.carrierBooking.cancel(shipment.id, { reason: cancelModal.reason.trim() || undefined });
      toast.success(after?.lastResponseStatus === "cancellation_requested"
        ? `Cancellation requested — ${after.carrierCode} still holds the booking until it confirms`
        : "Booking cancelled");
      setCancelModal(null);
      await load();
      onRefresh?.();
    } catch (e) {
      toast.error(e.message || "Failed to cancel booking");
      loadConnection();
    } finally { setBusy(false); }
  };

  const doSendUpdate = async () => {
    setBusy(true);
    try {
      const r = await api.carrierBooking.sendUpdate(shipment.id);
      toast.success(r.booking?.status === "Confirmed" ? "Amendment sent — waiting for the carrier" : "Update sent to the carrier");
      await load();
      onRefresh?.();
    } catch (e) { toast.error(e.message || "The carrier did not take the update"); loadConnection(); }
    finally { setBusy(false); }
  };
  // L5: withdraw the amendment waiting at the carrier (POST …/carrier-booking/withdraw-amendment).
  const [withdrawModal, setWithdrawModal] = useState(null); // null | { reason }
  const doWithdrawAmendment = async () => {
    setBusy(true);
    try {
      await api.carrierBooking.withdrawAmendment(shipment.id, { reason: (withdrawModal?.reason || "").trim() || undefined });
      toast.success(`Amendment withdrawn: ${booking?.carrierCode || "the carrier"} keeps the booking as it confirmed it`);
      setWithdrawModal(null);
      await load();
      onRefresh?.();
    } catch (e) { toast.error(e.message || "The carrier did not take the withdrawal"); }
    finally { setBusy(false); }
  };
  const doCheckStatus = async () => {
    setBusy(true);
    try {
      const r = await api.carrierBooking.checkStatus(shipment.id);
      toast.success(r.changed ? `Carrier status: ${r.booking?.lastResponseStatus || "updated"}` : "No change from the carrier");
      await load();
      onRefresh?.();
    } catch (e) { toast.error(e.message || "The carrier could not be asked"); loadConnection(); }
    finally { setBusy(false); }
  };

  // TKT-LAK8P4 — booking-to-B/L traceability. Only ever acts on the current booking (this
  // page never shows an archived one), documentId null clears the link.
  const doLinkBl = async documentId => {
    setBusy(true);
    try {
      await api.carrierBooking.linkBlDocument(shipment.id, documentId);
      toast.success(documentId ? "B/L document linked" : "B/L document unlinked");
      setLinkModal(false);
      await load();
    } catch (e) {
      toast.error(e.message || "Failed to update the linked B/L document");
    } finally { setBusy(false); }
  };

  useHorizonFonts();

  if (loading) return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, color: HZ.textMuted,
      fontFamily: HZ_BODY, fontSize: 13, padding: "60px 0", justifyContent: "center" }}>
      <Spinner size="sm" /> Loading booking review…
    </div>
  );

  return (
    <div id="shpbooking-review-page" style={{ maxWidth: 1100, margin: "0 auto" }}>
      <BookingEscalationPanel shipment={shipment} view={escView}
        onChanged={() => { loadEscalation(); onRefresh?.(); }}
        onBookAsInstructed={() => setBookOpen(true)} />
      <CarrierBookingsTable shipment={shipment} />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {/* Status + BKG- id are no longer repeated here — both already appear on the
              current row in the "Bookings on this Shipment" table above (CarrierBookingsTable),
              which is now the single place that shows them. Heading font size matched to that
              table's own "Bookings on this Shipment" heading rather than standing out as a
              bigger, differently-weighted title above it. */}
          <h2 style={{ fontFamily: HZ_DISPLAY, fontSize: 14, fontWeight: 700, color: HZ.text, margin: 0,
            display: "flex", alignItems: "center", gap: 8 }}>
            <IconAnchor size={14} />Carrier Booking — Review
          </h2>
          {demoCarrier && (
            <span data-testid="carrier-booking-demo-badge" title="Answered by CargoDesk's built-in DCSA carrier simulator — no real carrier is contacted"
              style={{ fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".08em", padding: "2px 7px", borderRadius: 4,
                color: HZ.violet, background: HZ.violetBg, border: `1px solid ${HZ.violet}` }}>DEMO CARRIER</span>
          )}
        </div>
        {canEdit && (
          <div style={{ display: "flex", gap: 8 }}>
            {booking && (
              <Btn variant="secondary" onClick={() => setLinkModal(true)}>
                <IconFile size={13} /> {booking.blDocumentId ? "Change Master B/L" : "Link Master B/L"}
              </Btn>
            )}
            {status === "Confirmed" && (
              <Btn variant="secondary" onClick={() => setGenDocOpen(true)}>
                <IconFile size={13} /> Generate Confirmation
              </Btn>
            )}
            {viaCarrier && !completed && (
              <Btn variant="secondary" onClick={doCheckStatus} disabled={busy} data-testid="carrier-booking-check-status-btn">
                <IconRefresh size={13} /> {outage ? "Check again" : "Check status"}
              </Btn>
            )}
            {viaCarrier && !completed && (
              <Btn variant="secondary" onClick={doSendUpdate} disabled={busy || !canSendUpdate} data-testid="carrier-booking-send-update-btn"
                title={updateWhy || "Send the booking as it is now on the shipment to the carrier — an update while it's open, an amendment once confirmed"}>
                <IconUpload size={13} /> Send update to carrier
              </Btn>
            )}
            {!completed && (
              <Btn variant="secondary" onClick={openCancel} disabled={!canCancel || outage} data-testid="carrier-booking-cancel-btn"
                title={outage ? `Off while CargoDesk can't reach ${carrierName}` : cancelPending ? "Cancellation requested — waiting for the carrier's answer" : undefined}>Cancel Booking</Btn>
            )}
            {escView?.offer?.allowed && (
              <button type="button" onClick={() => setEscalateOpen(true)} data-testid="escalate-btn"
                title={escView.offer.triggerLabel}
                style={{ background: HZ.cyan, border: "none", color: HZ.chipText, borderRadius: 7, padding: "7px 16px",
                  fontFamily: HZ_BODY, fontSize: 13, fontWeight: 700, cursor: "pointer" }}>Escalate…</button>
            )}
          </div>
        )}
      </div>

      {canEdit && viaCarrier && (updateWhy || completed) && (
        <div data-testid="carrier-booking-actions-why" style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted, margin: "-12px 0 14px", textAlign: "right" }}>
          {completed ? "No booking actions: nothing can change a completed booking." : `Send update to carrier is off: ${updateWhy} Cancel stays available${outage ? " once the connection works" : ""}.`}
        </div>
      )}

      {escalateOpen && escView?.offer && (
        <EscalateModal shipment={shipment} booking={booking} offer={escView.offer}
          onClose={() => setEscalateOpen(false)}
          onDone={() => { setEscalateOpen(false); loadEscalation(); onRefresh?.(); }} />
      )}
      {bookOpen && escView?.escalation && (
        <BookAsInstructedModal shipment={shipment} booking={booking} view={escView}
          onClose={() => setBookOpen(false)}
          onDone={() => { setBookOpen(false); load(); onRefresh?.(); }} />
      )}
      {splitOpen && banner?.cta === "split" && (
        <SplitShipmentModal shipment={shipment} preselect={{ count: banner.splitCount, sailing: "next" }}
          onClose={() => setSplitOpen(false)}
          onDone={r => { setSplitOpen(false); load(); onSplit ? onSplit(r) : onRefresh?.(); }} />
      )}

      {banner && banner.tone !== "act" && (
        <div data-testid="carrier-booking-banner" data-tone={banner.tone} style={{ display: "flex", gap: 10, alignItems: "flex-start", marginBottom: 16, borderRadius: 8,
          padding: "10px 14px", fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text, border: `1px solid ${HZ.border}`,
          background: banner.tone === "good" ? `${HZ.good}18` : banner.tone === "bad" ? `${HZ.crit}18` : banner.tone === "done" ? HZ.neutralBg : HZ.cyanBg }}>
          <span style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span>
              <strong style={{ color: banner.tone === "good" ? HZ.good : banner.tone === "bad" ? HZ.crit : banner.tone === "done" ? HZ.text : HZ.cyan }}>{banner.title}</strong>
              {banner.text && <> {banner.text}</>}
              {demoCarrier && banner.tone === "wait" && <> This carrier is played by the built-in DCSA simulator: answer it from Test Tools → DCSA Carrier.</>}
            </span>
            {/* L5 (mockup version 2, approved): withdraw an amendment the carrier hasn't answered. */}
            {banner.withdraw && canEdit && (
              <span>
                <button type="button" data-testid="carrier-booking-withdraw-amendment-btn" disabled={busy} onClick={() => setWithdrawModal({ reason: "" })}
                  style={{ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600, color: HZ.text, background: HZ.tint, border: `1px solid ${HZ.border}`,
                    borderRadius: 999, padding: "5px 14px", cursor: busy ? "wait" : "pointer" }}>
                  Withdraw the amendment
                </button>
              </span>
            )}
          </span>
        </div>
      )}
      {withdrawModal && (
        <Modal title="Withdraw the amendment?" onClose={() => !busy && setWithdrawModal(null)} width={520}>
          <div data-testid="carrier-booking-withdraw-modal" style={{ display: "flex", flexDirection: "column", gap: 12, fontFamily: HZ_BODY, fontSize: 13, color: HZ.text }}>
            <p style={{ margin: 0, color: HZ.textMuted, lineHeight: 1.5 }}>
              {carrierName} is told the amendment is cancelled (DCSA AMENDMENT_CANCELLED). The booking stays as {carrierName} confirmed it,
              and Requested vs Carrier goes back to the request before the amendment.
            </p>
            <label htmlFor="carrier-booking-withdraw-reason" style={{ fontSize: 11.5, fontWeight: 600, color: HZ.textMuted }}>Reason (optional, kept in History)</label>
            <input id="carrier-booking-withdraw-reason" value={withdrawModal.reason} maxLength={1000} placeholder="e.g. Weight confirmed by phone"
              onChange={e => setWithdrawModal(m => ({ ...m, reason: e.target.value }))}
              style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text, background: HZ.surfaceSolid, border: `1px solid ${HZ.border}`, borderRadius: 10, padding: "8px 10px" }} />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Btn variant="secondary" onClick={() => setWithdrawModal(null)} disabled={busy}>Keep it</Btn>
              <button type="button" data-testid="carrier-booking-withdraw-confirm" onClick={doWithdrawAmendment} disabled={busy}
                style={{ fontFamily: HZ_BODY, fontSize: 12.5, fontWeight: 700, color: HZ.chipText, background: HZ.gradCyan, border: 0, borderRadius: 999,
                  padding: "7px 16px", cursor: busy ? "wait" : "pointer" }}>Withdraw the amendment</button>
            </div>
          </div>
        </Modal>
      )}
      {/* The carrier asks something of us, or changed the confirmed booking (L1/L2, 2026-11-24, mockup 4623b3c4): its words quoted,
          the way to answer, the task on the board. Trade Horizon Next: a glass panel in the warning tone, one gradient action. */}
      {banner && banner.tone === "act" && (
        <div data-testid="carrier-booking-banner" data-tone="act" style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16, borderRadius: 12,
          padding: "12px 16px", fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text, border: `1px solid ${HZ.warn}66`, background: `${HZ.warn}18` }}>
          <span><strong style={{ color: HZ.warn }}>{banner.title}</strong>{banner.text && <> {banner.text}</>}</span>
          {banner.quote && (
            <div data-testid="carrier-booking-banner-quote" style={{ borderLeft: `3px solid ${HZ.warn}`, padding: "4px 0 4px 12px", fontSize: 13, color: HZ.text }}>
              <div style={{ fontFamily: HZ_MONO, fontSize: 10, fontWeight: 600, letterSpacing: ".06em", textTransform: "uppercase", color: HZ.textMuted, marginBottom: 2 }}>
                {banner.quote.meta}
              </div>
              “{banner.quote.message}”
            </div>
          )}
          {banner.cta === "send-update" && canEdit && viaCarrier && (
            <div>
              <button type="button" data-testid="carrier-booking-banner-cta" onClick={doSendUpdate} disabled={busy}
                style={{ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600, color: HZ.chipText, background: HZ.gradCyan, border: 0, borderRadius: 999,
                  padding: "6px 14px", cursor: busy ? "wait" : "pointer", boxShadow: `0 0 18px -4px ${HZ.cyan}` }}>
                Send update to carrier
              </button>
            </div>
          )}
          {banner.cta === "split" && canEdit && (
            <div>
              <button type="button" data-testid="carrier-booking-banner-split" onClick={() => setSplitOpen(true)}
                style={{ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600, color: HZ.chipText, background: HZ.gradCyan, border: 0, borderRadius: 999,
                  padding: "6px 14px", cursor: "pointer", boxShadow: `0 0 18px -4px ${HZ.cyan}` }}>
                Book the other {banner.splitCount} separately
              </button>
            </div>
          )}
          {banner.task && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 12, color: HZ.textMuted }}>
              <span style={{ fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".04em", padding: "2px 8px", borderRadius: 5,
                background: HZ.neutralBg, color: HZ.textMuted, border: `1px solid ${HZ.border}` }}>TASK · HIGH</span>
              {banner.task}
            </div>
          )}
          {demoCarrier && <span style={{ fontSize: 11.5, color: HZ.textMuted }}>This carrier is played by the built-in DCSA simulator: answer it from Test Tools → DCSA Carrier.</span>}
        </div>
      )}

      {/* Booked by e-mail (no DCSA connection, §8.77): the carrier answers by e-mail, so a person records its answer here, under the
         banner that says so (pre-release audit of 0.91.25, A5). */}
      <EmailBookingAnswer shipment={shipment} booking={booking} canEdit={canEdit} onRecorded={() => { load(); onRefresh?.(); }} />

      {/* What didn't work when CargoDesk last called the carrier (story TKT-CDKTEN): beside the booking's status, never in it. */}
      {connError && <div style={{ marginBottom: 16 }}><ConnectionLine error={connError} carrier={carrierName} testId="carrier-booking-connection" /></div>}

      {genDocOpen && (
        <GenerateDocumentModal shipment={shipment} defaultCode="BC01"
          onClose={() => setGenDocOpen(false)}
          onSaved={() => setGenDocOpen(false)} />
      )}

      {/* Carrier Response card */}
      <div style={{ background: HZ.surface, backdropFilter: "blur(20px)", border: `1px solid ${HZ.border}`, boxShadow: HZ.cardShadow, borderRadius: 10,
        padding: "16px 20px", marginBottom: 24 }}>
        <div style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted, fontWeight: 600,
          textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 8 }}>Carrier Response</div>
        {/* A request that never reached the carrier, or got no answer in time (story TKT-CDKTEN), isn't a carrier response. */}
        {!booking?.lastResponseStatus || ["send_failed", "send_unknown"].includes(booking.lastResponseStatus) ? (
          <div style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted, fontStyle: "italic" }}>
            {booking?.lastResponseStatus === "send_unknown" ? "No answer yet: the request got no answer in time (see Connection above)."
              : booking?.lastResponseStatus === "send_failed" ? "No response: the request didn't reach the carrier (see Connection above)."
              : "No response received yet."}
          </div>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontFamily: HZ_MONO, fontSize: 12, fontWeight: 700,
              color: EDI_STATUS_COLOR[booking.lastResponseStatus] || HZ.text,
              textTransform: "uppercase" }}>
              {booking.lastResponseStatus}
            </span>
            {booking.bookingRef && (
              <span style={{ fontFamily: HZ_MONO, fontSize: 12, color: HZ.text }}>Ref: {booking.bookingRef}</span>
            )}
            {latestInbound?.parsedPayload && (() => {
              try {
                const parsed = JSON.parse(latestInbound.rawPayload || "{}");
                return parsed.reason ? (
                  <span style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.textMuted }}>— {parsed.reason}</span>
                ) : null;
              } catch { return null; }
            })()}
          </div>
        )}
      </div>

      {/* Requested (A) vs Carrier (B): replaced "Sent vs. Received", which only echoed what was sent. */}
      <CarrierComparison shipment={shipment} booking={booking} canEdit={canEdit}
        onEscalate={escView?.offer?.allowed ? () => setEscalateOpen(true) : null}
        onDecided={() => { load(); onRefresh?.(); }} />

      <h3 style={{ fontFamily: HZ_DISPLAY, fontSize: 14, fontWeight: 700, color: HZ.text, marginBottom: 12 }}>
        Message Thread
      </h3>
      <EdiMessageList messages={messages} emptyText="No EDI messages for this shipment yet." />

      {cancelModal && (
        <Modal title="Cancel Booking" onClose={() => !busy && setCancelModal(null)} width={420}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <p style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text, margin: 0, lineHeight: 1.5 }}>
              {/* Only the carrier confirms a booking (DCSA, 2026-10-11); a cancellation is told to it first. */}
              {viaCarrier && status === "Confirmed"
                ? `This asks ${booking?.carrierCode || "the carrier"} to cancel. The booking stays confirmed until the carrier agrees.`
                : viaCarrier
                ? `This withdraws the booking request at ${booking?.carrierCode || "the carrier"} and cancels it here.`
                : "This marks the booking as cancelled."}
            </p>
            {cancelModal.fee && (
              <div role="alert" data-testid="cancel-spot-fee" style={{ background: HZ.warnBg, border: `1px solid ${HZ.warn}55`, borderRadius: 8, padding: "10px 12px",
                fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text, lineHeight: 1.5 }}>
                <b style={{ color: HZ.warn }}>{cancelModal.fee.kind === "no_show" ? "No-show fee" : "Cancellation fee"}: {cancelModal.fee.currency} {cancelModal.fee.fee.toLocaleString("en-US", { minimumFractionDigits: 2 })}</b>
                {" "}({cancelModal.fee.units} × {cancelModal.fee.currency} {cancelModal.fee.perUnit}
                {cancelModal.fee.daysToEtd != null ? `, ${cancelModal.fee.daysToEtd} days before ETD` : ""}{cancelModal.fee.noticeDays != null ? `, notice ${cancelModal.fee.noticeDays} days` : ""}).
                {" "}Spot offer {cancelModal.fee.offerRef}'s terms: it goes on the BUY side once {cancelModal.fee.carrierCode} confirms the cancellation.
              </div>
            )}
            <div>
              <label style={{ display: "block", fontFamily: HZ_BODY, fontSize: 11, fontWeight: 600,
                color: HZ.textMuted, textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 5 }}>
                Reason (optional)
              </label>
              <input value={cancelModal.reason}
                onChange={e => setCancelModal(m => ({ ...m, reason: e.target.value }))}
                style={{ background: HZ.bg, border: `1px solid ${HZ.border}`, color: HZ.text,
                  borderRadius: 6, padding: "8px 12px", width: "100%", boxSizing: "border-box",
                  fontFamily: HZ_BODY, fontSize: 13 }} />
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Btn variant="secondary" onClick={() => setCancelModal(null)} disabled={busy}>Back</Btn>
              <Btn variant="danger" onClick={doCancel} disabled={busy}>
                {busy ? "Cancelling…" : <><IconClose size={13} /> Cancel Booking</>}
              </Btn>
            </div>
          </div>
        </Modal>
      )}

      {linkModal && (
        <Modal title="Link Master B/L" onClose={() => !busy && setLinkModal(false)} width={460}>
          <div data-testid="carrier-booking-link-bl-modal" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <p style={{ fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.textMuted, margin: 0, lineHeight: 1.5 }}>
              The booking is {booking?.carrierCode || shipment.carrierCode || "the carrier"}'s, so its B/L is the carrier's own: the Master Bill of Lading (MB01).
              CargoDesk's House B/L is managed on Documents.
            </p>
            {masterDocs.length === 0 ? (
              <p style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.textMuted, margin: 0 }}>
                No Master B/L yet: upload the carrier's under Documents, type MB01.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {masterDocs.map(d => (
                  <button key={d.id} data-testid={`carrier-booking-link-bl-${d.id}`} onClick={() => doLinkBl(d.id)} disabled={busy}
                    style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10,
                      background: d.id === booking?.blDocumentId ? HZ.cyanBg : HZ.bg,
                      border: `1px solid ${d.id === booking?.blDocumentId ? HZ.cyan + "66" : HZ.border}`,
                      borderRadius: 7, padding: "8px 12px", cursor: busy ? "default" : "pointer",
                      fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text, textAlign: "left" }}>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      <span style={{ fontFamily: HZ_MONO, fontSize: 10.5, fontWeight: 700, color: HZ.cyan, marginRight: 8 }}>MB01</span>{d.filename}
                    </span>
                    {d.id === booking?.blDocumentId && <IconCheck size={13} color={HZ.cyan} />}
                  </button>
                ))}
              </div>
            )}
            {linkedHouse && (
              <div style={{ display: "flex", flexDirection: "column", gap: 3, padding: "9px 12px", borderRadius: 7, border: `1px solid ${HZ.border}`,
                fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted }}>
                <span><span style={{ fontFamily: HZ_MONO, fontSize: 10.5, fontWeight: 700, marginRight: 8 }}>BL01</span>{linkedHouse.filename}</span>
                <span>Linked before Master B/Ls were required. It stays linked until you pick the Master B/L or unlink it.</span>
              </div>
            )}
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Btn variant="secondary" onClick={() => setLinkModal(false)} disabled={busy}>Close</Btn>
              {booking?.blDocumentId && (
                <Btn variant="danger" onClick={() => doLinkBl(null)} disabled={busy}>Unlink</Btn>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default ShipmentCarrierBookingReviewPage;
