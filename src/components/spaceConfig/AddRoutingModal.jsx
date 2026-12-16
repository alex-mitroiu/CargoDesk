import { useEffect, useState } from "react";
import { api } from "../../api";
import { Modal } from "../primitives/Modal";
import { HZ } from "../../pages/shipments/shipmentDetailTheme";
import { pillBtnStyle, ctaStyle } from "../../pages/shipments/schedules/SchedulesParts";
import { routingProblems, UNLOCODE } from "../../utils/spaceConfigRules";
import { fieldStyle, labelRowStyle, noteStyle } from "./scfStyles";
import PortLookupField from "./PortLookupField";

// "＋ Add a routing" (TKT-PH7H6Y, answer 9): a POL/POD pair that belongs to this space configuration only, the contract
// untouched. POL and POD are look-up fields (mockup edition 3l, 2026-12-16): a UN/LOCODE or a place name, the matching ports
// listed, auto-resolution and the magnifier (PortLookupField). A port counts only once it is a UN/LOCODE in Port Locations;
// then the pair is checked (POL and POD different, not already a line on the reference or added here; a linked port is only
// a warning), and again by the server. Schedules asked for the pair come back direct and with transshipment; the service is
// the contract's.
const portCache = new Map();
let linkedCache = null;

export default function AddRoutingModal({ initial, lines, own, editing = -1, onSave, onClose }) {
  const [pol, setPol] = useState(initial?.pol || "");
  const [pod, setPod] = useState(initial?.pod || "");
  const [, setTick] = useState(0);
  const [linked, setLinked] = useState(linkedCache || []);
  useEffect(() => {
    if (linkedCache) return;
    api.linkedPorts.list().then(r => { linkedCache = Array.isArray(r) ? r : r.results || []; setLinked(linkedCache); }).catch(() => { linkedCache = []; });
  }, []);
  // Each typed text that reads as a UN/LOCODE looked up once in Port Locations; a known one is shown in capitals.
  useEffect(() => {
    const known = (c, p) => { portCache.set(c, p ? { name: p.name || "" } : false); setTick(t => t + 1);
      if (p) for (const set of [setPol, setPod]) set(v => (v.trim().toUpperCase() === c ? c : v)); };
    for (const c of [pol, pod].map(x => x.trim().toUpperCase())) {
      if (!UNLOCODE.test(c) || portCache.has(c)) continue;
      portCache.set(c, undefined);
      api.ports.get(c).then(p => known(c, p)).catch(() => known(c, null));
    }
  }, [pol, pod]);
  const codeOf = text => {
    const c = text.trim().toUpperCase();
    if (!UNLOCODE.test(c)) return { state: "none", code: "" };
    const v = portCache.get(c);
    return v === undefined ? { state: "pending", code: "" } : v ? { state: "known", code: c, name: v.name } : { state: "none", code: "" };
  };
  const linkedOf = c => linked.flatMap(l => (l.primaryUnlocode === c ? [l.linkedUnlocode] : l.linkedUnlocode === c ? [l.primaryUnlocode] : []));
  const polCode = codeOf(pol), podCode = codeOf(pod);
  const P = polCode.code, D = podCode.code;
  const p = routingProblems({ pol: P, pod: D }, { lines, own, editing, knownPort: () => true, linked: linkedOf });
  const ready = !!(P && D) && !p.pair;
  return (
    <Modal title={editing >= 0 ? "Edit the routing" : "Add a routing to this space configuration"} onClose={onClose} width={600}>
      <div data-testid="scf-add-routing" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <p style={{ ...noteStyle(), margin: 0 }}>For this space configuration only: the contract stays as it is. Schedules asked for the pair come back direct and with transshipment; the service is the contract's.
          {" "}Type a UN/LOCODE or a place name: an exact code is taken as typed, and a name only one port matches is taken on Enter, Tab or leaving the field. The magnifier looks a port up.</p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div style={fieldStyle("full")}><span style={labelRowStyle()}>POL</span>
            <PortLookupField testId="scf-routing-pol" label="POL" value={pol} onChange={setPol} code={polCode} autoFocus placeholder="e.g. VNVUT or Vung Tau" />
          </div>
          <div style={fieldStyle("full")}><span style={labelRowStyle()}>POD</span>
            <PortLookupField testId="scf-routing-pod" label="POD" value={pod} onChange={setPod} code={podCode} placeholder="e.g. USSAV or Savannah" />
          </div>
        </div>
        {p.pair && <span data-testid="scf-routing-problem" style={noteStyle("bad")}>{p.pair}</span>}
        {p.warning && <span data-testid="scf-routing-warning" style={noteStyle("warn")}>{p.warning}. It can be added all the same.</span>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center" }}>
          <button type="button" onClick={onClose} style={pillBtnStyle()}>Cancel</button>
          <button type="button" data-testid="scf-routing-save" disabled={!ready} onClick={() => onSave({ pol: P, pod: D })} style={ctaStyle({ disabled: !ready })}>
            {editing >= 0 ? "Save the routing" : "Add the routing"}</button>
        </div>
        <span style={{ ...noteStyle(), color: HZ.textFaint }}>{ready ? "The server checks it again when the configuration is saved." : "Add the routing once both are ports from Port Locations."}</span>
      </div>
    </Modal>
  );
}
