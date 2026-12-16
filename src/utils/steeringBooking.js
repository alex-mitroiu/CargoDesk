// Booking through Where to book or the contract search (phase 2 of the space configuration epic TKT-DSWSBQ, ARCHITECTURE.md
// §8.72; mockup "Space configuration, contract first" S2–S10e). The pure part the pop-ups read; the server decides the same
// things again when the booking is saved (lib/steering-booking.js), so a screen can only ask earlier, never let more through.

// The shipment's containers as Where to book's and the contract search's `containers` parameter, one token per container
// ("40HC,40HC,20DC-DG,40RF-NOR"); the server reads it with lib/contract-price.js containersFromParam.
export const containersParam = (containers = []) => containers
  .filter(c => /^(20|40|45)$/.test(String(c?.size || "")) && /^[A-Za-z]{2}$/.test(String(c?.type || "")))
  .map(c => `${c.size}${String(c.type).toUpperCase()}${c.isDg ? "-DG" : ""}${c.isNonOperatingReefer ? "-NOR" : ""}`)
  .join(",");

// "2 × 40HC, 1 × 20DC" (the order they come in), "" without containers.
export const containersText = (containers = []) => {
  const counts = new Map();
  for (const c of containers) {
    const t = `${c?.size || ""}${String(c?.type || "").toUpperCase()}`;
    if (t) counts.set(t, (counts.get(t) || 0) + 1);
  }
  return [...counts].map(([t, n]) => `${n} × ${t}`).join(", ");
};
export const teuOf = (containers = []) => containers.reduce((n, c) => n + (String(c?.size) === "20" ? 1 : 2), 0);

export const fmtUsd = v => (v == null ? "—" : `$${Math.round(Number(v)).toLocaleString("en-US")}`);

// The room a configuration has for the shipment: its free space plus what of the (saved) shipment its figures already hold
// (the server's ownConfirmedTEU / ownPendingTEU, release audit A1; 0 for a shipment still being typed).
export const roomForShipment = s => (Number(s?.freeTEU) || 0) + (Number(s?.ownConfirmedTEU) || 0) + (Number(s?.ownPendingTEU) || 0);

// The configuration an option would be booked on (the server's pick does the same, lib/where-to-book.js): the first with real
// space for the shipment, else the first that fits inside its overbooking room, else the first.
export const configFor = (option, teu) => {
  const need = teu > 0 ? teu : 1;
  const space = option?.space || [];
  return space.find(s => roomForShipment(s) >= need) || space.find(s => roomForShipment(s) + (s.overbookTEU || 0) >= need) || space[0] || null;
};

// What booking the shipment on an option does to its space configuration. The shipment's own TEU comes off the figures only as
// far as they hold it (ownConfirmedTEU / ownPendingTEU from the server, release audit A1); an answer without them (an older one)
// falls back to currentAllocationId: the configuration the shipment is counted in, its TEU then in the pending. → null for an option with no space
// configuration (order only), else { cfg, space, overbook, others, free, room, into (TEU in the overbooking), over (TEU past
// the space and its overbooking) }.
export const bookingFacts = (option, teu, { currentAllocationId = "" } = {}) => {
  const cfg = configFor(option, teu);
  if (!cfg) return null;
  const space = Number(cfg.spaceTEU ?? cfg.allocatedTEU) || 0, overbook = Number(cfg.overbookTEU) || 0;
  const known = cfg.ownConfirmedTEU != null || cfg.ownPendingTEU != null;
  const ownConfirmed = known ? Number(cfg.ownConfirmedTEU) || 0 : 0;
  const ownPending = known ? Number(cfg.ownPendingTEU) || 0 : currentAllocationId && cfg.id === currentAllocationId ? teu : 0;
  const confirmed = Math.max(0, (Number(cfg.confirmedTEU) || 0) - ownConfirmed), pending = Math.max(0, (Number(cfg.pendingTEU) || 0) - ownPending);
  const others = confirmed + pending, free = space - others, room = free + overbook;
  return { cfg, space, overbook, confirmed, pending, others, free, room,
    into: overbook > 0 && teu > Math.max(0, free) ? Math.min(teu, room) - Math.max(0, free) : 0,
    over: Math.max(0, teu - Math.max(0, room)) };
};

// GET /api/shipments/:id/space-check's answer as bookingFacts' names (the Send booking request warning, S7). Its confirmed and
// pending are the other shipments' (the server leaves this one out, release audit A1).
export const factsFromSpaceCheck = sc => {
  const space = Number(sc?.spaceTEU) || 0, overbook = Number(sc?.overbookTEU) || 0, free = Number(sc?.freeTEU) || 0;
  const confirmed = Number(sc?.confirmedTEU) || 0, pending = Number(sc?.pendingTEU) || 0;
  return { space, overbook, confirmed, pending, others: confirmed + pending, free, room: free + (Number(sc?.roomLeft) || 0),
    into: 0, over: Number(sc?.overBy) || 0 };
};

// Booking an option goes against the steering (S2, S4, S6) when a higher option has real space for the shipment ("available").
// → that higher option, or null.
export const higherWithSpace = (answer, option) => !answer || !option ? null
  : (answer.options || []).find(o => o.rank < option.rank && o.status === "available") || null;

// Whether an option can be booked from Where to book: not skipped and priced for every container type (S10c).
export const bookable = o => !!o && o.status !== "skipped" && o.status !== "unpriced";

// The overbooking room in words: "10 % of 140" or "6 TEU on top".
export const overbookText = cfg => !cfg?.overbookMode ? "" : cfg.overbookMode === "pct" ? `${cfg.overbookValue} % of ${cfg.spaceTEU ?? cfg.allocatedTEU}`
  : `${cfg.overbookValue} TEU on top`;
