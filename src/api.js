const BASE = "/api";
export const TOKEN_KEY       = "cargodesk_token";
export const ACTIVE_ROLE_KEY = "cargodesk_active_role";
export const ACTIVE_OFFICE_KEY = "cargodesk_active_office";

import { toast } from "./toast";

// Query string for the data-table list endpoints (lib/tableQuery.js on the server). A column
// filter is an array and goes out as a REPEATED param (?status=Draft&status=Sent), not a
// comma-joined string, so a comma inside a real value ("Smith & Sons, Ltd.") can't split in two.
// An EMPTY array is the ColumnFilter's deliberate "show nothing" selection — sent as a present but
// empty param (?status=), which the server treats as matching no row, distinct from an absent param.
const tableQs = (params = {}) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) { if (v.length === 0) u.append(k, ""); else v.forEach(x => u.append(k, x)); }
    else u.append(k, v);
  }
  return u.toString();
};

// The words for a shipment that isn't there: the server's (server.js shipmentNotFound), kept here for older routes.
export const shipmentNotFoundMessage = id => (id
  ? `Shipment ${id} wasn't found. It may have been deleted, or it isn't visible to your office.`
  : "This shipment wasn't found. It may have been deleted, or it isn't visible to your office.");

const req = async (method, path, body) => {
  const token      = localStorage.getItem(TOKEN_KEY);
  const activeRole = localStorage.getItem(ACTIVE_ROLE_KEY);
  const activeOffice = localStorage.getItem(ACTIVE_OFFICE_KEY);
  const headers = {};
  if (body)          headers["Content-Type"]   = "application/json";
  if (token)         headers["Authorization"]  = `Bearer ${token}`;
  if (activeRole)    headers["X-Active-Role"]  = activeRole;
  if (activeOffice)  headers["X-Office-Id"]    = activeOffice;

  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    // fetch() itself rejected — no response was ever received (offline, DNS failure, the
    // server process is down, CORS). The raw exception's own message is a cryptic browser
    // string (e.g. "Failed to fetch") that doesn't tell a caller anything actionable; every
    // page that surfaces e.message directly (ForgotPasswordPage, ResetPasswordPage, etc.) was
    // showing that raw string verbatim. Rethrow with a message that at least names the actual
    // point of failure — a connectivity problem, not "something went wrong."
    throw new Error("Network error — check your connection and try again");
  }

  if (res.status === 401) {
    // /auth/login's own 401 means "wrong credentials", not "a session went stale" —
    // there was never a valid session to expire, and clearing/logging out here would
    // just mask the server's real message (e.g. "Invalid email or password") behind
    // a misleading generic one.
    if (path === "/auth/login") {
      const e = await res.json().catch(() => ({}));
      throw new Error(e.error || e.message || "Invalid email or password");
    }
    localStorage.removeItem(TOKEN_KEY);
    window.dispatchEvent(new Event("cargodesk:logout"));
    // The status rides along (App.jsx's session restore tells a refused session from a server it couldn't reach by it).
    const expired = new Error("Session expired — please sign in again");
    expired.status = 401;
    throw expired;
  }

  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    const msg = e.error || e.message || `HTTP ${res.status}`;
    if (res.status >= 500) toast.error(`Server error: ${msg}`);
    // The status, the server's error code and its whole body ride along, so a caller can act on a
    // structured refusal (e.g. code ACTIVE_ITEMS with the list of what blocks a cancellation)
    // instead of parsing the message. Callers that only read .message are unaffected.
    // A shipment that isn't there (deleted, or not visible to this office): one clear message whichever route said so
    // (the URL guard's SHIPMENT_NOT_FOUND, or an older route's bare "Shipment not found"), and an event the app shell
    // answers by leaving that shipment if it's the one open (App.jsx, cargodesk:shipment-gone).
    if (res.status === 404 && (e.code === "SHIPMENT_NOT_FOUND" || /^shipment not found\.?$/i.test(msg))) {
      const id = e.shipmentId || (path.match(/SHP-[A-Z0-9]+/) || [])[0]
        || (body && typeof body.shipmentId === "string" && body.shipmentId.startsWith("SHP-") ? body.shipmentId : null);
      const gone = new Error(shipmentNotFoundMessage(id));
      gone.status = 404; gone.code = "SHIPMENT_NOT_FOUND"; gone.shipmentId = id; gone.body = e;
      if (id) window.dispatchEvent(new CustomEvent("cargodesk:shipment-gone", { detail: { id } }));
      throw gone;
    }
    const error = new Error(msg);
    error.status = res.status; error.code = e.code; error.body = e;
    throw error;
  }
  return res.json();
};

export const api = {
  carriers: {
    list:   ()           => req("GET",    "/carriers"),
    create: (data)       => req("POST",   "/carriers", data),
    update: (code, data) => req("PUT",    `/carriers/${code}`, data),
    remove: (code)       => req("DELETE", `/carriers/${code}`),
  },
  statusLog: {
    list: (shipmentId) => req("GET", `/shipments/${shipmentId}/status-log`),
  },
  shipmentEvents: {
    list: (shipmentId, params = {}) => req("GET", `/shipments/${shipmentId}/events?${new URLSearchParams(params)}`),
  },
  shipmentMessages: {
    list: (shipmentId)       => req("GET",  `/shipments/${shipmentId}/messages`),
    post: (shipmentId, data) => req("POST", `/shipments/${shipmentId}/messages`, data),
  },
  ediMessages: {
    list:               (shipmentId)       => req("GET",  `/shipments/${shipmentId}/edi-messages`),
    sendBookingRequest: (shipmentId, data) => req("POST", `/shipments/${shipmentId}/edi-messages/booking-request`, data),
  },
  carrierBooking: {
    get:     (shipmentId)          => req("GET",   `/shipments/${shipmentId}/carrier-booking`),
    // The carrier's doors as the DCSA booking sends them (§8.55), for the printed booking request (BR01, §8.56).
    doors:   (shipmentId)          => req("GET",   `/shipments/${shipmentId}/booking-doors`),
    cancel:  (shipmentId, data={}) => req("PATCH", `/shipments/${shipmentId}/carrier-booking/cancel`, data),
    // Booking by e-mail when the carrier has no DCSA connection (§8.77): what to fill in, send (with the BR01), and the carrier's
    // answer recorded by a person.
    emailView:   (shipmentId)       => req("GET",  `/shipments/${shipmentId}/booking-request/email`),
    emailSend:   (shipmentId, data) => req("POST", `/shipments/${shipmentId}/booking-request/email`, data),
    emailAnswer: (shipmentId, data) => req("POST", `/shipments/${shipmentId}/booking-request/email/answer`, data),
    // Sent through a carrier integration (DCSA, TKT-KG4E49): update/amend at the carrier, ask it for the status.
    sendUpdate:  (shipmentId, data = {}) => req("POST", `/shipments/${shipmentId}/carrier-booking/send-update`, data),
    // Withdraw an amendment the carrier hasn't answered (L5), and what changed since the carrier got the request (L3).
    withdrawAmendment: (shipmentId, data = {}) => req("POST", `/shipments/${shipmentId}/carrier-booking/withdraw-amendment`, data),
    drift:       (shipmentId) => req("GET",  `/shipments/${shipmentId}/carrier-booking/drift`),
    // Requested (A) vs Carrier (B), and accepting the carrier's version (2026-10-21).
    comparison:    (shipmentId) => req("GET",  `/shipments/${shipmentId}/carrier-booking/comparison`),
    acceptChanges: (shipmentId) => req("POST", `/shipments/${shipmentId}/carrier-booking/accept-changes`, {}),
    checkStatus: (shipmentId) => req("POST", `/shipments/${shipmentId}/carrier-booking/check-status`, {}),
    syncEvents:  (shipmentId) => req("POST", `/shipments/${shipmentId}/carrier-events/sync`, {}),
    // Every Track & Trace event the carrier sent, with what CargoDesk did with it (DCSA phase 6).
    carrierEvents: (shipmentId) => req("GET", `/shipments/${shipmentId}/carrier-events`),
    // The carrier's Operational Vessel Schedules for the shipment's sea legs (DCSA OVS 3.0).
    syncVesselTimes: (shipmentId) => req("POST", `/shipments/${shipmentId}/vessel-times/sync`, {}),
    listAll: (params={})           => req("GET",   `/carrier-bookings?${new URLSearchParams(params)}`),
    history: (shipmentId)          => req("GET",   `/shipments/${shipmentId}/carrier-booking-history`),
    linkBlDocument: (shipmentId, documentId) => req("PATCH", `/shipments/${shipmentId}/carrier-booking/link-bl-document`, { documentId }),
    // A carrier with its own API (the CarrierBooking API Hub, H8): what it would receive, the problems that stop the send, and
    // what it has no field for. Nothing is sent.
    preview: (shipmentId) => req("GET", `/shipments/${shipmentId}/carrier-booking/preview`),
  },
  // Carrier connection errors and health (story TKT-CDKTEN, 2026-12-01): the open failure on a shipment (area booking | si | vgm),
  // each connection's health and its check (admins), the admins' alerts, a failure looked up by its reference, the cause codes.
  carrierConnection: {
    get:    (shipmentId, area = "booking") => req("GET", `/shipments/${shipmentId}/carrier-connection?area=${area}`),
    health: ()          => req("GET",  "/carrier-connection-health"),
    check:  (key)       => req("POST", `/carrier-connection-health/${encodeURIComponent(key)}/check`, {}),
    alerts: ()          => req("GET",  "/carrier-connection-health/alerts"),
    lookup: (ref)       => req("GET",  `/carrier-call-errors?ref=${encodeURIComponent(ref)}`),
    recent: (limit = 50) => req("GET", `/carrier-call-errors?limit=${limit}`),
    codes:  ()          => req("GET",  "/carrier-call-errors/codes"),
  },
  // A carrier's own booking fields beside the DCSA booking (H1/H8): the extension's view (lines as the request groups them) and its save.
  carrierExtensions: {
    get:  (shipmentId)       => req("GET", `/shipments/${shipmentId}/carrier-extensions`),
    save: (shipmentId, data) => req("PUT", `/shipments/${shipmentId}/carrier-extensions`, data),
  },
  // Test Tools → Demo CMA CGM (H7/H8): connect CMDU to the demo, play CMA's decisions.
  cmaSim: {
    status:     ()                => req("GET",    "/test-tools/cma-sim/status"),
    connect:    ()                => req("POST",   "/test-tools/cma-sim/connect", {}),
    disconnect: ()                => req("DELETE", "/test-tools/cma-sim/connect"),
    bookings:   ()                => req("GET",    "/test-tools/cma-sim/bookings"),
    confirm:    (ref, data = {})  => req("POST",   `/test-tools/cma-sim/bookings/${encodeURIComponent(ref)}/confirm`, data),
    cancel:     (ref, reason = "") => req("POST",  `/test-tools/cma-sim/bookings/${encodeURIComponent(ref)}/cancel`, reason ? { reason } : {}),
    nextAnswer: (answer)          => req("POST",   "/test-tools/cma-sim/next-answer", { answer }),
  },
  ais: {
    status:           ()                => req("GET",  "/ais/status"),
    openLegs:          ()                => req("GET",  "/test-tools/ais/open-legs"),
    simulateStatic:    (data)            => req("POST", "/test-tools/ais/simulate-static", data),
    simulatePosition:  (data)            => req("POST", "/test-tools/ais/simulate-position", data),
  },
  customsFilings: {
    list:             (shipmentId)              => req("GET",   `/shipments/${shipmentId}/customs-filings`),
    create:           (shipmentId, data)        => req("POST",  `/shipments/${shipmentId}/customs-filings`, data),
    submit:           (shipmentId, filingId)    => req("POST",  `/shipments/${shipmentId}/customs-filings/${filingId}/submit`, {}),
    simulateResponse: (shipmentId, filingId, d) => req("POST",  `/shipments/${shipmentId}/customs-filings/${filingId}/simulate-response`, d),
    reset:            (shipmentId, filingId)    => req("PATCH", `/shipments/${shipmentId}/customs-filings/${filingId}/reset`, {}),
    cancel:           (shipmentId, filingId, reason) => req("POST", `/shipments/${shipmentId}/customs-filings/${filingId}/cancel`, { reason }),
    listAll:          (params={})               => req("GET",   `/customs-filings?${new URLSearchParams(params)}`),
  },
  shippingInstructions: {
    get:              (shipmentId)       => req("GET",   `/shipments/${shipmentId}/shipping-instructions`),
    save:             (shipmentId, data) => req("PUT",   `/shipments/${shipmentId}/shipping-instructions`, data),
    submit:           (shipmentId)       => req("POST",  `/shipments/${shipmentId}/shipping-instructions/submit`, {}),
    simulateResponse: (shipmentId, d)    => req("POST",  `/shipments/${shipmentId}/shipping-instructions/simulate-response`, d),
    reset:            (shipmentId)       => req("PATCH", `/shipments/${shipmentId}/shipping-instructions/reset`, {}),
    // While the carrier holds them: the shipment's data as it is now, as an update; cancel them or a pending update.
    sendUpdate:       (shipmentId)       => req("POST",  `/shipments/${shipmentId}/shipping-instructions/send-update`, {}),
    cancel:           (shipmentId, update = false) => req("POST", `/shipments/${shipmentId}/shipping-instructions/cancel`, { update }),
    listAll:          (params={})        => req("GET",   `/shipping-instructions?${new URLSearchParams(params)}`),
  },
  // The carrier's Master B/L, drafted from the Shipping Instructions (DCSA eBL 3.0 transport document).
  // A shipment as one JSON file for QA, and imported into a test system (2026-11-13, routes/shipment-transfer.js). Admins.
  qaExport: {
    contents: (shipmentId) => req("GET", `/shipments/${shipmentId}/qa-export`),
    // Saves the file; resolves to its name.
    download: async (shipmentId, { whatWentWrong = "", steps = "" } = {}) => {
      const token = localStorage.getItem(TOKEN_KEY);
      const res = await fetch(`${BASE}/shipments/${shipmentId}/qa-export`, {
        method: "POST", headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
        body: JSON.stringify({ whatWentWrong, steps }),
      });
      if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || "The export failed"); }
      const filename = (res.headers.get("Content-Disposition") || "").match(/filename="([^"]+)"/)?.[1] || `${shipmentId}-for-QA.json`;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
      return filename;
    },
  },
  shipmentImport: {
    status:  ()                     => req("GET",  "/shipment-import/status"),
    preview: (file, officeMap = {}) => req("POST", "/shipment-import/preview", { file, officeMap }),
    run:     (file, officeMap = {}) => req("POST", "/shipment-import", { file, officeMap }),
  },
  masterBl: {
    get:     (shipmentId) => req("GET",  `/shipments/${shipmentId}/master-bl`),
    approve: (shipmentId) => req("POST", `/shipments/${shipmentId}/master-bl/approve`, {}),
    refresh: (shipmentId) => req("POST", `/shipments/${shipmentId}/master-bl/refresh`, {}),
    // Amending the issued B/L: what it would change now, send it, withdraw it while the carrier hasn't worked on it.
    amendmentPreview: (shipmentId) => req("GET", `/shipments/${shipmentId}/master-bl/amendment-preview`),
    amend:            (shipmentId) => req("POST", `/shipments/${shipmentId}/master-bl/amend`, {}),
    cancelAmendment:  (shipmentId) => req("POST", `/shipments/${shipmentId}/master-bl/amendment/cancel`, {}),
    // The carrier's Master B/L as sent to you (2026-11-10, routes/carrier-mbl.js): the Documents page's panel.
    custody:     (shipmentId)       => req("GET",  `/shipments/${shipmentId}/master-bl/custody`),
    setup:       (shipmentId, data) => req("PUT",  `/shipments/${shipmentId}/master-bl/custody`, data),
    recordStep:  (shipmentId, data) => req("POST", `/shipments/${shipmentId}/master-bl/custody/steps`, data),
    undoStep:    (shipmentId, reason) => req("POST", `/shipments/${shipmentId}/master-bl/custody/undo`, { reason }),
    uploadPdf:   (shipmentId, data) => req("POST", `/shipments/${shipmentId}/master-bl/pdf`, data),
    checkPdf:    (shipmentId, data = {}) => req("POST", `/shipments/${shipmentId}/master-bl/pdf/check`, data),
    printCopy:   (shipmentId)       => req("POST", `/shipments/${shipmentId}/master-bl/print`, {}),
  },
  // The carrier's DCSA Arrival Notice on the shipment (import side): the current one, ask again, settle a
  // free-time difference ({ containerId, kind: DEM | DET, use }), add charges as BUY accruals ({ indices }).
  arrivalNotice: {
    get:        (shipmentId)         => req("GET",  `/shipments/${shipmentId}/arrival-notice`),
    refresh:    (shipmentId)         => req("POST", `/shipments/${shipmentId}/arrival-notice/refresh`, {}),
    freeTime:   (shipmentId, body)   => req("POST", `/shipments/${shipmentId}/arrival-notice/free-time`, body),
    accrue:     (shipmentId, indices) => req("POST", `/shipments/${shipmentId}/arrival-notice/accruals`, { indices }),
    // Ask the import agent's Import desk to release (§8.77): the proposed e-mail, and sending it.
    releaseRequest:     (shipmentId)       => req("GET",  `/shipments/${shipmentId}/arrival-notice/release-request`),
    sendReleaseRequest: (shipmentId, body) => req("POST", `/shipments/${shipmentId}/arrival-notice/release-request`, body),
  },
  vgm: {
    // Every declaration made (DCSA VGM 1.0), newest first, each with its evidence (VG02) and VG01 document.
    declarations:     (shipmentId)                 => req("GET",  `/shipments/${shipmentId}/vgm-declarations`),
  },
  legs: {
    list:   (shipmentId)              => req("GET",    `/shipments/${shipmentId}/legs`),
    create: (shipmentId, data)        => req("POST",   `/shipments/${shipmentId}/legs`, data),
    update: (shipmentId, legId, data) => req("PUT",    `/shipments/${shipmentId}/legs/${legId}`, data),
    remove: (shipmentId, legId)       => req("DELETE", `/shipments/${shipmentId}/legs/${legId}`),
    // The whole route at once, in order (legs with a stored id update, without one are added, left-out ones removed);
    // checked once against the route rules, all or nothing (routes/shipments.js, 2026-11-06).
    saveRoute: (shipmentId, legs)     => req("PUT",    `/shipments/${shipmentId}/legs`, { legs }),
  },
  shipments: {
    list:   (p = {})  => req("GET",    `/shipments?${new URLSearchParams(p)}`),
    filterOptions: () => req("GET",    "/shipments/filter-options"),
    get:    (id)      => req("GET",    `/shipments/${id}`),
    // Re-check on open (validation phase 4): today's rules over the saved shipment → { shipmentId, locked, checkedAt, problems }
    check:  (id)      => req("GET",    `/shipments/${id}/check`),
    // Its open problems as kept, with what caused them (validation phase 5, §8.74).
    validationIssues: (id) => req("GET", `/shipments/${id}/validation-issues`),
    // Splitting a shipment (C1, lib/shipment-split.js): what the dialog shows, the split ({ containerIds, sailing: same | next
    // | later }), and the parts of the order it belongs to.
    splitOptions: (id)       => req("GET",  `/shipments/${id}/split`),
    split:        (id, body) => req("POST", `/shipments/${id}/split`, body),
    parts:        (id)       => req("GET",  `/shipments/${id}/parts`),
    // Putting a part back into the order's first shipment (C1, question 6 A).
    putBackOptions: (id)     => req("GET",  `/shipments/${id}/put-back`),
    putBack:      (id)       => req("POST", `/shipments/${id}/put-back`, {}),
    // Who is e-mailed when the carrier answers the booking (C2, lib/booking-notices.js): { recipients, office, sent, choices }.
    notifyRecipients:      (id)              => req("GET",    `/shipments/${id}/notify-recipients`),
    addNotifyRecipient:    (id, body)        => req("POST",   `/shipments/${id}/notify-recipients`, body),
    removeNotifyRecipient: (id, recipientId) => req("DELETE", `/shipments/${id}/notify-recipients/${recipientId}`),
    // Copying a shipment (C3, lib/shipment-copy.js): what the dialog shows, and the copy ({ containers, services, copies 1–10 })
    // → { ids, shipment (the first) }.
    copyOptions: (id)       => req("GET",  `/shipments/${id}/copy`),
    copy:        (id, body) => req("POST", `/shipments/${id}/copy`, body),
    // Past its space configuration's space and overbooking right now? (S7, §8.72) → { over, intoOverbooking, overBy, … };
    // Send booking request warns while it is.
    spaceCheck:  (id)       => req("GET",  `/shipments/${id}/space-check`),
    create: (data)    => req("POST",   "/shipments", data),
    update: (id, data)=> req("PUT",    `/shipments/${id}`, data),
    remove: (id)      => req("DELETE", `/shipments/${id}`),
    shareToken: (id)  => req("POST",   `/shipments/${id}/share-token`),
    landedCostEstimate: (id) => req("GET", `/shipments/${id}/landed-cost-estimate`),
    reassignOffice: (id, data) => req("POST", `/shipments/${id}/reassign-office`, data),
    creditOverride: {
      get:     (id)       => req("GET",  `/shipments/${id}/credit-override`),
      approve: (id, data) => req("POST", `/shipments/${id}/credit-override/approve`, data),
    },
    editLock: {
      acquire: (id) => req("POST",   `/shipments/${id}/edit-lock`),
      release: (id) => req("DELETE", `/shipments/${id}/edit-lock`),
    },
    // The shipment's carrier offices (§8.53): booking, billing origin, import office, billing destination.
    carrierOffices: {
      get:  (id)             => req("GET", `/shipments/${id}/carrier-offices`),
      pick: (id, role, data) => req("PUT", `/shipments/${id}/carrier-offices/${role}`, data),
    },
  },
  creditOverridesQueue: () => req("GET", "/credit-overrides/queue"),
  invoiceDeadlinesOverdue: () => req("GET", "/invoice-deadlines/overdue"),
  // Command Center — Quality & Exception Management (Epic TKT-IBHB0K). All four are plain
  // auth()-gated + applyShipmentAccessFilter-scoped, same shape as invoiceDeadlinesOverdue above
  // — no finance/trade_manager gate, since Command Center itself has none.
  milestonesOverdueSummary: () => req("GET", "/milestones/overdue-summary"),
  exceptionsQueue: () => req("GET", "/exceptions/queue"),
  carrierOnTimeScorecard: (toleranceDays) => req("GET", `/command-center/carrier-scorecard${toleranceDays ? `?toleranceDays=${toleranceDays}` : ""}`),
  laneTransitTimeTrend: () => req("GET", "/command-center/transit-time-trend"),
  containers: {
    list:   (p = {})  => req("GET",    `/containers?${new URLSearchParams(p)}`),
    create: (data)    => req("POST",   "/containers", data),
    update: (shipmentId, id, data) => req("PUT",    `/shipments/${shipmentId}/containers/${id}`, data),
    remove: (shipmentId, id)       => req("DELETE", `/shipments/${shipmentId}/containers/${id}`),
    events:      (shipmentId, id)       => req("GET",    `/shipments/${shipmentId}/containers/${id}/events`),
    addEvent:    (shipmentId, id, data) => req("POST",   `/shipments/${shipmentId}/containers/${id}/events`, data),
    removeEvent: (shipmentId, eventId)  => req("DELETE", `/shipments/${shipmentId}/container-events/${eventId}`),
  },
  commodities: {
    list:   (p = {}) => req("GET",    `/commodities?${new URLSearchParams(p)}`),
    search: (q)      => req("GET",    `/commodities/search?q=${encodeURIComponent(q)}`),
    get:    (code)   => req("GET",    `/commodities/${code}`),
    create: (data)   => req("POST",   "/commodities", data),
    update: (code, data) => req("PUT", `/commodities/${code}`, data),
    remove: (code)   => req("DELETE", `/commodities/${code}`),
  },
  portLanes: (unlocode) => req("GET", `/port-locations/${unlocode}/lanes`),
  portLinks: (unlocode) => req("GET", `/port-locations/${unlocode}/links`),
  // Space holds expire (TKT-K1RODK): a shipment's hold, the bell's list, and the sweep (admin/operator).
  spaceHolds: {
    get:   (shipmentId) => req("GET",  `/shipments/${shipmentId}/space-hold`),
    mine:  ()           => req("GET",  "/space-holds/mine"),
    sweep: (data = {})  => req("POST", "/space-holds/sweep", data),
  },
  allocations: {
    // params.date: the day weekly space is shown for (its week); today when left out.
    list:      (params)      => req("GET",    params ? `/allocations?${new URLSearchParams(params)}` : "/allocations"),
    create:    (data)        => req("POST",   "/allocations", data),
    update:    (id, data)    => req("PUT",    `/allocations/${id}`, data),
    remove:    (id)          => req("DELETE", `/allocations/${id}`),
    conflicts: (params)      => req("GET",    `/allocations/conflicts?${new URLSearchParams(params)}`),
    match:     (params)      => req("GET",    `/allocations/match?${new URLSearchParams(params)}`),
    // The form's contract search and its finder (TKT-PH7H6Y): q (number/reference), carriers, pol, pod, account, validOn,
    // drafts, include, limit → { results, total, accounts, carriers }.
    contracts: (params = {}) => req("GET",    `/allocations/contracts?${new URLSearchParams(params)}`),
    // The customer lookup's order: a customer's group (the named account's) → { ids }.
    customerGroup: (customerId) => req("GET", `/allocations/customer-group?${new URLSearchParams({ customerId })}`),
  },
  ports: {
    search: (params)     => req("GET",    `/port-locations?${new URLSearchParams(params)}`),
    get:    (code)       => req("GET",    `/port-locations/${code}`),
    create: (data)       => req("POST",   "/port-locations", data),
    update: (code, data) => req("PUT",    `/port-locations/${code}`, data),
    remove: (code)       => req("DELETE", `/port-locations/${code}`),
  },
  linkedPorts: {
    list:   (p = {})     => req("GET",    `/linked-ports?${new URLSearchParams(p)}`),
    create: (data)       => req("POST",   "/linked-ports", data),
    update: (id, data)   => req("PUT",    `/linked-ports/${id}`, data),
    remove: (id)         => req("DELETE", `/linked-ports/${id}`),
  },
  // Carrier offices (§8.53): a carrier's profile — its offices, which office acts where, our account numbers.
  carrierProfile: {
    get:           (code)       => req("GET",    `/carriers/${encodeURIComponent(code)}/profile`),
    check:         (code, p)    => req("GET",    `/carriers/${encodeURIComponent(code)}/coverage-check?${new URLSearchParams(p)}`),
    offices:       (code, p = {}) => req("GET",  `/carrier-offices?${new URLSearchParams({ carrierCode: code, ...p })}`),
    createOffice:  (code, data) => req("POST",   `/carriers/${encodeURIComponent(code)}/offices`, data),
    updateOffice:  (id, data)   => req("PUT",    `/carrier-offices/${id}`, data),
    removeOffice:  (id)         => req("DELETE", `/carrier-offices/${id}`),
    addCoverage:   (code, data) => req("POST",   `/carriers/${encodeURIComponent(code)}/coverage`, data),
    updateCoverage:(id, data)   => req("PUT",    `/carrier-coverage/${id}`, data),
    removeCoverage:(id)         => req("DELETE", `/carrier-coverage/${id}`),
    saveAccountNumbers: (code, data) => req("PUT", `/carriers/${encodeURIComponent(code)}/account-numbers`, data),
    setBookByEmail: (code, on) => req("PUT", `/carriers/${encodeURIComponent(code)}/book-by-email`, { on }),
  },
  // Line agents (§8.77): Master Data → Suppliers → Line Agents, one profile per agency and carrier (a carrier office).
  lineAgents: {
    list:           ()         => req("GET",    "/line-agents"),
    get:            (id)       => req("GET",    `/line-agents/${id}`),
    create:         (data)     => req("POST",   "/line-agents", data),
    update:         (id, data) => req("PUT",    `/line-agents/${id}`, data),
    remove:         (id)       => req("DELETE", `/carrier-offices/${id}`),
    addCoverage:    (id, data) => req("POST",   `/line-agents/${id}/coverage`, data),
    removeCoverage: (covId)    => req("DELETE", `/carrier-coverage/${covId}`),
  },
  regions: {
    list:   ()           => req("GET",    "/regions"),
    create: (data)       => req("POST",   "/regions", data),
    update: (code, data) => req("PUT",    `/regions/${code}`, data),
    remove: (code)       => req("DELETE", `/regions/${code}`),
  },
  loopCodes: {
    list:         ()               => req("GET",    "/loop-codes"),
    get:          (id)             => req("GET",    `/loop-codes/${id}`),
    resolve:      (code)           => req("GET",    `/loop-codes/resolve?${new URLSearchParams({ code })}`),
    create:       (data)           => req("POST",   "/loop-codes", data),
    update:       (id, data)       => req("PUT",    `/loop-codes/${id}`, data),
    remove:       (id)             => req("DELETE", `/loop-codes/${id}`),
    saveRotation: (id, ports)      => req("PUT",    `/loop-codes/${id}/rotation`, { ports }),
  },
  countries: {
    list:   (p = {})     => req("GET",    `/countries?${new URLSearchParams({ limit: 300, ...p })}`),
    create: (data)       => req("POST",   "/countries", data),
    update: (iso2, data) => req("PUT",    `/countries/${iso2}`, data),
    remove: (iso2)       => req("DELETE", `/countries/${iso2}`),
  },
  unlocodes: {
    search: (p = {})          => req("GET",    `/unlocodes?${new URLSearchParams(p)}`),
  },
  // Lane steering (Master Data → Lane Steering, routes/lane-steering.js).
  // Where to book (Epic TKT-KFGL81): the Lane Steering answer for a shipment ({ shipmentId }) or for
  // typed-in values ({ pol, pod, etd, customerId, commodityCode, loopCode, teu, haulage flags }).
  whereToBook: (params) => req("GET", `/where-to-book?${new URLSearchParams(params)}`),
  laneSteerings: {
    list:   ()         => req("GET",    "/lane-steerings"),
    create: (data)     => req("POST",   "/lane-steerings", data),
    update: (id, data) => req("PUT",    `/lane-steerings/${id}`, data),
    remove: (id)       => req("DELETE", `/lane-steerings/${id}`),
  },
  // Margin rules (SPOT rates phase 4): the margin a quote adds on top of what was bought.
  marginRules: {
    list:    ()         => req("GET",    "/margin-rules"),
    resolve: (params)   => req("GET",    `/margin-rules/resolve?${new URLSearchParams(params)}`),
    create:  (data)     => req("POST",   "/margin-rules", data),
    update:  (id, data) => req("PUT",    `/margin-rules/${id}`, data),
    remove:  (id)       => req("DELETE", `/margin-rules/${id}`),
    forQuote: (quoteId) => req("GET",    `/quotes/${quoteId}/margin`),
  },
  // SPOT rates (2026-10-21): carrier spot offers, and the one a quote or shipment is priced on.
  spotOffers: {
    list:               (params = {})          => req("GET",    `/spot-offers?${new URLSearchParams(params)}`),
    get:                (id)                   => req("GET",    `/spot-offers/${id}`),
    create:             (data)                 => req("POST",   "/spot-offers", data),
    update:             (id, data)             => req("PUT",    `/spot-offers/${id}`, data),
    remove:             (id)                   => req("DELETE", `/spot-offers/${id}`),
    forQuote:           (quoteId)              => req("GET",    `/quotes/${quoteId}/spot-offer`),
    attachToQuote:      (quoteId, offerId)     => req("POST",   `/quotes/${quoteId}/spot-offer`, { offerId }),
    detachFromQuote:    (quoteId)              => req("DELETE", `/quotes/${quoteId}/spot-offer`),
    forShipment:        (shipmentId)           => req("GET",    `/shipments/${shipmentId}/spot-offer`),
    attachToShipment:   (shipmentId, offerId)  => req("POST",   `/shipments/${shipmentId}/spot-offer`, { offerId }),
    detachFromShipment: (shipmentId)           => req("DELETE", `/shipments/${shipmentId}/spot-offer`),
    cancellationFee:    (shipmentId)           => req("GET",    `/shipments/${shipmentId}/spot-offer/cancellation-fee`),
    // Phase 2: the carrier's live offers (or the demo carrier's), and taking one.
    fromCarrier:        (params)               => req("GET",    `/spot-offers/from-carrier?${new URLSearchParams(params)}`),
    takeFromCarrier:    (carrierCode, offerRef) => req("POST",  "/spot-offers/from-carrier", { carrierCode, offerRef }),
  },
  tradeLanes: {
    list:          ()              => req("GET",    "/trade-lanes"),
    create:        (data)          => req("POST",   "/trade-lanes", data),
    update:        (code, data)    => req("PUT",    `/trade-lanes/${code}`, data),
    remove:        (code)          => req("DELETE", `/trade-lanes/${code}`),
    getCountries:       (code)       => req("GET",    `/trade-lanes/${code}/countries`),
    setCountries:       (code, iso2s)=> req("PUT",    `/trade-lanes/${code}/countries`, { iso2s }),
    transitSuggestion:  (pol, pod)   => req("GET",    `/trade-lanes/transit-suggestion?pol=${pol}&pod=${pod}`),
  },
  countryLocations: {
    list: (iso2, p = {})      => req("GET",    `/countries/${iso2}/locations?${new URLSearchParams(p)}`),
  },
  countryLanes: {
    list: ()                  => req("GET",    "/country-trade-lanes"),
    set:  (iso2, lanes)       => req("PUT",    `/countries/${iso2}/trade-lanes`, { lanes }),
  },
  customers: {
    list:           (p = {})   => req("GET",    `/customers?${new URLSearchParams(p)}`),
    // Table view (Customers list page) — repeated-key column filters, see routes/customers.js.
    table:          (p = {})   => req("GET",    `/customers/table?${tableQs(p)}`),
    filterOptions:  ()         => req("GET",    "/customers/filter-options"),
    get:            (id)       => req("GET",    `/customers/${id}`),
    create:         (data)     => req("POST",   "/customers", data),
    update:         (id, data) => req("PUT",    `/customers/${id}`, data),
    remove:         (id)       => req("DELETE", `/customers/${id}`),
    sanctionsCheck: ()         => req("GET",    "/customers/sanctions-check"),
    creditStatus:   (id)       => req("GET",    `/customers/${id}/credit-status`),
    releaseCreditHold: (id, data) => req("POST", `/customers/${id}/credit-hold/release`, data),
    identifiers: {
      list:   (cid)            => req("GET",    `/customers/${cid}/identifiers`),
      create: (cid, data)      => req("POST",   `/customers/${cid}/identifiers`, data),
      update: (cid, iid, data) => req("PUT",    `/customers/${cid}/identifiers/${iid}`, data),
      remove: (cid, iid)       => req("DELETE", `/customers/${cid}/identifiers/${iid}`),
    },
    screening: {
      get:      (cid)       => req("GET",  `/customers/${cid}/screening`),
      run:      (cid)       => req("POST", `/customers/${cid}/screen`, {}),
      override: (cid, data) => req("POST", `/customers/${cid}/screening/override`, data),
    },
    documents: {
      list:     (cid)           => req("GET",    `/customers/${cid}/documents`),
      upload:   (cid, data)     => req("POST",   `/customers/${cid}/documents`, data),
      remove:   (cid, did)      => req("DELETE", `/customers/${cid}/documents/${did}`),
      downloadUrl: (cid, did)   => `/api/customers/${cid}/documents/${did}/download`,
    },
    contacts: {
      list:   (cid)             => req("GET",    `/customers/${cid}/contacts`),
      create: (cid, data)       => req("POST",   `/customers/${cid}/contacts`, data),
      update: (cid, ctid, data) => req("PUT",    `/customers/${cid}/contacts/${ctid}`, data),
      remove: (cid, ctid)       => req("DELETE", `/customers/${cid}/contacts/${ctid}`),
    },
    roles: {
      list: (cid) => req("GET", `/customers/${cid}/roles`),
    },
  },
  tickets: {
    list:          (p = {})       => req("GET",    `/tickets${Object.keys(p).length ? "?" + new URLSearchParams(p) : ""}`),
    forShipment:   (shipmentId)   => req("GET",    `/tickets?shipmentId=${encodeURIComponent(shipmentId)}`),
    create:        (data)         => req("POST",   "/tickets", data),
    update:        (id, data)     => req("PUT",    `/tickets/${id}`, data),
    remove:        (id)           => req("DELETE", `/tickets/${id}`),
    links:         (id)           => req("GET",    `/tickets/${id}/links`),
    addLink:       (id, data)     => req("POST",   `/tickets/${id}/links`, data),
    removeLink:    (linkId)       => req("DELETE", `/ticket-links/${linkId}`),
    testedBy:      (id)           => req("GET",    `/tickets/${id}/tested-by`),
  },
  testItems: {
    list:            (p = {})   => req("GET",    `/test-items${Object.keys(p).length ? "?" + new URLSearchParams(p) : ""}`),
    create:          (data)     => req("POST",   "/test-items", data),
    update:          (id, data) => req("PUT",    `/test-items/${id}`, data),
    remove:          (id)       => req("DELETE", `/test-items/${id}`),
    storyLinks:      (id)       => req("GET",    `/test-items/${id}/story-links`),
    addStoryLink:    (id, data) => req("POST",   `/test-items/${id}/story-links`, data),
    removeStoryLink: (id)       => req("DELETE", `/test-case-links/${id}`),
  },
  kbProjects: {
    list:   ()           => req("GET",    "/kb/projects"),
    create: (data)       => req("POST",   "/kb/projects", data),
    update: (id, data)   => req("PUT",    `/kb/projects/${id}`, data),
    remove: (id)         => req("DELETE", `/kb/projects/${id}`),
  },
  kbVersions: {
    list:   (projectId)       => req("GET",    `/kb/projects/${projectId}/versions`),
    create: (projectId, data) => req("POST",   `/kb/projects/${projectId}/versions`, data),
    update: (id, data)        => req("PUT",    `/kb/versions/${id}`, data),
    remove: (id)              => req("DELETE", `/kb/versions/${id}`),
  },
  kbColumns: {
    list:    (projectId)            => req("GET",   `/kb/projects/${projectId}/columns`),
    create:  (projectId, data)      => req("POST",  `/kb/projects/${projectId}/columns`, data),
    update:  (id, data)             => req("PUT",   `/kb/columns/${id}`, data),
    reorder: (projectId, order)     => req("PATCH", `/kb/projects/${projectId}/columns`, { order }),
    remove:  (id)                   => req("DELETE",`/kb/columns/${id}`),
  },
  contracts: {
    search:     (p = {})  => req("GET",    `/contracts?${new URLSearchParams(p)}`),
    // Table view (Contracts list page) — repeated-key column filters, see routes/contracts.js.
    table:         (p = {}) => req("GET",  `/contracts/table?${tableQs(p)}`),
    filterOptions: ()       => req("GET",  "/contracts/filter-options"),
    find:       (p = {})  => req("GET",    `/contracts/search?${new URLSearchParams(p)}`),
    match:      (p = {})  => req("GET",    `/contracts/match?${new URLSearchParams(p)}`),
    expiring:   (days)    => req("GET",    `/contracts/expiring${days ? `?days=${days}` : ""}`),
    revalidate: (ref)     => req("GET",    `/contracts/revalidate?ref=${encodeURIComponent(ref)}`),
    get:        (id)      => req("GET",    `/contracts/${id}`),
    create:  (data)       => req("POST",   "/contracts", data),
    update:  (id, data)   => req("PUT",    `/contracts/${id}`, data),
    remove:  (id)         => req("DELETE", `/contracts/${id}`),
    publish: (id)         => req("POST",   `/contracts/${id}/publish`),
    withdraw: (id)        => req("POST",   `/contracts/${id}/withdraw`),
  },
  chargeDefaultSetups: {
    list:   ()         => req("GET",    "/charge-default-setups"),
    get:    (id)       => req("GET",    `/charge-default-setups/${id}`),
    create: (data)     => req("POST",   "/charge-default-setups", data),
    update: (id, data) => req("PUT",    `/charge-default-setups/${id}`, data),
    setActive: (id, isActive) => req("PATCH", `/charge-default-setups/${id}/active`, { isActive }),
    remove: (id)       => req("DELETE", `/charge-default-setups/${id}`),
  },
  glAccountMappings: {
    list:   ()         => req("GET",    "/gl-account-mappings"),
    create: (data)     => req("POST",   "/gl-account-mappings", data),
    update: (id, data) => req("PUT",    `/gl-account-mappings/${id}`, data),
    remove: (id)       => req("DELETE", `/gl-account-mappings/${id}`),
  },
  glExport: {
    batches: () => req("GET",  "/gl-export/batches"),
    run:     (dateFrom, dateTo) => req("POST", "/gl-export/run", { dateFrom, dateTo }),
  },
  fxRevaluation: {
    summary: () => req("GET", "/fx-revaluation/summary"),
  },
  vatLiability: {
    summary: (dateFrom, dateTo) => req("GET", `/vat-liability/summary?${new URLSearchParams({ dateFrom, dateTo })}`),
  },
  customerStatements: {
    list:          (params = {}) => req("GET", `/customer-statements?${new URLSearchParams(params)}`),
    get:           (id)          => req("GET", `/customer-statements/${id}`),
    eligibleLines: (customerId, dateFrom, dateTo) =>
      req("GET", `/customer-statements/eligible-lines?${new URLSearchParams({ customerId, dateFrom, dateTo })}`),
    // { lines, held } — the eligible lines plus the ones another billing document already holds.
    eligibleLinesWithHeld: (customerId, dateFrom, dateTo) =>
      req("GET", `/customer-statements/eligible-lines?${new URLSearchParams({ customerId, dateFrom, dateTo, withHeld: "1" })}`),
    generate:  (data)   => req("POST", "/customer-statements/generate", data),
    confirm:   (id)     => req("POST", `/customer-statements/${id}/confirm`),
    markPaid:  (id, data) => req("POST", `/customer-statements/${id}/mark-paid`, data),
    voidStatement: (id) => req("POST", `/customer-statements/${id}/void`),
    // Invoice Collections override for a statement — any trade manager of one of its shipments' lanes.
    statusOverride: (id, data) => req("POST", `/customer-statements/${id}/status-override`, data),
    download: async (id, filename) => {
      const token = localStorage.getItem("cargodesk_token");
      const res = await fetch(`/api/customer-statements/${id}/download`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error("Download failed");
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
    },
  },
  entityEvents: {
    list: (type, id) => req("GET", `/entity-events/${type}/${id}`),
  },
  sanctions: {
    status:    ()        => req("GET",  "/sanctions/status"),
    sync:      ()        => req("POST", "/sanctions/sync"),
    syncCsl:   ()        => req("POST", "/sanctions/sync-csl"),
    importCsv: (csv)     => req("POST", "/sanctions/import-csv", { csv }),
    entries:   (p = {})  => req("GET",  `/sanctions/entries?${new URLSearchParams(p)}`),
  },
  screening: {
    get:            (id)       => req("GET",  `/shipments/${id}/screening`),
    run:            (id)       => req("POST", `/shipments/${id}/screen`),
    override:       (id, data) => req("POST", `/shipments/${id}/screening/override`, data),
    complianceHits: ()         => req("GET",  "/shipments/compliance-hits"),
  },
  // The office split (§8.52): payment terms (CPI) per charge category, each line's side and responsible office.
  paymentTerms: {
    get:  shipmentId      => req("GET", `/shipments/${shipmentId}/payment-terms`),
    save: (shipmentId, d) => req("PUT", `/shipments/${shipmentId}/payment-terms`, d),
  },
  // The booking request's transport document and loading (TKT-JV1SF2 point 5, 2026-11-23).
  bookingRequestOptions: {
    get:  shipmentId      => req("GET", `/shipments/${shipmentId}/booking-request-options`),
    save: (shipmentId, d) => req("PUT", `/shipments/${shipmentId}/booking-request-options`, d),
  },
  costLines: {
    list:           (shipmentId)               => req("GET",    `/shipments/${shipmentId}/cost-lines`),
    create:         (shipmentId, d)            => req("POST",   `/shipments/${shipmentId}/cost-lines`, d),
    update:         (shipmentId, lineId, d)    => req("PUT",    `/shipments/${shipmentId}/cost-lines/${lineId}`, d),
    remove:         (shipmentId, lineId)       => req("DELETE", `/shipments/${shipmentId}/cost-lines/${lineId}`),
    importContract: (shipmentId, d = {})       => req("POST",   `/shipments/${shipmentId}/cost-lines/import-contract`, d),
    resetToContract:    (shipmentId, d = {})   => req("POST",   `/shipments/${shipmentId}/cost-lines/reset-to-contract`, d),
    updateCarrierCosts: (shipmentId, d = {})   => req("POST",   `/shipments/${shipmentId}/cost-lines/update-carrier-costs`, d),
    reconcilePreview:   (shipmentId, mode)     => req("GET",    `/shipments/${shipmentId}/cost-lines/reconcile-preview?mode=${mode}`),
    rateSnapshots:      (shipmentId)           => req("GET",    `/shipments/${shipmentId}/rate-snapshots`),
    events:         (shipmentId)               => req("GET",    `/shipments/${shipmentId}/cost-line-events`),
    actualize:      (shipmentId, lineId, d)    => req("PATCH",  `/shipments/${shipmentId}/cost-lines/${lineId}/actualize`, d),
    post:           (shipmentId, lineId)       => req("PATCH",  `/shipments/${shipmentId}/cost-lines/${lineId}/post`, {}),
    postBatch:      (shipmentId, ids)          => req("POST",   `/shipments/${shipmentId}/cost-lines/post-batch`, { ids }),
    adjust:         (shipmentId, lineId, d)    => req("POST",   `/shipments/${shipmentId}/cost-lines/${lineId}/adjust`, d),
    // K1: a line whose name is off the Charge Codes list gets one from it (only the name changes).
    correctCharge:  (shipmentId, lineId, chargeCode) => req("PUT", `/shipments/${shipmentId}/cost-lines/${lineId}/charge-code`, { chargeCode }),
  },
  carrierInvoices: {
    list:      (p = {})    => req("GET",    `/carrier-invoices?${tableQs(p)}`),
    filterOptions: ()      => req("GET",    "/carrier-invoices/filter-options"),
    // The bare array (up to the 200 worst open lines) — the Exceptions tab's count badge.
    exceptions: ()         => req("GET",    "/carrier-invoices/exceptions"),
    // The same lines as a table view (filters/sort/search/paging), see routes/carrier-invoices.js.
    exceptionsTable:         (p = {}) => req("GET", `/carrier-invoices/exceptions/table?${tableQs(p)}`),
    exceptionsFilterOptions: ()       => req("GET", "/carrier-invoices/exceptions/filter-options"),
    get:       (id)        => req("GET",    `/carrier-invoices/${id}`),
    create:    (d)         => req("POST",   "/carrier-invoices", d),
    remove:    (id)        => req("DELETE", `/carrier-invoices/${id}`),
    rematch:   (id)        => req("POST",   `/carrier-invoices/${id}/rematch`, {}),
    // Who issued it (carrier offices, §8.53): the carrier's offices and the default for a shipment; change it.
    issuerOptions: (p)     => req("GET",    `/carrier-invoices/issuer-options?${new URLSearchParams(p)}`),
    setIssuer: (id, issuingOfficeId) => req("PATCH", `/carrier-invoices/${id}/issuer`, { issuingOfficeId }),
    approveLine: (lineId)  => req("POST",   `/carrier-invoice-lines/${lineId}/approve`, {}),
    disputeLine: (lineId, d) => req("POST", `/carrier-invoice-lines/${lineId}/dispute`, d),
    // E-mail a disputed line to the issuing agent's Accounts desk, or its Equipment desk for D&D (§8.77).
    disputeEmail:     (lineId)    => req("GET",  `/carrier-invoice-lines/${lineId}/dispute-email`),
    sendDisputeEmail: (lineId, d) => req("POST", `/carrier-invoice-lines/${lineId}/dispute-email`, d),
  },
  containerPackages: {
    list:   (shipmentId, containerId)     => req("GET",    `/shipments/${shipmentId}/containers/${containerId}/packages`),
    create: (shipmentId, containerId, d) => req("POST",   `/shipments/${shipmentId}/containers/${containerId}/packages`, d),
    update: (shipmentId, id, d)           => req("PUT",    `/shipments/${shipmentId}/container-packages/${id}`, d),
    remove: (shipmentId, id)              => req("DELETE", `/shipments/${shipmentId}/container-packages/${id}`),
  },
  shipmentParties: {
    list:   (shipmentId)     => req("GET",    `/shipments/${shipmentId}/parties`),
    create: (shipmentId, d) => req("POST",   `/shipments/${shipmentId}/parties`, d),
    update: (shipmentId, id, d) => req("PUT",    `/shipments/${shipmentId}/parties/${id}`, d),
    remove: (shipmentId, id)    => req("DELETE", `/shipments/${shipmentId}/parties/${id}`),
  },
  sideOffices: {
    list:   (shipmentId)     => req("GET",    `/shipments/${shipmentId}/side-offices`),
    create: (shipmentId, d) => req("POST",   `/shipments/${shipmentId}/side-offices`, d),
    remove: (shipmentId, id) => req("DELETE", `/shipments/${shipmentId}/side-offices/${id}`),
  },
  chargeCodes: {
    list:   ()      => req("GET",    "/charge-code-definitions"),
    create: (d)     => req("POST",   "/charge-code-definitions", d),
    update: (id, d) => req("PUT",    `/charge-code-definitions/${id}`, d),
    remove: (id)    => req("DELETE", `/charge-code-definitions/${id}`),
  },
  // The Charge Codes list (K1, lib/charge-codes.js): every cost line names its charge from it. Not the automated charge
  // definitions above (api.chargeCodes, an older name).
  chargeCodeList: {
    list:             ()             => req("GET",    "/charge-codes"),
    create:           (d)            => req("POST",   "/charge-codes", d),
    update:           (code, d)      => req("PUT",    `/charge-codes/${encodeURIComponent(code)}`, d),
    remove:           (code)         => req("DELETE", `/charge-codes/${encodeURIComponent(code)}`),
    namesToCorrect:   ()             => req("GET",    "/charge-codes/names-to-correct"),
    shipmentsForName: (name)         => req("GET",    `/charge-codes/names-to-correct/shipments?name=${encodeURIComponent(name)}`),
  },
  // Reason codes (TKT-JD3KC8, lib/reason-codes.js, §8.72): the reasons a person gives, each for its functions (steer_against,
  // steer_without, space_skip). list(fn) = one function's codes in use; all() = the Master Data page's, retired ones too.
  reasonCodes: {
    list:      (fn = "")  => req("GET",    `/reason-codes${fn ? `?function=${encodeURIComponent(fn)}` : ""}`),
    all:       ()         => req("GET",    "/reason-codes?all=1"),
    functions: ()         => req("GET",    "/reason-codes/functions"),
    create:    (d)        => req("POST",   "/reason-codes", d),
    update:    (code, d)  => req("PUT",    `/reason-codes/${encodeURIComponent(code)}`, d),
    remove:    (code)     => req("DELETE", `/reason-codes/${encodeURIComponent(code)}`),
  },
  packTypes: {
    list:   ()      => req("GET",    "/pack-type-definitions"),
    create: (d)     => req("POST",   "/pack-type-definitions", d),
    update: (id, d) => req("PUT",    `/pack-type-definitions/${id}`, d),
    remove: (id)    => req("DELETE", `/pack-type-definitions/${id}`),
  },
  documentTemplates: {
    list:    ()      => req("GET",    "/document-templates"),
    get:     (id)     => req("GET",    `/document-templates/${id}`),
    create:  (d)      => req("POST",   "/document-templates", d),
    update:  (id, d)  => req("PUT",    `/document-templates/${id}`, d),
    remove:  (id)      => req("DELETE", `/document-templates/${id}`),
    resolve: (docType, officeId, carrierCode) => req("GET",
      `/document-templates/resolve?docType=${encodeURIComponent(docType)}` +
      (officeId ? `&officeId=${encodeURIComponent(officeId)}` : "") +
      (carrierCode ? `&carrierCode=${encodeURIComponent(carrierCode)}` : "")),
  },
  // How CargoDesk reaches a carrier per capability — its DCSA integration or the built-in simulator
  // (routes/dcsa-simulator.js). Replaced eAdapter's bookable-carriers list (retired 2026-10-11).
  carrierConnections: {
    get: (carrierCode) => req("GET", `/carrier-connections/${encodeURIComponent(carrierCode || "")}`),
  },
  // Booking escalations (Epic TKT-ASIYFL): handled on the shipment itself.
  escalations: {
    get:          (shipmentId)       => req("GET",  `/shipments/${shipmentId}/escalation`),
    create:       (shipmentId, d)    => req("POST", `/shipments/${shipmentId}/escalations`, d),
    act:          (escalationId, d)  => req("POST", `/escalations/${escalationId}/actions`, d),
    book:         (escalationId)     => req("POST", `/escalations/${escalationId}/book`, {}),
    alternatives: (shipmentId, source = "") => req("GET", `/shipments/${shipmentId}/escalation/alternatives${source ? `?source=${source}` : ""}`),
    mine:         ()                 => req("GET",  "/escalations/mine"),
  },
  // Test Tools: play the built-in DCSA carrier (its bookings, and its decisions on them).
  dcsaSim: {
    status:   ()                     => req("GET",  "/dcsa-simulator/status"),
    bookings: ()                     => req("GET",  "/test-tools/dcsa-sim/bookings"),
    act:      (ref, action, message) => req("POST", `/test-tools/dcsa-sim/bookings/${encodeURIComponent(ref)}/${action}`, message ? { message } : {}),
    // Shipping Instructions and the Master B/L: requestUpdate, decline, draft, issue, surrender, void.
    actSi:    (ref, action, message) => req("POST", `/test-tools/dcsa-sim/shipping-instructions/${encodeURIComponent(ref)}/${action}`, message ? { message } : {}),
    transportDocuments: ()           => req("GET",  "/test-tools/dcsa-sim/transport-documents"),
    // Track & Trace 3.0: { shipmentId, kind, classifier, dateTime }; and its retraction.
    reportEvent:  (data)             => req("POST", "/test-tools/dcsa-sim/events", data),
    retractEvent: (eventId)          => req("POST", `/test-tools/dcsa-sim/events/${encodeURIComponent(eventId)}/retract`, {}),
    events:       (bookingRef = "")  => req("GET",  `/test-tools/dcsa-sim/events${bookingRef ? `?bookingRef=${encodeURIComponent(bookingRef)}` : ""}`),
    // Operational Vessel Schedules 3.0: the demo carrier's vessel times.
    vesselCalls:   (p = {})          => req("GET",  `/test-tools/dcsa-sim/vessel-calls?${new URLSearchParams(p)}`),
    setVesselCall: (data)            => req("POST", "/test-tools/dcsa-sim/vessel-calls", data),
    // Arrival Notice 1.0 / Port Call 2.0 (phase 8): publish a notice for a demo booking's B/L; a berth call.
    publishArrivalNotice: (data)     => req("POST", "/test-tools/dcsa-sim/arrival-notices", data),
    arrivalNotices: (tdRef = "")     => req("GET",  `/test-tools/dcsa-sim/arrival-notices${tdRef ? `?tdRef=${encodeURIComponent(tdRef)}` : ""}`),
    reportPortCall: (data)           => req("POST", "/test-tools/dcsa-sim/port-calls", data),
    // How the demo carrier answers the next booking request: null (as normal), "timeout" or "down" (story TKT-CDKTEN).
    nextAnswer:     (answer)         => req("POST", "/test-tools/dcsa-sim/next-answer", { answer }),
  },
  // Test Tools: play the built-in eBL platform and the holders (Epic TKT-C7EBU3, lib/ebl-platform-simulator.js).
  // act: ISSU | BREQ | REFU ({ reason }), endorse ({ partyName, partyCode }), SREQ | AREQ.
  eblSim: {
    documents: ()                       => req("GET",  "/test-tools/ebl-sim/documents"),
    act:       (ref, action, data = {}) => req("POST", `/test-tools/ebl-sim/documents/${encodeURIComponent(ref)}/${action}`, data),
  },
  // The House B/L as a DCSA transport document (Epic TKT-C7EBU3, routes/house-bl.js + routes/ebl.js).
  houseBl: {
    get:      (shipmentId)       => req("GET",  `/shipments/${shipmentId}/house-bl`),
    events:   (shipmentId, tdId) => req("GET",  `/shipments/${shipmentId}/house-bl/${tdId}/events`),
    dcsa:     (shipmentId, tdId) => req("GET",  `/shipments/${shipmentId}/house-bl/${tdId}/dcsa`),
    issueEbl: (shipmentId, data) => req("POST", `/shipments/${shipmentId}/house-bl/issue-ebl`, data),
    // The number it is issued under: the shipment's, or the next from the office series (gap G5).
    number:   (shipmentId)       => req("POST", `/shipments/${shipmentId}/house-bl/number`, {}),
    surrenderForAmendment: (shipmentId, reason) => req("POST", `/shipments/${shipmentId}/house-bl/surrender-for-amendment`, { reason }),
    originalsHandover: (shipmentId, data) => req("POST", `/shipments/${shipmentId}/house-bl/originals-handover`, data),
    // The House B/L audit's screens (mockup 12f412e9, built 2026-11-23): originals back, the on-board notation, the shipper's approval.
    originalsReturned: (shipmentId, data) => req("POST", `/shipments/${shipmentId}/house-bl/originals-returned`, data),
    onBoardNotation:   (shipmentId)       => req("POST", `/shipments/${shipmentId}/house-bl/on-board-notation`, {}),
    approvalSend:      (shipmentId, data) => req("POST", `/shipments/${shipmentId}/house-bl/approval/send`, data),
    approvalAnswer:    (shipmentId, data) => req("POST", `/shipments/${shipmentId}/house-bl/approval/answer`, data),
  },
  carrierIntegrations: {
    list:     ()      => req("GET",    "/carrier-integrations"),
    adapters: ()      => req("GET",    "/carrier-integrations/adapters"),
    // Each connector: its carrier, whether it's the carrier's own API, what it can be used for, notifications (H8).
    adapterDetails: () => req("GET",  "/carrier-integrations/adapters/details"),
    testSignIn: (id)  => req("POST",   `/carrier-integrations/${id}/test-sign-in`, {}),
    create:   (d)     => req("POST",   "/carrier-integrations", d),
    update:   (id, d) => req("PUT",    `/carrier-integrations/${id}`, d),
    remove:   (id)    => req("DELETE", `/carrier-integrations/${id}`),
  },
  containerTypes: {
    list:   ()      => req("GET",    "/container-type-definitions"),
    create: (d)     => req("POST",   "/container-type-definitions", d),
    update: (id, d) => req("PUT",    `/container-type-definitions/${id}`, d),
    remove: (id)    => req("DELETE", `/container-type-definitions/${id}`),
  },
  dutyRates: {
    list:   ()        => req("GET",    "/duty-rate-chapters"),
    create: (d)        => req("POST",   "/duty-rate-chapters", d),
    update: (chapter, d) => req("PUT",  `/duty-rate-chapters/${chapter}`, d),
    remove: (chapter)  => req("DELETE", `/duty-rate-chapters/${chapter}`),
  },
  hsCodes: {
    list:     (p = {}) => req("GET",    `/hs-codes?${new URLSearchParams(p)}`),
    search:   (q)       => req("GET",    `/hs-codes/search?q=${encodeURIComponent(q)}`),
    euLookup: (term)    => req("GET",    `/hs-codes/eu-lookup?term=${encodeURIComponent(term)}`),
    get:      (code)    => req("GET",    `/hs-codes/${code}`),
    create:   (data)    => req("POST",   "/hs-codes", data),
    update:   (code, data) => req("PUT", `/hs-codes/${code}`, data),
    remove:   (code)    => req("DELETE", `/hs-codes/${code}`),
  },
  scheduledReports: {
    list:    ()      => req("GET",    "/scheduled-reports"),
    create:  (d)     => req("POST",   "/scheduled-reports", d),
    update:  (id, d) => req("PUT",    `/scheduled-reports/${id}`, d),
    remove:  (id)    => req("DELETE", `/scheduled-reports/${id}`),
    sendDue: ()      => req("POST",   "/scheduled-reports/send-due"),
  },
  invoiceReasonCodes: {
    list:   ()       => req("GET",    "/invoice-status-reason-codes"),
    create: (d)       => req("POST",   "/invoice-status-reason-codes", d),
    update: (id, d)   => req("PUT",    `/invoice-status-reason-codes/${id}`, d),
    remove: (id)       => req("DELETE", `/invoice-status-reason-codes/${id}`),
  },
  services: {
    list:   (shipmentId)             => req("GET",    `/shipments/${shipmentId}/services`),
    create: (shipmentId, d)          => req("POST",   `/shipments/${shipmentId}/services`, d),
    update: (shipmentId, serviceId, d) => req("PATCH", `/shipments/${shipmentId}/services/${serviceId}`, d),
    remove: (shipmentId, serviceId)  => req("DELETE", `/shipments/${shipmentId}/services/${serviceId}`),
  },
  loadingPlan: {
    list:   (shipmentId, serviceId)      => req("GET", `/shipments/${shipmentId}/services/${serviceId}/loading-plan`),
    update: (shipmentId, serviceId, containerId, d) =>
      req("PUT", `/shipments/${shipmentId}/services/${serviceId}/loading-plan/${containerId}`, d),
  },
  haulage: {
    list:   (shipmentId, serviceId)      => req("GET", `/shipments/${shipmentId}/services/${serviceId}/haulage`),
    update: (shipmentId, serviceId, containerId, d) =>
      req("PUT", `/shipments/${shipmentId}/services/${serviceId}/haulage/${containerId}`, d),
    saveCost: (shipmentId, serviceId, containerId, d) =>
      req("PATCH", `/shipments/${shipmentId}/services/${serviceId}/haulage/${containerId}/cost`, d),
  },
  // Haulage stops on a Pickup or Delivery service (§8.56): every write answers with the whole plan (checks included).
  haulagePlan: {
    get:        (shipmentId, serviceId)            => req("GET",    `/shipments/${shipmentId}/services/${serviceId}/haulage-plan`),
    usual:      (shipmentId, serviceId)            => req("POST",   `/shipments/${shipmentId}/services/${serviceId}/haulage-stops/usual`, {}),
    addStop:    (shipmentId, serviceId, d)         => req("POST",   `/shipments/${shipmentId}/services/${serviceId}/haulage-stops`, d),
    updateStop: (shipmentId, serviceId, stopId, d) => req("PUT",    `/shipments/${shipmentId}/services/${serviceId}/haulage-stops/${stopId}`, d),
    removeStop: (shipmentId, serviceId, stopId)    => req("DELETE", `/shipments/${shipmentId}/services/${serviceId}/haulage-stops/${stopId}`),
    order:      (shipmentId, serviceId, d)         => req("POST",   `/shipments/${shipmentId}/services/${serviceId}/haulage-stops/order`, d),
    setTimes:   (shipmentId, serviceId, containerId, stopId, d) =>
      req("PUT", `/shipments/${shipmentId}/services/${serviceId}/haulage-times/${containerId}/${stopId}`, d),
    ownStops:   (shipmentId, serviceId, containerId, own) =>
      req("POST", `/shipments/${shipmentId}/services/${serviceId}/haulage/${containerId}/own-stops`, { own }),
  },
  // Master Data → Facilities (§8.56): terminals from the SMDG list, depots by hand.
  facilities: {
    list:      (p = {}) => req("GET",    `/facilities?${new URLSearchParams(p)}`),
    status:    ()       => req("GET",    `/facilities/status`),
    importSmdg: (csv)   => req("POST",   `/facilities/import-smdg`, csv ? { csv } : {}),
    create:    (d)      => req("POST",   `/facilities`, d),
    update:    (id, d)  => req("PUT",    `/facilities/${id}`, d),
    remove:    (id)     => req("DELETE", `/facilities/${id}`),
  },
  milestones: {
    list:   (shipmentId)       => req("GET",    `/shipments/${shipmentId}/milestones`),
    init:   (shipmentId, d={}) => req("POST",   `/shipments/${shipmentId}/milestones/init`, d),
    update: (shipmentId, id, d) => req("PUT",    `/shipments/${shipmentId}/milestones/${id}`, d),
    remove: (shipmentId, id)    => req("DELETE", `/shipments/${shipmentId}/milestones/${id}`),
  },
  milestoneTemplates: {
    list:   ()           => req("GET",    "/milestone-templates"),
    create: (d)          => req("POST",   "/milestone-templates", d),
    update: (id, d)      => req("PUT",    `/milestone-templates/${id}`, d),
    remove: (id)         => req("DELETE", `/milestone-templates/${id}`),
  },
  margin: {
    summary: (groupByParent = false) => req("GET", `/margin/summary${groupByParent ? "?groupByParent=true" : ""}`),
  },
  // Dependants (validation phase 5, §8.74): the bell's "Needs a fix" { total, shipments }, and the admins' re-check now.
  validationIssues: {
    mine:  (limit = 20) => req("GET", `/validation-issues/mine?limit=${limit}`),
    sweep: ()           => req("POST", "/validation-issues/sweep", {}),
  },
  reports: {
    // No `value` -> browse list, shape { results, targetPct } — see routes/reports.js for how
    // targetPct (Application Settings -> Finance -> "Reports - GP Target") drives sort order.
    // With `value` -> that group's own flat cost-line array (same shape api.costLines.list
    // returns). from/to are optional YYYY-MM-DD bounds on each shipment's etd (falling back to
    // its created_at).
    gpByGeo: (groupBy, value, from, to) => {
      const params = new URLSearchParams({ groupBy });
      if (value) params.set("value", value);
      if (from)  params.set("from", from);
      if (to)    params.set("to", to);
      return req("GET", `/reports/gp-by-geo?${params.toString()}`);
    },
    // Same query shape as gpByGeo, server-rendered as CSV instead of JSON — the list's own
    // region/country/carrier summary rows when `value` is omitted, or that single group's raw
    // charge lines when it's set. Direct-fetch + blob + <a>.click(), same pattern as
    // api.export.shipmentsCSV.
    gpByGeoCSV: async (groupBy, value, from, to) => {
      const token = localStorage.getItem("cargodesk_token");
      const activeRole = localStorage.getItem("cargodesk_active_role");
      const headers = { Authorization: `Bearer ${token}` };
      if (activeRole) headers["X-Active-Role"] = activeRole;
      const params = new URLSearchParams({ groupBy, format: "csv" });
      if (value) params.set("value", value);
      if (from)  params.set("from", from);
      if (to)    params.set("to", to);
      const res = await fetch(`/api/reports/gp-by-geo?${params.toString()}`, { headers });
      if (!res.ok) throw new Error("CSV export failed");
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const date = new Date().toISOString().slice(0, 10);
      const a    = document.createElement("a");
      a.href = url; a.download = `reports-${groupBy}${value ? `-${value}` : ""}-${date}.csv`; a.click();
      URL.revokeObjectURL(url);
    },
    // Row-level FR01/FR02 invoices, enriched with status/sent/paid/lane/office/customer/carrier
    // — the frontend owns filtering/slicing over the full set, same shape as ShipmentsPage's own
    // client-side filtering rather than a server-side groupBy.
    billingPerformance: () => req("GET", "/reports/billing-performance"),
    billingPerformanceCSV: async () => {
      const token = localStorage.getItem("cargodesk_token");
      const activeRole = localStorage.getItem("cargodesk_active_role");
      const headers = { Authorization: `Bearer ${token}` };
      if (activeRole) headers["X-Active-Role"] = activeRole;
      const res = await fetch(`/api/reports/billing-performance?format=csv`, { headers });
      if (!res.ok) throw new Error("CSV export failed");
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const date = new Date().toISOString().slice(0, 10);
      const a    = document.createElement("a");
      a.href = url; a.download = `billing-performance-${date}.csv`; a.click();
      URL.revokeObjectURL(url);
    },
    // Manual trigger for the dunning sweep (TKT-4TEYT1) — the real recurring version runs daily
    // at server boot; this is the same core function for testing/an operator who wants reminders
    // sent right now. Admin-only server-side.
    sendReminders: () => req("POST", "/billing/send-reminders"),
    // Invoice Collections (Epic TKT-G11AHW) — every shipment's own most-recent FR01/FR02 status
    // (Paid/Not Paid/Overdue/Missing/Cancelled), plus the manual sweep trigger mirroring
    // sendReminders' own shape.
    invoiceCollections: () => req("GET", "/reports/invoice-collections"),
    // How carriers answer booking requests (Reports → Carrier Responses, Epic TKT-ASIYFL): { from, to, lane }.
    carrierResponses: (p = {}) => req("GET", `/reports/carrier-responses?${new URLSearchParams(Object.fromEntries(Object.entries(p).filter(([, v]) => v)))}`),
    // Did shipments follow the Lane Steering? { from, to, carrier (comma list), lane, office } (Epic TKT-KFGL81, Story 4).
    steering: (p = {}) => req("GET", `/reports/steering?${new URLSearchParams(Object.fromEntries(Object.entries(p).filter(([, v]) => v)))}`),
    // Dashboard → Steering's other views, same params (phase 3 of TKT-DSWSBQ, §8.73): unsteered bookings by contract (D4),
    // customer performance (D5, D6), carrier count (D2); the D6 thresholds { lowUsePct, cancelPct } (admins + trade managers).
    steeringUnsteered: (p = {}) => req("GET", `/reports/steering/unsteered?${new URLSearchParams(Object.fromEntries(Object.entries(p).filter(([, v]) => v)))}`),
    steeringCustomers: (p = {}) => req("GET", `/reports/steering/customers?${new URLSearchParams(Object.fromEntries(Object.entries(p).filter(([, v]) => v)))}`),
    steeringCarriers: (p = {}) => req("GET", `/reports/steering/carriers?${new URLSearchParams(Object.fromEntries(Object.entries(p).filter(([, v]) => v)))}`),
    saveSteeringThresholds: (body) => req("PUT", "/reports/steering/thresholds", body),
    runCollectionsSweep: () => req("POST", "/billing/run-collections-sweep"),
  },
  systemMessages: {
    list:   ()     => req("GET",    "/system-messages"),
    all:    ()     => req("GET",    "/system-messages/all"),
    create: (data) => req("POST",   "/system-messages", data),
    remove: (id)   => req("DELETE", `/system-messages/${id}`),
  },
  auth: {
    login:          (email, password)               => req("POST", "/auth/login", { email, password }),
    me:             ()                               => req("GET",  "/auth/me"),
    ssoConfig:      ()                               => req("GET",  "/auth/sso/config"),
    changePassword: (currentPassword, newPassword)   => req("POST", "/auth/change-password", { currentPassword, newPassword }),
    forgotPassword: (email)                          => req("POST", "/auth/forgot-password", { email }),
    resetPassword:  (token, newPassword)             => req("POST", "/auth/reset-password", { token, newPassword }),
  },
  systemEmail: {
    get:      ()     => req("GET", "/settings/system-email"),
    update:   (data)  => req("PUT", "/settings/system-email", data),
    sendTest: (data)  => req("POST", "/settings/system-email/test", data),
  },
  users: {
    list:           ()           => req("GET",    "/users"),
    create:         (data)       => req("POST",   "/users", data),
    update:         (id, data)   => req("PATCH",  `/users/${id}`, data),
    remove:         (id)         => req("DELETE", `/users/${id}`),
    revokeSessions: (id)         => req("POST",   `/users/${id}/revoke-sessions`),
  },
  adminEvents: {
    list: (p = {}) => req("GET", `/admin/events?${new URLSearchParams(p)}`),
  },
  userScope: {
    list:   (userId)       => req("GET",    `/users/${userId}/scope`),
    create: (userId, data) => req("POST",   `/users/${userId}/scope`, data),
    remove: (itemId)       => req("DELETE", `/scope-items/${itemId}`),
  },
  documents: {
    list:     (shipmentId)       => req("GET",    `/shipments/${shipmentId}/documents`),
    upload:   (shipmentId, data) => req("POST",   `/shipments/${shipmentId}/documents`, data),
    generate: (shipmentId, data) => req("POST",   `/shipments/${shipmentId}/documents/generate`, data),
    sendEmail: (shipmentId, docId, data) => req("POST", `/shipments/${shipmentId}/documents/${docId}/send-email`, data),
    sendEdi:     (shipmentId, docId, data) => req("POST", `/shipments/${shipmentId}/documents/${docId}/send-edi`, data),
    sendWebhook: (shipmentId, docId)       => req("POST", `/shipments/${shipmentId}/documents/${docId}/send-webhook`),
    reverse:  (shipmentId, docId, data = {}) => req("POST", `/shipments/${shipmentId}/documents/${docId}/reverse`, data),
    markPaid: (shipmentId, docId, data)      => req("POST", `/shipments/${shipmentId}/documents/${docId}/mark-paid`, data),
    // House B/L Lifecycle — post-issuance facts (Surrendered at origin, Released at destination),
    // BL01 only. Document generation + print/email are the existing generate/download/sendEmail
    // calls above; no separate wrappers needed for those.
    blSurrender: (shipmentId, docId, data) => req("PATCH", `/shipments/${shipmentId}/documents/${docId}/bl-surrender`, data),
    // { override, overrideReason }: an admin or finance user releasing past the release checks.
    blRelease:   (shipmentId, docId, data) => req("PATCH", `/shipments/${shipmentId}/documents/${docId}/bl-release`, data),
    // Invoice Collections (Epic TKT-G11AHW) — status override (Trade Manager only, own trade
    // lane), its audit history, and reassigning "user responsible".
    statusOverride:  (shipmentId, docId, data) => req("POST", `/shipments/${shipmentId}/documents/${docId}/status-override`, data),
    overrideHistory: (shipmentId, docId)       => req("GET",  `/shipments/${shipmentId}/documents/${docId}/status-overrides`),
    setInvoiceOwner: (shipmentId, docId, ownerId) => req("PATCH", `/shipments/${shipmentId}/documents/${docId}/invoice-owner`, { ownerId }),
    patch:    (shipmentId, docId, data) => req("PATCH",  `/shipments/${shipmentId}/documents/${docId}`, data),
    remove:   (shipmentId, docId)       => req("DELETE", `/shipments/${shipmentId}/documents/${docId}`),
    download: async (shipmentId, docId, filename) => {
      const token = localStorage.getItem("cargodesk_token");
      const res = await fetch(`/api/shipments/${shipmentId}/documents/${docId}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Download failed");
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
    },
  },
  fx: {
    rates: () => req("GET", "/fx/rates"),
  },
  settings: {
    get:    ()       => req("GET", "/settings"),
    update: (data)   => req("PUT", "/settings", data),
    updateSidebarOrder: (order) => req("PUT", "/settings/shipment-sidebar-order", { order }),
    updateContractSource: (value) => req("PUT", "/settings/contract-source", { value }),
    updateSsoEnforceExclusive: (value) => req("PUT", "/settings/sso-enforce-exclusive", { value }),
    updateMdmSource: (value) => req("PUT", "/settings/mdm-source", { value }),
    updateScreeningSource: (value) => req("PUT", "/settings/screening-source", { value }),
    updateKanbanSource: (value) => req("PUT", "/settings/kanban-source", { value }),
    updateCustomerSource: (value) => req("PUT", "/settings/customer-source", { value }),
  },
  schedules: {
    search:  (p = {})         => req("GET",    `/schedules/search?${new URLSearchParams(p)}`),
    list:    (shipmentId)     => req("GET",    `/shipments/${shipmentId}/schedules`),
    save:    (shipmentId, d)  => req("POST",   `/shipments/${shipmentId}/schedules`, d),
    update:  (shipmentId, id, d) => req("PUT", `/shipments/${shipmentId}/schedules/${id}`, d),
    remove:  (shipmentId, id) => req("DELETE", `/shipments/${shipmentId}/schedules/${id}`),
    events:  (shipmentId)     => req("GET",    `/shipments/${shipmentId}/schedule-events`),
  },
  scheduleCatalog: {
    list:    (p = {})     => req("GET",    `/schedules?${new URLSearchParams(p)}`),
    create:  (d)           => req("POST",   "/schedules", d),
    usage:   (scheduleId) => req("GET",    `/schedules/${scheduleId}/usage`),
    remove:  (scheduleId) => req("DELETE", `/schedules/${scheduleId}`),
  },
  vessels: {
    search: (q = "")          => req("GET",    `/vessels/search?q=${encodeURIComponent(q)}`),
    list:   (p = {})          => req("GET",    `/vessels?${new URLSearchParams(p)}`),
    get:    (imo)             => req("GET",    `/vessels/${imo}`),
    create: (data)            => req("POST",   "/vessels", data),
    update: (imo, data)       => req("PUT",    `/vessels/${imo}`, data),
    remove: (imo)             => req("DELETE", `/vessels/${imo}`),
  },
  export: {
    // fields: optional array of field keys (see ShipmentsPage.jsx's EXPORT_FIELD_GROUPS) —
    // omitted or empty means "export everything", matching the route's own default.
    shipmentsCSV: async (fields = []) => {
      const token = localStorage.getItem("cargodesk_token");
      const activeRole = localStorage.getItem("cargodesk_active_role");
      const headers = { Authorization: `Bearer ${token}` };
      if (activeRole) headers["X-Active-Role"] = activeRole;
      const qs = fields.length ? `?fields=${encodeURIComponent(fields.join(","))}` : "";
      const res = await fetch(`/api/export/shipments.csv${qs}`, { headers });
      if (!res.ok) throw new Error("CSV export failed");
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const date = new Date().toISOString().slice(0, 10);
      const a    = document.createElement("a");
      a.href = url; a.download = `shipments-${date}.csv`; a.click();
      URL.revokeObjectURL(url);
    },
    dashboardXlsx: async () => {
      const token = localStorage.getItem("cargodesk_token");
      const activeRole = localStorage.getItem("cargodesk_active_role");
      const headers = { Authorization: `Bearer ${token}` };
      if (activeRole) headers["X-Active-Role"] = activeRole;
      const res = await fetch("/api/export/dashboard/xlsx", { headers });
      if (!res.ok) throw new Error("XLSX export failed");
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const date = new Date().toISOString().slice(0, 10);
      const a    = document.createElement("a");
      a.href = url; a.download = `cargodesk-dashboard-${date}.xlsx`; a.click();
      URL.revokeObjectURL(url);
    },
    dashboardTemplate: async () => {
      const token = localStorage.getItem("cargodesk_token");
      const activeRole = localStorage.getItem("cargodesk_active_role");
      const headers = { Authorization: `Bearer ${token}` };
      if (activeRole) headers["X-Active-Role"] = activeRole;
      const res = await fetch("/api/export/dashboard/template", { headers });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(e.error || "Template export failed");
      }
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const date = new Date().toISOString().slice(0, 10);
      const a    = document.createElement("a");
      a.href = url; a.download = `cargodesk-dashboard-template-${date}.xlsx`; a.click();
      URL.revokeObjectURL(url);
    },
  },
  containerImport: {
    template: async () => {
      const token = localStorage.getItem("cargodesk_token");
      const activeRole = localStorage.getItem("cargodesk_active_role");
      const headers = { Authorization: `Bearer ${token}` };
      if (activeRole) headers["X-Active-Role"] = activeRole;
      const res = await fetch("/api/containers/import-template", { headers });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(e.error || "Template download failed");
      }
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href = url; a.download = "cargodesk-container-import-template.xlsx"; a.click();
      URL.revokeObjectURL(url);
    },
    preview: (shipmentId, data) => req("POST", `/shipments/${shipmentId}/containers/import/preview`, { data }),
    commit:  (shipmentId, rows) => req("POST", `/shipments/${shipmentId}/containers/import/commit`, { rows }),
  },
  ai: {
    settings: () => req("GET", "/ai/settings"),
    chat:     (messages, context = {}) => req("POST", "/ai/chat", { messages, context }),
    extractDocument: (dataBase64, mimeType, instructions) =>
      req("POST", "/ai/extract-document", { dataBase64, mimeType, instructions }),
  },
  quotes: {
    list:    (p = {})    => req("GET",    `/quotes?${tableQs(p)}`),
    filterOptions: ()    => req("GET",    "/quotes/filter-options"),
    get:     (id)        => req("GET",    `/quotes/${id}`),
    create:  (data)      => req("POST",   "/quotes", data),
    update:  (id, data)  => req("PUT",    `/quotes/${id}`, data),
    remove:  (id)        => req("DELETE", `/quotes/${id}`),
    send:    (id)        => req("POST",   `/quotes/${id}/send`),
    accept:  (id)        => req("POST",   `/quotes/${id}/accept`),
    decline: (id, data)  => req("POST",   `/quotes/${id}/decline`, data),
    // What converting needs (validation phase 2b): what the quote gives, what a shipment still needs, the offices.
    conversion: (id)     => req("GET",    `/quotes/${id}/conversion`),
    // fills: { consigneeId, consigneeName, incoterm, commodityCode, carrierCode, emoOfficeId, imoOfficeId }, shipment only.
    convert: (id, fills = {}) => req("POST", `/quotes/${id}/convert`, fills),
    expiring: (days)     => req("GET",    `/quotes/expiring${days ? `?days=${days}` : ""}`),
  },
  opportunities: {
    list:    (p = {})    => req("GET",    `/opportunities?${tableQs(p)}`),
    filterOptions: ()    => req("GET",    "/opportunities/filter-options"),
    get:     (id)        => req("GET",    `/opportunities/${id}`),
    create:  (data)      => req("POST",   "/opportunities", data),
    update:  (id, data)  => req("PUT",    `/opportunities/${id}`, data),
    remove:  (id)        => req("DELETE", `/opportunities/${id}`),
    qualify: (id)        => req("POST",   `/opportunities/${id}/qualify`),
    lose:    (id, data)  => req("POST",   `/opportunities/${id}/lose`, data),
    convert: (id)        => req("POST",   `/opportunities/${id}/convert`),
  },
  admin: {
    resetDemoDataPreview: () => req("GET",  "/admin/reset-demo-data/preview"),
    resetDemoData: (confirm) => req("POST", "/admin/reset-demo-data", { confirm }),
    devShutdown: () => req("POST", "/admin/dev-shutdown"),
  },
  // House B/L terms and conditions (2026-11-10): Organisation → B/L Terms, and an office's choices.
  blTerms: {
    list:    ()                        => req("GET",    "/bl-terms"),
    save:    (data)                    => req("POST",   "/bl-terms", data),
    retire:  (branchId, language)      => req("DELETE", `/bl-terms/${branchId || "org"}/${language}`),
    options: (officeId)                => req("GET",    `/bl-terms/options?officeId=${encodeURIComponent(officeId)}`),
    // Opens a version's PDF in a new tab (the route needs the login token, so it goes through a blob).
    openPdf: async (id) => {
      const res = await fetch(`/api/bl-terms/${id}/pdf`, { headers: { Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY)}` } });
      if (!res.ok) throw new Error("The PDF couldn't be opened");
      window.open(URL.createObjectURL(await res.blob()), "_blank", "noopener");
    },
  },
  offices: {
    list:           ()               => req("GET",    "/offices"),
    resolve:        (p = {})         => req("GET",    `/offices/resolve?${new URLSearchParams(p)}`),
    create:         (data)           => req("POST",   "/offices", data),
    update:         (id, data)       => req("PUT",    `/offices/${id}`, data),
    remove:         (id)             => req("DELETE", `/offices/${id}`),
    stats:          (id)             => req("GET",    `/offices/${id}/stats`),
    userOffices:    (userId)         => req("GET",    `/users/${userId}/offices`),
    assignOffice:   (userId, data)   => req("POST",   `/users/${userId}/offices`, data),
    setDefault:     (userId, offId)  => req("PATCH",  `/users/${userId}/offices/${offId}/set-default`, {}),
    removeOffice:   (userId, offId)  => req("DELETE", `/users/${userId}/offices/${offId}`),
  },
  officeMail: {
    get:      (officeId)       => req("GET",  `/offices/${officeId}/mail-settings`),
    update:   (officeId, data) => req("PUT",  `/offices/${officeId}/mail-settings`, data),
    sendTest: (officeId, data) => req("POST", `/offices/${officeId}/mail-settings/test`, data),
    // E-mails when the carrier answers a booking (C2): { enabled, events (the answers chosen), hasMailAccount, choices (every answer) }.
    bookingNotices:       (officeId)       => req("GET", `/offices/${officeId}/booking-notices`),
    updateBookingNotices: (officeId, data) => req("PUT", `/offices/${officeId}/booking-notices`, data),
  },
  officeWebhook: {
    get:      (officeId)       => req("GET",  `/offices/${officeId}/webhook-settings`),
    update:   (officeId, data) => req("PUT",  `/offices/${officeId}/webhook-settings`, data),
    sendTest: (officeId, data) => req("POST", `/offices/${officeId}/webhook-settings/test`, data),
  },
  webhookSimulator: {
    list:  ()  => req("GET",    "/test/webhook-receiver"),
    clear: ()  => req("DELETE", "/test/webhook-receiver"),
  },
  branches: {
    list:   ()           => req("GET",    "/branches"),
    get:    (id)         => req("GET",    `/branches/${id}`),
    offices:(id)         => req("GET",    `/branches/${id}/offices`),
    create: (data)       => req("POST",   "/branches", data),
    update: (id, data)   => req("PUT",    `/branches/${id}`, data),
    remove: (id)         => req("DELETE", `/branches/${id}`),
  },
  orgCountries: {
    list:   ()           => req("GET",    "/org-countries"),
    create: (data)       => req("POST",   "/org-countries", data),
    update: (code, data) => req("PUT",    `/org-countries/${code}`, data),
    remove: (code)       => req("DELETE", `/org-countries/${code}`),
  },
};