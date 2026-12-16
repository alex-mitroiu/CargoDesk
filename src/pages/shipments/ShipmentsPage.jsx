import { useState, useEffect, useRef } from "react";
import { T, statusVariant, contractVariant } from "../../tokens";
import { useAuth } from "../../AuthContext";
import { api } from "../../api";
import { toast } from "../../toast";
import Btn from "../../components/primitives/Btn";
import Badge from "../../components/primitives/Badge";
import { ConfirmModal } from "../../components/primitives/Modal";
import { inputBase } from "../../components/primitives/Form";
import { useResizableColumns, ColResizer } from "../../components/primitives/useResizableColumns";
import ActionMenu from "../../components/primitives/ActionMenu";
import CopyShipmentModal from "../../components/shared/CopyShipmentModal";
import ColumnFilter from "../../components/shared/ColumnFilter";
import EntityHistoryModal from "../../components/shared/EntityHistoryModal";
import ExportFieldsModal, { ALL_EXPORT_FIELDS } from "../../components/shared/ExportFieldsModal";
import Pagination from "../../components/primitives/Pagination";
import PageSizeSelect, { getStoredPageSize } from "../../components/primitives/PageSizeSelect";
import { ImportedChip } from "../../components/shared/ShipmentQaExport";
import { PageSpinner } from "../../components/primitives/Spinner";
import { IconRefresh, IconDownload, IconClose, IconWarning, IconEye, IconClipboard, IconCopy }
  from "../../components/primitives/Icon";

const SORT_OPTIONS = [
  { value: "",         label: "Default order" },
  { value: "etd_asc",  label: "ETD ↑ earliest" },
  { value: "etd_desc", label: "ETD ↓ latest" },
  { value: "eta_asc",  label: "ETA ↑ earliest" },
  { value: "teu_desc", label: "TEU ↓ largest" },
  { value: "status",   label: "Status A–Z" },
];

// Every column filterable via its header-click checklist (Actions is excluded — it's a row of
// action buttons, not a data column). Order matches `shipHeaders` below exactly, minus Actions.
const FILTER_COLUMNS = [
  { key: "id",           header: "Shipment ID"  },
  { key: "pol",          header: "POL"          },
  { key: "pod",          header: "POD"          },
  { key: "routingTerm",  header: "Routing Term" },
  { key: "tradeLane",    header: "Trade Lane"   },
  { key: "carrier",      header: "Carrier"      },
  { key: "contractType", header: "Contract"     },
  { key: "teu",          header: "TEU"          },
  { key: "status",       header: "Status"       },
  { key: "booking",      header: "Booking"      },
  { key: "margin",       header: "Margin"       },
];
const EMPTY_COL_FILTERS = Object.fromEntries(FILTER_COLUMNS.map(c => [c.key, null]));
const EMPTY_FILTER_OPTIONS = {
  pol: [], polNames: {}, pod: [], podNames: {}, carrier: [], contractType: [],
  status: [], routingTerm: [], tradeLane: [], teu: [], margin: [], id: [], idTruncated: false, booking: [],
};
// Booking quick filters (booking escalations, Epic TKT-ASIYFL): each sets the Booking column's own
// filter, except "Escalated to me", which the server works out from the caller's role and scope.
const BOOKING_QUICK = [
  { key: "all",     label: "All",                 booking: null },
  { key: "mine",    label: "Escalated to me",     booking: null },
  { key: "problem", label: "Rejected or changed", booking: ["Rejected", "Confirmed with changes", "No answer"] },
  { key: "waiting", label: "Waiting for carrier", booking: ["Waiting for carrier"] },
  { key: "instr",   label: "Instructions ready",  booking: ["Instructions ready"] },
];
const ROW_WIDTH = { boxSizing: "border-box", width: "max-content", minWidth: "100%" };
const sinceText = iso => {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return min < 60 ? `${min} min` : min < 2880 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min` : `${Math.floor(min / 1440)} days`;
};

// Real server-side pagination (TKT-none — pagination-standardization pass). `shipments` (the
// full, unbounded App.jsx-shared array) is kept ONLY for app-wide totals that must reflect
// everything regardless of this page's own filters — the header subtitle and the CSV-export-
// disabled check. The actual table rows come from this page's own self-fetched, server-filtered/
// sorted/paginated slice, so the browser never has to hold or render more than one page's worth
// of shipments at a time — the thing this pass exists to fix.
const ShipmentsPage = ({ shipments, carriers, onDelete, onNew, onRefresh, onCopied, financeEnabled = true }) => {
  const { canEditShipments: canEdit } = useAuth();
  const [confirm,         setConfirm]         = useState(null);
  const [historyShipment, setHistoryShipment] = useState(null);
  const [copying,         setCopying]         = useState(null); // C3: the row whose Copy… is open
  const [filters,         setFilters]         = useState(() => {
    try {
      const pending = sessionStorage.getItem("cc_filter");
      if (pending) {
        sessionStorage.removeItem("cc_filter");
        // Normalizes a legacy single-value payload (e.g. {carrier: "MAEU"}) into this page's
        // current array-or-null column-filter shape, in case anything upstream still hands off a
        // bare string — no current producer does (checked), but this handoff crosses a
        // sessionStorage boundary a type change can't statically catch.
        const parsed = JSON.parse(pending);
        const normalized = {};
        Object.keys(parsed).forEach(k => {
          const v = parsed[k];
          normalized[k] = (v == null || v === '') ? null : (Array.isArray(v) ? v : [v]);
        });
        return { search: '', ...EMPTY_COL_FILTERS, ...normalized };
      }
    } catch { /* ignore */ }
    return { search: '', ...EMPTY_COL_FILTERS };
  });
  const [filterOptions,   setFilterOptions]    = useState(EMPTY_FILTER_OPTIONS);
  const [sort,            setSort]            = useState("");
  const [exporting,       setExporting]       = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [staleCount,      setStaleCount]      = useState(0);
  const [refreshing,      setRefreshing]      = useState(false);
  const [offset,          setOffset]          = useState(0);
  const [limit,           setLimit]           = useState(getStoredPageSize);
  const [pageItems,       setPageItems]       = useState([]);
  const [pageTotal,       setPageTotal]       = useState(0);
  const [pageLoading,     setPageLoading]     = useState(true);
  const [quick,           setQuick]           = useState("all");
  const [bookingCounts,   setBookingCounts]   = useState({});
  const [mineCount,       setMineCount]       = useState(0);
  const knownIdsRef = useRef(new Set(shipments.map(s => s.id)));
  const searchTimer = useRef(null);
  // Guards against out-of-order responses (StrictMode's dev-only double-mount fires the initial
  // load twice; in production, a user clicking two filters in quick succession has the same
  // shape) — a slower earlier request resolving after a newer one would otherwise silently
  // overwrite the current filter's results with stale ones. Only the response matching the most
  // recently *issued* request is ever applied.
  const loadSeqRef = useRef(0);

  // Fetches this page's own rows — always explicit about which filters/sort/offset/limit to use
  // (rather than reading current state) so callers never race a stale closure against a state
  // update that hasn't landed yet, matching src/scaffold/MdmPageScaffold.jsx's own load() shape.
  const loadPage = async (opts = {}) => {
    const f   = opts.filters ?? filters;
    const s   = opts.sort    ?? sort;
    const off = opts.offset  ?? offset;
    const lim = opts.limit   ?? limit;
    const q   = opts.quick   ?? quick;
    const seq = ++loadSeqRef.current;
    setPageLoading(true);
    try {
      const params = { limit: lim, offset: off };
      // Each column filter is an array-or-null; joined into the comma-separated multi-value form
      // the backend's multiFilter() accepts (a single-item array round-trips as one plain value,
      // same wire shape this route already used before it supported more than one).
      FILTER_COLUMNS.forEach(({ key }) => { if (Array.isArray(f[key])) params[key] = f[key].join(','); });
      if (f.search)  params.search  = f.search;
      if (s)         params.sort    = s;
      if (q === "mine") params.escalatedToMe = "1";
      const r = await api.shipments.list(params);
      if (seq !== loadSeqRef.current) return; // a newer request has since been issued — discard
      setPageItems(r.results || []);
      setPageTotal(r.total ?? 0);
      setBookingCounts(r.bookingCounts || {});
      setMineCount(r.escalatedToMe || 0);
    } catch {
      if (seq !== loadSeqRef.current) return;
      setPageItems([]); setPageTotal(0);
    }
    if (seq !== loadSeqRef.current) return;
    setPageLoading(false);
  };

  useEffect(() => { loadPage({ offset: 0 }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetched once on mount, same "small, complete, non-paginated" precedent as the `carriers` prop
  // (App.jsx fetches that once too) — this is the checklist source for every column's popover, so
  // it must reflect the whole dataset regardless of this page's own filters/pagination, not just
  // whatever page of results is currently loaded.
  useEffect(() => { api.shipments.filterOptions().then(setFilterOptions).catch(() => {}); }, []);

  // Sync known IDs when the parent's shared array changes (after a create/delete elsewhere, or
  // a role switch) — feeds the stale-shipment poll below, unrelated to this page's own fetch.
  useEffect(() => {
    knownIdsRef.current = new Set(shipments.map(s => s.id));
    setStaleCount(0);
  }, [shipments]);

  // Poll every 90s for new shipments the parent hasn't loaded yet. Deliberately still reads the
  // full app-wide list — this is a lightweight, thrown-away-immediately diff against
  // knownIdsRef (built from the shared App.jsx array, not this page's own paginated slice), not
  // data held in persistent state, so it isn't the same "held forever" RAM concern this pass
  // targets.
  useEffect(() => {
    if (!onRefresh) return;
    const id = setInterval(async () => {
      try {
        const fresh = await api.shipments.list();
        const newIds = fresh.filter(s => !knownIdsRef.current.has(s.id));
        if (newIds.length > 0) setStaleCount(newIds.length);
      } catch { /* silent */ }
    }, 90_000);
    return () => clearInterval(id);
  }, [onRefresh]);

  const handleRefresh = async () => {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    try { await onRefresh(); } finally { setRefreshing(false); }
  };

  // ── Filter/sort/page handlers — each updates its own state slice and immediately kicks off
  // the (explicit-opts) refetch, resetting to page 1 since a new filter/sort shape can shrink
  // the result set below whatever page was previously showing. Search alone is debounced so
  // typing doesn't fire a request per keystroke.
  const handleSearchChange = v => {
    setFilters(f => ({ ...f, search: v }));
    setOffset(0);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => loadPage({ filters: { ...filters, search: v }, offset: 0 }), 300);
  };
  // One handler for every column's checklist — `value` is array-or-null (ColumnFilter's own
  // convention: null = no filter, [] = a real, deliberate "show nothing").
  const handleColumnFilterChange = (key, value) => {
    const nf = { ...filters, [key]: value };
    const q = key === "booking" ? "all" : quick;
    setFilters(nf); setOffset(0); setQuick(q);
    loadPage({ filters: nf, offset: 0, quick: q });
  };
  const handleQuick = key => {
    const nf = { ...filters, booking: BOOKING_QUICK.find(x => x.key === key).booking };
    setQuick(key); setFilters(nf); setOffset(0);
    loadPage({ filters: nf, offset: 0, quick: key });
  };
  const handleSortChange = v => {
    setSort(v); setOffset(0);
    loadPage({ sort: v, offset: 0 });
  };
  const handleClear = () => {
    const nf = { search: '', ...EMPTY_COL_FILTERS };
    setFilters(nf); setSort(""); setOffset(0); setQuick("all");
    loadPage({ filters: nf, sort: "", offset: 0, quick: "all" });
  };
  const goPage = off => { setOffset(off); loadPage({ offset: off }); };
  const changeLimit = n => { setLimit(n); setOffset(0); loadPage({ limit: n, offset: 0 }); };

  // Remembers the operator's field selection across visits (same localStorage-preference idiom
  // as cd_theme/cd_navfold_*/cargodesk_wip_limits elsewhere in this app) — falls back to "every
  // field" the first time, matching the old one-click button's behavior exactly so nobody's
  // export silently gets narrower just because this feature shipped.
  const EXPORT_FIELDS_KEY = "cargodesk_export_fields";

  const handleExportCSV = async fields => {
    setExporting(true);
    try {
      await api.export.shipmentsCSV(fields);
      try { localStorage.setItem(EXPORT_FIELDS_KEY, JSON.stringify(fields)); } catch { /* ignore */ }
      toast.success("CSV downloaded");
      setExportModalOpen(false);
    } catch (e) { toast.error(e.message); }
    finally { setExporting(false); }
  };

  const openExportModal = () => setExportModalOpen(true);

  const savedExportFields = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(EXPORT_FIELDS_KEY) || "null");
      return Array.isArray(raw) && raw.length ? raw : ALL_EXPORT_FIELDS;
    } catch { return ALL_EXPORT_FIELDS; }
  };

  // Sized to fit a 1440px screen beside the sidebar (1086px of columns at most); narrower screens
  // scroll the card sideways. Booking fits "CONFIRMED WITH CHANGES", its longest value.
  const { template: shipTemplate, startResize: shipStartResize } = useResizableColumns("shipments", [116,70,70,66,94,124,145,46,60,166,72,56]);
  const shipHeaders = ["Shipment ID","POL","POD","Routing Term","Trade Lane","Carrier","Contract","TEU","Status","Booking","Margin","Actions"];

  const hasFilters = !!(filters.search || quick !== "all" || FILTER_COLUMNS.some(({ key }) => filters[key] != null));
  const quickCount = key => key === "mine" ? mineCount
    : (BOOKING_QUICK.find(x => x.key === key).booking || []).reduce((n, l) => n + (bookingCounts[l] || 0), 0);

  const confirmDelete = async () => {
    const id = confirm;
    setConfirm(null);
    await onDelete(id);
    loadPage();
  };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 16 }}>
        <div>
          <h1 style={{ fontFamily: T.head, fontSize: 26, fontWeight: 800, color: T.text, margin: 0 }}>Shipments</h1>
          <p style={{ fontFamily: T.body, fontSize: 13, color: T.textMuted, margin: "4px 0 0" }}>
            {hasFilters ? `${pageTotal} of ${shipments.length}` : shipments.length} total
            · {shipments.filter(s => s.status === "Active").length} active
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {/* Refresh button — badge lights up when poll detects new shipments */}
          <div style={{ position: "relative" }}>
            <button
              onClick={handleRefresh}
              disabled={refreshing}
              title={staleCount > 0 ? `${staleCount} new shipment${staleCount > 1 ? "s" : ""} available` : "Refresh shipments"}
              style={{ background: "none", border: `1px solid ${staleCount > 0 ? T.accent : T.border}`,
                borderRadius: 6, padding: "5px 9px", cursor: refreshing ? "wait" : "pointer",
                fontFamily: T.mono, fontSize: 14, color: staleCount > 0 ? T.accent : T.textMuted,
                lineHeight: 1, display: "flex", alignItems: "center", gap: 5,
                transition: "border-color .15s, color .15s" }}
              onMouseEnter={e => { if (!refreshing) { e.currentTarget.style.borderColor = T.accent; e.currentTarget.style.color = T.accent; }}}
              onMouseLeave={e => { e.currentTarget.style.borderColor = staleCount > 0 ? T.accent : T.border; e.currentTarget.style.color = staleCount > 0 ? T.accent : T.textMuted; }}>
              <IconRefresh size={13} />
            </button>
            {staleCount > 0 && (
              <span style={{ position: "absolute", top: -6, right: -6,
                background: T.accent, color: "#fff", borderRadius: "50%",
                fontSize: 9, fontWeight: 700, fontFamily: T.mono,
                minWidth: 16, height: 16, display: "flex", alignItems: "center",
                justifyContent: "center", padding: "0 3px", lineHeight: 1,
                boxShadow: `0 0 0 2px ${T.bg}` }}>
                {staleCount}
              </span>
            )}
          </div>
          <Btn onClick={openExportModal} size="sm" variant="ghost" disabled={exporting || shipments.length === 0}>
            {exporting ? "Exporting…" : <><IconDownload size={12} />CSV</>}
          </Btn>
          {canEdit && <Btn onClick={onNew} size="lg" disabled={carriers.length === 0}>＋ New Shipment</Btn>}
        </div>
      </div>

      {/* Filter bar — Carrier/Status used to also have a <select>/quick-chip row here; both are
          now redundant with (and would drift out of sync against) the same columns' own
          header-click checklists below, so they're gone rather than kept as a second,
          possibly-disagreeing way to filter the same thing. Search (spans multiple columns at
          once) and sort (not a filter at all) don't overlap with a per-column checklist, so both
          stay as-is. */}
      <div style={{ display: "flex", gap: 10, marginBottom: 14, flexWrap: "wrap", alignItems: "center" }}>
        <input
          value={filters.search}
          onChange={e => handleSearchChange(e.target.value)}
          placeholder="Search ID, POL, POD, booking ref…"
          style={{ ...inputBase, flex: "1 1 200px", minWidth: 160 }}
        />
        <select
          value={sort}
          onChange={e => handleSortChange(e.target.value)}
          style={{ ...inputBase, width: 160, cursor: "pointer" }}
        >
          {SORT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {(hasFilters || sort) && (
          <button
            onClick={handleClear}
            style={{ background: "none", border: `1px solid ${T.border}`, borderRadius: 6,
              color: T.textMuted, cursor: "pointer", padding: "6px 12px",
              fontFamily: T.body, fontSize: 12, whiteSpace: "nowrap",
              display: "inline-flex", alignItems: "center", gap: 5 }}>
            <IconClose size={11} />Clear
          </button>
        )}
      </div>

      <div role="group" aria-label="Booking quick filters" data-testid="booking-quick-filters"
        style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginBottom: 14 }}>
        <span style={{ fontFamily: T.mono, fontSize: 10.5, fontWeight: 600, letterSpacing: ".08em", color: T.textMuted }}>BOOKING</span>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4, border: `1px solid ${T.border}`, borderRadius: 8, padding: 4 }}>
          {BOOKING_QUICK.map(x => {
            const on = x.key === quick;
            return (
              <button key={x.key} type="button" aria-pressed={on} onClick={() => handleQuick(x.key)} data-testid={`booking-quick-${x.key}`}
                style={{ border: "none", borderRadius: 6, padding: "6px 14px", fontFamily: T.body, fontSize: 13, fontWeight: 600, cursor: "pointer",
                  background: on ? T.accent : "transparent", color: on ? T.btnPrimaryText : T.textMuted }}>
                {x.label}{x.key !== "all" ? ` · ${quickCount(x.key)}` : ""}
              </button>
            );
          })}
        </div>
      </div>

      {carriers.length === 0 && (
        <div style={{ background: T.warningBg, border: `1px solid ${T.warning}55`, borderRadius: 8,
          padding: "12px 18px", fontFamily: T.body, fontSize: 13, color: T.warning, marginBottom: 18,
          display: "flex", alignItems: "center", gap: 8 }}>
          <IconWarning size={13} />
          <span>Carrier Registry is empty. Go to <strong>Carrier Registry</strong> and add at least one carrier before creating shipments.</span>
        </div>
      )}

      {/* Scrolls sideways below ~1440px instead of clipping the last columns; header and rows grow
          to the columns' width so hover and borders run the full row. */}
      <div style={{ background: T.surface, borderRadius: 12, border: `1px solid ${T.border}`, overflowX: "auto" }}>
        <div style={{ display: "grid", gridTemplateColumns: shipTemplate, ...ROW_WIDTH,
          padding: "10px 20px", borderBottom: `1px solid ${T.border}` }}>
          {shipHeaders.map((h, i) => {
            // Contract and Status render their data as a centered badge (alignItems:"center" on
            // the row cell below) — the header needs to match, or the label sits at the left
            // edge of a column whose actual content is centered underneath it.
            const centered = h === "Contract" || h === "Status" || h === "Booking";
            const col = FILTER_COLUMNS[i]; // undefined for Actions (last header) — no filter control
            const describe = col?.key === "carrier"
              ? code => carriers.find(c => c.code === code)?.name || ""
              : col?.key === "pol" ? code => filterOptions.polNames[code] || ""
              : col?.key === "pod" ? code => filterOptions.podNames[code] || ""
              : undefined;
            return (
              <div key={i} style={{ position: "relative", paddingLeft: centered ? 0 : 6, textAlign: centered ? "center" : "left", fontFamily: T.body, fontSize: 10.5, fontWeight: 600, color: T.textMuted, textTransform: "uppercase", letterSpacing: ".08em" }}>
                {col ? (
                  <ColumnFilter label={h} available={filterOptions[col.key] || []} selected={filters[col.key] ?? null}
                    onChange={v => handleColumnFilterChange(col.key, v)} describe={describe} />
                ) : h}
                {i < shipHeaders.length - 1 && <ColResizer onStart={e => shipStartResize(i, e)} />}
              </div>
            );
          })}
        </div>

        {pageLoading ? (
          <div style={{ padding: 48 }}><PageSpinner /></div>
        ) : pageTotal === 0 ? (
          <div style={{ padding: 48, textAlign: "center", color: T.textMuted, fontFamily: T.body, fontSize: 14 }}>
            {hasFilters ? "No shipments match your filters." : "No shipments yet. Create your first one above."}
          </div>
        ) : pageItems.map(s => {
          const carrier = carriers.find(c => c.code === s.carrierCode);
          return (
            <div key={s.id} data-testid={`shipments-list-row-${s.id}`} onDoubleClick={() => window.open(`#shipments/${s.id}`, "_blank")}
              title="Double-click to open"
              style={{ display: "grid", gridTemplateColumns: shipTemplate, ...ROW_WIDTH,
                padding: "14px 20px", borderBottom: `1px solid ${T.border}22`,
                cursor: "pointer", alignItems: "center", transition: "background .1s" }}
              onMouseEnter={e => e.currentTarget.style.background = T.surfaceHover}
              onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
              <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 3 }}>
                <span style={{ fontFamily: T.mono, fontSize: 11.5, color: T.textCode, fontWeight: 700 }}>{s.id}</span>
                {/* Imported from another system's QA export (2026-11-13): it sends nothing. */}
                {s.importedFrom && <ImportedChip style={{ fontSize: 9.5, padding: "1px 6px" }} />}
                {/* A part of a split order (C1): its number of the order's parts. */}
                {s.splitPart != null && s.splitParts > 1 && (
                  <span data-testid={`shipments-list-part-${s.id}`} title={s.splitFrom ? `Split from ${s.splitFrom}` : "The order's first shipment"}
                    style={{ fontFamily: T.mono, fontSize: 9.5, fontWeight: 700, padding: "1px 6px", borderRadius: 4, color: T.accent,
                      border: `1px solid ${T.accent}55`, whiteSpace: "nowrap" }}>{s.splitPart} of {s.splitParts}</span>
                )}
              </span>
              <div style={{ display: "flex", flexDirection: "column", gap: 1 }}
                title={s.seaPol && s.seaPol !== s.pol ? `Door pickup: ${s.pol}${s.polName ? ` (${s.polName})` : ""}` : undefined}>
                <span style={{ fontFamily: T.mono, fontSize: 13, color: T.text, fontWeight: 700 }}>{s.seaPol || s.pol}</span>
                {(s.seaPolName || s.polName) && <span style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted }}>{s.seaPolName || s.polName}</span>}
                {s.seaPol && s.seaPol !== s.pol && (
                  <span style={{ fontFamily: T.mono, fontSize: 9.5, color: T.border }}>Door: {s.pol}</span>
                )}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 1 }}
                title={s.seaPod && s.seaPod !== s.pod ? `Final delivery: ${s.pod}${s.podName ? ` (${s.podName})` : ""}` : undefined}>
                <span style={{ fontFamily: T.mono, fontSize: 13, color: T.text, fontWeight: 700 }}>{s.seaPod || s.pod}</span>
                {(s.seaPodName || s.podName) && <span style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted }}>{s.seaPodName || s.podName}</span>}
                {s.seaPod && s.seaPod !== s.pod && (
                  <span style={{ fontFamily: T.mono, fontSize: 9.5, color: T.border }}>→ {s.pod}</span>
                )}
              </div>
              <div>
                {s.routingTerm
                  ? <span style={{ fontFamily: T.mono, fontSize: 11, color: T.textMuted, background: `${T.border}50`, borderRadius: 4, padding: "2px 6px", whiteSpace: "nowrap" }}>{s.routingTerm}</span>
                  : <span style={{ fontFamily: T.mono, fontSize: 11, color: T.border }}>—</span>}
              </div>
              <div>
                {s.tradeLane
                  ? <span style={{ fontFamily: T.mono, fontSize: 11, fontWeight: 600, color: T.text, whiteSpace: "nowrap" }}>{s.tradeLane}</span>
                  : <span style={{ fontFamily: T.mono, fontSize: 11, color: T.border }}>—</span>}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                <span style={{ fontFamily: T.mono, fontSize: 12, color: T.accent, fontWeight: 700 }}>{s.carrierCode}</span>
                {carrier && <span style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted }}>{carrier.name}</span>}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 3, alignItems: "center" }}>
                <Badge variant={contractVariant(s.contractType)}>{s.contractType}</Badge>
                {s.contractRef && <span style={{ fontFamily: T.mono, fontSize: 10.5, color: T.textMuted }}>{s.contractRef}</span>}
              </div>
              <span style={{ fontFamily: T.mono, fontSize: 15, fontWeight: 700, color: T.text }}>{s.teu}</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 3, alignItems: "center" }}>
                <Badge variant={statusVariant(s.status)}>{s.status}</Badge>
                {s.overdueCount > 0 && (
                  <Badge variant="danger" size={9.5}>{s.overdueCount} overdue</Badge>
                )}
                {/* 2026-09 Space Configuration spec, gap #1/#2 — fully computed and broadcast
                    already, just never rendered anywhere before this. */}
                {s.spaceBadge === "exceeded" && (
                  <Badge variant="danger" size={9.5}>Space exceeded</Badge>
                )}
                {s.spaceBadge === "overbooking" && (
                  <Badge variant="warning" size={9.5}>In overbooking</Badge>
                )}
              </div>
              <div data-testid={`booking-cell-${s.id}`} style={{ display: "flex", flexDirection: "column", gap: 3, alignItems: "center", minWidth: 0 }}>
                <Badge variant={s.bookingState?.tone || "default"} size={10}>{(s.bookingState?.label || "Not sent").toUpperCase()}</Badge>
                {(s.bookingState?.sub || s.bookingState?.since) && (
                  <span style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                    title={[s.bookingState.sub, s.bookingState.since && sinceText(s.bookingState.since)].filter(Boolean).join(" · ")}>
                    {[s.bookingState.sub, s.bookingState.since && sinceText(s.bookingState.since)].filter(Boolean).join(" · ")}
                  </span>
                )}
                {/* L3 (mockup 4623b3c4 version 2, approved): the shipment no longer matches what the carrier holds. */}
                {s.bookingChangedSinceSent?.length > 0 && (
                  <span data-testid={`booking-cell-${s.id}-drift`} style={{ fontFamily: T.body, fontSize: 11, color: T.warning, maxWidth: "100%", overflow: "hidden",
                    textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={`Changed since sent: ${s.bookingChangedSinceSent.join(", ")}`}>
                    Changed since sent · {s.bookingChangedSinceSent.join(", ")}
                  </span>
                )}
              </div>
              <div>{(() => {
                if (!financeEnabled) return null;
                const buy = s.marginBuyUsd || 0, sell = s.marginSellUsd || 0;
                if (buy === 0 && sell === 0) return <span style={{ fontFamily: T.mono, fontSize: 11, color: T.border }}>—</span>;
                const gp  = sell - buy;
                const pct = sell > 0 ? Math.round((gp / sell) * 1000) / 10 : null;
                const col = pct == null ? T.textMuted : pct >= 20 ? T.success : pct >= 10 ? T.warning : T.danger;
                return (
                  <span style={{ fontFamily: T.mono, fontSize: 11, fontWeight: 700,
                    color: col, background: `${col}18`, borderRadius: 6, padding: "2px 8px",
                    border: `1px solid ${col}33` }}>
                    {pct != null ? `${pct}%` : "—"}
                  </span>
                );
              })()}</div>
              <div onClick={e => e.stopPropagation()}>
                <ActionMenu items={[
                  { icon: IconEye,       label: "Open",    onClick: () => window.open(`#shipments/${s.id}`, "_blank") },
                  { icon: IconClipboard, label: "History", onClick: () => setHistoryShipment(s) },
                  ...(canEdit ? [{ icon: IconCopy, label: "Copy…", onClick: () => setCopying(s.id) }] : []),
                  ...(canEdit ? [{ icon: IconClose, label: "Delete", variant: "danger", onClick: () => setConfirm(s.id) }] : []),
                ]} />
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 8, flexWrap: "wrap", gap: 8 }}>
        <PageSizeSelect value={limit} onChange={changeLimit} />
        <div style={{ flex: 1 }}>
          <Pagination total={pageTotal} offset={offset} limit={limit} onPage={goPage} />
        </div>
      </div>

      {copying && <CopyShipmentModal shipmentId={copying} onClose={() => setCopying(null)} onDone={r => { setCopying(null); onCopied?.(r); }} />}
      {confirm && (
        <ConfirmModal
          message={`Remove shipment ${confirm} and all its containers? This cannot be undone.`}
          onConfirm={confirmDelete}
          onCancel={() => setConfirm(null)} />
      )}
      {historyShipment && (
        <EntityHistoryModal
          entityType="shipment"
          entityId={historyShipment.id}
          title={`History — ${historyShipment.id}`}
          headerContent={
            <>
              <span style={{ fontFamily: T.mono, fontSize: 12, color: T.accent, fontWeight: 700 }}>{historyShipment.id}</span>
              <span style={{ fontFamily: T.mono, fontSize: 12, color: T.textMuted }}>{historyShipment.pol} → {historyShipment.pod}</span>
              {historyShipment.carrierCode && <span style={{ fontFamily: T.mono, fontSize: 12, color: T.text }}>{historyShipment.carrierCode}</span>}
              {historyShipment.etd && <span style={{ fontFamily: T.mono, fontSize: 12, color: T.textMuted }}>ETD {historyShipment.etd}</span>}
            </>
          }
          onClose={() => setHistoryShipment(null)} />
      )}
      {exportModalOpen && (
        <ExportFieldsModal
          initialSelected={savedExportFields()}
          onExport={handleExportCSV}
          onClose={() => setExportModalOpen(false)} />
      )}
    </div>
  );
};

export default ShipmentsPage;
