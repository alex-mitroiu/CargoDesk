/**
 * A carrier contract for a spec's Central shipment — the UI-suite twin of tests/helpers/contracts.mjs (validation phase 2a,
 * TKT-VP6HMB: a Central shipment needs its contract on every path). Keep the two behaviorally identical.
 *
 * ensureContract(api, { carrierCode, contractNumber, pol, pod }) yields { id, contractNumber }: that carrier's contract with
 * that number, created the first time (one leg pol → pod, valid to the end of the year after next, dangerous goods allowed),
 * reused afterwards; an expired copy is made Active again; a number another carrier already holds gets the carrier's code
 * appended (contract numbers are unique across carriers). `api` is the calling spec's own authenticated wrapper:
 * (method, path, body) => cy.request(...).
 */
export const ensureContract = (api, { carrierCode, contractNumber, pol, pod }) => {
  const today = new Date().toISOString().slice(0, 10);
  const validTo = `${new Date().getUTCFullYear() + 2}-12-31`;
  const holders = n => api("GET", `/contracts?search=${encodeURIComponent(n)}&limit=50`).then(res =>
    (Array.isArray(res.body) ? res.body : (res.body?.results ?? res.body?.contracts ?? [])).filter(c => c.contractNumber === n));
  const settle = (number, held) => {
    const mine = held.find(c => c.carrierCode === carrierCode);
    if (mine) {
      const usable = mine.status === "Active" && (!mine.validTo || mine.validTo >= today);
      if (usable && mine.dgAllowed) return cy.wrap({ id: mine.id, contractNumber: number }, { log: false });
      return api("PUT", `/contracts/${mine.id}`, { contractNumber: number, carrierCode, status: "Active",
        validFrom: mine.validFrom || "2026-01-01", validTo: usable ? mine.validTo : validTo, dgAllowed: true })
        .then(() => ({ id: mine.id, contractNumber: number }));
    }
    return api("POST", "/contracts", { contractNumber: number, carrierCode, status: "Active", validFrom: "2026-01-01", validTo, dgAllowed: true, legs: [{ pol, pod }] })
      .then(created => {
        if (created.status !== 201) throw new Error(`ensureContract: ${number} not created (${created.status}: ${JSON.stringify(created.body).slice(0, 300)})`);
        return { id: created.body.id, contractNumber: number };
      });
  };
  const first = contractNumber || `${carrierCode}-SC-TEST-${pol}-${pod}`;
  return holders(first).then(held => {
    if (held.length && !held.some(c => c.carrierCode === carrierCode)) {
      const own = `${first}-${carrierCode}`;
      return holders(own).then(h => settle(own, h));
    }
    return settle(first, held);
  });
};
