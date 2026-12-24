"use strict";

// E-mails to a line agent's desk (2026-12-23, ARCHITECTURE.md §8.77): the dispute on a carrier invoice line (Freight Audit → the
// issuing agent's Accounts desk, its Equipment desk for a D&D line) and the release request (Arrival Notice → the import agent's
// Import desk). What the app fills in is a proposal: the person sees the address, can change it and the words, and presses Send. Sent
// from one of our offices' mailboxes (office_mail_settings), like every e-mail from a shipment.

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const list = v => String(v ?? "").split(/[,;]/).map(s => s.trim()).filter(Boolean);

// What's wrong with the addresses, or "".
function addressProblem(to, cc) {
  if (!to) return "Say where it goes: the agent's e-mail";
  if (!EMAIL.test(to)) return `That isn't an e-mail address: ${to}`;
  const bad = list(cc).find(e => !EMAIL.test(e));
  return bad ? `The Cc isn't an e-mail address: ${bad}` : "";
}

function createAgentMail({ query, buildMailOptions, sendViaOffice }) {
  // Sends { to, cc, subject, text } from the office's mailbox. Throws with a status the route returns.
  async function send({ officeId, officeWord = "office", to, cc, subject, text }) {
    const problem = addressProblem(String(to || "").trim(), cc);
    if (problem) throw Object.assign(new Error(problem), { status: 400 });
    if (!String(subject || "").trim()) throw Object.assign(new Error("The e-mail needs a subject"), { status: 400 });
    if (!officeId) throw Object.assign(new Error(`The shipment has no ${officeWord}: its mailbox sends this`), { status: 400 });
    const [mail] = await query("SELECT * FROM office_mail_settings WHERE office_id=$1 AND is_active=TRUE", [officeId]);
    if (!mail) throw Object.assign(new Error(`Configure the e-mail settings of the shipment's ${officeWord} first (Organization → Offices → Email Settings)`), { status: 400 });
    const opts = buildMailOptions({ from: mail.from_address, fromName: mail.from_name, to: String(to).trim(), subject: String(subject).trim(), message: String(text || "") });
    const ccList = list(cc);
    if (ccList.length) opts.cc = ccList.join(", ");
    await sendViaOffice(query, officeId, opts);
    return { to: String(to).trim(), cc: ccList.join(", "), from: mail.from_address };
  }
  return { send };
}

module.exports = createAgentMail;
module.exports.addressProblem = addressProblem;
