import { useState } from "react";
import { T, IMDG_CLASSES, IMDG_CLASS_VARIANT } from "../tokens";
import Badge from "../components/primitives/Badge";
import IncotermsModal from "../components/shared/IncotermsModal";
import imgQuotes from "../assets/manual/manual-quotes.png";
import imgShipmentOverview from "../assets/manual/manual-shipment-overview.png";
import imgCargoList from "../assets/manual/manual-cargo-list.png";
import imgBulkImportReview from "../assets/manual/manual-bulk-import-review.png";
import imgSchedule from "../assets/manual/manual-schedule.png";
import imgBooking from "../assets/manual/manual-booking.png";
import imgPartiesOffices from "../assets/manual/manual-parties-offices.png";
import imgReassignOffice from "../assets/manual/manual-reassign-office.png";
import imgInactiveOffices from "../assets/manual/manual-inactive-offices.png";
import imgCustoms from "../assets/manual/manual-customs.png";
import imgDocuments from "../assets/manual/manual-documents.png";
import imgMilestones from "../assets/manual/manual-milestones.png";
import imgGpOverview from "../assets/manual/manual-gp-overview.png";
import imgMultiEntityGp from "../assets/manual/manual-multi-entity-gp.png";
import imgDashboard from "../assets/manual/manual-dashboard.png";
import imgCommandCenter from "../assets/manual/manual-command-center.png";
import imgIntegrationBoard from "../assets/manual/manual-integration-board.png";
import imgMdmVessels from "../assets/manual/manual-mdm-vessels.png";
import imgDocTemplatesList from "../assets/manual/manual-doc-templates-list.png";
import imgDocTemplatesEditor from "../assets/manual/manual-doc-templates-editor.png";
import imgDocTemplatesPreview from "../assets/manual/manual-doc-templates-preview.png";

// ─── User Manual Page ─────────────────────────────────────────────────────────
// Two complementary halves, matching how the CargoDesk Field Guide itself frames the split
// (its own closing chapter says so explicitly): a WALKTHROUGH that processes one shipment
// start-to-finish in the order you'd actually do it (quote -> shipment -> cargo -> schedule ->
// booking -> parties -> customs -> documents -> tracking -> money), and a REFERENCE half
// organized by topic instead of by sequence, for looking something up once you already know
// your way around. Ported from the Field Guide artifact — not a replacement for the reference
// half, which the guide's own final chapter points back to by name.

const UserManualPage = () => {
  const [section, setSection] = useState("welcome");
  const [showIncoterms, setShowIncoterms] = useState(false);

  const WALKTHROUGH = [
    { id: "welcome",   label: "Welcome" },
    { id: "quote",     label: "1. Get a Quote" },
    { id: "shipment",  label: "2. Create the Shipment" },
    { id: "cargo",     label: "3. Add Your Cargo" },
    { id: "schedule",  label: "4. Find a Sailing" },
    { id: "booking",   label: "5. Book the Carrier" },
    { id: "parties",   label: "6. Add Parties & Offices" },
    { id: "customs",   label: "7. Handle Customs" },
    { id: "documents", label: "8. Generate Documents" },
    { id: "tracking",  label: "9. Track the Shipment" },
    { id: "money",     label: "10. Handle the Money" },
    { id: "help",      label: "Getting Help" },
  ];
  const REFERENCE = [
    { id: "freight-basics",    label: "Ocean Freight Basics" },
    { id: "si-vgm",            label: "Shipping Instructions & VGM" },
    { id: "dashboard",         label: "Dashboard" },
    { id: "command-center",    label: "Command Center" },
    { id: "integration-board", label: "Integration Board" },
    { id: "ai-agent",          label: "AI Agent" },
    { id: "mdm",               label: "Master Data" },
    { id: "ais-integration",  label: "AIS Vessel Tracking" },
    { id: "document-templates", label: "Document Templates" },
    { id: "concurrent-editing", label: "Concurrent Editing" },
    { id: "qa-export",         label: "Reproducing an Issue" },
    { id: "incoterms",         label: "Incoterms" },
    { id: "dg-classes",        label: "DG Classes ⚠" },
  ];

  const GroupLabel = ({ children }) => (
    <div style={{ fontFamily: T.mono, fontSize: 9.5, color: T.textMuted, fontWeight: 700,
      textTransform: "uppercase", letterSpacing: ".1em", padding: "16px 14px 6px" }}>{children}</div>
  );

  const SectionBtn = ({ id, label }) => (
    <button onClick={() => setSection(id)} style={{
      display: "block", width: "100%", textAlign: "left", padding: "8px 14px",
      background: section === id ? T.accentBg : "transparent",
      border: "none", borderLeft: `3px solid ${section === id ? T.accent : "transparent"}`,
      color: section === id ? T.accent : T.textMuted,
      fontFamily: T.body, fontSize: 13, fontWeight: section === id ? 600 : 400,
      cursor: "pointer", borderRadius: "0 6px 6px 0", marginBottom: 2,
    }}>{label}</button>
  );

  const H2 = ({ children }) => (
    <h2 style={{ fontFamily: T.head, fontSize: 20, fontWeight: 700, color: T.text, margin: "0 0 10px" }}>{children}</h2>
  );
  const H3 = ({ children }) => (
    <h3 style={{ fontFamily: T.head, fontSize: 15, fontWeight: 700, color: T.accent, margin: "20px 0 6px" }}>{children}</h3>
  );
  const P = ({ children }) => (
    <p style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.75, margin: "0 0 10px" }}>{children}</p>
  );
  const Tag = ({ children }) => (
    <code style={{ fontFamily: T.mono, fontSize: 12, color: T.textCode, background: T.bg,
      border: `1px solid ${T.border}`, borderRadius: 4, padding: "1px 6px" }}>{children}</code>
  );
  // Walkthrough-only primitives — a numbered step heading and a tip/warn/note callout box,
  // matching the Field Guide artifact's own visual language (stepnum badge, colored callout).
  const Dek = ({ children }) => (
    <p style={{ fontFamily: T.body, fontSize: 15, color: T.textMuted, lineHeight: 1.7, maxWidth: "62ch", margin: "0 0 26px" }}>{children}</p>
  );
  const Step = ({ n, children }) => (
    <h3 style={{ display: "flex", alignItems: "center", gap: 10, fontFamily: T.head, fontSize: 15,
      fontWeight: 800, color: T.text, margin: "28px 0 6px" }}>
      <span style={{ fontFamily: T.mono, fontSize: 12, fontWeight: 700, width: 22, height: 22, borderRadius: 6,
        background: T.accentBg, color: T.accent, display: "inline-flex", alignItems: "center",
        justifyContent: "center", flexShrink: 0 }}>{n}</span>
      {children}
    </h3>
  );
  const StepBody = ({ children }) => (
    <div style={{ marginLeft: 32 }}>{children}</div>
  );
  // A real, current screenshot of the exact screen being described — every screenshot in this
  // guide is taken live against a running example shipment, not a mockup, so what's pictured is
  // exactly what appears on screen, in the same place, with the same labels.
  const Screenshot = ({ src, alt, caption }) => (
    <figure style={{ margin: "10px 0 22px 32px", maxWidth: 760 }}>
      <img src={src} alt={alt} style={{
        width: "100%", display: "block", borderRadius: 10,
        border: `1px solid ${T.border}`, boxShadow: "0 10px 28px rgba(0,0,0,.4)",
      }} />
      {caption && (
        <figcaption style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted, marginTop: 8, lineHeight: 1.5 }}>
          {caption}
        </figcaption>
      )}
    </figure>
  );
  const Callout = ({ type = "note", children }) => {
    const v = {
      tip:  { bg: T.accentBg,  border: T.accent + "55",  color: T.accent,     icon: "💡" },
      warn: { bg: T.warningBg, border: T.warning + "55", color: T.warning,    icon: "⚠" },
      note: { bg: T.bg,        border: T.border,         color: T.textMuted,  icon: "ℹ" },
    }[type];
    return (
      <div style={{ marginLeft: 32, marginBottom: 20, padding: "12px 15px", borderRadius: 8,
        background: v.bg, border: `1px solid ${v.border}`, display: "flex", gap: 10 }}>
        <span style={{ fontSize: 14, color: v.color, flexShrink: 0, lineHeight: 1.6 }}>{v.icon}</span>
        <div style={{ fontFamily: T.body, fontSize: 13, color: T.text, lineHeight: 1.65 }}>{children}</div>
      </div>
    );
  };

  const content = {
    // ── Walkthrough ──────────────────────────────────────────────────────────
    welcome: (
      <div>
        <H2>Welcome to CargoDesk</H2>
        <Dek>CargoDesk is where you plan, book, and track ocean freight shipments — from the first
          price you quote a customer to the last invoice you reconcile. This guide walks you through
          processing one shipment from start to finish, in the order you'd actually do it.</Dek>
        <Step n={1}>Sign in</Step>
        <StepBody>
          <P>Sign in with the email and password your administrator gave you. If you ever forget
            your password, use the <strong>Forgot password?</strong> link on the sign-in screen —
            don't ask a colleague to share theirs.</P>
          <P>CargoDesk remembers that you're signed in. If it can't reach its server when you open it (a restart, say),
            you stay signed in: it shows <strong>Reaching the server…</strong>, then <strong>Cannot reach the API
            server</strong>, and opens the page you were on by itself as soon as the server answers.</P>
        </StepBody>
        <Step n={2}>Get your bearings</Step>
        <StepBody>
          <P>Once you're in, the sidebar on the left is where every chapter in this guide begins:</P>
          <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><Tag>Quotes</Tag> — price a shipment for a customer before it's booked (Chapter 1)</li>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><Tag>Shipments</Tag> — every shipment you've created or are working on (Chapter 2 onward)</li>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><Tag>Dashboard</Tag> — how much container space you've used against what carriers gave you</li>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><Tag>Integration Board</Tag> — the internal task board the CargoDesk team uses, not customer-facing</li>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><Tag>Schedule Search</Tag> — a standalone sailing lookup, outside of any one shipment</li>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><Tag>AI Assistant</Tag> — ask it about any shipment, contract, or allocation in plain English (Getting Help)</li>
          </ul>
          <P>The home screen itself is worth a glance every morning: it shows your fleet-wide shipment
            counts, overdue milestones, and departures coming up in the next 7 days.</P>
        </StepBody>
        <Callout type="tip"><strong>This guide follows one shipment</strong> from a quote all the way to a
          reconciled invoice — the same order you'd work it in real life. Skip ahead to whichever chapter
          matches where your own shipment actually is.</Callout>
      </div>
    ),
    quote: (
      <div>
        <H2>1. Get a Quote</H2>
        <Dek>Not every shipment starts here — if you already know exactly what you're booking, skip
          straight to Chapter 2. But if a customer has asked "how much to ship 2 containers to New
          York," a <strong>Quote</strong> is where you answer that without committing to a real,
          numbered shipment yet. (An even earlier, less-committed stage — <Tag>Opportunities</Tag> —
          exists for tracking a lead before it's even worth pricing; converting a Qualified
          Opportunity creates a Draft quote pre-filled with its customer/route and a starting price
          line, with a link back to the Opportunity it came from.)</Dek>
        <Screenshot src={imgQuotes} alt="The Quotes list page" caption="The Quotes list — every quote you've priced, with its route, carrier, valid-until date, and status at a glance. '+ New Quote' is top right." />
        <Step n={1}>Open Quotes and start a new one</Step>
        <StepBody>
          <P>Click <Tag>Quotes</Tag> in the sidebar, then <Tag>+ New Quote</Tag>. Fill in the customer,
            route (POL/POD), cargo basics, and — if you already know it — the carrier.</P>
        </StepBody>
        <Step n={2}>Price it</Step>
        <StepBody>
          <P>You have two ways to fill in the <Tag>Quote Lines</Tag> table at the bottom:</P>
          <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}>Type each charge in yourself — a service code like <Tag>OF</Tag> for Ocean Freight, a description, and a rate.</li>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}>Click <Tag>Find Matching Contracts</Tag> to pull rates from a contract already on file for that route and carrier, then adjust them — the contract rate is usually your cost, so add your margin before saving.</li>
          </ul>
          <P>Set a <Tag>Valid Until</Tag> date too — a quote needs one before you can send it, since
            an open-ended price isn't a real offer.</P>
        </StepBody>
        <Step n={3}>Send it, then track the answer</Step>
        <StepBody>
          <P>Save the quote — it starts as a <Badge variant="default">Draft</Badge>, which you can
            still edit freely. Once it's ready, send it to the customer; it locks and moves to{" "}
            <Badge variant="warning">Sent</Badge>. When they get back to you, mark it{" "}
            <Badge variant="success">Accepted</Badge> or <Badge variant="danger">Declined</Badge> —
            a <Badge variant="warning">Sent</Badge> quote left untouched past its Valid Until date
            expires on its own, with a heads-up in the notification bell a few days ahead of time
            so it doesn't catch you by surprise.</P>
        </StepBody>
        <Step n={4}>Fill in Consignee, Principal, and Notify Party too</Step>
        <StepBody>
          <P>If you already know them at quoting time, set the <Tag>Consignee</Tag>,{" "}
            <Tag>Principal</Tag>, and <Tag>Notify Party</Tag> fields on the quote itself, alongside
            Declared Value and Freight Terms — all of these carry straight through to the shipment
            on conversion, the same way the customer already did.</P>
        </StepBody>
        <Step n={5}>Bought on a carrier's spot offer? Put it on the quote</Step>
        <StepBody>
          <P>When there's no contract for the move, you buy space at the carrier's <strong>spot</strong> price
            — a quote from its pricing desk (a <em>classic quote</em>, valid days or weeks) or an instant
            offer from its online tool (a <em>digital spot</em> offer such as Maersk Spot, Hapag-Lloyd Quick
            Quotes Spot or CMA CGM SpotOn, valid only hours and priced per departure). In the quote, click{" "}
            <Tag>＋ Add spot offer</Tag> and either:</P>
          <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Type it in</strong> — the carrier's quotation number, until when it can be booked, when the price locks, each charge (per container or per B/L, in the price or <em>subject to</em> at shipment) and the penalty terms (cancellation, no-show, amendment fees).</li>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Pick an existing offer</strong> someone already entered for this carrier and route.</li>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Get offers from the carrier</strong> — one priced offer per departure, straight from the carrier (or CargoDesk's demo carrier, marked DEMO CARRIER, where the carrier isn't connected yet).</li>
          </ul>
          <P>The quote then shows <strong>Buy</strong> (the offer), <strong>Sell</strong> (your quote lines) and the{" "}
            <strong>Margin</strong>. If a <Tag>Margin Rule</Tag> covers this customer and lane (Master Data),
            it appears too: <Tag>Apply to the sell lines</Tag> prices your lines from the offer plus the
            rule, and a margin under the rule's minimum turns red. You can still send it — the History
            records that it went out below the minimum. While the offer is on the quote, the carrier and
            route follow it.</P>
        </StepBody>
        <Step n={6}>Convert it to a real shipment</Step>
        <StepBody>
          <P>Once a quote is <Badge variant="success">Accepted</Badge>, click{" "}
            <Tag>Convert to Shipment</Tag>. CargoDesk creates a real, numbered shipment and carries
            everything the quote captured straight in — your quoted price as the SELL side of its
            cost lines, every party you set, Declared Value, Freight Terms, and even real{" "}
            <Tag>Cargo</Tag> containers built from the quote's own per-container line items (e.g.
            two <Tag>40HC</Tag> lines at the same type become two real containers, not four —
            CargoDesk recognizes they're describing the same physical boxes). You don't re-type
            anything.</P>
          <P>A shipment needs a little more than a quote: its consignee, Incoterm, commodity, carrier and
            both managing offices. <Tag>Convert to Shipment</Tag> opens a dialog that ticks what the quote
            already gives and asks only for what it lacks; <Tag>Convert to shipment</Tag> stays grey until
            the line beside it no longer says <Tag>Still needed</Tag>. When the quote names no principal, the
            principal follows the Incoterm (the shipper under CIF, the consignee under FOB). The export and
            import offices fill themselves from the ports; when no office fits, the dialog asks you to pick
            one. What you fill in goes on the shipment only: the quote stays as the customer accepted it,
            and the shipment's History lists what was filled in. Then <Tag>Open SHP-…</Tag> takes you to
            the new shipment.</P>
        </StepBody>
        <Callout type="note">A quote's price doesn't have to match what you eventually pay the
          carrier. When the shipment converts, the SELL side comes from your quote and the BUY side
          comes from the actual contract, or from the spot offer the quote was bought on (the shipment
          then books with the offer's quotation number) — CargoDesk keeps them independent so your
          margin stays visible.</Callout>
      </div>
    ),
    shipment: (
      <div>
        <H2>2. Create the Shipment</H2>
        <Dek>A shipment is the one record everything else in this guide hangs off — cargo, booking,
          parties, documents, and money all attach to it.</Dek>
        <Step n={1}>Starting from an accepted quote</Step>
        <StepBody>
          <P>If you followed Chapter 1, you already have one — <Tag>Convert to Shipment</Tag> did
            this for you. Skip to Step 3.</P>
        </StepBody>
        <Step n={2}>Starting from scratch</Step>
        <StepBody>
          <P>From <Tag>Shipments</Tag>, click <Tag>+ New Shipment</Tag>. A shipment needs its Port of Loading
            and Port of Discharge, the carrier, the contract type (for <Tag>Central</Tag>, the contract itself),
            the shipper, consignee and principal, the Incoterm and the commodity. The vessel, voyage, booking
            reference and B/L number can come later. If the ETA is before the ETD, or the cargo is ready after
            the ETD, the shipment isn't saved, and CargoDesk tells you why.</P>
          <P>The same rules apply to every later change, whichever page you're on. If an older shipment is missing
            something, CargoDesk lists what is missing and on which page. Any save that fixes one of those
            problems goes through, so you can fix them one page at a time. Other changes wait until it's complete.
            Cancelling a shipment always works.</P>
          <P>The <strong>Export</strong> and <strong>Import Managing Office</strong> fill themselves once the
            ports are in: the office at the port of loading (or discharge), otherwise the one in that
            port's country. Each shows <Tag>AUTO</Tag> and the reason underneath. If two offices fit and
            neither is yours, the field says so and you choose. Click an office to search for a different
            one; the offices that fit the route come first, marked <Tag>FITS</Tag>. Your pick stays when
            the ports change, and <Tag>Use automatic</Tag> goes back to the automatic one. If neither office
            is yours, your office becomes the shipment's controlling office, so you still see the shipment.</P>
        </StepBody>
        <Step n={3}>Know your shipment's home screen</Step>
        <StepBody>
          <P>Whichever path you took, you'll land on the shipment's <Tag>Overview</Tag> page. This
            is your dashboard for this one shipment — a persistent header up top shows route,
            carrier, and status on every sub-page you visit from here.</P>
        </StepBody>
        <Callout type="tip">Notice the sidebar below the shipment header — <Tag>Cargo</Tag>,{" "}
          <Tag>Contracts & Schedules</Tag>, <Tag>Carrier Booking</Tag>, <Tag>Parties & Offices</Tag>,{" "}
          <Tag>Documents</Tag>, and more all live there. The rest of this guide walks through them in
          the order that actually unblocks each other.</Callout>
        <Step n={4}>Move through it with »</Step>
        <StepBody>
          <P>A bar runs down the right edge of every shipment page, with <Tag>»</Tag> and the name of the
            next page written down it. Click it, or press <Tag>Alt</Tag> + <Tag>→</Tag>, to save what this
            page has unsaved and open the next item in the sidebar, in the sidebar's own order. Nothing is
            skipped: read-only pages, and pages locked until something else is set, are stops too.</P>
          <P>If something can't be saved, for example a container form with fields still missing, you stay
            where you are: the bar flashes red and a message says what to fix. While a dialog is open,
            close it first. On the last item in the sidebar there's no bar.</P>
          <P>Every other way off the page works the same: the sidebar, the browser's Back and Forward, the
            command palette and <Tag>Sign Out</Tag> save what you changed first, or keep you on the page and
            say what to fix. A form you opened and didn't touch never holds you up. Closing or reloading the
            tab can't wait for a save, so the browser asks before it drops unsaved changes.</P>
          <P>That includes the <Tag>New Shipment</Tag> and <Tag>Edit Shipment</Tag> form: a complete form is saved
            on the way out; one with fields missing keeps you there and names them. To drop your changes, press
            <Tag>Cancel</Tag>. Leaving never does anything final for you: posting, reversing, issuing, releasing
            or voiding always waits for your own click.</P>
          <P>A shipment saved before today's rules may not pass them all. When you open one of its pages, a red box
            under the header says what no longer passes there, such as a missing shipper or an export office that has
            been closed. The field itself is outlined in red with the reason under it. Click a line to jump to the field;
            "Also on other pages" opens the page that fixes the rest. Once you fix the last one, the box says so. If a save
            is refused because the shipment has problems elsewhere, the box lists them all, each with a link to fix it
            there: a save that fixes one of them always goes through.</P>
          <P>You don't have to open a shipment to hear about it. When something it relies on changes, such as its export
            office being deactivated, the Charge Codes list changing, or the carrier sending a time that no longer fits
            the route, CargoDesk checks it again in the background. The bell's <strong>Needs a fix</strong> then lists
            the shipments you can see that need it, with what happened, who did it and when; click one to open the page
            at the field. The shipment header shows <Tag>! 1 TO FIX</Tag> (or how many there are); click it to go to the
            first one. Both go as soon as the shipment passes again. Problems an old shipment already had show when you
            open it, not in the bell.</P>
          <P>When CargoDesk signs you out after a while without activity, it saves what can be saved first.
            Anything that can't be saved (a form with a field still wrong) is discarded: nothing is kept on the
            computer. The sign-in page says what was discarded, so you know what to enter again.</P>
        </StepBody>
        <Step n={5}>Leave a message on the shipment</Step>
        <StepBody>
          <P>The envelope icon at the top right of the shipment header opens <Tag>Messages</Tag>: notes on
            this shipment for everyone who can open it, for example "Customer asks to hold the booking until
            Friday". A number on the envelope counts the messages posted since you last opened them on this
            computer.</P>
          <P>Type in the box at the bottom (15 to 500 characters) and click <Tag>Post</Tag>, or press{" "}
            <Tag>Ctrl</Tag> + <Tag>Enter</Tag>. Each message shows who posted it, their role and when, and
            appears at once for anyone with the panel open. <Tag>Oldest first</Tag> switches the order. A
            message can't be edited or deleted once posted, and Messages stay open on a Completed or
            Cancelled shipment. CargoDesk posts some itself, signed System, for example when a booking
            skips its space configuration.</P>
        </StepBody>
        <Screenshot src={imgShipmentOverview} alt="A shipment's Overview page" caption="A shipment's Overview page. The header bar at the top — route, ETD/ETA, vessel, shipper/consignee — stays visible on every page you navigate to for this shipment, so you never lose that context." />
      </div>
    ),
    cargo: (
      <div>
        <H2>3. Add Your Cargo</H2>
        <Dek>Before you can book a carrier or price anything properly, CargoDesk needs to know what's
          actually moving. If you only have one or two containers, type them in by hand. If you have
          a whole spreadsheet of them already, skip straight to Step 3 and import it instead.</Dek>
        <Step n={1}>Add a container by hand</Step>
        <StepBody>
          <P>Open <Tag>Cargo</Tag> in the shipment's sidebar and click <Tag>+ Add Container</Tag>.
            Give it a container number and an equipment type. Each type shows its ISO 6346 code first
            (45G1 for a 40ft high cube, L5G1 for a 45ft high cube, 22R1 for a 20ft reefer) — the code the
            carrier, the VGM and the B/L use — with CargoDesk's own code (40HC) beside it. 20ft is 1 TEU;
            40ft and 45ft are 2.</P>
          <P>Add its seals under <Tag>Seals</Tag>: each number with who applied it (carrier, shipper,
            customs or veterinary). <Tag>＋ Add seal</Tag> adds another, for example when customs reseal a
            container after an inspection. The Shipping Instructions, the VGM and the B/L list every
            seal.</P>
        </StepBody>
        <Step n={2}>Describe what's inside</Step>
        <StepBody>
          <P>Click into a container and add the cargo itself — pallets, boxes, or crates, each with
            a description, quantity, and (once you know it) a declared value. This is also where
            you flag a container as Dangerous Goods and set its IMDG class if it needs one. A
            booking request for dangerous goods also needs each DG container's UN number, proper
            shipping name and gross weight, and the shipper's 24-hour emergency contact; the
            request is refused, saying what's missing, until they're there. The contact is the
            shipper's own: open the shipper under <Tag>Customers</Tag>, and on <Tag>Profile</Tag> tick{" "}
            <em>Ships dangerous goods</em>, then give the contact and its 24-hour phone, and the
            provider (e.g. CHEMTREC) and the shipper's reference with it if it has one. The Dangerous
            Goods Declaration (DG01) prints the same contact.</P>
          <P>Under the UN number, <strong>IMDG facts the carrier is told</strong> holds the packing group,
            flash point, EmS, subsidiary risk and, for an N.O.S. entry, the technical name. Below them
            are nine questions the carrier must have answered (marine pollutant, limited quantity,
            waste and six more). Each starts at <em>Not stated</em>. The booking request is refused
            until all nine have a Yes or No; nothing is guessed as "no". The line at the bottom says what
            the booking would do now. A missing flash point for class 3, or a missing packing group, is
            a warning when the request is sent, not a refusal. DG01 prints all of it.</P>
          <P><strong>Whose container</strong> is the carrier's unless you pick <em>Shipper-owned (SOC)</em>; then give its{" "}
            <Tag>Tare weight (kg)</Tag>. The carrier books a shipper-owned container on its own line, with its number and
            tare, and the request is refused without the tare. A reefer is <em>Operating</em> or{" "}
            <em>Non-operating (as a dry box)</em>: a non-operating one is booked on its own line with no temperature. Under an
            operating reefer's set temperature, <strong>More reefer settings</strong> takes the humidity, the air exchange
            (m³/h or ft³/h), O₂ and CO₂ (which ask the carrier for a controlled atmosphere), and six settings to tick: vents
            open, drain holes open, genset, pre-cool before release, cold treatment and bulb mode. Only what you fill in or
            tick is sent, and only with the set temperature: settings without one stop the booking request, and the panel
            says so.</P>
          <Screenshot src={imgCargoList} alt="The Cargo page showing a container tree" caption="The Cargo page — every container on the shipment on the left, its own cargo breakdown underneath it. Both '+ Add Container' and '⬆ Import Containers' sit right above the list." />
        </StepBody>
        <Step n={3}>Or import a whole spreadsheet at once</Step>
        <StepBody>
          <P>Got 20 containers already sitting in a spreadsheet? Don't type them in one at a time —
            click <Tag>⬆ Import Containers</Tag> instead, right next to <Tag>+ Add Container</Tag>.</P>
          <P>The very first time, click <Tag>Download Template</Tag>. It's a real Excel file with
            dropdown lists built in for the fields that need to match CargoDesk exactly (container
            type, Yes/No for Dangerous Goods, IMDG class) — so most typos get caught by Excel itself,
            before you ever upload anything.</P>
          <P>Fill in one row per container, save the file, and upload it back in the same window.
            CargoDesk reads every row and shows you a review screen before anything is actually
            created — nothing is added to the shipment until you say so.</P>
          <Screenshot src={imgBulkImportReview} alt="The bulk import review screen showing one valid row and one flagged error" caption="The review screen after uploading a file. Row 3 is clean and ready (green check). Row 4 has a typo in its container type code — CargoDesk caught it, explains exactly what's wrong, and lets you fix it right there without re-uploading the whole file." />
        </StepBody>
        <Step n={4}>Fix anything flagged, then import</Step>
        <StepBody>
          <P>Any row with a problem is called out in plain language — a container type code that
            doesn't exist, a weight that isn't a number, a Dangerous Goods row missing its IMDG
            class. Correct it directly in the review screen (no need to touch the spreadsheet again)
            and click <Tag>Re-check</Tag>. Once every row is clean, <Tag>Import N Containers</Tag>
            creates them all in one go.</P>
        </StepBody>
        <Callout type="note"><strong>The same order again?</strong> The <Tag>Copy shipment…</Tag> icon in the shipment's header (or{" "}
          <Tag>Copy…</Tag> in the Shipments list's row menu) makes a new shipment from this one, up to 10 at once. It always takes
          the parties, the route and carrier, the Incoterm and commodity, the offices and the contract; tick whether the containers
          (without numbers, seals or weights) and the services come too. Dates, the sailing, the booking, documents, the space
          configuration and charges entered by hand stay behind. A completed shipment can be copied. The copy opens on{" "}
          <Tag>Contracts & Schedules</Tag> to pick its sailing.</Callout>
        <Callout type="note"><strong>Not all on one sailing?</strong> <Tag>Split shipment…</Tag> above the containers moves
          some of them to a part of their own: a new shipment linked to this one ("Part 2 of SHP-…"), with its own booking and
          documents. Tick the containers that move, choose the sailing (the same one, the carrier's next one, or pick it later),
          and read <strong>What happens</strong> before you split: what the new part copies, what this shipment keeps, what to
          tell the carrier, and the charges entered by hand that stay here. A container already picked up, or whose VGM went to
          the carrier, can't move (its row says why). The header then links every part of the order. When the carrier confirms
          fewer containers than you asked for, <Tag>Book the other N separately</Tag> on Carrier Booking opens the same split.
          Changed your mind, or the carrier found room after all? On the part, <Tag>Put back into SHP-…</Tag> in the header
          returns its containers: the carrier is told first (the first shipment's booking is updated, or amended if confirmed),
          the part's booking is cancelled once the carrier confirms, and the part becomes Cancelled. If the carrier declines,
          nothing moves.</Callout>
        <Callout type="note"><strong>TEU is calculated for you.</strong> A 20-foot container counts
          as 1 TEU, a 40-foot as 2 — the total rolls up automatically to the shipment header and the
          Dashboard the moment a container is saved, whether you typed it in or imported it.</Callout>
      </div>
    ),
    schedule: (
      <div>
        <H2>4. Find a Sailing</H2>
        <Dek>Before CargoDesk will let you book a carrier, it needs to know <em>which</em> sailing
          you're on — vessel, voyage, and dates.</Dek>
        <Step n={1}>Add a route leg</Step>
        <StepBody>
          <P>Open <Tag>Booking & Routing → Contracts & Schedules</Tag> in the sidebar. The page opens
            on the route: a globe with the lane, the transit time, the sea legs and where the cargo
            transships, and the main vessel. Its header is the new one, for now on this page only: the
            port of loading with its ETD and the port of discharge with its ETA (ATD and ATA once the
            carrier or AIS reports them), the transshipment ports and transit time under the route, the
            DG class and what it means when a container carries dangerous goods, the days to arrival and
            the containers (2×40HC), and under it the Principal, Shipper, Consignee, Incoterm, carrier,
            main vessel, voyage and service. <Tag>Add Sailing</Tag> and <Tag>History</Tag> sit under the
            route legs; a shipment with no route yet opens with one blank leg to fill in. Under it, the <strong>Route legs</strong> card shows the legs
            one under the other: the main vessel and its feeders, planned or sailed, and whether each leg
            starts where the previous one ended.</P>
          <P>The routing is configured here, now and whenever it changes later. Click{" "}
            <Tag>✎ Edit route</Tag> to open the route table: <Tag>+ Add leg</Tag>, change a port, a date,
            the carrier, vessel or voyage, or select a leg and remove it. A shipment with no legs opens
            straight in the table. Under it, the checks Save runs show as you type, each with ✓ or !: a
            port of loading and discharge on every sea leg, legs that meet end to end, dates in order, and
            a carrier wherever a leg has a vessel. A pick-up always comes before the sea legs and a delivery
            after them, and no leg can leave before the one before it: a pick-up dated after the sailing's
            ETD shows ! until you correct it, and Save refuses the route until then. <Tag>Save route</Tag> keeps the changes;{" "}
            <Tag>Discard</Tag> drops them. For a straightforward port-to-port move, one SEA leg from your
            POL to your POD is all you need. The server holds every change of the route to the same checks,
            removing a leg included: a change that fixes one of the route's problems always saves, and on a
            route that already has problems, other changes wait until one is fixed.</P>
          <P>A change the table can't take, such as a second Carrier's Haulage leg on the pick-up, opens a
            dialog that says what's wrong and what the order should be; the leg keeps what it had. If the
            route no longer fits the shipment's contract (other ports, another carrier, or haulage the
            contract doesn't offer), <Tag>Save route</Tag> tells you before saving:{" "}
            <Tag>Save and remove the contract</Tag> saves the route and takes the contract off, and with it its
            space. The contract type becomes <Tag>Pending</Tag> (no contract decided yet). A banner at the top
            of Contracts &amp; Schedules then says why the contract came off, who saved it and when, for
            everyone who opens the shipment: <Tag>Pick a contract that fits</Tag> goes straight to the
            contract search, and <Tag>Make it SPOT</Tag> opens the SPOT form. The banner can't be closed; it
            goes once a contract is picked or the type is SPOT or Customer Own. The same banner appears when
            the cargo-ready date moves past the ETD, or when an escalation rebooks the shipment with another
            carrier. <Tag>Back</Tag> leaves everything as it was.
            If the carrier already has the booking on that contract (sent or confirmed), the contract stays
            and the route can't be saved until you ask the carrier to amend the booking (Booking &amp; Review).</P>
          <P>On a Central shipment, <Tag>Change Contract</Tag> picks the contract and its space. When
            the trade lane is steered (Master Data → Lane Steering), <strong>Where to book</strong> opens
            instead (with no contract yet, the Lane steering block has its own <Tag>Where to book</Tag> button; the
            New Shipment form's contract step opens the same pop-up). It lists each carrier option in order, with
            its space configuration (a bar: confirmed, pending, the overbooking zone) and the <strong>buy price
            for this shipment's own containers</strong> (<Tag>Lines</Tag> shows how it adds up; the lowest is
            marked best rate). An option is the <Tag>steering pick</Tag>, in its <Tag>overbooking</Tag>,{" "}
            <Tag>full</Tag>, <Tag>can't be booked</Tag> (its contract has no price for one of your container
            types, for example no 20DC rate) or skipped with the reason. The pick, the first option with room
            for the whole shipment, is already chosen; <Tag>Book on …</Tag> books it.</P>
          <P>Choosing a lower option while a higher one has space asks for a reason (a list from Master
            Data → Reason Codes; <em>Other</em> needs a few words). You can still book it: the reason is
            saved on the shipment, its History says <em>Booked out of order</em>, and the Contract area
            shows the verdict (for example <Tag>#2 of 3 · out of order</Tag>). Booking the first option
            while it is full isn't against the steering.</P>
          <P><strong>The overbooking.</strong> Booking into a space configuration's overbooking needs nothing
            more: History notes it. Past the overbooking, or past the space when overbooking is off, a pop-up
            says the carrier may reject the booking, with the figures; <Tag>Book anyway</Tag> books it (History:{" "}
            <em>Space overage</em>) and <Tag>Send Booking Request</Tag> shows the same warning again while the
            shipment is still over. Nothing is ever blocked.</P>
          <P><strong>Without the steering.</strong> <Tag>Don't use the steering: search contracts…</Tag> asks
            why, then opens the contract search: every contract that fits the route, the date and the cargo,
            the steered ones too, each priced for your containers. A contract taken from there is booked{" "}
            <em>unsteered</em>: it counts against no space configuration, History says <em>Booked without
            steering</em> and the Lane steering block shows <Tag>booked unsteered · not counted</Tag>.{" "}
            <Tag>Book on #1 instead</Tag> on the verdict line goes back to Where to book.</P>
          <P><strong>The contract lookup.</strong> Where no steering line covers the lane, picking a Central
            contract opens one table: a row per contract number with how many routings it has (<em>2 of 3
            routings fit</em> when only some fit your shipment), the carrier, the named account (marked{" "}
            <em>Not this shipment's principal</em> when it is someone else's), the commodity, the services, the
            validity, the ocean freight rate for each of your container types, the reference, the{" "}
            <strong>best buy rate</strong> for your containers (cheapest first; <Tag>Best rate</Tag> on the
            cheapest) and the space a configuration still has (<strong>Remaining</strong>). Open a row to see its
            references and route lines (pick-up, port of loading, transshipment ports, port of discharge,
            delivery) and press <Tag>Use this routing</Tag>, then <Tag>Confirm selection</Tag>. A routing with a
            space configuration books into it; when your shipment doesn't fit, you see the carrier-may-reject
            warning first, and a full reference names another under the same contract number that fits. Picking a
            contract with no configuration while another row still has room asks why (a reason from Master Data →
            Reason Codes). The search after <Tag>Don't use the steering</Tag> is the same table without the space
            column.</P>
          <P>The Contract card names the contract, its validity and terms; the charges are on Cost
            Entry, not here. When the shipment's lane has a <strong>Lane steering</strong> line, the card
            lists its options in order, each with its space this week (or for the period): the{" "}
            <strong>total</strong>, how much is <strong>used</strong> (confirmed by the carrier), how much
            is <strong>pending</strong> (awaiting the carrier's answer, or not booked yet) and what{" "}
            <strong>remains</strong>, with the option your shipment is booked on in green and your
            shipment's share under it. A shipment booked off the steering says so, with the reason, and
            offers <Tag>Book on #1 instead</Tag>. Without a steering line, the card shows the space the
            shipment books against, with the same figures.</P>
        </StepBody>
        <Step n={2}>Search for a sailing and apply it</Step>
        <StepBody>
          <P>With a leg in place, <Tag>Add Sailing</Tag> becomes available. Search by the leg's own
            route and pick a real sailing — vessel, voyage, and ETD/ETA all copy onto the leg in one
            click.</P>
          <P>A sailing that transships is listed under its <strong>main vessel</strong> — the leg with
            the longest transit, marked <Tag>MAIN</Tag> — with every leg underneath in order (feeder,
            main, feeder). Picking it creates one sea leg per leg, and the shipment's vessel becomes the
            main one.</P>
        </StepBody>
        <Step n={3}>On a SPOT shipment: the spot offer</Step>
        <StepBody>
          <P>A shipment on <Tag>SPOT</Tag> shows a <strong>Spot offer</strong> section under its
            contract. Add the carrier's offer there (type it in, pick one, or get offers from the
            carrier) and the shipment books with its quotation number, its charges become the
            shipment's BUY cost lines, and its validity and penalty terms stay in view. In the sailing
            picker, each departure then shows the carrier's spot price: <Tag>Sailing + offer</Tag> takes
            that departure and its offer together when you save the route.</P>
        </StepBody>
        <Callout type="warn"><strong>This is a hard gate, not a suggestion.</strong> If you jump
          straight to Carrier Booking without a contract and a schedule both in place, CargoDesk
          blocks you outright and sends you back here to finish first.</Callout>
        <Screenshot src={imgSchedule} alt="The Contracts & Schedules page: the route on a globe and its legs" caption="Contracts & Schedules: Rotterdam to New York via Antwerp, 19 days. The Route legs card shows the feeder and the main vessel; ✎ Edit route opens the table where the routing is changed." />
      </div>
    ),
    booking: (
      <div>
        <H2>5. Book the Carrier</H2>
        <Dek>With cargo and a sailing both in place, you're ready to actually reserve space with the
          carrier.</Dek>
        <Step n={1}>What you'll see if you're not ready yet</Step>
        <StepBody>
          <P>Open <Tag>Booking & Routing → Carrier Booking</Tag>. If Chapter 4 isn't done yet, this
            page tells you exactly what's missing — "This shipment doesn't have a contract or a
            schedule assigned yet" — rather than letting you send an incomplete request.</P>
        </StepBody>
        <Step n={2}>Send the booking request</Step>
        <StepBody>
          <P>Before you send it, check <Tag>Payment terms (CPI)</Tag>. For each group of charges (origin haulage, port
            and other charges; the ocean freight; destination port, haulage and other charges) it says whether it is{" "}
            <strong>Prepaid</strong> or <strong>Collect</strong>, which of the shipment's offices is responsible for it, and
            who it is billed to. The Incoterm fills it in: under FOB the origin charges are Prepaid and billed to the shipper,
            the freight and destination charges Collect and billed to the buyer. As OCC/BK you can change any row and
            press <Tag>Save payment terms</Tag>; the box beside it shows what goes to the carrier.{" "}
            <Tag>Costs and charges</Tag> lists every cost and charge with its office: pick a side (Origin or Destination)
            for a charge such as Haulage or Customs, or move a single line to another office. From then on each line counts
            for its office's legal entity, and invoices are made per issuing office and billed party (the shipment's billing
            office, if it has one, issues them all). Each line's own Prepaid or Collect follows its group too: Cost Entry
            shows it read-only. Charges already on a confirmed invoice keep their mark and office, and a draft invoice
            made before a change has to be generated again. Until someone saves the terms, the ocean freight follows the
            shipment's <strong>Freight Terms</strong> (Prepaid or Collect, set on <Tag>Conditions</Tag>) and every other
            group follows the Incoterm; the booking card says so, and each row says where its term comes from. Sending the
            booking saves them exactly as shown (a request CargoDesk refuses, say for a missing dangerous goods detail,
            saves nothing). On a new shipment or quote, Freight Terms follows the Incoterm until you pick it yourself: Collect
            under EXW, FCA, FAS and FOB, Prepaid under the C and D terms.</P>
          <P><Tag>Transport document and loading</Tag> states what the carrier should know before it drafts its B/L: a bill
            of lading or a sea waybill, how many originals, the place of issue (a UN/LOCODE or a country code;{" "}
            <Tag>Use the port of loading</Tag> fills it), whether partial loading is allowed, and customs references
            (type, country and number, e.g. a UCR or an MRN). Each one is optional: what you leave as <em>Not stated</em> isn't
            sent at all. A choice saves as soon as you click it, a typed value when you leave the field, and the box under
            them shows exactly what goes into the request. Once the booking has gone, a change here reaches the carrier with the next
            update (<Tag>Booking & Review</Tag> → <Tag>Send update to carrier</Tag>), and the section says so. The request also carries the shipper's and the consignee's
            address, contact, registration numbers (LEI, DUNS, EORI, VAT…) from their customer profiles, the cargo
            descriptions for a FAK shipment, and the shipment's own number as a reference. If our account number at the
            carrier or the carrier office's contact is missing, the request still goes, and CargoDesk tells you what it
            left out.</P>
          <P>The page reads top to bottom: the booking with the carrier (its answer, the references, Freight Terms), the{" "}
            <Tag>Carrier offices</Tag>, the <Tag>Payment terms (CPI)</Tag>, the contract, then the booking request with{" "}
            <Tag>Send Booking Request</Tag>; the pills at the top jump to each. Click the arrow beside{" "}
            <Tag>Carrier offices</Tag> or <Tag>Payment terms (CPI)</Tag> to fold it: the offices then read as one line (a
            missing one in orange), and the payment terms keep their status, one line per group of charges and the Save
            button. Each section stays the way you left it, in your browser; a pill opens a folded one.</P>
          <P>Once a schedule's attached, this page turns into a real form. Click{" "}
            <Tag>Send Booking Request</Tag> to transmit it to the carrier as a standard{" "}
            <strong>DCSA</strong> booking message, with its own outbound record you can review later.
            A carrier that isn't connected yet is played by CargoDesk's built-in{" "}
            <strong>demo carrier</strong> (marked DEMO CARRIER). A SPOT shipment's booking carries its
            spot offer's quotation number; an expired digital offer can't be sent — replace it first.</P>
          <P>If the carrier collects the containers at the shipper's door (on <Tag>Contracts &amp; Schedules</Tag>, a{" "}
            <strong>Carrier's Haulage</strong> pick-up leg from a <strong>Door</strong> or from GPS coordinates), the booking
            tells it where: the shipper's name, address and a contact from its customer profile (an Operations contact first;
            for GPS coordinates, the leg's point), and, when the{" "}
            <Tag>Loading</Tag> service has planned times, when the containers should be at the door. A Carrier's Haulage
            delivery leg to a door does the same with the consignee's address. With Merchant's Haulage the carrier gets no
            address: the trucker you choose gets it from the Pickup or Delivery service. A profile without an address (or, for a classified location, its GPS coordinates) or without a phone
            or e-mail stops the request, saying what to add.</P>
          <P>When the goods are collected somewhere else (a supplier's plant, a cold store, a 3PL warehouse), name that place
            in <Tag>Pick up at</Tag> under the Pick-up leg (<Tag>Deliver at</Tag> under a Delivery leg to a door): any customer
            profile. The carrier gets that company's name and address as the place of receipt and where the containers are
            positioned; the shipper keeps its own details. The DCSA booking has no contact for a place, so the carrier calls
            the shipper. A door whose country differs from the address sent stops the request; a different town is only a
            warning, since a port code often names the nearest town. A carrier's pick-up from an inland terminal, container
            yard or CFS goes as the place of receipt too.</P>
          <P>The booking also tells the carrier the notify party (and the Also Notify Party from Parties &amp; Offices), the
            named account of the contract you book on, each container type's volume and HS codes, the packages' Schedule B
            numbers and whether an export licence is needed (from the AES fields on Cargo), how the carrier's own haulage moves
            (the leg's Movement by: truck, rail or barge) and, for a sailing picked from the carrier's own schedules, its
            routing. Fill those in where they are and they go; nothing is sent for what's empty.</P>
          <P>In <Tag>Transport document and loading</Tag> you can also say:</P>
          <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}>whether <em>another equipment type is fine</em>;</li>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}>when the goods <em>must arrive between</em> (not
              sent with a sailing picked from the carrier's schedules, since its routing already fixes the arrival);</li>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}>the shipper's and the consignee's purchase order numbers;</li>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}>an <Tag>Electronic B/L platform</Tag> with our ID on it.</li>
          </ul>
          <P>The platform goes with the Shipping Instructions, as one original; the booking itself only names us as the party
            the B/L is issued to. When the Pickup service has an empty pick-up stop at a depot, that depot goes to the
            carrier for each container type. On a contract, <Tag>Signed by (our legal entity)</Tag> names who signed it
            with the carrier: the booking sends it as the contract's owner next to the contract number.</P>
          <P>With <strong>Merchant's Haulage</strong>, plan the trucker's run on <Tag>Export Services → Pickup</Tag> (or{" "}
            <Tag>Import Services → Delivery</Tag>). Click <Tag>Add the usual stops</Tag> (the empty depot, the shipper's door, the
            terminal; on import the terminal, the consignee's door, the empty depot), pick each place (a terminal or depot from
            Master Data → Facilities, a customer, or a GPS point), and type when each container should be at each stop. The
            carrier's cut-offs are shown above, and each container's checks say how far its gate-in is from the CY cut-off (and,
            for a container weighed on the way, the VGM cut-off). <Tag>Generate Pickup Plan</Tag> prints it all for the trucker,
            who is the service's vendor: where to go, whom to ask for, when, which goods, and the booking number to quote. The
            documentation cut-off stays with your team and isn't printed. A container that takes another route gets{" "}
            <Tag>Own stops</Tag>; <Tag>Use the shared stops</Tag> puts it back. Choose the trucker from Customers: a name typed
            instead has no e-mail to send the plan to and can't be the shipment's Trucker party.</P>
          <P>The booking goes to the carrier's <strong>local office</strong>: the shipment's{" "}
            <Tag>Carrier booking office</Tag> (Contracts &amp; Schedules), named at its own location, not the carrier's
            head office. It also carries your company's <strong>customer number</strong> at the carrier, and says where
            the freight is paid: at the carrier office that bills it. A booking
            names exactly one <strong>contract number or carrier quote</strong>, and either an{" "}
            <strong>ETD</strong> or a <strong>vessel and voyage</strong>. If something the DCSA standard
            requires is missing, CargoDesk tells you what to add and sends nothing.</P>
        </StepBody>
        <Callout type="note"><strong>Tell the shipper and consignee when the carrier answers.</strong> On{" "}
          <Tag>Carrier Booking → Details</Tag>, <Tag>Told when the carrier answers</Tag> → <Tag>＋ Add</Tag> takes the addresses
          to e-mail for this shipment. When the carrier confirms (also with changes or for some containers only), rejects, asks for
          an update or confirms a cancellation, they get an e-mail from your export office's mail account saying what it answered,
          with the vessel and dates; a confirmation carries the Booking Confirmation (BC01), which is also saved on Documents.
          Whoever sent the booking request gets a copy. A shipment with no address sends nothing. It is off until an admin
          switches it on for the office in <Tag>Organization → Offices</Tag> → <Tag>Email Settings</Tag>, under <strong>When the carrier answers a
          booking</strong>, and picks which answers send one; the office needs its mail account saved first. A carrier changing a booking
          it already confirmed (rolled to another sailing, another vessel, new dates) e-mails only if the office switches on{" "}
          <Tag>Changed after confirming</Tag>; it stays off even with every other answer on.</Callout>
        <Step n={3}>Wait for the carrier's answer</Step>
        <StepBody>
          <P>If the carrier didn't receive the request (its system refused it or was down), the page says{" "}
            <strong>Not received</strong> with the carrier's reason, and <Tag>Send Booking Request</Tag> can be used again.</P>
          <P>The booking sits as <Badge variant="warning">Pending</Badge> until the carrier answers.
            Only the carrier confirms a booking — there's no manual Confirm. When it does,{" "}
            <Tag>Booking & Review</Tag> shows <strong>Requested (A) vs Carrier (B)</strong>: every
            detail you asked for next to what the carrier confirmed (vessel, dates with the days they
            moved, each leg, equipment, cut-offs, parties, the quotation number and, when the carrier
            states them, its charges). If something changed, choose: <Tag>Accept the carrier's
            version</Tag> (it goes onto the shipment), <Tag>Ask the carrier to amend</Tag>, or{" "}
            <Tag>Escalate…</Tag>.</P>
          <P>The carrier can come back later. When it asks for an update (before confirming) or an
            amendment (after), the banner on <Tag>Booking & Review</Tag> quotes what it said and leads to{" "}
            <Tag>Send update to carrier</Tag>. When it rolls a confirmed booking to another sailing, the
            banner says what changed, and the shipment keeps its sailing until you accept the carrier's
            version. Either way a High task appears on the board and closes by itself once someone
            acts.</P>
          <P>When the carrier confirms <strong>fewer containers than you asked for</strong>, the booking is
            still Confirmed; the banner names what it took (for example 1 of the 2 × 45G1, the ISO code of a 40' high cube), and the
            space configuration counts only what the carrier confirmed. <Tag>Book the other N separately</Tag> splits the
            rest into a part of their own on the carrier's next sailing (see Cargo), or ask the carrier to amend. After you send an amendment, the banner says it waits
            for the carrier, and <Tag>Withdraw the amendment</Tag> takes it back (with a reason); the
            carrier keeps the booking as it was.</P>
          <P>If the shipment changes after the carrier got the request (containers, set points, dangerous
            goods, the route, parties), <Tag>Details</Tag> shows a card <strong>Changed since the carrier
            got it</strong> with what was sent and what it is now, and the Shipments list marks the booking
            in amber. Send the update from there, or leave it if the change doesn't matter to the carrier.</P>
          <P>The carrier can ask more than once. A second request for an update or an amendment, with
            something new, shows on the banner and gets its own task. Some answers close what you can do:
            after you ask to cancel a confirmed booking, nothing else goes until the carrier answers. An
            amendment can go only while the carrier's Master B/L is a draft, issued, or waiting to be
            surrendered for amendment. Once the B/L is surrendered for delivery, the carrier marks the
            booking <strong>completed</strong>, and it can't be updated or cancelled any more. If the
            carrier declines a confirmed booking while your amendment waits, the booking is rejected
            and can be escalated like any other.</P>
          <P><Tag>Send update to carrier</Tag> is on only when something the carrier receives has changed
            (the card above says what), or when you answer the carrier's request or its change. Otherwise the
            button says why it's off. A completed booking shows <strong>Completed by</strong> the carrier and
            no booking actions.</P>
          <P><strong>When a call to the carrier fails</strong>, a <strong>Connection</strong> line appears
            beside the booking's status (on Details, Review, Shipping Instructions and the VGM page). It says
            what didn't work and who can fix it, with a cause code and a reference such as{" "}
            <Tag>CE-7K3QXM</Tag>: give the reference to your admin, who looks it up under Master Data →
            Carrier Integrations → Connection errors. The causes: no answer in time, not reached, sign-in
            refused, refused by the carrier (its own words are shown), the carrier's system down, and an
            answer that couldn't be used. A booking request with <strong>no answer in time</strong> may still
            have reached the carrier: the booking waits to hear from it, and its answer is matched to the
            booking when it comes. After 30 minutes you can send it again; CargoDesk asks first, because the
            carrier may end up with two bookings. When CargoDesk can't sign in to or reach a carrier at all,
            the line says it's a known problem (your admin was told), and Send update and Cancel wait until
            the connection works. System Health lists every carrier connection.</P>
          <P>For a carrier booked through its own API (CMA CGM), <Tag>Details</Tag> has a fold with what
            that carrier asks for beside the DCSA booking, per equipment line: the CMA CGM partner code of the
            customer you book for (kept on the customer under Identifiers), how and by whom the empty is
            collected (the Pickup service's trucker unless you type another), a reefer's vents, the IMDG
            amendment. <strong>Before you send</strong>, next to <Tag>Send Booking Request</Tag>, lists what's
            still needed (Send waits for it), what the carrier has no field for, and the request it will
            receive.</P>
          <P>A booking the carrier rejects, changes, or doesn't answer can be <strong>escalated</strong>{" "}
            to OCC/AY (export office) or CCL/CO (import office). They find another carrier or sailing —
            Lane Steering suggests the order — and send it back as instructions; you then click{" "}
            <Tag>Book As Instructed</Tag>. Instructions for another carrier must name that carrier's
            contract: the old carrier's contract or quote comes off the shipment, and the booking goes on
            the contract named. It all happens on the shipment's Booking & Review page; the
            Shipments list's Booking column shows where every escalation stands.</P>
        </StepBody>
        <Step n={4}>Generate a Booking Confirmation document</Step>
        <StepBody>
          <P>Once <Badge variant="success">Confirmed</Badge>, a <Tag>Generate Confirmation</Tag>
            button appears on the Review tab — it produces a real <Tag>BC01</Tag> document
            (equipment breakdown, DG/reefer detail, the carrier's own booking reference) you can
            hand to whoever needs written proof the booking is locked in.</P>
        </StepBody>
        <Callout type="note">If you change the carrier on a leg after a booking already exists,
          CargoDesk doesn't edit the old booking in place — it archives it as history and starts a
          fresh one under the new carrier, so you can always see what actually happened.</Callout>
        <Callout type="warn"><strong>Cancelling a spot booking can cost money.</strong> When the
          carrier has confirmed a booking on a spot offer with penalty terms, <Tag>Cancel Booking</Tag>{" "}
          shows the fee first — the cancellation fee with enough notice before departure, the no-show
          fee inside it — and CargoDesk adds it as a BUY cost line once the carrier confirms the
          cancellation. Whether to bill it on to the customer is your call.</Callout>
        <Screenshot src={imgBooking} alt="The Carrier Booking Details page with its carrier offices and payment terms folded" caption="Carrier Booking — Details with the carrier offices and the payment terms folded: the four offices in one line, the payment terms with their status and a line per group of charges. Above them, the booking card and 'Bookings on this Shipment' (the current booking plus any earlier attempts, so nothing about the booking history is ever lost)." />
      </div>
    ),
    parties: (
      <div>
        <H2>6. Add Parties & Offices</H2>
        <Dek>A shipment involves more people than just you and the carrier — the companies moving
          the cargo, and the CargoDesk offices actually handling it on each side. This chapter is
          about making sure everyone who needs to see it can, and that the right office keeps the
          shipment moving even if something goes wrong.</Dek>
        <Step n={1}>The core four parties</Step>
        <StepBody>
          <P>Open <Tag>Parties & Offices</Tag> and click <Tag>Edit parties</Tag> at the top right. Every shipment has four
            fixed roles worth setting as early as possible: Shipper, Consignee, Notify Party, and
            Principal — each one feeds compliance screening automatically the moment it's saved.</P>
          <P>You rarely need to pick the <Tag>Principal</Tag> yourself: the Incoterm decides it. Under a C or D term
            (CFR, CIF, CPT, CIP, DAP, DPU, DDP) the seller pays the main carriage, so the shipper is the principal;
            under an E or F term (EXW, FCA, FAS, FOB) the buyer does, so the consignee is. Change the Incoterm, the
            shipper or the consignee, here, on <Tag>Conditions</Tag> or in the shipment form, and the principal follows,
            with the reason on the shipment's <Tag>History</Tag>. Pick someone else (a parent company, a third party who
            pays) and it stays put whatever the Incoterm does.</P>
          <P>The principal is who the shipment's invoices are billed to (the consignee when there is none); their name
            is in the invoice's <Tag>Bill To</Tag> box. A credit note always goes to whoever its invoice billed, from the
            office that issued it, even if the principal or the payment terms have changed since. If the new principal is on a contract or space configuration named for
            another customer, saving warns you: pick another contract on <Tag>Contracts &amp; Schedules</Tag>.</P>
        </StepBody>
        <Step n={2}>Everyone else</Step>
        <StepBody>
          <P>Underneath, <Tag>Additional Parties</Tag> covers forwarders, customs brokers (export
            and import are separate roles, since they're often different companies), truckers, banks,
            insurance providers, and agents — add only the ones this specific shipment actually
            needs.</P>
          <Screenshot src={imgPartiesOffices} alt="The Parties & Offices page: the four parties, then the Offices section with the controlling and billing offices" caption="Parties & Offices. The four core parties, each with where it is, then Offices: the controlling and billing offices, with Export and Import side by side below. Edit parties (top right) changes the parties; Reassign changes an office." />
        </StepBody>
        <Step n={3}>Involved Offices — who's actually running this shipment</Step>
        <StepBody>
          <P>Underneath Parties, <Tag>Offices</Tag> shows which CargoDesk office is
            responsible for each side, Export and Import side by side: the <strong>Export Managing Office (EMO)</strong>, the{" "}
            <strong>Import Managing Office (IMO)</strong>, and — if your organization uses one — a{" "}
            <strong>Controlling Office</strong> that oversees the whole shipment regardless of side.
            An export-side user can only ever change the Export office and its services; the same
            wall applies to import.</P>
          <P>The <strong>Billing Office</strong>, when there is one, issues every invoice on the shipment, to every party,
            while each charge still counts for the office responsible for it. A new shipment takes it from its export
            office's settings (Organisation → Offices → Billing office); the export side's OCC/BK can change it or remove
            it here, and without one each office invoices its own charges.</P>
        </StepBody>
        <Step n={4}>Reassign an office — for example, if one location goes down</Step>
        <StepBody>
          <P>Click <Tag>Reassign</Tag> next to any office. Search for the replacement by name,
            code, or country, pick it, and — this part is required, not optional — type a short
            reason. "Regional outage, moving bookings to a standby office" is exactly the kind of
            thing that belongs here; it gets logged permanently on the shipment's History as its own
            event, separate from a routine edit, so anyone looking back later can see exactly what
            happened and why.</P>
          <Screenshot src={imgReassignOffice} alt="The Reassign Office modal with a new office selected and a reason typed in" caption="Reassigning the Export Managing Office. The reason field is required — CargoDesk won't let the reassignment go through without one." />
        </StepBody>
        <Step n={5}>What happens to the old office</Step>
        <StepBody>
          <P>Once you confirm, if you're an admin and the office you just replaced is still marked
            active elsewhere, CargoDesk asks one more question: <strong>keep it active</strong>{" "}
            (it's still a real, working office — just not on this shipment anymore), or{" "}
            <strong>mark it inactive</strong> across all of CargoDesk (use this for a real
            closure — a flooded office, a permanent shutdown — not a one-off reassignment). Either
            way, any service on this shipment still pointed at the old office moves to the new one
            automatically, so nothing is left quietly stuck behind.</P>
        </StepBody>
        <Step n={6}>Finding an office you marked inactive earlier</Step>
        <StepBody>
          <P>Inactive offices don't just disappear. Scroll to the bottom of Offices and open{" "}
            <Tag>Inactive offices</Tag> — it's collapsed by default so it stays out of the way, but
            every office you've deactivated, on either side, is listed there with a one-click{" "}
            <Tag>Reactivate</Tag> button.</P>
          <Screenshot src={imgInactiveOffices} alt="The Inactive Offices panel expanded, showing one deactivated office with a Reactivate button" caption="Inactive Offices, expanded. This one office was deliberately marked inactive earlier — Reactivate brings it straight back into use." />
        </StepBody>
        <Step n={7}>Adding an extra office on the same side</Step>
        <StepBody>
          <P>Sometimes one office isn't enough — a second office needs visibility on the same side
            without taking over the main EMO/IMO role. Use <Tag>＋ Add export office</Tag> (or import)
            beside the side's name for that.</P>
        </StepBody>
        <Callout type="tip"><strong>The carrier's offices fill themselves in.</strong> Each side's office card shows the
          carrier's office there (its booking office on Export, its import office on Import), picked from the carrier's
          offices for that port. Change one on <Tag>Contracts &amp; Schedules</Tag>.</Callout>
      </div>
    ),
    customs: (
      <div>
        <H2>7. Handle Customs</H2>
        <Dek>Depending on which side of the shipment you're responsible for, you may need to file
          with customs before cargo can move.</Dek>
        <Step n={1}>Know which filing you need</Step>
        <StepBody>
          <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>AES/EEI</strong> (export) — needs a <Tag>Customs Broker (Export)</Tag> on the Parties page.</li>
            <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>ISF/AMS</strong> (import) — needs a <Tag>Customs Broker (Import)</Tag> on the Parties page.</li>
          </ul>
          <P>Both also need priced cargo already on the shipment — another reason Chapter 3 comes
            before this one.</P>
        </StepBody>
        <Step n={2}>Create and submit the filing</Step>
        <StepBody>
          <P>Open <Tag>Customs Filing</Tag>. Whichever side is missing its broker shows a
            greyed-out, disabled Create button with an inline hint explaining exactly what to fix —
            once both preconditions are met, <Tag>Create Filing</Tag> then <Tag>Submit</Tag> moves
            it to Filed.</P>
        </StepBody>
        <Step n={3}>Track the response</Step>
        <StepBody>
          <P>A submitted filing sits as <Tag>Filed</Tag> until a response comes back — Accepted with
            a confirmation number, or Rejected with a reason you can act on and resubmit.</P>
          <Screenshot src={imgCustoms} alt="The Customs Filing page showing an AES/EEI filing already filed and an ISF/AMS filing still blocked" caption="Customs Filing — AES/EEI (left) is already Filed with a confirmation reference. ISF/AMS (right) is still blocked because its own broker hasn't been assigned yet." />
        </StepBody>
        <Callout type="tip"><strong>Export-controlled cargo?</strong> Each priced cargo line on the
          Cargo page has its own <Tag>Export Control</Tag> fields — Schedule B number, ECCN, and
          License Type (<Tag>NLR</Tag>, License Required, or License Exception). These are captured
          into the AES/EEI filing the moment you submit it. Most goods are legitimately
          <Tag>NLR</Tag>/EAR99, so leaving a line unclassified isn't blocked — the filing card just
          shows how many of your priced lines have a classification on file, as a nudge rather than
          a gate.</Callout>
      </div>
    ),
    documents: (
      <div>
        <H2>8. Generate Documents</H2>
        <Dek>Everything you've entered so far — cargo, parties, booking, filings — feeds straight
          into the paperwork.</Dek>
        <Step n={1}>Check what's still missing</Step>
        <StepBody>
          <P>Open <Tag>Documents</Tag>. The bar at the top tells you, at a glance, how many of this
            shipment's documents are Confirmed, still in Draft, or entirely Missing.</P>
        </StepBody>
        <Step n={2}>Generate, review, and confirm</Step>
        <StepBody>
          <P>Click <Tag>Generate</Tag> next to any missing document. CargoDesk builds it from the
            shipment's own data, signs it, and saves it as a draft PDF — if something mandatory is
            still missing (a party, a container, a charge line), it tells you exactly what before
            generating anything half-finished; the server refuses such a document too, naming the same
            things. Review the draft, then <Tag>Confirm</Tag> it once
            it's right.</P>
          <Screenshot src={imgDocuments} alt="The Documents page showing a readiness bar and a list of documents, most still missing" caption="Documents — the bar at top tallies Confirmed / Draft / Missing across every document type this shipment could need. Each row gets its own Generate button once its prerequisites are met." />
        </StepBody>
      </div>
    ),
    tracking: (
      <div>
        <H2>9. Track the Shipment</H2>
        <Dek>Once the cargo is actually moving, this is where you keep the record honest — logging
          what's really happening as it happens.</Dek>
        <Step n={1}>Log container events</Step>
        <StepBody>
          <P>Each container has its own movement history — Empty Pickup, Gate In, Loaded, Sailed,
            Discharged, Gate Out, Empty Return. Log each stage as it occurs; this is also what
            demurrage and detention tracking is computed from, so keeping it current matters beyond
            just visibility.</P>
        </StepBody>
        <Step n={2}>Work through the milestones</Step>
        <StepBody>
          <P>Open <Tag>Milestones & Events</Tag>. This is the shipment's overall timeline — booking
            confirmed, SI submitted, cargo gated in, vessel departed, and on through delivery. Several
            steps complete themselves automatically as you do the real work elsewhere: confirming a
            booking, logging a <Tag>Gate In</Tag>/<Tag>Gate Out</Tag> on every container, submitting
            Shipping Instructions, or logging a <Tag>Sailed</Tag>/<Tag>Discharged</Tag> container
            event (which auto-completes Vessel Departed/Arrived — the same credit AIS tracking would
            give a monitored vessel, now available even without one) — you only need to touch the
            ones that don't have an obvious trigger. Under each milestone, its tags say which carrier or
            container event completes it, for example "Transport · Departed at POL".</P>
          <P>Above the milestones, the sea leg shows its departure and arrival, each tagged by where the date
            came from: <strong>ACTUAL</strong> (the carrier confirmed it), <strong>EST</strong> (the carrier's
            estimate) or <strong>AIS</strong> (detected by AIS, used only where the carrier hasn't said).
            Below them, <strong>From the carrier</strong> lists every event the carrier sent, newest first,
            and what CargoDesk did with each: a container event recorded, a date moved, a milestone
            completed. <Tag>Sync carrier events</Tag> asks the carrier for its latest events, and{" "}
            <Tag>Check vessel times</Tag> for its vessel schedule. A carrier that takes an event back
            (retracts it) undoes what it caused.</P>
          <Screenshot src={imgMilestones} alt="The Milestones & Events page showing a stepper with two of nine steps complete" caption="Milestones & Events — a straightforward progress stepper. Completed steps show who finished them and when; the current step is highlighted." />
        </StepBody>
        <Callout type="note"><strong>Completing things out of order won't block you.</strong> Real
          operations don't always happen in a neat sequence — the milestone stepper is a record of
          what's true, not a gate you have to satisfy in order.</Callout>
      </div>
    ),
    money: (
      <div>
        <H2>10. Handle the Money</H2>
        <Dek>The last piece is making sure what you billed the customer, what the carrier billed
          you, and what you actually agreed to all line up.</Dek>
        <Step n={1}>Cost Entry — what you owe</Step>
        <StepBody>
          <P>Open <Tag>Accounting → Cost Entry</Tag>. This is the buy side — every charge you owe a
            carrier or vendor, one line per charge code.</P>
          <P>Every charge takes its name from one list, <Tag>Master Data → Finance → Charge Codes</Tag>, which admins
            and trade managers keep. In <Tag>＋ Add cost line</Tag>, type a name or a code (Ocean Freight or OF) and pick it.
            A carrier's own code for a charge, such as OFR, finds the right name too, but typed and left as it is, it is
            refused with the name to use one click away. A charge switched off on the list (its <strong>Active</strong>{" "}
            switch) isn't offered for a new line; the lines that have it keep it. <em>Other</em> is always on: a carrier's
            charge the list doesn't know lands there.</P>
          <P>A line named before the list existed, or with a name taken off it since, is marked <Tag>Not on the list</Tag>,
            with the list's suggestion already picked under it. Press <Tag>Correct</Tag> to give it that name, or pick another.
            Until then the line can't be posted, invoiced, adjusted, put on a statement or sent to the GL. Correcting changes only
            the name: the amount stays, a posted or invoiced line stays posted or invoiced, the invoice already issued keeps what
            it says, and History keeps the old name. Sell lines are corrected the same way on <Tag>Invoice Entry</Tag>.</P>
        </StepBody>
        <Callout type="tip"><strong>Where the names to correct are.</strong> <Tag>Master Data → Finance → Charge Codes → Names to
          correct</Tag> lists every name on cost lines that isn't on the list, with its lines and shipments; open a row to go
          straight to each shipment's Cost Entry or Invoice Entry. Adding a name to the list settles its lines at once.</Callout>
        <Step n={2}>Update Carrier Costs — without losing your own corrections</Step>
        <StepBody>
          <P>A Central-contract shipment generates its BUY-side lines straight from the contract's
            rates. When the carrier's own rate genuinely changes later — or you're re-importing after
            fixing something — use <Tag>Import from Contract</Tag> or <Tag>Update Carrier Costs</Tag>.
            Both open a <Tag>Reconcile Carrier Costs</Tag> comparison first, rather than overwriting
            anything blind.</P>
          <P>The comparison shows every charge as one of five things: <Badge variant="success">Match</Badge>{" "}
            (nothing to do), <Badge variant="info">Contract rate changed</Badge> (the carrier's price
            moved since your last import), <Badge variant="manual">Manual override</Badge> (you
            corrected this line by hand), <Badge variant="info">New on contract</Badge> (a charge that
            wasn't there before), or <Badge variant="danger">Removed from contract</Badge>. Pick one of
            three outcomes: <Tag>Overwrite All</Tag> regenerates everything shown — including your own
            manual corrections, deliberately; <Tag>Ignore &amp; Add Missing Only</Tag> touches nothing
            that already exists and only creates the genuinely new charges; <Tag>Discard</Tag> closes
            without changing anything.</P>
        </StepBody>
        <Callout type="tip"><strong>Editing a cost line by hand protects it automatically.</strong> The
          moment you correct a contract-generated line yourself, it's marked Manual — a later Update
          Carrier Costs can never silently overwrite it again unless you explicitly choose Overwrite
          All.</Callout>
        <Step n={3}>GP Overview — your margin, live</Step>
        <StepBody>
          <P><Tag>Accounting → GP Overview</Tag> puts buy and sell side by side and does the
            subtraction for you — no spreadsheet required. "Estimated" is what you've accrued so
            far; "Actual" fills in with the real number the moment a line is actualized or posted,
            so the two only ever disagree when something genuinely changed.</P>
          <Screenshot src={imgGpOverview} alt="The GP Overview page: the Profitability card with estimated and actual figures matching, both at $386 gross profit, above the Profit Breakdown" caption="GP Overview for one shipment — Estimated and Actual currently agree, since nothing's been revised since booking." />
        </StepBody>
        <Step n={4}>Multiple entities? See profit broken out by branch</Step>
        <StepBody>
          <P>Running more than one legal entity or branch through CargoDesk — say, a Rotterdam
            office invoicing in EUR and a New York office invoicing in USD? Open{" "}
            <Tag>Dashboard → Margin</Tag> and scroll to <Tag>By Entity</Tag>. Every branch shows its
            own buy/sell in its own local currency <em>and</em> converted to a common USD figure, so
            you can compare entities side by side without losing what each one actually billed in
            its own currency.</P>
          <Screenshot src={imgMultiEntityGp} alt="The By Entity table on the Dashboard Margin tab, showing three branches in different currencies" caption="By Entity, on the Dashboard's Margin tab. Rotterdam Branch bills in USD, Verify Entity Branch A bills in EUR — both roll up to the same USD comparison column." />
          <P>Which branch a shipment counts against is decided automatically, from its Export
            Managing Office (falling back to the Import Managing Office if Export isn't set) — the
            same office you assign back in Chapter 6. There's nothing extra to configure per
            shipment.</P>
        </StepBody>
        <Step n={5}>Freight Audit & Payment — trust, but verify</Step>
        <StepBody>
          <P>When the carrier's actual invoice arrives, don't just pay what it says. Open{" "}
            <Tag>Dashboard → Freight Audit</Tag> and enter it — CargoDesk matches every line against
            what was actually accrued or contracted, and independently computes what any detention
            or demurrage charge <em>should</em> be from the container's own free-time fields, before
            ever comparing it to what the carrier billed.</P>
          <P><strong>Issued by</strong> records which of the carrier's offices sent the invoice (for example its
            Barcelona company rather than its Madrid office). It fills in from the shipment's carrier billing office and
            you can change it until a line is approved; GL Export then books the cost on that office's creditor code.</P>
          <P>From here you <Tag>Approve</Tag> a line — which posts it as the real, actualized cost —
            or <Tag>Dispute</Tag> one that's come in wrong: <Badge variant="success">matched</Badge> lines
            need no action, a flagged <Badge variant="danger">variance</Badge> does.</P>
        </StepBody>
        <Callout type="tip"><strong>Detention and demurrage get the same treatment.</strong> If a
          carrier bills you for late container return, the audit already knows your contracted free
          days and checks their math — not just the total.</Callout>
      </div>
    ),
    help: (
      <div>
        <H2>Getting Help</H2>
        <Dek>You've now walked one shipment all the way from a quote to a reconciled invoice. A few
          more things are worth knowing before you're on your own.</Dek>
        <Step n={1}>Ask the AI Assistant</Step>
        <StepBody>
          <P>Click <Tag>AI Assistant</Tag> in the sidebar (or the icon in the top bar from any
            screen). It can look up a specific shipment, list shipments matching criteria, and pull
            contract or allocation details — opened from inside a shipment, it already knows which
            one you mean.</P>
        </StepBody>
        <Step n={2}>Extract data from a document instead of retyping it</Step>
        <StepBody>
          <P>On the <Tag>New Carrier Invoice</Tag> form (Chapter 10), look for{" "}
            <Tag>Extract from document</Tag> — upload the carrier's own PDF or image and it pre-fills
            the form for your review, instead of you typing every line by hand.</P>
        </StepBody>
        <Step n={3}>Where to go from here</Step>
        <StepBody>
          <P>This guide covers the core path end to end, but CargoDesk does more than fits in one
            walkthrough — Master Data (carriers, ports, trade lanes), the Command Center, and the
            Integration Board among them. For a feature-by-feature reference rather than a
            step-by-step story, use the <strong>Reference</strong> section below in this same
            manual — it's organized by topic instead of by sequence, so it's the right place to look
            something up once you already know your way around.</P>
        </StepBody>
        <Callout type="note">🎉 That's the whole lifecycle — quote, shipment, cargo, schedule,
          booking, parties, customs, documents, tracking, and money. Every shipment you touch from
          here follows the same shape.</Callout>
      </div>
    ),
    // ── Reference ────────────────────────────────────────────────────────────
    dashboard: (
      <div>
        <H2>Consumption Dashboard</H2>
        <P>The Dashboard shows TEU consumption against your configured carrier space, for the dates
          you choose. Its tabs are <Tag>Overview</Tag>, <Tag>Contract Consumption</Tag>,{" "}
          <Tag>Carrier Volumes</Tag>, <Tag>Margin</Tag>, <Tag>Steering</Tag> and{" "}
          <Tag>Compliance Review</Tag>.</P>
        <H3>Dates</H3>
        <P>The dashboard opens on the current week (Monday–Sunday). Pick any <strong>From</strong> and{" "}
          <strong>To</strong> dates, up to 90 days apart. <strong>← Prev</strong> and{" "}
          <strong>Next →</strong> move the whole range back or forward by its own length, and{" "}
          <strong>This Week</strong> returns to the current week. Only shipments with an ETD in the
          range are counted (or, without an ETD, their creation date).</P>
        <H3>KPIs</H3>
        <P><strong>Total Allocated</strong> — the space configured for the dates, across all carriers
          (weekly space counts once for each of the range's weeks). <strong>Active Consumption</strong>{" "}
          — TEU booked in the range. <strong>Remaining</strong> — how much space is still available.</P>
        <H3>Space Configurations</H3>
        <P>Under the Dashboard, <Tag>Space Configurations</Tag> holds the TEU a carrier has committed on
          one contract reference, for the routing lines you tick, optionally for one service, customer or
          commodity. <Tag>＋ Add Configuration</Tag> opens the form as a page, <strong>contract first</strong>:
          type the contract number or reference into <Tag>Contract</Tag> and pick it from the list (a click, or Enter
          on the highlighted one), or open the magnifier in the field to find it by port of loading or discharge,
          customer, carrier or date (a linked port finds it too). The carrier, reference, routing lines, service and
          customer fill in from the contract.</P>
        <P><strong>Service code</strong> — when the contract's lines have several services, <Tag>All</Tag> means booking
          looks at every service the contract supports; picking one service ticks only the lines that sail on it.
          <strong> POL and POD</strong> are filled in and marked <Tag>fixed</Tag> when the ticked lines fix them; on a contract
          with no routing lines you type them (<Tag>enter it</Tag>). <Tag>＋ Add a routing</Tag> adds a POL and POD to this
          configuration only; the contract stays as it is. Type a UN/LOCODE or a place name there: the matching ports are listed
          under the field, an exact code is taken as typed, and a name that only one port matches is taken when you press Enter
          or Tab or leave the field (with several, pick one). The magnifier in the field looks a port up by name, code and
          country. <strong>Customer</strong> defaults to the contract's named account;
          another customer is allowed and marked <Tag>not the named account</Tag>, on the form and on the list.</P>
        <P><strong>Confirmed TEU</strong> is what the carrier confirmed to you. <strong>Allocation by</strong>{" "}
          <Tag>Period</Tag> holds it for the whole period; <Tag>ISO week</Tag> spreads it evenly over the period's
          Monday-to-Sunday weeks (or, with <Tag>For each week</Tag>, the same figure every week), and you can then change any
          week as long as the weeks add up to no more than the confirmed TEU plus the overbooking; <Tag>Spread evenly
          again</Tag> undoes your changes. <strong>Overbooking</strong>, when on, is a percentage of the Confirmed TEU or a
          number of TEU on top. A shipment counts in the week of its ETD, or of its cargo-ready date until it has one; a weekly
          row shows the week and its planned TEU, and its Linked Shipments shows every week. The minimum commitment is always
          for the whole period.</P>
        <P><strong>Space holds</strong> — a shipment booked on a space configuration only holds its space until its booking
          request reaches the carrier: at most 5 days from taking it, and never later than 7 days before its ETD (it always keeps
          it until the day after). Then the space goes back to the pool, or, if the configuration has a rule of its own (the Holds
          block on its form: its own days, and whether to release the space or flag the shipment), the shipment is flagged and
          keeps it. Sending the booking request takes the space again; a request that failed to send doesn't. The shipment's{" "}
          <Tag>Contracts &amp; Schedules</Tag> page says until when it holds the space, the Holds column counts the holds per
          configuration, and the bell lists the holds of the export offices you handle.</P>
        <Screenshot src={imgDashboard} alt="The Consumption Dashboard Overview tab" caption="The Consumption Dashboard's Overview tab — allocated/confirmed/remaining TEU, an on-time health bar, and the shipments falling inside the selected week." />
        <H3>Steering</H3>
        <P>The <Tag>Steering</Tag> tab has four views, picked with the pills at its top; the trade lane picker
          beside them applies to all four, on the Dashboard's dates and carrier filter.</P>
        <P><Tag>Steering</Tag> shows how many shipments sailing in the chosen dates followed
          the Lane Steering: the <strong>steering rate</strong>, each verdict (steered, rebooked down
          the line, out of order, other contract, other carrier, SPOT, without steering, other loop), a table by trade
          lane and by carrier, and the shipments that didn't follow, with the option they skipped and
          the reason given (each opens in a new tab). Lanes with no steering or no space, and
          shipments assigned before this existed, are counted outside the rate.</P>
        <H3>Unsteered bookings</H3>
        <P><Tag>Unsteered bookings</Tag> lists the shipments booked from the contract search after{" "}
          <em>Don't use the steering</em>, by contract: whether the contract is on the steering, its space
          configuration's own use with the unsteered TEU shown beside it (they never count against it), the
          shipments and TEU, the reasons given, and what the contract cost for the shipments' own containers
          against the steering's pick (green when it was cheaper).</P>
        <H3>Customer performance</H3>
        <P><Tag>Customer performance</Tag> shows, per customer (the principal), the space held for them on
          their own space configurations against what they used, as bars with a 6-week trend below; hover or
          tab to a customer for the contracts their TEU went on. The table adds their shipments, how many
          followed the steering, their unsteered bookings and reasons, cancellations, bookings the carrier
          rejected, and the weekly plan against what was booked. A customer turns amber under 70 % of their
          space used or over 10 % of shipments cancelled; admins and Trade Managers change these thresholds
          with <Tag>Change</Tag>.</P>
        <H3>Carrier count</H3>
        <P><Tag>Carrier count</Tag> splits each carrier's booked TEU into steered, unsteered, spot and
          customer-own, and shows per space configuration what the carrier counts against your allocation:
          the steered bookings in your space plus the unsteered ones on the same contract. When that passes
          the Confirmed TEU, the carrier may reject a booking although your space still shows room.</P>
        <H3>Sales Pipeline</H3>
        <P>Below the shipment health bar, a <Tag>Sales Pipeline</Tag> tile rolls up what's ahead of
          a real shipment: open Opportunities, Draft and Sent Quotes, and the total USD value
          currently sitting in Sent quotes. It only appears once there's actually something in the
          pipeline to show.</P>
      </div>
    ),
    "command-center": (
      <div>
        <H2>Command Center</H2>
        <P>The Command Center is an always-dark operational dashboard accessible from the <Tag>✦</Tag> button at the top of the sidebar. It gives a real-time overview of the entire shipment portfolio, active tickets, and AI assistance in a single full-screen view.</P>
        <H3>KPI Cards</H3>
        <P>Six metric cards run across the top: <Tag>Active</Tag>, <Tag>Overdue</Tag>, <Tag>Pending</Tag>, <Tag>Completed</Tag>, <Tag>Total TEU</Tag>, and <Tag>Carriers</Tag>. Click any card to <strong>filter the shipment list</strong> to that category — the list updates in-place without leaving the Command Center. Click the same card again, or the <strong>✕ clear</strong> button next to the section header, to return to the default view (Active + Pending shipments).</P>
        <H3>Shipment List</H3>
        <P>Displays the 10 most recent active/pending shipments by default, with overdue shipments sorted to the top. When a KPI filter is active, up to 50 matching shipments are shown. Click any row to open the <strong>Shipment Preview</strong> panel on the right side.</P>
        <H3>Shipment Preview</H3>
        <P>The preview panel shows the selected shipment's full routing bar — including <Tag>Door</Tag> or <Tag>CY</Tag> pickup/delivery nodes flanking the port-to-port leg when the routing term includes them. The carrier code, ETD, vessel, voyage, routing term, and trade lane appear below the routing diagram. Status, TEU count, and commodity are shown as chips.</P>
        <H3>Integration Board Tickets Card</H3>
        <P>When there are overdue or upcoming tickets on the Integration Board, a <strong>Ticket Alert</strong> card appears between the carrier/route metrics and the shipment list. It has two tabs: <Tag>Overdue</Tag> (tickets past their due date) and <Tag>Due this week</Tag> (tickets with a due date within the next 7 days). Each row shows the ticket's priority colour, title, status, and how many days late or remaining. Click <strong>View board ↗</strong> to navigate directly to the Integration Board (Kanban).</P>
        <H3>AI Agent Panel</H3>
        <P>The right-hand panel (below the Shipment Preview) hosts the AI Agent chat. Type a question or command and press <Tag>Enter</Tag> to send (<Tag>Shift+Enter</Tag> for a newline). The agent can look up individual shipments, list shipments matching criteria, and retrieve contract and allocation details. The AI Agent must be enabled in <strong>App Settings → API Controls → AI Agent</strong>, and requires a valid API key configured there.</P>
        <H3>Carrier and Route Summary</H3>
        <P>Below the KPI cards, two panels summarise the active portfolio by carrier (shipment count and TEU) and by trade lane. These update live as new data arrives via WebSocket.</P>
        <Screenshot src={imgCommandCenter} alt="The Command Center full-screen view" caption="The Command Center — KPI cards, status breakdown, carrier consumption, top routes, and the AI Assistant panel, all in one full-screen view." />
      </div>
    ),
    "integration-board": (
      <div>
        <H2>Integration Board</H2>
        <P>The Integration Board (<Tag>◩</Tag> in the sidebar) is a Kanban-style tracker for development, QA, and operational tasks, kept separate from shipment records.</P>
        <H3>Tickets</H3>
        <P>Tickets have a <Tag>type</Tag> (Epic, Story, Feature, Bug, Improvement, Task, Chore), a <Tag>priority</Tag>, and a status column. Drag a card between columns to change its status — drop indicators show exactly where it will land. Epics can nest Story and sub-task children; child progress shows as a ring on the Epic card and a breadcrumb chip on children. A ticket can optionally be linked to a shipment.</P>
        <H3>Ticket Links</H3>
        <P>Tickets can be linked to each other from the Links tab in the ticket preview: <Tag>Blocks</Tag>, <Tag>Is blocked by</Tag>, <Tag>Duplicates</Tag>, <Tag>Implements</Tag>.</P>
        <H3>Test Cases</H3>
        <P>Test Plans, Test Runs, and Test Cases live in their own dedicated pages, kept separate from the Integration Board so QA work doesn't clutter the dev ticket board. A Test Case can be linked to a Story via the <Tag>Tests</Tag> / <Tag>Is tested by</Tag> relationship, editable from either side — this gives lightweight requirement-to-test traceability without a full requirements-management module.</P>
        <Screenshot src={imgIntegrationBoard} alt="The Integration Board Kanban view" caption="The Integration Board — tickets grouped into status columns, with type/priority tags and progress rings on Epics." />
      </div>
    ),
    "ai-agent": (
      <div>
        <H2>AI Agent</H2>
        <P>The AI Agent (<Tag>✦</Tag> chat drawer, also embedded in the Command Center) answers questions about shipments, contracts, and allocations using a tool-calling loop against CargoDesk's own API. It must be enabled and configured in <strong>App Settings → API Controls → AI Agent</strong> before it appears anywhere in the app.</P>
        <H3>Provider presets</H3>
        <P>Three presets are available: <Tag>Anthropic</Tag> (Claude models, Messages API), <Tag>OpenRouter</Tag> (any model OpenRouter hosts, OpenAI-compatible Chat Completions API), and <Tag>Custom / Local</Tag> (any OpenAI-compatible endpoint you provide — including a model you run yourself). The backend detects which format to speak from the endpoint URL, so switching presets never needs a code change.</P>
        <H3>Running a model locally (no subscription cost)</H3>
        <P>The <Tag>Custom / Local</Tag> preset works with any locally-hosted, OpenAI-compatible <Tag>/chat/completions</Tag> endpoint — whatever you put in the Endpoint URL field is called exactly as written, with no path appended by CargoDesk, so it must be the full URL including the route, not just a base address.</P>
        <P>Three servers that expose this out of the box, including a Qwen model:</P>
        <ul style={{ margin: "0 0 12px", paddingLeft: 20 }}>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.9 }}><strong>Ollama</strong> — if already installed, run <Tag>ollama serve</Tag> (usually already running as a background service), pull the model if you haven't (e.g. <Tag>ollama pull qwen2.5:14b</Tag>), then set Endpoint URL to <Tag>http://localhost:11434/v1/chat/completions</Tag>.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.9 }}><strong>LM Studio</strong> — load the model in the chat tab, switch to the Developer / Local Server tab, click Start Server. Endpoint URL is <Tag>http://localhost:1234/v1/chat/completions</Tag> by default.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.9 }}><strong>vLLM</strong> (for raw weights) — <Tag>vllm serve &lt;path-or-hf-id&gt; --port 8000</Tag>, giving <Tag>http://localhost:8000/v1/chat/completions</Tag>.</li>
        </ul>
        <P>In App Settings → API Controls → AI Agent: click the <Tag>Custom / Local</Tag> preset (it just clears the Endpoint/Model fields for you to fill in), set Endpoint URL to the full path above, set Model to the exact identifier your server expects (Ollama's own tag, e.g. <Tag>qwen2.5:14b</Tag> — it has to match what the server has loaded, not just any label), and set API Key to any non-blank placeholder value — CargoDesk requires the field to be non-empty even though a local server typically doesn't check it. Click <strong>Test Connection</strong> before enabling the feature for other users; it sends a real request through the same code path the chat drawer uses, so a wrong endpoint or model name shows up immediately instead of failing silently the first time someone opens the chat.</P>
        <P>Worth knowing going in: the tool-calling loop (looking up a shipment, listing shipments, pulling a contract) depends on the model reliably emitting OpenAI-style function calls. Claude and GPT-tier models do this consistently; smaller or heavily-quantized local builds (including many local Qwen variants) are noticeably less reliable at it, so plain Q&A tends to work better than tool use on a modest local setup.</P>
        <P>A document-extraction caveat: PDF extraction (<Tag>App.jsx</Tag>'s document-upload flows) is Anthropic-only regardless of which provider is configured for chat — a Custom / Local endpoint can only be sent image files (PNG/JPEG/WEBP/GIF) for extraction, and only produces useful results if the local model itself is a vision-capable variant (e.g. Qwen2-VL), not a text-only one.</P>
        <P><strong>Hermes Agent</strong> (Nous Research, open-source, MIT-licensed, github.com/NousResearch/hermes-agent) — a self-hosted agent with persistent memory and a built-in skill system, not just a bare chat model. Install natively on Windows with:</P>
        <div style={{ background: T.bg, border: `1px solid ${T.border}`, borderRadius: 6, padding: "10px 14px", margin: "0 0 10px" }}>
          <code style={{ fontFamily: T.mono, fontSize: 12.5, color: T.textCode }}>iex (irm https://hermes-agent.nousresearch.com/install.ps1)</code>
        </div>
        <P>On Linux, macOS, WSL2, or Termux, use the bash installer instead:</P>
        <div style={{ background: T.bg, border: `1px solid ${T.border}`, borderRadius: 6, padding: "10px 14px", margin: "0 0 10px" }}>
          <code style={{ fontFamily: T.mono, fontSize: 12.5, color: T.textCode }}>curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash</code>
        </div>
        <P>The Windows installer is user-scoped (installs under <Tag>%LOCALAPPDATA%\hermes</Tag> — portable Python, Node, and Git) and needs no admin rights; it only creates an autostart entry if you explicitly pass <Tag>-IncludeDesktop</Tag>. Review any installer script before running it, same as you would for any third-party software.</P>
        <P>Once running, point the <Tag>Custom / Local</Tag> endpoint at whatever base URL Hermes Agent's gateway exposes on your machine, save, and use <strong>Test Connection</strong> in App Settings to confirm CargoDesk can reach it before enabling the feature for other users.</P>
        <H3>Context awareness</H3>
        <P>When the chat is opened from a shipment's detail page, its ID is passed as context automatically, so you can ask things like "what's the status of this shipment" without repeating the ID.</P>
      </div>
    ),
    "freight-basics": (
      <div>
        <H2>Ocean Freight Basics</H2>
        <P>New to shipping, or just want the vocabulary straight? This page covers the handful of
          concepts that show up constantly in ocean freight — how cargo physically moves, and what
          the two kinds of Bill of Lading actually are and who issues each. It's general shipping
          knowledge, not a CargoDesk feature guide, but it explains exactly what CargoDesk is doing
          for you at each step.</P>

        <H3>How cargo moves: containers vs. Ro-Ro</H3>
        <P>Almost all ocean cargo travels one of two ways. <strong>Lift-on/Lift-off (Lo-Lo)</strong>{" "}
          is what CargoDesk is built around: cargo is packed into a standard steel container, and a
          crane lifts that container on and off the vessel. This is what "FCL" (Full Container Load)
          and the 20'/40' container sizes throughout CargoDesk refer to.</P>
        <P><strong>Roll-on/Roll-off (Ro-Ro)</strong> is a different method entirely, used for cars,
          trucks, trailers, and other wheeled or self-propelled cargo — instead of being craned, it's
          driven or towed directly on and off the vessel via ramps at the bow, stern, or side. A Ro-Ro
          vessel has no container cranes at all; capacity is measured in vehicle lanes, not TEU.
          <strong> CargoDesk does not currently model Ro-Ro bookings</strong> — every shipment here
          assumes containerized (Lo-Lo) cargo — but it's worth knowing the term, since a carrier or
          port you work with may run both kinds of vessel.</P>

        <H3>Master Bill of Lading vs. House Bill of Lading</H3>
        <P>A Bill of Lading (B/L) is three things at once: a receipt for the cargo, evidence of the
          contract of carriage, and (unless marked non-negotiable) a document of title — whoever holds
          the original can claim the goods. Where things get confusing is that a single shipment often
          has <strong>two</strong> of them, issued by two different parties.</P>
        <P><strong>Master Bill of Lading (MBL)</strong> — issued by the actual vessel-operating
          carrier (the shipping line, e.g. Maersk or CMA CGM) to whoever booked the container space
          with them. On a shipment routed through a freight forwarder or NVOCC, that "whoever" is the
          forwarder/NVOCC itself, not your customer — the carrier only ever contracts with the party
          it directly booked with.</P>
        <P><strong>House Bill of Lading (HBL)</strong> — issued by the freight forwarder or NVOCC to
          its own actual customer (the real shipper and consignee). This is the document your customer
          sees and uses to claim their cargo at destination; they typically never see the Master B/L
          at all.</P>
        <H3>How they interlink</H3>
        <P>The forwarder/NVOCC sits in the middle of both contracts at once — it's the{" "}
          <strong>consignee</strong> named on the Master B/L (the carrier's customer), and the{" "}
          <strong>carrier</strong> named on the House B/L (its own customer's counterparty). Both
          documents describe the same physical container moving on the same vessel, cross-referenced
          by each other's B/L number, but they're legally two separate contracts of carriage covering
          two different legs of the same relationship — carrier-to-forwarder, and forwarder-to-shipper.</P>
        <P>CargoDesk builds this directly: every shipment gets a <Tag>BL01</Tag> House Bill of Lading
          (from CargoDesk's operator to the shipment's own Shipper/Consignee). The <Tag>MB01</Tag> Master Bill of
          Lading is always the carrier's: CargoDesk prints a copy of the one the carrier issued from its own data, or
          keeps the PDF the carrier sent (see <em>The carrier's Master B/L, until the cargo is released</em> under
          Shipping Instructions &amp; VGM). CargoDesk doesn't write a Master B/L of its own.</P>
        <P>An issued House B/L is a document of title, so it only moves forward. Confirming a BL01 issues
          it; after that it can't be deleted or set back to draft. If it's wrong, an admin clicks{" "}
          <strong>Void</strong> on the Documents page and gives a reason: it stays on record, marked
          Voided, and you can issue a new one. Void is refused while any original is still out
          (record them returned first), for a live eBL (it comes back through its platform), and
          once the B/L was surrendered for delivery or the cargo released against it, so two
          titles to the same cargo never exist. For the same reason a shipment holding an issued
          House B/L can't be deleted: cancel it instead. A shipment has one issued House B/L at a time, and
          generating a new draft replaces the previous draft.</P>
        <P>Issuing checks the B/L is complete first and, if not, lists what is missing: parties with
          their addresses, a notify party, vessel and voyage, the carrier's confirmed booking, the
          release type, the issuing legal entity's SCAC and address, and per container the seal, the
          number and kind of packages, the weight, description and HS code. A B/L that says{" "}
          <em>Shipped on board</em> needs every container loaded and is dated by the last one's
          loading, in the port's own date; until then, issue it as <em>Received for shipment</em>. An
          eBL isn't issued while paper originals are out. At destination,
          Mark Released waits until the originals are surrendered, collect charges are paid and the
          consignee isn't on credit hold; an admin or finance user can override with a reason. The
          Delivery Order can only be generated once the cargo is released.</P>
        <H3>The House B/L panel</H3>
        <P>The top of a shipment's <Tag>Documents</Tag> page shows the House B/L: where it is (Draft,
          Issued, Surrendered, Released), its record and history, and the next step.</P>
        <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Before issue</strong> — what is still missing, each with a link to the page where you fix it. Choose what the B/L says: <em>Shipped on board</em> (dated by the last container's loading, or a date you type) or <em>Received for shipment</em>; how many originals and non-negotiable copies; whether the freight shows as <em>as arranged</em> or with the shipment's charges; and the <strong>terms and conditions</strong>, which start as the export office's default and can be any language its legal entity (or the organisation) has. <Tag>Generate draft</Tag> makes a copy to check or send for approval (it says the number is assigned at issue); <Tag>Issue House B/L</Tag> takes the number, prints it dated today and issues it.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>The B/L number</strong> — taken from the issuing office's series when you issue (e.g. RTMHBL2600123: the prefix, the year, a sequence). An admin sets the prefix under Organisation → Offices → Edit. A voided number is never used again. For a B/L already issued on paper, type its number on <Tag>Conditions</Tag> first.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Terms and conditions</strong> — printed after the B/L, from a new page (a 2-page B/L has them from page 3), every page numbered; the B/L's own wording says which pages and which terms. The face stays in English; the terms are in the language picked. An admin keeps them under Organisation → B/L Terms: for each legal entity and language, a PDF for print and the same terms as text, which an eBL carries (a language without a PDF prints its text). Every save is a new version, and an issued B/L keeps the one it was issued with; an amendment keeps the original's. Each export office picks its default next to its B/L number prefix (Organisation → Offices → Edit); without one, English. CargoDesk's starter text is an example, not your terms: a draft can show it, but no House B/L is issued on it. When an admin stops offering a language, the offices that started with it start with English instead; the B/L Terms page names them before you confirm.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>A House B/L you upload</strong> — if the B/L was made in another system and you upload its PDF instead of generating it here, CargoDesk can't read the terms printed in your file. When you confirm it in the documents list, it is issued with the terms chosen in the House B/L panel's <em>Terms and conditions</em> row: the export office's default unless you pick others. The panel says so next to the choice while an uploaded B/L waits. Those terms are what CargoDesk records for the B/L, and an eBL issued from it carries their text. CargoDesk adds no pages to an uploaded file, so make sure your file prints the same terms. The starter text can't be chosen here either.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Clauses</strong> — an FCL B/L always prints <em>Shipper's load, stow and count</em> and <em>Said to contain</em>. Add the shipper's or a letter of credit's own clauses, one per line (up to 10): they print under the fixed ones and travel in the eBL, from the next draft or issue.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>The shipper's approval</strong> — once a draft is generated, <Tag>Send draft for approval</Tag> emails it to the shipper (the address starts as the shipper's own email) from the export office's mail account; an office without one records it as sent and you send the draft yourself. Record the answer: <Tag>Approved by the shipper</Tag>, or <Tag>Changes asked…</Tag> with what they asked for. A new draft has to be sent again. Issuing a draft the shipper hasn't approved asks you to confirm first (<Tag>Issue anyway</Tag>); it doesn't stop you.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>After issue, on paper</strong> — log who received the originals (<Tag>＋ Record handover</Tag>: to whom, in person, by courier with its tracking number, or by mail); the panel counts how many are out and with whom. When they come back, <Tag>＋ Record originals returned</Tag> (how many, from whom, the date and how). Record them as presented at destination (an Original B/L, with who presented them) or surrendered at origin: a telex release waits until every original handed over is back, and the panel says how many are still out; then the import office gets a task telling it to release without originals. Then <Tag>Release cargo</Tag>. A live eBL is surrendered only on its platform. The release dialog shows its three checks; an admin or finance user can override with a reason.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>On-board notation</strong> — a B/L issued as <em>Received for shipment</em> becomes a shipped-on-board B/L once every container is loaded: the panel says how many are aboard, and <Tag>Add on-board notation</Tag> dates it by the last container's loading. The next print shows both dates; an eBL's notation is made on its platform.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>House vs Master</strong> — once the carrier has drafted its Master B/L, a card compares the containers, seals, weights and packages on the two and lists any difference. A difference is a common reason for a customs hold (ICS2, AMS) at destination: correct the shipment and amend whichever B/L is wrong. It warns; it doesn't block. The Master B/L card shows the same check in one line.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Corrections</strong> — if the shipment changes after issue, the panel says what no longer matches. <Tag>Surrender for amendment</Tag> records the originals coming back, with the reason; then issue version 2, which keeps the same number and prints "VERSION 2 · AMENDED". An eBL is corrected by its holder asking on the platform.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Or electronic</strong> — <Tag>Issue as eBL</Tag> sends it to an eBL platform, issued to the shipper by its platform id (Customers → Identifiers, type WAVE, CARX…). The issuing legal entity needs a SCAC, a street address and a phone or email (Organisation → Branches). The holder endorses it on the platform; when the consignee asks to surrender it for delivery, CargoDesk checks payment and credit and releases the cargo.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Void, with a reason</strong> (admin only) — takes an issued House B/L out of use; it stays on record and a new one can be issued. Refused while originals are out, for a live eBL, and after surrender for delivery or release; the panel says which, next to the button.</li>
        </ul>
        <P>Packages for the B/L are entered on each container (Cargo): <strong>Packages</strong> (how many) and
          <strong> Kind of packages</strong> (carton, pallet, …). They are separate from the cargo manifest
          below the container. A dangerous-goods container also needs its <strong>UN number</strong> and
          <strong> proper shipping name</strong>; a reefer's set temperature prints as it is. To issue the B/L
          <em> to order</em>, choose it on <Tag>Conditions</Tag> → Consignee on the B/L (a Sea Waybill can't be).
          The printed B/L lists every vessel, the transshipment port and the on-carriage. In a test environment,
          <Tag>Test Tools → eBL Platform</Tag> plays the eBL platform: issue or refuse an eBL, endorse it, or ask
          CargoDesk to accept a surrender. The carrier booking links the carrier's own <strong>Master B/L</strong>
          (MB01), not the House B/L.</P>

        <H3>Who's who on a shipment</H3>
        <P><Tag>Shipper</Tag> the party sending the goods · <Tag>Consignee</Tag> the party receiving
          them · <Tag>Notify Party</Tag> who the carrier alerts on arrival, often the same as the
          consignee · <Tag>Principal</Tag> CargoDesk's own commercial customer of record for the
          shipment, the one it's billed to; the Incoterm sets it unless someone picks one (Chapter 6) · <Tag>NVOCC</Tag> a Non-Vessel Operating Common Carrier — acts as a carrier to its
          own customer while being a shipper to the real vessel operator, exactly the dual role
          described above. Assign any of these from a shipment's Parties & Offices page.</P>

        <div style={{ marginTop: 16, padding: "12px 16px", background: T.bg,
          border: `1px solid ${T.border}`, borderRadius: 8 }}>
          <div style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted, lineHeight: 1.7 }}>
            📋 <strong style={{ color: T.text }}>Further reading:</strong> for a deeper dive with
            worked examples, see{" "}
            <a href="https://docshipper.com/shipping/bill-lading-complete-guide/" target="_blank" rel="noreferrer"
              style={{ color: T.accent }}>DocShipper's Bill of Lading guide</a>{" "}
            and{" "}
            <a href="https://www.hoeghautoliners.com/news/what-is-roro-shipping" target="_blank" rel="noreferrer"
              style={{ color: T.accent }}>Höegh Autoliners on Ro-Ro shipping</a>.
          </div>
        </div>
      </div>
    ),
    "si-vgm": (
      <div>
        <H2>Shipping Instructions & VGM</H2>
        <Dek>Two pre-departure compliance steps that sit alongside the booking, not inside it —
          both live under <Tag>Booking & Routing</Tag> in a shipment's sidebar, and both go to the
          carrier as standard DCSA messages: Shipping Instructions 3.0 and VGM 1.0. A carrier that
          isn't connected yet is played by the demo carrier, as for bookings.</Dek>

        <H3>Shipping Instructions (SI)</H3>
        <P>Shipping Instructions is the shipper's own submission of the final Bill of Lading
          data — parties, container/seal numbers, marks & numbers, cargo description — to the
          carrier ahead of the SI cutoff. Open <Tag>Booking & Routing → Shipping Instructions</Tag>,
          fill in the SI cutoff and any special instructions, and <Tag>Save Draft</Tag>. A shipment
          needs a Shipper and a Consignee set (Parties & Offices) plus at least one container
          before <Tag>Submit</Tag> is available.</P>
        <P><Tag>Submit</Tag> sends them to the carrier. The carrier must already have confirmed the
          booking, because the instructions quote its booking number. Every container needs its
          number, seal, HS code, gross weight and cargo description, and the export office's legal
          entity needs a phone or email (Organisation → Branches) for the carrier to reach. If
          anything is missing, the message lists it and nothing is sent. When the shipment has an NVOCC,
          the NVOCC is the shipper, because these instructions are for the carrier's Master B/L.</P>
        <P>Once submitted, the record locks. The carrier then answers:</P>
        <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}>it <strong>drafts its Master B/L</strong> from them: <Badge variant="success">Confirmed</Badge>, and the
            draft appears below the instructions for you to review;</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}>it <strong>asks for an update</strong>: <Badge variant="danger">Rejected</Badge> with the
            carrier's reason. <Tag>Reset to Draft</Tag>, correct the shipment, and submit again. The
            correction goes as an update under the same carrier reference.</li>
        </ul>
        <P>A declined one is final, and the next submit sends new instructions. Confirmed or Submitted
          SI unlocks a formal <Tag>SI01</Tag> document under Generate Document.</P>
        <P>While the carrier holds the instructions, <Tag>Send update</Tag> sends the shipment's data as it
          is now (a corrected seal, a House B/L issued since) under the same reference, and the carrier
          redrafts. <Tag>Cancel instructions</Tag> asks you to confirm, then cancels them at the carrier,
          which voids its draft. An update the carrier hasn't worked in yet can be cancelled on its own. Once
          the carrier has issued the Master B/L, nothing here can change any more.</P>

        <H3>The carrier's Master B/L</H3>
        <P>When the carrier drafts its Master B/L, a card opens under the instructions. It shows the critical
          information first:</P>
        <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}>where it stands: drafted, approved, issued, surrendered for delivery;</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}>anything that <strong>differs from what you sent</strong>, at the top, your value next to
            the carrier's;</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}>six key facts, each marked ✓ (same as sent) or ≠ (changed): the document and originals, the
            vessel and voyage, the shipper, the consignee, the ports, and the containers with their
            weight and seals.</li>
        </ul>
        <P><Tag>Show all fields</Tag> opens the field-by-field comparison. Click the card's title to fold
          it away. If the draft is right, <Tag>Approve draft</Tag>. If something needs correcting, fix
          the shipment and use <Tag>Send update</Tag>. A task sits on the export office's Kanban until the
          draft is approved. When the carrier issues it, the shipment takes the Master B/L number and{" "}
          <Tag>B/L Issued</Tag> completes. When the B/L is surrendered for delivery, the carrier marks the
          instructions complete.</P>
        <P>A House B/L you have issued travels inside the Master's instructions where the destination's
          advance filing needs House-level data (EU ICS2, US AMS, Mercosur). Its packages then need their
          package code, and its HS code the destination tariff's digits; the submit tells you if either is
          missing.</P>
        <H3>Amending the issued Master B/L</H3>
        <P>Once the carrier has issued the Master B/L, <Tag>Send update</Tag> is closed. To correct it, fix
          the shipment first (say customs replaced a seal, or the notify party changed), then click 
          <Tag>Request amendment</Tag> on the card. CargoDesk shows what differs between the issued B/L and the
          shipment now; nothing is sent if nothing does. <Tag>Send amendment</Tag> sends the issued B/L with
          your corrections; everything the carrier decides stays as issued.</P>
        <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Waiting:</strong> until the carrier works on it, <Tag>Cancel the amendment</Tag>
            withdraws it.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Declined:</strong> the card shows the carrier's reason and a task goes to the export
            office. Correct the shipment again and request a new amendment, or settle it with the carrier.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Accepted:</strong> return the original B/Ls to the carrier (a task reminds the export
            office until it has them). The carrier then issues the amended B/L under the same number, and the
            card lists what changed.</li>
        </ul>
        <P>A carrier that doesn't take amendments through DCSA is named as such; ask it directly.</P>
        <Callout type="tip">The Container/Seal Detail table on this page flags, in amber, any
          container still missing a seal number, marks & numbers, or cargo description — worth a
          glance before you submit, since those fields render blank on the generated document
          otherwise.</Callout>

        <H3>The carrier's Master B/L, until the cargo is released</H3>
        <P>The shipment's <Tag>Documents</Tag> page shows the carrier's Master B/L under the House B/L, in whichever
          form it reaches you:</P>
        <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>From the carrier's data</strong> — once the carrier has issued it, <Tag>Print the carrier's B/L</Tag> prints it word for word from what the carrier sent, with the carrier's own terms after it. It is a copy, marked COPY · NOT NEGOTIABLE: only the carrier's originals or its eBL are the title to the cargo.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>The carrier's PDF</strong> — <Tag>Upload the carrier's PDF</Tag> saves it as MB01 and reads it: the B/L number, each container and the vessel, found or not, and any container it names that isn't on the shipment. A scan has no text to read: tick each item once you have checked it by eye.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Paper originals</strong> — record each step as it happens: received from the carrier (how many, from whom, the courier), sent to destination, surrendered to the carrier, released. For a telex release, surrender them at origin straight after receiving them.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>An eBL</strong> — the platform and the eBL's reference, then issued, transferred to destination, surrendered, released. CargoDesk doesn't connect to the platform: do each step there, then mark it here.</li>
        </ul>
        <P>A sea waybill has nothing to surrender: only the carrier's release is recorded. The form is set from what
          the carrier issued (or the shipment's Master B/L release type) and can be changed until a step is recorded. Each
          step has a date (your own day; not one still to come) and goes on the shipment's History; a step recorded by
          mistake can be undone with a reason. When you release the cargo against the House B/L before the carrier has
          released the Master, the release dialog notes it; it doesn't stop you.</P>
        <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Who does what</strong> — the export office prints the copy, uploads and checks the carrier's PDF, and records what happens at origin: the originals or the eBL received, sent or transferred to destination, a surrender at origin. Either office records the surrender at destination and the carrier's release. You can undo only a step your office could have recorded. The import office sees the rest, and the panel tells it which step the export office records next.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>After the shipment is closed</strong> — on a Completed or Cancelled shipment the panel stays open: you can still upload the carrier's PDF, print the copy and record or undo steps, so the file is complete for the record (in the US, for example, every document of a shipment must stay available). Only the form (paper, eBL or sea waybill) is fixed.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>A new PDF, or printing again</strong> — the earlier one stays in the documents list, marked Voided and "Replaced by" the new file. If you delete or void the carrier's PDF in the documents list, the panel lets go of it too; upload the right one again.</li>
        </ul>
        <H3>VGM (Verified Gross Mass)</H3>
        <P>SOLAS requires a verified weight for every container before it can be loaded, declared
          one of two ways: <strong>Method 1</strong> — weighing the fully packed container — or{" "}
          <strong>Method 2</strong> — a certified sum of the cargo/dunnage weight plus the
          container's own tare weight. Open the shipment's <Tag>VGM</Tag> Export Service page, set
          each container's weight and Method, then move its status to{" "}
          <Badge variant="info">Submitted</Badge> — CargoDesk won't let a container move past{" "}
          <Badge variant="default">Pending</Badge> without a Method on file.</P>
        <P>Moving a container to Submitted sends its VGM declaration to the carrier. If no weight or
          Method is set, or the carrier refuses it, nothing is saved. A corrected weight or Method sends
          the declaration again, replacing the first. Moving the container back to Pending withdraws
          it at the carrier.</P>
        <P>Every declaration is kept. Open <Tag>Declarations</Tag> on a container to see them, newest first,
          with what was declared, when, by whom and for whom. Each one has its own files:</P>
        <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Evidence</strong>: the weighbridge ticket (Method 1) or the weight calculation
            (Method 2). Attach it with <Tag>Attach weighbridge ticket</Tag> or <Tag>Attach weight calculation</Tag>.
            Until you do, the container shows <strong>No evidence on file</strong>. A corrected weight is a
            new declaration, so it needs its own evidence.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>VG01 VGM Declaration</strong>: the printable, signed declaration, made with{" "}
            <Tag>Generate VG01</Tag>.</li>
        </ul>
        <P>The evidence stays in CargoDesk: the carrier's VGM message carries no attachments. A container
          whose VGM the carrier holds can't be removed until you set it back to Pending, which withdraws it.</P>
        <P>In Test Tools, a submitted VGM can be marked <Badge variant="success">Accepted</Badge> or{" "}
          <Badge variant="danger">Rejected</Badge>, which stands in for the terminal's check. A rejected
          container shows its reason and a one-click <Tag>Reset</Tag> back to Pending for correction. The
          page's own Message Thread shows every declaration and response for the shipment in one place.</P>
        <Callout type="note">Once every container on a shipment has reached Submitted VGM (or, more
          precisely now, once Shipping Instructions is actually submitted), the shipment's 
          <Tag>SI Submitted</Tag> milestone auto-completes — whichever of the two happens first.</Callout>

        <H2>The carrier's Arrival Notice</H2>
        <P>On the import side, <Tag>Booking &amp; Routing → Arrival Notice</Tag> shows the carrier's DCSA Arrival
          Notice for the shipment's Master or House B/L. It arrives on its own when the carrier publishes it; 
          <Tag>Ask the carrier again</Tag> fetches it by the B/L number. A new version replaces the old one, and
          History keeps both.</P>
        <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Key facts:</strong> the vessel, when it arrives, where to pick up (with the pickup
            number), where to return the empties, and whether freight, the original B/L and customs are
            released. The arrival date moves the shipment's ETA, unless the vessel has already been reported
            as arrived.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Free time:</strong> the carrier's demurrage and detention days for each container.
            Empty free days on a container are filled in. Where the container already says something else,
            the row shows both: <Tag>Keep</Tag> yours or <Tag>Use</Tag> the carrier's.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Charges:</strong> what the carrier will collect at destination. Tick the ones to add and
            click <Tag>Add as accruals</Tag>: each becomes a BUY cost from the carrier. A charge that looks
            already entered (same amount, or the same charge) is flagged and starts unticked.</li>
        </ul>
        <P><Tag>Generate AN01 from it</Tag> builds CargoDesk's own arrival notice to the consignee with the
          carrier's arrival date, last free day, pickup and return points.</P>
        <Callout type="tip">The vessel's arrival and departure at the berth can also come from the port call
          (DCSA Port Call). They move the shipment's sea leg like the carrier's own times do, and never undo a
          confirmed one.</Callout>
      </div>
    ),
    mdm: (
      <div>
        <H2>Master Data Management (MDM)</H2>
        <P>MDM is the reference layer for all operational data. Changes here propagate automatically to shipment forms and the dashboard.</P>
        <P>A new installation starts with its reference data in place: when CargoDesk first starts it loads the ports, carriers, countries with their trade lanes, regions, commodities and HS codes from its own data files, and downloads the SMDG terminal list (see Facilities). Nobody runs a script or uploads a file. A later release that brings new entries adds only those; anything you changed or removed stays as you left it.</P>
        <H3>Suppliers</H3>
        <P>The companies you buy from, kept apart from the companies you ship for (Customers): <strong>Carriers</strong> and their <strong>Line Agents</strong>, with more suppliers to come. <Tag>Suppliers</Tag> in the Master Data menu opens a page with a card for each list; the lists are also under it in the menu.</P>
        <H3>Carriers</H3>
        <P>Add, edit, or remove ocean carriers. Each carrier requires a SCAC code (e.g. <Tag>MAEU</Tag>) and a full name. Carriers listed here appear in the shipment carrier dropdown.</P>
        <P>Click a carrier's code (or <strong>Line agents &amp; accounts</strong> in its menu) to open its profile, with three tabs:</P>
        <P><strong>Line agents</strong> — who covers what for the carrier: each port or country, for exports or imports, and the line agent that books, handles the import or bills there. It's read-only: the agents and their coverage are kept in Line Agents (click a name to open that agent). <strong>Check a route</strong> shows the four agents any port of loading and discharge would get.</P>
        <P><strong>Our account numbers</strong> — your customer number at the carrier for each of your legal entities that books with it, and (if the carrier asks) the name it gives that code. A booking carries the number of the legal entity behind the shipment's export office.</P>
        <P><strong>Connection</strong> — the carrier's DCSA connection (Carrier Integrations). There is one per carrier; what differs by country or entity is the account number. If you change a connection's address (its base URL or its token URL), enter its saved secret again: a saved credential, API key or client secret is only sent to the address it was saved for, and the form marks the fields to fill. <strong>Book by e-mail</strong>: with no connection, the carrier's bookings go by e-mail to its booking agent (see Line Agents). A carrier with no connection is booked by e-mail in production anyway; outside production the built-in demo carrier answers instead unless this is ticked.</P>
        <H3>Line Agents</H3>
        <P>The carriers' local agents and offices: who takes your bookings, who bills you and who handles the import, port by port. Line agents are never customers. Each profile is <strong>one agency for one carrier</strong>: an agency that acts for two lines has two profiles, and when they share a tax number each shows <strong>Same company</strong> (nothing is shared between them). The booking request names the booking agent, so the carrier routes your booking to its local agent rather than its head office.</P>
        <P>Click a row to open the profile: the company (location as any UN/LOCODE, so an office in Madrid is <Tag>ESMAD</Tag>; tax number; <strong>creditor code</strong>, how your finance system knows it when it bills you), its <strong>desks</strong>, its <strong>coverage</strong>, the services it provides, its hours and its history. The Active switch takes an agent out of new shipments; shipments that have it keep it.</P>
        <P><strong>Desks</strong> — an address per kind of message: Bookings, Documentation &amp; B/L, Import &amp; release, Equipment &amp; D&amp;D, Accounts, and General, which is used whenever the desk needed has no e-mail. CargoDesk fills in the right desk wherever it writes to the agent, and you can always change it before sending: the booking request names the Bookings desk as its contact; Send by e-mail fills in the Bookings desk for a BR01 and the Documentation desk for an MB01 or DG01; Freight Audit's <strong>E-mail the dispute</strong> goes to the Accounts desk of the agent that issued the invoice (the Equipment desk for a detention or demurrage line); the Arrival Notice page's <strong>Ask for release</strong> goes to the import agent's Import desk.</P>
        <P><strong>Coverage</strong> — where the agent acts for its carrier. Each row is a port or a whole country, for exports or imports, and a role: <strong>Booking office</strong> (takes your bookings, exports only), <strong>Import office</strong> (handles the arrival, imports only) or <strong>Billing office</strong> (the company that invoices you). A row for a port beats a row for its country, and one agent covers a place, side and role per carrier. For example: Spain, export, booking → the Madrid agent; ESBCN, export, billing → the Barcelona company. With no billing row, the booking agent bills the export side and the import agent the import side.</P>
        <H3>Vessels</H3>
        <P>The IMO vessel registry: each ship with its IMO number, flag, build year and tonnage. Search by name, IMO, or type. A test or demo installation starts with a sample list of 350 retired ships to try CargoDesk with; a production installation starts with none. Ships arrive by themselves once AIS Vessel Tracking is on (each one the first time its report comes in), and you can add one with <Tag>＋ Add Vessel</Tag>. A vessel with no confirmed name yet shows <em>"Name pending — awaiting a clean AIS report"</em> rather than garbled data; it fills in automatically once a real position report comes through.</P>
        <Screenshot src={imgMdmVessels} alt="The Master Data Vessels list" caption="Master Data → Vessels — a searchable index of the IMO registry." />
        <H3>Commodities</H3>
        <P>The freight commodity code list, each code with its own grade classification. Add a custom code if the one you need isn't already there. Shipments, quotes, opportunities and contracts all name their commodity by a code from this list. A shipment's commodity is set on the New Shipment form or later on its <Tag>Conditions</Tag> page. It is used in three places:</P>
        <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Contracts</strong> — a contract's <Tag>Commodity Types</Tag> lists the commodities it covers. <Tag>9999</Tag> (FAK, Freight All Kinds) covers every commodity, and a contract saved with none picked is FAK.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Space</strong> — a space configuration can hold space for one of its contract's commodities. A shipment counts against it, and Where to book offers it, only when the configuration is for the shipment's commodity or for FAK.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>The booking</strong> — the commodity's description goes to the carrier on the booking request.</li>
        </ul>
        <H3>Port Locations</H3>
        <P>The port database contains 14,000+ UN/LOCODE records with coordinates. Use the search bar to filter by code or name. Every row with coordinates includes a <strong>📍 Map</strong> link that opens Google Maps at that location. You can add custom ports or edit existing ones.</P>
        <H3>Linked Ports</H3>
        <P>Create links between ports that share a geographical area (e.g. <Tag>USLAX</Tag> → <Tag>USLGB</Tag>). Useful for matching booking data where the same physical port appears under multiple codes.</P>
        <H3>Facilities</H3>
        <P>The terminals and depots a trucker goes to (under Port Locations). The terminals come from the SMDG Terminal Code
          List, the code list carriers use for terminals (e.g. <Tag>NLMVII</Tag>, APM Terminals Maasvlakte 2). CargoDesk downloads
          it once when it first starts, and tries again later if it couldn't reach it. After that an admin fetches the latest
          list with <Tag>Update from SMDG</Tag>; if the download fails, <Tag>Upload the CSV</Tag> takes the file instead.
          A copy opened and saved in a spreadsheet keeps its dates (1/19/2022 or 19.01.2022): CargoDesk works out from the
          file itself whether the day or the month comes first, and if the file can't tell, it leaves those dates empty and
          says how many, so Update from SMDG is the better source. A spreadsheet also drops leading zeros from codes
          (Weihai Port's 00001 becomes 1): the import warns about the codes that are only digits, and where such a code is a
          terminal you already have without its zeros, it keeps that terminal instead of adding a copy.
          A terminal that closes drops out of the pickers by itself; you can only switch one off. Depots aren't on any open
          list: add them with <Tag>＋ Add depot</Tag>, with a BIC facility code if you have one. A facility a Pickup or Delivery
          stop uses can't be removed: switch it off instead.</P>
        <H3>Trade Lanes</H3>
        <P>14 FIATA high-level trade lanes are pre-configured (<Tag>FE</Tag>, <Tag>EU-N</Tag>, <Tag>ME</Tag>, etc.). Each lane lists its assigned countries. Use the edit modal to search for countries by name or ISO2 code and add or remove them from the lane.</P>
        <H3>Countries</H3>
        <P>ISO 3166-1 alpha-2 country registry pre-populated with 193 UN member states and key territories. Each country shows its assigned trade lanes and seaport count. Click <strong>View Locations</strong> to see all UN/LOCODE ports for that country.</P>
        <H3>UN Location Codes</H3>
        <P>A complete index of all 5-character codes in the system. The <strong>Has Seaport?</strong> column shows ✅ for any code that matches a port in the Port Locations database, and <Tag>—</Tag> for codes referenced in shipments but not yet in the master data.</P>
        <H3>Contracts</H3>
        <P>A contract's <strong>routing lines</strong> are the routes it prices. Each leg of a line has a type in its{" "}
          <Tag>Leg</Tag> column, the same types as a shipment's route: <Tag>Pick-up</Tag> when the carrier collects the
          container before the port of loading, <Tag>SEA</Tag> for the sea legs, and <Tag>Delivery</Tag> when the carrier
          delivers it after the port of discharge. A Pick-up leg's From lists the places the carrier collects from (add
          several, or leave it empty for anywhere), the kind of place (Door, CY, Terminal, CFS) and, under{" "}
          <Tag>By</Tag>, how (Barge, Rail, Truck, or Any). A barge from a door in Ho Chi Minh City to the Vung Tau
          terminal is a Pick-up leg VNSGN, Door, to VNVUT, by Barge, followed by the SEA leg VNVUT to USSAV. Choosing
          Pick-up moves the leg to the top of the line and Delivery to the bottom; a line has at most one of each, and a
          second one is refused with what's wrong and the order a line follows. Shipments are then offered only the lines
          whose Pick-up and Delivery legs serve their own carrier's haulage.</P>
        <P>Each <strong>rate</strong> row has a container type (or All) and, under <Tag>Applies to</Tag>, which
          containers it prices: <em>Every container</em>, <em>Reefers only</em> (a reefer surcharge) or <em>DG
          only</em> (a dangerous goods surcharge). A shipment's buy price adds up the rows for its own containers: each
          type's rate times how many it has, the all-type charges, once per B/L for per-B/L rows, all in USD. A reefer
          with no rate of its own takes its dry type's (40RF → 40HC) plus the reefer rows; a non-operating reefer is
          priced as dry. A container type with no rate at all makes the price incomplete, and that contract can't be
          booked from Where to book or the contract search for the shipment.</P>
        <H3>Lane Steering</H3>
        <P>The order in which carriers should be tried on a trade lane (for everyone, or for one
          customer), each on one of its contracts, with a note on the line and an optional switch
          that moves an unanswered booking to the next carrier automatically. It is what{" "}
          <strong>Where to book</strong> shows when a contract is assigned, and escalations offer it
          first. Each option lists the space configurations on its contract; one with none is{" "}
          <em>order only</em> (no cap). <Tag>Check</Tag> shows what the booking desk would be told
          for a shipment you type in. Only admins and Trade Managers can change it.</P>
        <H3>Reason Codes</H3>
        <P>The reasons a booking desk picks when a booking doesn't follow the plan, under Lane Steering. Each
          code says where it can be picked: <strong>Against the steering</strong> (a lower option while a higher
          one has space), <strong>Without the steering</strong> (the contract search instead of Where to book) or{" "}
          <strong>Skipping a space configuration</strong> (a lane no steering covers). <Tag>Needs a note</Tag>{" "}
          asks the person to say what happened, like <em>Other</em>. The list starts with the usual reasons
          (the customer asked for another carrier, transit time, price, the steered carriers rejected it, no
          equipment, allocation exhausted, carrier-direct booking, customer request, operational exception,
          other). Each code has an <strong>Active</strong> switch: switch off the reasons your company doesn't use and
          no one can pick them; the shipments that carry them keep them, and one click switches them on again. The
          last active reason of a kind can't be switched off, so a booking that needs a reason can always get one.
          A code a shipment carries can't be removed, only switched off. Admins and Trade Managers edit the list.
          Credit-note reasons are a separate list (Finance → Invoice Reason Codes).</P>
        <H3>Margin Rules</H3>
        <P>The margin a quote adds on top of what was bought: a fixed amount per container on the
          ocean freight, or a percentage of the buy, for a customer, a trade lane and a container type
          (blank = any), with a minimum margin. The most specific rule applies — the customer's own on
          the lane and container, then the customer's for any lane, then everyone's on the lane, then
          everyone's default. A rule suggests and checks; it never stops a quote. Only admins and
          Trade Managers can change it.</P>
        <H3>Carrier offices on a shipment</H3>
        <P>When a shipment is created, and again whenever its carrier, port of loading or port of discharge changes, CargoDesk picks the carrier's four offices for it from the carrier's coverage: the <strong>booking office</strong> and <strong>origin billing</strong> (from the port of loading), the <strong>import office</strong> and <strong>destination billing</strong> (from the port of discharge). They show as four tiles on <Tag>Contracts &amp; Schedules</Tag>, each saying why it was picked. A change in Master Data never rewrites a shipment that already has its offices.</P>
        <P>The export side can pick another office of the carrier for the booking and origin billing tiles, the import side for the other two; <strong>From coverage</strong> picks it again from the carrier's coverage. If a port has no office of its own but is linked to two ports that each have one, CargoDesk won't guess: the tile lists both, and the shipment's header shows <Tag>Carrier Office Picks Needed</Tag> until someone picks one.</P>
        <P>Carrier offices replaced the Carrier Agents list and the "Line Agent (Export/Import)" parties in November 2026; existing shipments kept their Line Agents as their booking and import offices. Since December 2026 they are kept as line agents under Master Data → Suppliers → Line Agents, with their desks.</P>
        <H3>Booking a carrier by e-mail</H3>
        <P>A carrier with no DCSA connection is booked by e-mail. On <Tag>Carrier Booking → Details</Tag> the booking request section shows where it goes: the Bookings desk of the shipment's booking agent (its General desk when Bookings has no e-mail). Change the address if you need to; the shipment keeps the one you used, with a link back to the desk's address. <strong>Send booking request by e-mail</strong> builds the BR01 Carrier Booking Request, saves it to the shipment's documents and e-mails it from the export office. The booking is then Pending.</P>
        <P>The carrier answers by e-mail, so record its answer on <Tag>Booking &amp; Review</Tag>: <strong>Confirmed</strong> with its booking number, or <strong>Rejected</strong> with the reason. From then on it counts as the carrier's answer, as if it had come through a connection: the space, the milestones, the e-mails to your people, and an escalation when it's rejected. An update of a confirmed booking and a cancellation go to the same address the same way; record the carrier's answer to each.</P>
      </div>
    ),
    "ais-integration": (
      <div>
        <H2>AIS Vessel Tracking</H2>
        <P>CargoDesk can listen to a live feed of real ship movements — AIS (Automatic Identification
          System) is the radio signal every ocean-going vessel broadcasts by international
          requirement, reporting its identity and position. Connected, it does two things
          automatically, with no manual data entry: keeps the Vessels registry accurate, and confirms
          when a shipment's own vessel has actually sailed or arrived.</P>
        <H3>Keeping the Vessels registry fresh</H3>
        <P>When AIS reports a vessel CargoDesk doesn't recognize yet, it's added to Master Data →
          Vessels automatically — no admin has to hand-enter its IMO number, name, or flag first. If a
          known vessel's reported name ever changes (a real ship can be renamed or re-flagged over its
          life), CargoDesk logs that as a <Tag>RENAMED</Tag> event on the vessel's own history rather
          than silently overwriting it — and won't log the same event twice just because the same,
          unchanged name is reported again on a later pass. A vessel confirmed this way shows a small{" "}
          <Tag>AIS</Tag> badge in the Vessels list — hover it to see the date it was last seen live.</P>
        <H3>Confirming a shipment's actual departure and arrival</H3>
        <P>Every sea leg on a shipment carries an ETD/ETA that starts as an estimate. Once AIS reports
          the assigned vessel has genuinely left the Port of Loading or reached the Port of
          Discharge — a real change in navigational status near that port, not just a position update
          in transit — CargoDesk updates that same ETD or ETA field <strong>in place</strong> with the
          real date, rather than adding a second "actual" field alongside it. A small 🚢 ship icon
          appears next to a confirmed value on the Route Legs table so you can tell an estimate from a
          confirmed fact at a glance. This only ever fills in what's still an estimate — it never
          overwrites a value you've already typed in yourself, and if you do edit a confirmed field by
          hand afterward, that edit always wins and the confirmed marker clears.</P>
        <H3>Turning it on</H3>
        <P>Go to <Tag>Application Settings → API Controls → External APIs</Tag> and find the{" "}
          <strong>AIS Vessel Tracking</strong> card. The default provider is aisstream.io — free,
          no payment, no hardware required, just a signup for an API key. Paste the key in and save;
          CargoDesk connects automatically and reconnects on its own if the connection ever drops.</P>
        <H3>Checking it's connected</H3>
        <P>On the same AIS Vessel Tracking card, click <Tag>Test</Tag> — it reports{" "}
          <Tag>Connected · N vessel(s) tracked</Tag> when the feed is live, or the actual connection
          error when it isn't. The <Tag>System Health</Tag> link in the footer (bottom right of every
          page) lists it too, alongside every other internal and external service, as a quick
          pass/fail check.</P>
        <Callout type="tip">AIS confirmation also completes the matching <Tag>Vessel Departed</Tag>{" "}
          / <Tag>Vessel Arrived</Tag> step on the shipment's Milestones page automatically, the moment
          the real departure or arrival is detected — no manual click needed, and it's noted there
          as completed by "System (Auto)" so it's clear where the date came from.</Callout>
      </div>
    ),
    "document-templates": (
      <div>
        <H2>Document Templates (the Document Builder)</H2>
        <P>By default, every generated document — Bill of Lading, Commercial Invoice, and the rest
          — comes from a fixed layout built into CargoDesk. The Document Builder lets you design
          your <strong>own</strong> layout instead, for a specific office, a specific carrier, or
          both — with no code change and nothing for CargoDesk's engineers to ship. It's reached
          from <Tag>Master Data → Document Templates</Tag>, and creating or editing a template
          needs an admin, operator, or trade manager account.</P>
        <Callout type="warn"><strong>House Bill of Lading (BL01) only, for now.</strong> Every
          other document type — Commercial Invoice, Packing List, and the rest — still always
          renders through its built-in layout. Support for more document types is planned, not a
          permanent limit.</Callout>

        <H3>Creating a template</H3>
        <P>Click <Tag>+ New Template</Tag>. Give it a name you'll recognize later (e.g.{" "}
          <em>"Rotterdam / Maersk House B/L"</em>), then choose how narrowly it should apply:</P>
        <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Office</strong> — leave blank to apply to every office, or pick one to scope it there only.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Carrier</strong> — same idea: blank means every carrier, or pick one specific carrier.</li>
        </ul>
        <P><Tag>Create & Open Editor</Tag> saves the template (empty, to start) and takes you
          straight into the canvas.</P>
        <Screenshot src={imgDocTemplatesList} alt="The Document Templates list page showing two templates" caption="Document Templates — one row per template, showing exactly which office and carrier it's scoped to. A row scoped to 'Any office' or 'Any carrier' applies wherever nothing more specific matches." />

        <H3>Designing the layout</H3>
        <P>The canvas is a real page-sized surface (A4 by default) that starts blank — you build
          up the layout by adding fields and arranging them wherever you want, like a simple
          poster or PDF design tool:</P>
        <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}>Pick a value from one of the <Tag>Shipment…</Tag> / <Tag>Shipper…</Tag> / <Tag>Consignee…</Tag> / <Tag>Document…</Tag> dropdowns to drop a field bound to real shipment data — B/L number, vessel, shipper's company name, and so on. <em>Document → Terms reference</em> prints the sentence that says where the House B/L's terms and conditions are ("…on page 3 of this Bill of Lading (English, Rotterdam Branch, version 2)…"): the terms always follow your layout from a new page, so place this field where your face mentions them.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><Tag>+ Free Text</Tag> adds a field with your own fixed wording instead — a heading like "BILL OF LADING," a label, boilerplate text — anything that doesn't come from the shipment.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><Tag>+ Table</Tag> adds a repeating region, one row per container on the shipment — pick which columns it shows and in what order from its own inspector.</li>
        </ul>
        <P>Click a field to select it, then drag it anywhere on the page. A small handle appears
          in its bottom-right corner when selected — drag that to resize it instead of move it.</P>
        <P>With a field selected, the panel on the right — the <strong>Inspector</strong> — is
          where you fine-tune it: for a text field, switch its <Tag>Source</Tag> between a
          Shipment Value and Free Text, adjust font size, alignment, and weight (Normal/Bold); for
          a table, add or remove columns and change what each one is bound to. <Tag>Delete
          Field</Tag> (or <Tag>Delete Table</Tag>) removes whatever's selected.</P>
        <Screenshot src={imgDocTemplatesEditor} alt="The Document Template canvas editor with a heading, B/L number, shipper, consignee, and a container table placed on the page" caption="The canvas editor. The selected field (orange border, left) shows its properties in the Inspector on the right — this one's a Free Text heading, bold, size 16." />

        <H3>Preview before you save</H3>
        <P>Click <Tag>👁 Preview</Tag> at any time to see the layout rendered with realistic
          sample data — instantly, with no server round-trip, since the whole thing renders in
          your browser. <Tag>✎ Back to Editing</Tag> returns you to the canvas with everything
          exactly as you left it.</P>
        <Screenshot src={imgDocTemplatesPreview} alt="The live preview of the template rendered with sample shipment data" caption="Preview — the same layout, rendered with realistic sample data so you can check spacing and alignment before it's ever used on a real shipment." />
        <P>When it looks right, click <Tag>Save</Tag>. There's no separate draft/published state
          — a saved template is live immediately, the next time someone generates a House B/L that
          matches its scope.</P>

        <H3>Which template a shipment actually gets</H3>
        <P>When someone generates a House B/L, CargoDesk looks for the most specific template that
          matches the shipment's own Export Managing Office and carrier, checked in this order:</P>
        <ol style={{ margin: "0 0 10px", paddingLeft: 20 }}>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}>A template scoped to <strong>this exact office and this exact carrier</strong>.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}>A template scoped to <strong>this office, any carrier</strong>.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}>A template scoped to <strong>any office, any carrier</strong> — a true fallback template.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}>If nothing matches at all, the shipment's House B/L renders through CargoDesk's own <strong>built-in layout</strong>, exactly as it always did before you ever created a template.</li>
        </ol>
        <Callout type="tip">This is why a template scoped to "Any office / Any carrier" is worth
          creating even if you also have office- or carrier-specific ones — it becomes the
          catch-all for every combination that doesn't have its own dedicated layout.</Callout>

        <H3>Editing or removing a template</H3>
        <P>Open the <Tag>⚙</Tag> action menu on any row and choose <Tag>Edit</Tag> to go straight
          back into the canvas, or <Tag>Delete</Tag> to remove it. Deleting is safe, not
          destructive to past documents — any shipment that matched it simply falls back to
          whichever template (or the built-in layout) matches next; nothing already generated
          changes retroactively.</P>
      </div>
    ),
    "concurrent-editing": (
      <div>
        <H2>Concurrent Editing</H2>
        <P>CargoDesk doesn't merge two people's edits to the same shipment — whoever gets there
          first keeps the pen until they leave, and everyone else sees a read-only copy in the
          meantime, so two people can never accidentally overwrite each other's changes.</P>
        <H3>How it works</H3>
        <P>The moment an operator or admin opens a shipment (any of its pages — Overview, Cargo,
          Parties, Schedules, Accounting, and so on), that shipment is claimed for them. If someone
          else with edit rights opens the same shipment while it's claimed, they see a{" "}
          <strong>🔒 Locked by {"{name}"}</strong> badge in the shipment header and a{" "}
          <strong>View Only</strong> banner on Overview naming who holds it — every Save button and
          edit control on every page behaves exactly as it does for a Viewer account until the lock
          is released. Nothing needs to be reloaded to see the change either way: as soon as the
          first person leaves the shipment, everyone else watching it regains full edit access
          immediately.</P>
        <H3>Releasing the lock</H3>
        <P>Navigating away from the shipment (back to the list, or to a different shipment) releases
          it right away for the next person. If a tab is closed, crashes, or loses its connection
          without a chance to release cleanly, the lock clears itself automatically after 30 minutes
          of inactivity — there's no separate "unlock" button to press, and nobody needs to be
          reached to free it up.</P>
        <Callout type="note">A Viewer-role account is unaffected by any of this — it was already
          read-only regardless of who else has a shipment open.</Callout>
      </div>
    ),
    "qa-export": (
      <div>
        <H2>Reproducing an Issue (Export for QA)</H2>
        <P>When something goes wrong on a shipment in the live system, an admin can save that shipment as one file, and QA
          can import it into a test system to see the same thing happen there. Both steps are for admins only.</P>
        <H3>Export the shipment (live system)</H3>
        <P>On the shipment, click the download icon at the right of the header (<Tag>Export for QA</Tag>). Write what went
          wrong and the steps that show it, one step per line, then <Tag>Download the file</Tag>. The window lists what goes
          in: the shipment and everything recorded on it (containers, route, booking, carrier messages, B/Ls, costs and charges,
          milestones, history, messages), its customers in full, and its documents themselves. A Completed or Cancelled
          shipment exports too.</P>
        <Callout type="warn"><strong>The file holds real data</strong>, exactly as the live system has it: customer names,
          addresses, contacts and tax numbers, buy and sell prices, and the documents. Keep it where you keep production data,
          and delete it once the issue is closed. Every export is recorded in the admin log.</Callout>
        <P>The file starts with a plain-language summary: the shipment, what went wrong and the steps. You can hand the file
          as it is to the AI that helps with the investigation.</P>
        <H3>Import it (test system)</H3>
        <P>On the test system, open <Tag>Test Tools → Shipment Import</Tag> and choose the file. Before anything is saved, it
          shows where the file came from, what went wrong, and how the records it points at are found on this system:</P>
        <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Offices</strong> are found by their code. If the test system doesn't have the shipment's export or import office, choose one of its own; CargoDesk never creates an office for you.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Customers</strong> are found by their VAT, LEI or EORI number, else by the exact company name. One that isn't there is created from the file, with its identifiers and contacts, and its notes say it was imported.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>Carriers, ports, vessels and commodities</strong> are only checked: one the test system lacks stays on the shipment as written.</li>
          <li style={{ fontFamily: T.body, fontSize: 14, color: T.text, lineHeight: 1.8 }}><strong>A contract or space configuration</strong> the test system doesn't have is left off; the shipment keeps the contract's reference.</li>
        </ul>
        <P><Tag>Import as a new shipment</Tag> creates it under a new number, marked <strong>IMPORTED</strong> on the
          Shipments list and in its header. The header says which shipment it came from, what went wrong, and the steps.
          Everything recorded on it, its history and its documents come along exactly as they were. The same file can be
          imported again, as another shipment.</P>
        <Callout type="note"><strong>An imported shipment sends nothing.</strong> Its contacts and carrier references are the
          live ones, so it sends no emails, EDI messages, webhooks or carrier messages (booking, Shipping Instructions, VGM,
          the Master B/L, eBLs), and the automatic reminders, collections and carrier syncs skip it. An action that would send
          says so and does nothing. Everything else works as usual.</Callout>
        <P>A test or staging server that runs in production mode refuses imports until an admin turns on <Tag>App Settings →
          API Controls → External APIs → Shipment imports</Tag>. Never turn it on in the live system.</P>
      </div>
    ),
    incoterms: (
      <div>
        <H2>Incoterms® 2020</H2>
        <P>Incoterms® are standardised trade terms published by the ICC, used in every international shipment to define where risk and cost transfer from seller to buyer.</P>
        <button onClick={() => setShowIncoterms(true)} style={{
          display: "inline-flex", alignItems: "center", gap: 8, marginBottom: 20,
          padding: "9px 18px", borderRadius: 7, cursor: "pointer",
          background: T.accentBg, border: `1px solid ${T.accent}55`,
          color: T.accent, fontFamily: T.body, fontSize: 13, fontWeight: 600,
        }}>
          📋 Open Incoterm Information
        </button>
        <H3>The two groups</H3>
        <P><strong>Any transport mode</strong> (EXW, FCA, CPT, CIP, DAP, DPU, DDP) — suitable for all cargo types including containerised ocean freight.</P>
        <P><strong>Sea and inland waterway only</strong> (FAS, FOB, CFR, CIF) — intended for bulk and break-bulk. For containerised cargo, prefer FCA over FOB and CIP over CIF.</P>
        <H3>Key principle</H3>
        <P>Incoterms define where <em>risk</em> and <em>cost</em> transfer from seller to buyer. They do not determine title of goods, payment terms, or liability for cargo damage beyond the risk transfer point.</P>
        <H3>The Incoterm and the principal</H3>
        <P>The Incoterm says who pays the main carriage, and that party is the shipment's principal, the customer CargoDesk bills: the <strong>shipper</strong> under CFR, CIF, CPT, CIP, DAP, DPU and DDP; the <strong>consignee</strong> under EXW, FCA, FAS and FOB. CargoDesk fills the principal in from the Incoterm and moves it when the Incoterm, the shipper or the consignee changes, until someone picks a principal of their own (Chapter 6).</P>
        {showIncoterms && <IncotermsModal onClose={() => setShowIncoterms(false)} />}
      </div>
    ),
        "dg-classes": (
      <div>
        <H2>IMDG Dangerous Goods Classes</H2>
        <P>The International Maritime Dangerous Goods (IMDG) Code classifies hazardous materials into 9 primary classes. When a container is flagged as DG in CargoDesk, the applicable class is mandatory. This ensures correct handling, segregation, and documentation across the shipment lifecycle.</P>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {IMDG_CLASSES.reduce((acc, c) => {
            const last = acc[acc.length - 1];
            if (!last || last.classNum !== c.classNum) acc.push({ classNum: c.classNum, entries: [c] });
            else last.entries.push(c);
            return acc;
          }, []).map(({ classNum, entries }) => {
            const variant = IMDG_CLASS_VARIANT[classNum] || "default";
            const borderCol = variant === "danger" ? T.danger : variant === "warning" ? T.warning : T.border;
            return (
              <div key={classNum} style={{ background: T.surface, border: `1px solid ${T.border}`,
                borderLeft: `4px solid ${borderCol}`, borderRadius: 10, overflow: "hidden" }}>
                <div style={{ padding: "10px 16px", background: T.bg, borderBottom: `1px solid ${T.border}44`,
                  display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ fontFamily: T.mono, fontSize: 12, fontWeight: 700, color: borderCol,
                    background: `${borderCol}22`, border: `1px solid ${borderCol}44`,
                    borderRadius: 5, padding: "2px 10px" }}>Class {classNum}</span>
                  <span style={{ fontFamily: T.head, fontSize: 14, fontWeight: 700, color: T.text }}>
                    {entries[0].name.replace(/Subclass \d+\.?\d* — /, "").split(" — ")[0]}
                  </span>
                </div>
                {entries.map((c, i) => (
                  <div key={c.code} style={{ padding: "10px 16px",
                    borderBottom: i < entries.length - 1 ? `1px solid ${T.border}22` : "none",
                    display: "grid", gridTemplateColumns: "110px 1fr", gap: 12 }}>
                    <div>
                      <div style={{ fontFamily: T.mono, fontSize: 12, fontWeight: 700, color: borderCol }}>{c.label}</div>
                    </div>
                    <div>
                      <div style={{ fontFamily: T.body, fontSize: 13, color: T.text, fontWeight: 600, marginBottom: 3 }}>
                        {c.name.includes(" — ") ? c.name.split(" — ")[1] : c.name}
                      </div>
                      <div style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted, lineHeight: 1.6 }}>
                        {c.description}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <div style={{ marginTop: 16, padding: "12px 16px", background: T.bg,
          border: `1px solid ${T.border}`, borderRadius: 8 }}>
          <div style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted, lineHeight: 1.7 }}>
            📋 <strong style={{ color: T.text }}>Documentation note:</strong> DG shipments require
            a Dangerous Goods Declaration (DGD). The container must be marked and placarded with the
            appropriate IMDG hazard label. Always verify compliance with the carrier's DG acceptance
            policy and port restrictions before booking. Source:{" "}
            <a href="https://www.searates.com/reference/imo/" target="_blank" rel="noreferrer"
              style={{ color: T.accent }}>SeaRates IMO Reference</a>.
          </div>
        </div>
      </div>
    ),
  };

  return (
    <div style={{ display: "flex", gap: 28 }}>
      {/* Sidebar TOC */}
      <div style={{ width: 200, flexShrink: 0 }}>
        <div style={{ fontFamily: T.mono, fontSize: 9.5, color: T.textMuted, fontWeight: 700,
          textTransform: "uppercase", letterSpacing: ".1em", padding: "0 14px 8px" }}>Walkthrough</div>
        {WALKTHROUGH.map(s => <SectionBtn key={s.id} id={s.id} label={s.label} />)}
        <GroupLabel>Reference</GroupLabel>
        {REFERENCE.map(s => <SectionBtn key={s.id} id={s.id} label={s.label} />)}
      </div>

      {/* Content */}
      <div style={{ flex: 1, minWidth: 0 }}>
        {content[section]}
      </div>
    </div>
  );
};

export default UserManualPage;
