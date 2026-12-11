"use strict";

// ─── The Booking Confirmation (BC01), built on the server (C2, 2026-12-08) ─────────────────────────────────────────────
// The e-mail to a shipment's recipients when the carrier confirms attaches the BC01 (the user's answer 10 A: generated then).
// No one's browser is open at that moment, so the server builds it. This is a copy of src/utils/documentBuilders.js's
// buildBookingConfirmationHtml with the helpers it uses (src/utils/invoiceGenerator.js _esc, INV_CSS, _invShell,
// partyByRole): the browser's modules import without extensions and pull in api.js, and esbuild isn't installed in
// production (npm ci --omit=dev). src/utils/bookingConfirmation.parity.test.js renders both on the same data and fails if
// they differ: change both together.

const _esc = s => String(s).replace(/[<>&]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]));
const partyByRole = (parties, role) => (parties || []).find(p => p.role === role) || null;

const INV_CSS = `
  @page{margin:18mm}
  @media print{.no-print{display:none!important}}
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Helvetica Neue',Arial,sans-serif;font-size:13px;color:#111827;background:#fff;padding:32px;max-width:880px;margin:0 auto}
  .no-print{display:block;margin:0 0 20px auto;width:fit-content;padding:9px 18px;background:#2563eb;color:#fff;border:none;border-radius:7px;font-size:13px;font-weight:600;cursor:pointer;letter-spacing:.3px}
  .no-print:hover{background:#1d4ed8}
  .header{display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:22px;border-bottom:3px solid #2563eb;margin-bottom:28px}
  .brand-name{font-size:26px;font-weight:900;color:#2563eb;letter-spacing:-1px}
  .brand-tag{font-size:10px;color:#6b7280;text-transform:uppercase;letter-spacing:1.5px;margin-top:3px}
  .inv-info{text-align:right}
  .inv-type{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:2.5px;color:#6b7280;margin-bottom:5px}
  .inv-number{font-size:21px;font-weight:800;color:#111827;font-variant-numeric:tabular-nums;letter-spacing:-0.5px}
  .inv-date{font-size:12px;color:#374151;margin-top:5px}
  .parties{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:20px}
  .parties.three{grid-template-columns:1fr 1fr 1fr}
  .party{background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:14px 16px}
  .party-label{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:2px;color:#9ca3af;margin-bottom:8px}
  .party-name{font-size:14px;font-weight:700;color:#111827;margin-bottom:4px}
  .party-addr{font-size:11px;color:#4b5563;line-height:1.7}
  .shp-block{background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:14px 16px;margin-bottom:20px}
  .block-label{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:2px;color:#9ca3af;margin-bottom:10px}
  .details-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px 16px}
  .detail-key{font-size:9px;color:#6b7280;text-transform:uppercase;letter-spacing:.5px;margin-bottom:2px}
  .detail-val{font-size:12px;font-weight:600;color:#111827;font-variant-numeric:tabular-nums}
  .section-label{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:2px;color:#9ca3af;margin-bottom:10px}
  table{width:100%;border-collapse:collapse;margin-bottom:16px}
  th{background:#111827;color:#fff;font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:1px;padding:10px 12px;text-align:left}
  td{padding:9px 12px;font-size:12px;border-bottom:1px solid #e5e7eb;color:#111827}
  tr:nth-child(even) td{background:#f9fafb}
  .num{text-align:right;font-variant-numeric:tabular-nums;font-weight:600}
  .code{font-family:monospace;font-weight:700;color:#2563eb}
  .dg{background:#fee2e2;color:#dc2626;border-radius:3px;padding:1px 5px;font-size:10px;font-weight:700}
  .totals{border-top:2px solid #111827;padding-top:12px;margin-bottom:20px}
  .total-row{display:flex;justify-content:flex-end;gap:32px;padding:5px 0}
  .total-row.grand{padding-top:10px;margin-top:6px;border-top:1px solid #d1d5db}
  .total-label{font-size:11px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:.5px;min-width:120px;text-align:right}
  .total-amt{font-size:13px;font-weight:700;color:#111827;font-variant-numeric:tabular-nums;min-width:140px;text-align:right}
  .grand .total-label{color:#111827;font-size:13px}
  .grand .total-amt{font-size:16px}
  .total-row.grand.lead{padding-top:0;margin-top:0;border-top:0;padding-bottom:10px;margin-bottom:6px;border-bottom:1px solid #d1d5db}
  .notes{background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;padding:14px 16px;margin-bottom:20px}
  .notes-label{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:2px;color:#9ca3af;margin-bottom:6px}
  .notes-text{font-size:12px;color:#374151;line-height:1.7;white-space:pre-wrap}
  .footer{margin-top:32px;padding-top:14px;border-top:1px solid #e5e7eb;text-align:center;font-size:10px;color:#9ca3af}
`;

const _invShell = (title, invType, invNumber, invDate, body) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>${INV_CSS}</style></head>
<body>
<button class="no-print" onclick="window.print()">🖨 Print / Save as PDF</button>
<div class="header">
  <div><div class="brand-name">CargoDesk</div><div class="brand-tag">Freight Management</div></div>
  <div class="inv-info">
    <div class="inv-type">${invType}</div>
    <div class="inv-number">${invNumber}</div>
    <div class="inv-date">Date: ${new Date(invDate + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" })}</div>
  </div>
</div>
${body}
<div class="footer">Generated by CargoDesk &mdash; ${new Date().toLocaleString()}</div>
</body></html>`;

// src/utils/documentBuilders.js
const polOf = sh => (sh.seaPol ? { code: sh.seaPol, name: sh.seaPolName || "" } : { code: sh.pol, name: sh.polName || "" });
const podOf = sh => (sh.seaPod ? { code: sh.seaPod, name: sh.seaPodName || "" } : { code: sh.pod, name: sh.podName || "" });
const portLine = p => `${_esc(p.code || "")}${p.name ? " · " + _esc(p.name) : ""}`;
const _detailGrid = items => items.map(([k, v]) => `<div><div class="detail-key">${k}</div><div class="detail-val">${v}</div></div>`).join("");

const _equipmentBreakdown = containers => {
  const equipmentByType = {};
  const dgByType = {};
  const reeferByKey = {};
  for (const c of containers) {
    const key = `${c.size}${c.type}`;
    const eq = equipmentByType[key] || (equipmentByType[key] = { type: key, count: 0, totalWeightKg: 0, totalVolumeCbm: 0 });
    eq.count += 1;
    eq.totalWeightKg += c.grossWeightKg || 0;
    eq.totalVolumeCbm += c.volumeCbm || 0;
    if (c.isDg) {
      const dg = dgByType[key] || (dgByType[key] = { type: key, dgClass: c.dgClass || "", count: 0 });
      dg.count += 1;
    }
    if (c.type === "RF" && c.setTemperatureC != null) {
      const rKey = `${key}_${c.setTemperatureC}`;
      const rf = reeferByKey[rKey] || (reeferByKey[rKey] = { type: key, setTemperatureC: c.setTemperatureC, count: 0 });
      rf.count += 1;
    }
  }
  return { equipmentByType, dgByType, reeferByKey };
};

const _equipmentSectionsHtml = ({ equipmentByType, dgByType, reeferByKey }) => {
  const equipmentRows = Object.values(equipmentByType).map(e => `<tr>
        <td><span class="code">${_esc(e.type)}</span></td>
        <td class="num">${e.count}</td>
        <td class="num">${e.totalWeightKg > 0 ? e.totalWeightKg.toLocaleString() + " kg" : "—"}</td>
        <td class="num">${e.totalVolumeCbm > 0 ? e.totalVolumeCbm.toFixed(2) + " CBM" : "—"}</td>
      </tr>`).join("");
  return `
    <div class="section-label">Equipment</div>
    <table><thead><tr>
      <th>Type</th><th style="text-align:right">Count</th>
      <th style="text-align:right">Total Weight</th><th style="text-align:right">Total Volume</th>
    </tr></thead><tbody>${equipmentRows || `<tr><td colspan="4" style="text-align:center;color:#9ca3af;padding:16px">No containers recorded</td></tr>`}</tbody></table>
    ${Object.values(dgByType).length > 0 ? `
    <div class="section-label">Dangerous Goods Declaration</div>
    <table><thead><tr><th>Type</th><th>IMDG Class</th><th style="text-align:right">Count</th></tr></thead><tbody>
      ${Object.values(dgByType).map(d => `<tr><td><span class="code">${_esc(d.type)}</span></td><td>${_esc(d.dgClass || "—")}</td><td class="num">${d.count}</td></tr>`).join("")}
    </tbody></table>` : ""}
    ${Object.values(reeferByKey).length > 0 ? `
    <div class="section-label">Reefer Set-Point Declaration</div>
    <table><thead><tr><th>Type</th><th style="text-align:right">Set Temperature</th><th style="text-align:right">Count</th></tr></thead><tbody>
      ${Object.values(reeferByKey).map(r => `<tr><td><span class="code">${_esc(r.type)}</span></td><td class="num">${r.setTemperatureC}°C</td><td class="num">${r.count}</td></tr>`).join("")}
    </tbody></table>` : ""}`;
};

const buildBookingConfirmationHtml = ({ shipment: sh, invNumber, invDate, notes, containers, parties, booking, exportFilingItn, rateSnapshotId }) => {
  const nvocc = partyByRole(parties, "NVOCC");
  const breakdown = _equipmentBreakdown(containers);

  const body = `
    <div class="parties" style="grid-template-columns:1fr 1fr 1fr">
      <div class="party"><div class="party-label">Shipper</div>
        <div class="party-name">${_esc(nvocc?.customerName || sh.shipperName || "—")}</div>
      </div>
      <div class="party"><div class="party-label">Consignee</div>
        <div class="party-name">${_esc(sh.consigneeName || "—")}</div>
      </div>
      <div class="party"><div class="party-label">Notify Party</div>
        <div class="party-name">${_esc(sh.notifyName || "—")}</div>
      </div>
    </div>
    <div class="shp-block"><div class="block-label">Confirmed Booking Details</div>
      <div class="details-grid">${_detailGrid([
        ["Carrier's Booking Reference", `<span class="code">${_esc(booking?.bookingRef || "—")}</span>`],
        ["Confirmed", booking?.confirmedAt ? new Date(booking.confirmedAt).toLocaleDateString("en-GB") : "—"],
        ["Carrier", _esc(sh.carrierCode || "—")],
        ["Port of Loading", portLine(polOf(sh))],
        ["Port of Discharge", portLine(podOf(sh))],
        ...(sh.placeOfReceipt ? [["Place of Receipt", _esc(sh.placeOfReceipt)]] : []),
        ...(sh.placeOfDelivery ? [["Place of Delivery", _esc(sh.placeOfDelivery)]] : []),
        ["ETD", sh.etd ? new Date(sh.etd).toLocaleDateString("en-GB") : "—"],
        ["Vessel", _esc(sh.vessel || "—")], ["Voyage", _esc(sh.voyage || "—")],
        ["Contract Type", _esc(sh.contractType || "—")],
        ...(sh.contractRef ? [["Contract Reference", _esc(sh.contractRef)]] : []),
        ...(rateSnapshotId ? [["Rate Snapshot", _esc(rateSnapshotId)]] : []),
        ...(sh.commodityCode ? [["Commodity Code", _esc(sh.commodityCode)]] : []),
        ...(exportFilingItn ? [["Export Filing ITN", _esc(exportFilingItn)]] : []),
      ])}</div>
    </div>
    ${_equipmentSectionsHtml(breakdown)}
    ${notes ? `<div class="notes"><div class="notes-label">Notes / Special Instructions</div><div class="notes-text">${_esc(notes)}</div></div>` : ""}`;

  return _invShell(`Booking Confirmation — ${invNumber}`, "BOOKING CONFIRMATION", invNumber, invDate, body);
};

module.exports = { buildBookingConfirmationHtml };
