import { describe, it, expect, vi, afterEach } from "vitest";
import { api, shipmentNotFoundMessage } from "./api";

// A shipment that isn't there (2026-11-17): whichever route said so, the error reads the same, names the shipment and
// raises cargodesk:shipment-gone so the app shell can leave it (App.jsx).
const respond = (status, body) => vi.fn().mockResolvedValue({ ok: status < 400, status, json: () => Promise.resolve(body) });

describe("api: a shipment that isn't there", () => {
  afterEach(() => vi.restoreAllMocks());

  it("passes the server's SHIPMENT_NOT_FOUND on, and says the shipment is gone", async () => {
    vi.stubGlobal("fetch", respond(404, { error: "x", code: "SHIPMENT_NOT_FOUND", shipmentId: "SHP-AB12CD" }));
    const seen = [];
    const h = e => seen.push(e.detail.id);
    window.addEventListener("cargodesk:shipment-gone", h);
    const err = await api.shipments.get("SHP-AB12CD").catch(e => e);
    window.removeEventListener("cargodesk:shipment-gone", h);
    expect(err.status).toBe(404);
    expect(err.code).toBe("SHIPMENT_NOT_FOUND");
    expect(err.message).toBe(shipmentNotFoundMessage("SHP-AB12CD"));
    expect(seen).toEqual(["SHP-AB12CD"]);
  });

  it("turns an older route's bare 'Shipment not found' into the same words, taking the id from the body", async () => {
    vi.stubGlobal("fetch", respond(404, { error: "Shipment not found" }));
    const err = await api.containers.create({ shipmentId: "SHP-GJ4BGQ", size: "40", type: "HC" }).catch(e => e);
    expect(err.code).toBe("SHIPMENT_NOT_FOUND");
    expect(err.message).toBe("Shipment SHP-GJ4BGQ wasn't found. It may have been deleted, or it isn't visible to your office.");
  });

  it("leaves any other 404 alone", async () => {
    vi.stubGlobal("fetch", respond(404, { error: "Document not found" }));
    const err = await api.shipments.get("SHP-AB12CD").catch(e => e);
    expect(err.message).toBe("Document not found");
    expect(err.code).toBeUndefined();
  });
});
