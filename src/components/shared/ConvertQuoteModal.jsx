// Converting a quote that lacks something (validation phase 2b, TKT-VP6HMB; mockup "Before It Becomes a Shipment",
// https://claude.ai/artifact/664CkMaMuv7Tz3FTRaXJqc, approved 2026-12-06). A shipment needs its parties, Incoterm,
// commodity, carrier and both managing offices on every path (lib/validation/shipment.js); an Accepted quote can't be
// edited, so this dialog lists what the quote gives (with a tick) and asks only for what it lacks. What is filled in goes
// on the shipment only: the quote stays as the customer accepted it. The principal follows the Incoterm when the quote
// names none. An office the managing-office rule can't pick is asked for here rather than left for later.
import { useEffect, useMemo, useState } from "react";
import { T, INCOTERMS_2020 } from "../../tokens";
import { api } from "../../api";
import { toast } from "../../toast";
import Btn from "../primitives/Btn";
import Badge from "../primitives/Badge";
import { Modal } from "../primitives/Modal";
import { Sel } from "../primitives/Form";
import Spinner from "../primitives/Spinner";
import CustomerCombobox from "./CustomerCombobox";
import CarrierCombobox from "./CarrierCombobox";
import OfficeCombobox from "./OfficeCombobox";
import { CommodityCombobox } from "./CommodityCombobox";
import { payerOf, impliedPrincipal } from "../../utils/incotermPrincipal";

const LABEL = { consigneeId: "Consignee", incoterm: "Incoterm", commodityCode: "Commodity", carrierCode: "Carrier",
  emoOfficeId: "Export office", imoOfficeId: "Import office" };
const groupTitle = { fontFamily: T.body, fontSize: 11.5, fontWeight: 600, color: T.textMuted };
const row = { display: "grid", gridTemplateColumns: "150px minmax(0,1fr)", gap: "8px 14px", alignItems: "center", fontFamily: T.body, fontSize: 13.5, color: T.text };
const key = { color: T.textMuted, fontSize: 12.5 };
const tick = <span aria-hidden="true" style={{ display: "inline-flex", width: 16, height: 16, borderRadius: "50%", background: T.successBg,
  color: T.successText, alignItems: "center", justifyContent: "center", fontSize: 11, flex: "none" }}>✓</span>;

export default function ConvertQuoteModal({ quote, onClose, onConverted }) {
  const [info, setInfo] = useState(null);
  const [offices, setOffices] = useState([]);
  const [fills, setFills] = useState({});
  const [consignee, setConsignee] = useState({ id: "", name: "" });
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);

  useEffect(() => {
    api.quotes.conversion(quote.id).then(setInfo).catch(e => { toast.error(e.message); onClose(); });
    api.offices.list().then(list => setOffices(Array.isArray(list) ? list : list?.results || [])).catch(() => setOffices([]));
  }, [quote.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const need = useMemo(() => new Set((info?.needs || []).map(n => n.field)), [info]);
  const set = (k, v) => setFills(f => ({ ...f, [k]: v }));
  const incoterm = quote.incoterm || fills.incoterm || "";
  const consigneeNow = (quote.consigneeId || quote.consigneeName) ? { id: quote.consigneeId || "", name: quote.consigneeName || "" } : consignee;
  // As routes/quotes.js conversionDraft: the rule names a party with a customer record; a name-only party still pays.
  const parties = { shipperId: quote.customerId, shipperName: quote.customerName, consigneeId: consigneeNow.id, consigneeName: consigneeNow.name };
  const payer = payerOf(incoterm);
  const implied = impliedPrincipal(incoterm, parties)
    || (payer === "Shipper" && parties.shipperName ? { name: parties.shipperName }
      : payer === "Consignee" && parties.consigneeName ? { name: parties.consigneeName } : null);
  const filled = field => field === "consigneeId" ? !!(consignee.id || consignee.name.trim()) : !!String(fills[field] || "").trim();
  const missing = [...need].filter(f => !filled(f));
  const blocked = info?.blocked || [];

  const convert = async () => {
    setBusy(true);
    try {
      const body = { ...fills, ...(need.has("consigneeId") ? { consigneeId: consignee.id, consigneeName: consignee.name } : {}) };
      const res = await api.quotes.convert(quote.id, body);
      if (res.screening?.result === "HIT") {
        const parties = (res.screening.hits || []).map(h => `${h.field}: ${h.value}`).join(", ");
        toast.warning(`Compliance review required — sanctioned party detected${parties ? ` (${parties})` : ""}`);
      }
      if (res.creditWarning?.onHold?.length) {
        const names = res.creditWarning.onHold.map(h => `${h.companyName} (${h.role})`).join(", ");
        toast.warning(`On credit hold: ${names} — this will block sending a carrier booking request and generating invoices until it's cleared`);
      }
      setCreated(res);
    } catch (e) {
      toast.error(e.message);
    } finally { setBusy(false); }
  };

  const officeRow = (side, field, label, dept) => {
    const o = info.offices[side];
    const problem = (info.needs || []).find(n => n.field === field);
    if (o.officeId && o.source !== "picked" && !problem) return (
      <div style={row} key={side}><span style={key}>{label}</span>
        <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>{o.name || o.officeId}
          <Badge variant="info">{o.source === "quote" ? "QUOTE" : "AUTO"}</Badge>
          {o.reason && <span style={{ fontSize: 12, color: T.textMuted }}>{o.reason}</span>}</span></div>);
    const candidates = offices.filter(x => x.department === dept && x.isActive);
    return (
      <div style={row} key={side} data-testid={`convert-quote-${field}`}><span style={key}>{label}</span>
        <div><OfficeCombobox offices={candidates} value={fills[field] || ""} onChange={v => set(field, v)} invalid={!fills[field]}
          placeholder={`Pick the ${label.toLowerCase()}…`} testId={`convert-quote-${field}-picker`} />
          <span style={{ fontSize: 12, color: T.textMuted }}>{o.officeId ? problem.message
            : `The office rule can't pick it${o.reason ? `: ${o.reason}` : ""}.`}</span></div></div>);
  };

  if (created) return (
    <Modal title="Shipment created" onClose={() => { onConverted?.(created, false); onClose(); }} width={520} data-testid="convert-quote-done">
      <p style={{ fontFamily: T.body, fontSize: 14, color: T.text, margin: "0 0 14px", lineHeight: 1.6 }}>
        {quote.id} is now <b style={{ fontFamily: T.mono }}>{created.shipmentId}</b>, {quote.pol} → {quote.pod}{created.shipment?.carrierCode ? ` on ${created.shipment.carrierCode}` : ""},
        {Object.keys(fills).length || consignee.name ? " with what you filled in." : "."} The quote stays as the customer accepted it.</p>
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        <Btn variant="secondary" onClick={() => { onConverted?.(created, false); onClose(); }}>Back to the quote</Btn>
        <Btn onClick={() => { onConverted?.(created, true); onClose(); }} data-testid="convert-quote-open">Open {created.shipmentId}</Btn>
      </div>
    </Modal>);

  return (
    <Modal title={`Convert ${quote.id} to a shipment`} onClose={() => !busy && onClose()} width={600} data-testid="convert-quote-modal">
      {!info ? <Spinner /> : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <span style={{ fontFamily: T.body, fontSize: 12.5, color: T.textMuted }}>
            {need.size ? "A shipment needs a little more than this quote has. Fill it in here; the quote doesn't change." : "Everything a shipment needs is on the quote."}</span>
          <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
            <span style={groupTitle}>From the quote</span>
            {info.have.map(h => <div style={row} key={h.label}><span style={key}>{h.label}</span>
              <span style={{ display: "flex", gap: 8, alignItems: "center" }}>{tick}{h.value}</span></div>)}
          </div>
          {(need.size > 0 || !info.principal.fromQuote) && (
            <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
              <span style={groupTitle}>A shipment also needs</span>
              {need.has("consigneeId") && <div style={row} data-testid="convert-quote-consigneeId"><span style={key}>Consignee</span>
                <CustomerCombobox value={consignee} onChange={setConsignee} placeholder="Search customers…" testId="convert-quote-consignee" /></div>}
              {need.has("incoterm") && <div style={row} data-testid="convert-quote-incoterm"><span style={key}>Incoterm</span>
                <Sel value={fills.incoterm || ""} onChange={v => set("incoterm", v)}
                  options={[{ value: "", label: "Choose…" }, ...INCOTERMS_2020.map(t => ({ value: t.code, label: `${t.code} – ${t.name}` }))]} /></div>}
              {need.has("commodityCode") && <div style={row} data-testid="convert-quote-commodityCode"><span style={key}>Commodity</span>
                <CommodityCombobox value={fills.commodityCode || ""} onChange={v => set("commodityCode", v)} placeholder="Search the commodity list…" /></div>}
              {need.has("carrierCode") && <div style={row} data-testid="convert-quote-carrierCode"><span style={key}>Carrier</span>
                <CarrierCombobox value={fills.carrierCode || ""} onChange={v => set("carrierCode", v)} /></div>}
              {!info.principal.fromQuote && <div style={row}><span style={key}>Principal</span>
                <span>{implied ? <><b>{implied.name}</b> <span style={{ fontSize: 12, color: T.textMuted }}>follows the Incoterm ({incoterm}: the {payerOf(incoterm)?.toLowerCase()})</span></>
                  : <span style={{ fontSize: 12, color: T.textMuted }}>{payer
                    ? `follows the Incoterm (${incoterm}: the ${payer.toLowerCase()}, once it's filled in)`
                    : "follows the Incoterm once it's set"}</span>}</span></div>}
            </div>)}
          <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
            <span style={groupTitle}>Offices</span>
            {officeRow("emo", "emoOfficeId", "Export office", "SE")}
            {officeRow("imo", "imoOfficeId", "Import office", "SI")}
          </div>
          {blocked.length > 0 && (
            <div style={{ fontFamily: T.body, fontSize: 12.5, color: T.danger }} data-testid="convert-quote-blocked">
              This quote can't become a shipment as it is: {blocked.map(b => b.message).join("; ")}.</div>)}
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ marginRight: "auto", fontFamily: T.body, fontSize: 12, color: T.textMuted }} data-testid="convert-quote-status">
              {missing.length ? `Still needed: ${missing.map(f => LABEL[f].toLowerCase()).join(", ")}` : "Ready: every field a shipment needs is filled"}</span>
            <Btn variant="secondary" onClick={onClose} disabled={busy}>Cancel</Btn>
            <Btn onClick={convert} disabled={busy || missing.length > 0 || blocked.length > 0} data-testid="convert-quote-submit">
              {busy ? "Converting…" : "Convert to shipment"}</Btn>
          </div>
        </div>)}
    </Modal>
  );
}
