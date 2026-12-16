import { useState } from "react";
import { createPortal } from "react-dom";
import { Modal } from "../primitives/Modal";
import { HZ, HZ_BODY, HZ_MONO, carrierBadgeColors, useHorizonFonts } from "../../pages/shipments/shipmentDetailTheme";
import { ctaStyle, pillBtnStyle, sectionLabelStyle, fmtDate } from "../../pages/shipments/schedules/SchedulesParts";
import useReasonCodes, { reasonReady, reasonText } from "../../hooks/useReasonCodes";
import { bookingFacts, higherWithSpace, bookable, overbookText, fmtUsd } from "../../utils/steeringBooking";
import SpaceBar from "./SpaceBar";

// Where to book (phase 2 of the space configuration epic TKT-DSWSBQ, ARCHITECTURE.md §8.72; mockup "Space configuration,
// contract first" 5HKaMydV, the steering view, decided S1–S10e, D1, D3). ONE pop-up for Contracts & Schedules and the New
// Shipment form (the user's answer, 2026-12-13). It shows GET /api/where-to-book's answer (lib/where-to-book.js works every
// figure out): the steering's options in order, each with its space configuration and the buy price for the shipment's own
// containers (S10), and books one of them. The server checks the same again (lib/steering-booking.js, bookedFrom):
//   - an option the contract can't price for the containers can't be booked (S10c);
//   - booking lower than an option with real space asks a reason code (steer_against, S2);
//   - into a configuration's overbooking: no warning (S4); past it: "<carrier> may reject this booking", Book anyway (S7);
//   - "Don't use the steering: search contracts…" asks a reason (steer_without) and hands over to the contract search, where
//     the booking is unsteered and counted against no space configuration (S8, D1).
// Trade Horizon Next; portaled (the pages it opens from have backdrop-filters).
// onBack (optional): back to the contract type step (SPOT, Pending, Customer Own) where the dialog opens from Change Contract.
// onBook({ option, contractId, contractNumber, carrierCode, routingId, allocationId, steeringReasonCode, steeringReasonNote,
//   steeringReason, overageAcknowledged, intoOverbooking }), onSearch({ code, note, text }), onClose.

const tagStyle = c => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase", padding: "2px 7px",
  borderRadius: 5, color: c, background: `color-mix(in srgb, ${c} 14%, transparent)`, border: `1px solid color-mix(in srgb, ${c} 40%, transparent)`, whiteSpace: "nowrap" });
const Tag = ({ c, children, testId }) => <span data-testid={testId} style={tagStyle(c)}>{children}</span>;
const verdictStyle = c => ({ borderRadius: 10, padding: "9px 12px", fontFamily: HZ_BODY, fontSize: 12.5, lineHeight: 1.5, color: HZ.text,
  border: `1px solid color-mix(in srgb, ${c} 45%, transparent)`, background: `color-mix(in srgb, ${c} 12%, transparent)` });
const Verdict = ({ c, children, testId }) => <div role="note" data-testid={testId} style={verdictStyle(c)}>{children}</div>;
const CarrierChip = ({ code }) => (
  <span style={{ ...carrierBadgeColors(code), fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, padding: "2px 6px", borderRadius: 4, letterSpacing: ".03em" }}>{code}</span>
);
const fieldStyle = () => ({ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text, background: HZ.surfaceSolid, border: `1px solid ${HZ.borderStrong}`,
  borderRadius: 8, padding: "7px 10px", width: "100%", boxSizing: "border-box" });

const spaceWhen = cfg => cfg.spaceBasis === "week"
  ? `week ${cfg.weekNumber}, ${cfg.spaceTEU ?? cfg.allocatedTEU} TEU ${cfg.weekReading === "period" ? "planned that week" : "a week"}`
  : `${fmtDate(cfg.effectiveDate)} – ${fmtDate(cfg.endDate)}`;

// The contract's buy price lines for the shipment's containers (S10): each line, a missing type, the total.
export const RateLines = ({ price, containersLabel, testId }) => (
  <div data-testid={testId} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto auto", gap: "3px 12px", marginTop: 6, padding: "8px 10px",
    borderRadius: 8, background: HZ.tint, border: `1px solid ${HZ.border}`, fontFamily: HZ_BODY, fontSize: 12, color: HZ.text }}>
    {price.lines.map((l, i) => (
      <span key={i} style={{ display: "contents" }}>
        <span>{l.label}</span><span style={{ fontFamily: HZ_MONO, color: HZ.textMuted }}>{l.detail}</span>
        <b style={{ fontFamily: HZ_MONO, textAlign: "right", color: l.usd == null ? HZ.crit : HZ.text }}>{l.usd == null ? l.note : fmtUsd(l.usd)}</b>
      </span>
    ))}
    {price.missing.map(t => (
      <span key={`m-${t}`} style={{ display: "contents" }}>
        <span style={{ color: HZ.crit }}>No {t} rate</span><span /><b style={{ fontFamily: HZ_MONO, textAlign: "right", color: HZ.crit }}>—</b>
      </span>
    ))}
    <span style={{ fontWeight: 700 }}>Buy{containersLabel ? ` for ${containersLabel}` : ""}</span><span />
    <b style={{ fontFamily: HZ_MONO, textAlign: "right" }}>{price.complete ? fmtUsd(price.totalUsd) : "incomplete"}</b>
  </div>
);

// The buy price as a figure: "$3,044", "Incomplete" (a type the contract doesn't price, S10c) or "—" (no containers yet).
export const BuyFigure = ({ price, size = 17 }) => !price
  ? <b style={{ fontFamily: HZ_MONO, fontSize: size - 3, color: HZ.textMuted }}>—</b>
  : price.complete ? <b style={{ fontFamily: HZ_MONO, fontSize: size, color: HZ.text }}>{fmtUsd(price.totalUsd)}</b>
  : <b style={{ fontFamily: HZ_MONO, fontSize: size - 2, color: HZ.crit }}>Incomplete</b>;

// A reason code picker for one function, with the note a code like Other needs.
export function ReasonPicker({ fn, label, code, note, onChange, testId = "reason" }) {
  const { rows, loaded } = useReasonCodes(fn);
  const picked = rows.find(r => r.code === code);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <label htmlFor={`${testId}-code`} style={{ display: "flex", flexDirection: "column", gap: 5, fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600, color: HZ.textMuted }}>
        {label}
        <select id={`${testId}-code`} data-testid={`${testId}-code`} value={code} onChange={e => onChange({ code: e.target.value, note })} style={fieldStyle()}>
          <option value="">{loaded ? "Pick a reason…" : "Loading the reasons…"}</option>
          {rows.map(r => <option key={r.code} value={r.code}>{r.label}</option>)}
        </select>
      </label>
      {picked?.needsNote && (
        <label htmlFor={`${testId}-note`} style={{ display: "flex", flexDirection: "column", gap: 5, fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600, color: HZ.textMuted }}>
          What happened? (needed with {picked.label})
          <input id={`${testId}-note`} data-testid={`${testId}-note`} value={note} autoComplete="off" maxLength={400}
            placeholder="e.g. the consignee's bank asked for this carrier" onChange={e => onChange({ code, note: e.target.value })} style={fieldStyle()} />
        </label>
      )}
    </div>
  );
}

// "<carrier> may reject this booking" (S4, S7): past a configuration's space (overbooking off) or past its overbooking. Only a
// warning: Book anyway always goes through, and History logs a space overage. facts: bookingFacts' answer (or the server's
// space-check / 409 OVERAGE facts mapped to the same names).
export function OverageWarning({ carrierCode, allocationId, facts, teu, weekNumber = null, busy = false, onBack, onBook, bookLabel = "Book anyway", portal = true }) {
  useHorizonFonts();
  const roomLeft = Math.max(0, Math.min(facts.overbook, facts.room));
  const fact = (k, v, bad, id) => (
    <span key={k} style={{ display: "contents" }}>
      <span style={{ color: HZ.textMuted }}>{k}</span><b data-testid={id} style={{ fontFamily: HZ_MONO, textAlign: "right", color: bad ? HZ.crit : HZ.text }}>{v}</b>
    </span>
  );
  const body = (
    <Modal title={`${carrierCode || "The carrier"} may reject this booking`} onClose={onBack} width={520} data-testid="overage-warning">
      <div role="alertdialog" aria-label={`${carrierCode || "The carrier"} may reject this booking`} style={{ display: "flex", flexDirection: "column", gap: 12, fontFamily: HZ_BODY, fontSize: 13, color: HZ.text, lineHeight: 1.55 }}>
        <p style={{ margin: 0 }}>
          {allocationId} has <b>{Math.max(0, facts.free)} TEU free</b>{facts.overbook ? <> and <b>{roomLeft} TEU left in its overbooking</b></> : null}{weekNumber ? ` in week ${weekNumber}` : ""}, counting
          bookings still waiting for {carrierCode || "the carrier"}. This shipment needs {teu} TEU, so booking it here puts {allocationId}{" "}
          <b style={{ color: HZ.crit }}>{facts.over} TEU over</b>{facts.overbook ? " the space and its overbooking" : " its space"}. {carrierCode || "The carrier"} may roll or reject the booking.
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "4px 16px", fontSize: 12.5, padding: "10px 12px", border: `1px solid ${HZ.border}`, borderRadius: 10, background: HZ.tint }}>
          {fact(weekNumber ? `Space, week ${weekNumber}` : "Confirmed TEU", `${facts.space} TEU`)}
          {fact("Overbooking", facts.overbook ? `+${facts.overbook} TEU` : "Off")}
          {fact("Confirmed by the carrier", `${facts.confirmed} TEU`)}
          {fact("Pending confirmation", `${facts.pending} TEU`)}
          {fact("This shipment", `${teu} TEU`)}
          {fact("Over after this booking", `+${facts.over} TEU`, true, "overage-warning-over")}
        </div>
        <p style={{ margin: 0, fontSize: 12, color: HZ.textMuted }}>
          {facts.overbook ? "Past the overbooking it is only this warning too: nothing stops the booking." : "Overbooking is off on this configuration: nothing stops the booking, this warning is all."}{" "}
          Booking anyway is the booking operator's call, with the controlling office; History logs a space overage.
        </p>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
          <button type="button" data-testid="overage-warning-back" onClick={onBack} disabled={busy} style={pillBtnStyle({ disabled: busy })}>Go back</button>
          <button type="button" data-testid="overage-warning-book" onClick={onBook} disabled={busy} style={ctaStyle({ disabled: busy })}>{busy ? "Booking…" : bookLabel}</button>
        </div>
      </div>
    </Modal>
  );
  return portal ? createPortal(body, document.body) : body;
}

function OptionCard({ o, answer, teu, picked, isPick, isCurrent, containersLabel, currentAllocationId, linesOpen, onToggleLines, onPick }) {
  const facts = bookingFacts(o, teu, { currentAllocationId });
  const cfg = facts?.cfg;
  const can = bookable(o);
  const best = answer.bestRank === o.rank;
  const full = o.status === "full";
  return (
    <div data-testid={`wtb-option-${o.rank}`} data-status={o.status} data-pick={isPick || undefined}
      style={{ display: "grid", gridTemplateColumns: "auto 26px minmax(0,1fr) auto", gap: 10, alignItems: "start", padding: "10px 12px", borderRadius: 12,
        border: `1px solid ${picked ? `color-mix(in srgb, ${HZ.cyan} 60%, ${HZ.border})` : HZ.border}`, background: picked ? HZ.cyanBg : HZ.tint,
        opacity: o.status === "skipped" ? 0.7 : 1 }}>
      <input type="radio" name="wtb-pick" aria-label={`Option ${o.rank}, ${o.carrierCode} ${o.contractNumber}`} checked={picked}
        disabled={o.status === "skipped"} onChange={() => onPick(o.rank)} data-testid={`wtb-option-${o.rank}-radio`} style={{ marginTop: 3 }} />
      <span style={{ fontFamily: HZ_MONO, fontSize: 15, fontWeight: 800, color: HZ.textMuted, textAlign: "center" }}>{o.rank}</span>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0, cursor: o.status === "skipped" ? "default" : "pointer" }}
        onClick={() => o.status !== "skipped" && onPick(o.rank)}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <CarrierChip code={o.carrierCode} />
          <b style={{ fontFamily: HZ_MONO, fontSize: 12.5, color: HZ.text }}>{o.contractNumber}</b>
          {o.contractRef && <span style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.textMuted }}>{o.contractRef}</span>}
          {isPick && can && <Tag c={HZ.good} testId={`wtb-option-${o.rank}-pick`}>steering pick</Tag>}
          {isCurrent && <Tag c={HZ.cyan}>booked now</Tag>}
          {o.status === "unpriced" && <Tag c={HZ.crit}>can't be booked</Tag>}
          {o.status === "skipped" && <Tag c={HZ.textMuted}>skipped</Tag>}
          {o.status === "overbooking" && <Tag c={HZ.warn}>overbooking</Tag>}
          {full && <Tag c={HZ.crit}>{cfg?.overbookTEU ? "full, overbooking too" : "full"}</Tag>}
          {o.orderOnly && can && <Tag c={HZ.textMuted}>order only</Tag>}
        </div>
        {o.status === "skipped" ? <span style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted }}>Skipped: {o.reason}</span>
          : cfg ? (
            <>
              <span style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted }}>
                Space configuration <b style={{ fontFamily: HZ_MONO, color: HZ.text }}>{cfg.id}</b> · {spaceWhen(cfg)}
                {cfg.loopCode ? ` · loop ${cfg.loopCode}` : ""}{cfg.customerName ? ` · ${cfg.customerName}'s own` : ""}
                {" · "}{Math.max(0, facts.free)} of {facts.space} TEU free
                {facts.overbook ? ` · overbooking +${facts.overbook}${overbookText(cfg) ? ` (${overbookText(cfg)})` : ""}` : " · overbooking off"}
              </span>
              <SpaceBar space={facts.space} overbook={facts.overbook} confirmed={facts.confirmed} pending={facts.pending} overbookLabel={overbookText(cfg)} testId={`wtb-option-${o.rank}-bar`} />
            </>
          ) : <span style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted }}>No space configuration: the steering only orders the carriers here, nothing is counted.</span>}
        {o.note && <span style={{ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textMuted, fontStyle: "italic" }}>{o.note}</span>}
        {o.status === "unpriced" && <span data-testid={`wtb-option-${o.rank}-unpriced`} style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.crit }}>{o.reason}</span>}
        {linesOpen && o.price && <RateLines price={o.price} containersLabel={containersLabel} testId={`wtb-option-${o.rank}-lines`} />}
      </div>
      {o.status !== "skipped" ? (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4, textAlign: "right" }}>
          <span data-testid={`wtb-option-${o.rank}-buy`}><BuyFigure price={o.price} /></span>
          <small style={{ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted }}>{o.price ? `buy · ${containersLabel}` : "no containers yet"}</small>
          {best && <Tag c={HZ.good} testId={`wtb-option-${o.rank}-best`}>best rate</Tag>}
          {o.price && (
            <button type="button" aria-expanded={linesOpen} data-testid={`wtb-option-${o.rank}-lines-btn`} onClick={() => onToggleLines(o.rank)}
              style={{ ...pillBtnStyle(), padding: "3px 10px", fontSize: 11 }}>{linesOpen ? "Hide lines" : "Lines"}</button>
          )}
        </div>
      ) : <span />}
    </div>
  );
}

export default function WhereToBookDialog({ answer, shipmentLabel = "", containersLabel = "", teu = 0, currentContractId = "", currentAllocationId = "",
  startMode = "steer", reason = null, busy = false, onBook, onSearch, onBack = null, onClose }) {
  useHorizonFonts();
  const options = answer?.options || [];
  const pick = answer?.pick ? options.find(o => o.rank === answer.pick.rank) : null;
  const current = currentContractId ? options.find(o => o.contractId === currentContractId && bookable(o)) : null;
  const [rank, setRank] = useState((current || pick || options.find(bookable) || options[0])?.rank ?? null);
  const [mode, setMode] = useState(startMode);               // steer | why
  const [against, setAgainst] = useState({ code: "", note: "" });
  const [without, setWithout] = useState(reason ? { code: reason.code, note: reason.note || "" } : { code: "", note: "" });
  const [warn, setWarn] = useState(false);
  const [lines, setLines] = useState(() => new Set());
  const againstCodes = useReasonCodes("steer_against").rows;
  const withoutCodes = useReasonCodes("steer_without").rows;

  const sel = options.find(o => o.rank === rank) || null;
  const facts = sel ? bookingFacts(sel, teu, { currentAllocationId }) : null;
  const higher = higherWithSpace(answer, sel);
  const blocked = !!sel && sel.status === "unpriced";
  const priced = options.filter(bookable);
  const ready = !!sel && bookable(sel) && (!higher || reasonReady(againstCodes, against.code, against.note));
  const line = answer?.line || {};
  const who = line.customerName || "everyone";
  const toggleLines = r => setLines(s => { const n = new Set(s); n.has(r) ? n.delete(r) : n.add(r); return n; });

  const choice = acknowledged => ({
    option: sel, contractId: sel.contractId, contractNumber: sel.contractNumber, carrierCode: sel.carrierCode,
    routingId: facts?.cfg?.matchedRoutingId || sel.routingId || "", allocationId: facts?.cfg?.id || "",
    steeringReasonCode: higher ? against.code : "", steeringReasonNote: higher ? against.note.trim() : "",
    steeringReason: higher ? reasonText(againstCodes, against.code, against.note) : "",
    overageAcknowledged: !!acknowledged, intoOverbooking: !!facts && facts.into > 0 && facts.over === 0,
  });
  const book = () => {
    if (!ready || busy) return;
    if (facts && facts.over > 0) { setWarn(true); return; }
    onBook(choice(false));
  };

  const shell = body => createPortal(body, document.body);
  if (warn && facts) {
    return (
      <OverageWarning carrierCode={sel.carrierCode} allocationId={facts.cfg.id} facts={facts} teu={teu} busy={busy}
        weekNumber={facts.cfg.spaceBasis === "week" ? facts.cfg.weekNumber : null}
        onBack={() => setWarn(false)} onBook={() => onBook(choice(true))} />
    );
  }

  if (mode === "why") {
    const ok = reasonReady(withoutCodes, without.code, without.note);
    return shell(
      <Modal title="Book without the steering" onClose={onClose} width={560} data-testid="wtb-without">
        <div style={{ display: "flex", flexDirection: "column", gap: 14, fontFamily: HZ_BODY, color: HZ.text }}>
          <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.55, color: HZ.textMuted }}>
            The steering for {answer.lane} (for {who}) covers this shipment{pick ? <>; its pick is #{pick.rank}, {pick.carrierCode} {pick.contractNumber}</> : null}.
            To search the contracts instead, pick why. It is logged in the shipment's History as "Booked without steering", with who and when;
            Dashboard → Steering lists it with its reason. Its {teu} TEU won't be counted against any space configuration, even on a contract the steering uses.
          </p>
          <ReasonPicker fn="steer_without" label="Why not the steering? (required)" code={without.code} note={without.note} onChange={setWithout} testId="wtb-without-reason" />
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" data-testid="wtb-without-back" onClick={() => setMode("steer")} style={pillBtnStyle()}>Back to the steering</button>
            <span style={{ flex: 1 }} />
            <button type="button" data-testid="wtb-without-search" disabled={!ok} style={ctaStyle({ disabled: !ok })}
              onClick={() => ok && onSearch({ code: without.code, note: without.note.trim(), text: reasonText(withoutCodes, without.code, without.note) })}>Search contracts</button>
          </div>
        </div>
      </Modal>
    );
  }

  return shell(
    <Modal title={`Where to book${shipmentLabel ? ` ${shipmentLabel}` : ""}`} onClose={onClose} width={860} data-testid="wtb-dialog">
      <div style={{ display: "flex", flexDirection: "column", gap: 12, fontFamily: HZ_BODY, color: HZ.text }}>
        <p data-testid="wtb-intro" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: HZ.textMuted }}>
          The steering for {answer.lane} (for {who}{line.validFrom ? `, ${fmtDate(line.validFrom)} – ${fmtDate(line.validTo)}` : ""}), in its order.{" "}
          {teu} TEU to place{containersLabel ? ` (${containersLabel})` : ""}{answer.date ? `, ETD ${fmtDate(answer.date)}` : ""}.
          {line.note ? <> Note: “{line.note}”</> : null}
        </p>
        <div role="radiogroup" aria-label="The steering's options" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {options.map(o => (
            <OptionCard key={`${o.rank}-${o.contractId}`} o={o} answer={answer} teu={teu} picked={o.rank === rank} isPick={pick?.rank === o.rank}
              isCurrent={!!currentContractId && o.contractId === currentContractId} containersLabel={containersLabel} currentAllocationId={currentAllocationId}
              linesOpen={lines.has(o.rank)} onToggleLines={toggleLines} onPick={setRank} />
          ))}
        </div>

        {sel && (
          <>
            <div style={sectionLabelStyle()}>After booking on option {sel.rank}</div>
            {facts ? (
              <SpaceBar space={facts.space} overbook={facts.overbook} confirmed={facts.confirmed} pending={facts.pending} ship={teu} overbookLabel={overbookText(facts.cfg)} testId="wtb-after-bar" />
            ) : <p style={{ margin: 0, fontSize: 12, color: HZ.textMuted }}>No space configuration on {sel.contractNumber}: nothing is counted.</p>}
          </>
        )}
        {blocked && <Verdict c={HZ.crit} testId="wtb-verdict-blocked"><b>Can't be booked.</b> {sel.reason}</Verdict>}
        {options.length > 0 && !priced.length && (
          <Verdict c={HZ.cyan} testId="wtb-verdict-none-priced">No option on the steering can be booked for these containers. "Don't use the steering: search contracts…" below finds the contracts that price them; the booking is then unsteered, with its reason.</Verdict>
        )}
        {higher && !blocked && (
          <Verdict c={HZ.warn} testId="wtb-verdict-against">
            Option {higher.rank} ({higher.carrierCode} {higher.contractNumber}) has the space for this shipment and comes first in the steering: booking on option {sel.rank} goes against it.
            Say why; History logs it as "Booked out of order".
          </Verdict>
        )}
        {facts && !blocked && facts.into > 0 && facts.over === 0 && (
          <Verdict c={HZ.warn} testId="wtb-verdict-into">
            {facts.into} of the {teu} TEU go into {facts.cfg.id}'s overbooking (+{facts.overbook}{overbookText(facts.cfg) ? `, ${overbookText(facts.cfg)}` : ""}). Allowed: Book takes it with no warning.
          </Verdict>
        )}
        {facts && !blocked && facts.over > 0 && (
          <Verdict c={HZ.crit} testId="wtb-verdict-over">
            {facts.cfg.id} has {Math.max(0, facts.free)} TEU free{facts.overbook ? ` and ${Math.max(0, Math.min(facts.overbook, facts.room))} left in its overbooking` : ", and overbooking is off"};
            this shipment needs {teu}. You can still book it: Book warns you that {sel.carrierCode} may reject it.
          </Verdict>
        )}
        {higher && !blocked && (
          <ReasonPicker fn="steer_against" label="Why not the steering's pick? (required)" code={against.code} note={against.note} onChange={setAgainst} testId="wtb-against-reason" />
        )}
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 2 }}>
          {onBack && <button type="button" data-testid="wtb-back-type" onClick={onBack} style={{ ...pillBtnStyle(), fontSize: 11.5 }}>← Contract type</button>}
          {onSearch && <button type="button" data-testid="wtb-unsteer" onClick={() => setMode("why")} style={{ ...pillBtnStyle(), fontSize: 11.5 }}>Don't use the steering: search contracts…</button>}
          <span style={{ flex: 1 }} />
          <button type="button" data-testid="wtb-cancel" onClick={onClose} style={pillBtnStyle()}>Cancel</button>
          <button type="button" data-testid="wtb-book" disabled={!ready || busy} onClick={book} style={ctaStyle({ disabled: !ready || busy })}>
            {busy ? "Booking…" : sel ? `Book on ${sel.contractNumber}` : "Book"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
