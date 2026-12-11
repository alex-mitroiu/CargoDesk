/**
 * Converting a quote in a backend test (validation phase 2b, TKT-VP6HMB).
 *
 * Since 2b, POST /api/quotes/:id/convert holds the new shipment to the shipment's rules (lib/validation/shipment.js):
 * what the quote lacks comes in the body, as the conversion dialog sends it. A test quote carries its parties, Incoterm
 * and commodity itself (realistic data), but its offices come from the managing-office rule, and a fresh CI database has
 * no office at most ports. officeFills() asks GET /api/quotes/:id/conversion which sides the rule left empty and fills
 * only those, with ensureOffices()'s active SE / SI office — the way a user picks one in the dialog.
 */
import { ensureOffices } from "./offices.mjs";

const BASE = "http://localhost:3001";

export async function officeFills(token, quoteId) {
  const res = await fetch(`${BASE}/api/quotes/${quoteId}/conversion`, { headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => null);
  if (res.status !== 200) throw new Error(`GET /api/quotes/${quoteId}/conversion failed (${res.status}): ${JSON.stringify(body)}`);
  const needs = new Set((body.needs || []).map(n => n.field));
  if (!needs.has("emoOfficeId") && !needs.has("imoOfficeId")) return {};
  const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
  return { ...(needs.has("emoOfficeId") ? { emoOfficeId } : {}), ...(needs.has("imoOfficeId") ? { imoOfficeId } : {}) };
}
