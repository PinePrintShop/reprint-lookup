# Approve: our own order approval + signing (to replace PandaDoc)

Permanent link: `approve.html`, the customer-facing page. File names: `approve-vN.html`.

## 2026-11-06 — v1: prototype on a sample order
Stephen: "let's start building something so we can review it in real time. I think have an quick tabable signing and having them go through everything is a good flow...forces them to have to read over the details and we should make all the fields required".
- **Why:** PandaDoc packets are built by hand, or cost $2 each through the API, and the signatures never reach Airtable.
  - Checked first: on the 5 most recent completed packets every box was filled (7–12 initials + signature + name + date). PandaDoc's API doesn't expose a field's "required" setting.
  - Templates: Terms of Service (5 initials) and Customer Supplied Waiver (5 initials + text + signature).
- **Flow (phone first):**
  1. **Start ▸** → "Who's signing?": full name, initials (auto from the name, editable), email, and the e-sign consent checkbox. "Adopt & continue" is locked until all four are done.
  2. **Next ▸** walks every required box in order and lights the next one yellow. Tap it to stamp the initials; the page moves on by itself.
     - 5 Terms initials. The text is Pine's real Terms of Service PDF from Drive: proof revisions $50, changes after signing $100, print size, payment & turnaround, damages & spoilage.
     - An "Approve — initial here" on every proof (image + print size, placement, colors, quantities).
     - The invoice signature (adopted typed style, or drawn), printed name (pre-filled) and date (today).
  3. **Finish ✓** only when every box is done. A progress bar shows "6 of 11 done".
  - **Request a change** on any proof replaces its approve box with a note. The signature isn't needed then, and the button becomes **Send changes** once every proof is approved or has a written change.
- **Prototype only:** a sample order ("Sample Co.", #00000, drawn mockups). Nothing is saved or sent. The finish screen shows what the live version records: signer, email, time, consent, every field with its time, or the change notes.
- **Live version, next:**
  - a worker route + a private per-order link that loads the real packet (proof images, specs, invoice lines);
  - on submit, write approvals / signature / signed PDF + audit page to Airtable and Drive;
  - an Airtable automation emails the link.
  - Needs Stephen's OK on the Order fields and a worker update.
- **Tested** (Playwright, iPhone 13 + 1440 desktop):
  - Sign path: adopt locked until consent; 11 fields walked with Next; name and date filled in; Finish → done screen.
  - Change path: one change → 10 fields + the note → Send changes.
  - No page errors.

## 2026-11-06 — v2: what you're approving stays on screen
Stephen (on his phone): "Looking good. Can we space it better so the proof invoice are viewable while you sign".
- **Phone layout:**
  - The top bar scrolls away instead of sticking.
  - Proof image capped at about a third of the screen. Specs in two tight columns. The approve box sits beside "Request a change".
  - Tighter invoice table. Shorter signature box. Name and date side by side. Slimmer bottom bar.
- **Next scrolling:**
  - On a proof, Next lands the whole proof card at the top: image, specs and its box together.
  - On the signature, the box sits just above the bottom bar, so the invoice and total stay in view.
- The date box no longer runs past the card edge on iPhone (`appearance:none`, `min-width:0`).
- **Tested** (iPhone 13, measured where Next lands):
  - v1: proof image cut off (−168..164), first invoice row off screen.
  - v2: proof image, specs and box fully visible on proofs 1 and 3; signature view shows the first invoice row, the total and the sign box together; name and date both visible.
  - No errors.

## 2026-11-06 — v3: a Pine welcome screen first
Stephen: "Can we make this first part a little more pine fun and not show the top of the terms".
- The page opens on a black Pine card:
  - the order # badge in yellow;
  - "Hey Jordan! Let's get **Sample Co.** on press." (Poppins Black, the customer in yellow);
  - "Three quick steps and we start printing — about 3 minutes";
  - the steps as yellow-numbered rows: Read the terms (5 quick initials) · Check your proofs (3 proofs to initial) · Sign & approve (your invoice · total);
  - one big yellow **Let's go ▸**, "Every box is required…", then due date / shipping / rep chips.
- Terms, proofs, invoice and the bottom progress bar stay hidden until Let's go. Then the adopt step opens and Next walks the boxes as before.
- The welcome fits one phone screen: button bottom at 560 of 664 px on an iPhone 13. On an iPhone SE it's 18 px past the edge with the demo banner, which won't be on the live page.
- **Tested:**
  - Terms and progress bar hidden before Start.
  - The v2 layout checks still pass (proof image, specs and box all visible; invoice, total and signature together).
  - No errors.

## 2026-11-06 — v4: sample client Garrett, "Who's signing?" starts empty
Stephen: "Can we make the sample client Garrett and then can we not have the name and email part auto filled but just that greyed out text".
- The sample contact is Garrett Sample <garrett@sample.co>, so the welcome says "Hey Garrett!".
- In "Who's signing?" the full name, initials and email boxes start empty. The order's contact shows as grey placeholder text ("Garrett Sample", "GS", "garrett@sample.co"), so the signer types their own.
  - Initials fill in as they type their name.
  - The signature preview shows a faded "Your name" until then.
  - "Adopt & continue" stays locked until name, initials, email and the consent box are all done.
- Later on, the printed name next to the signature still fills in from the name they typed.
- **Fonts** (Stephen: "let's not have cursive for the initals and let's try a different one for the signature part"):
  - Initials are plain bold print (Helvetica, blue ink).
  - The typed signature uses Google Fonts' **Mrs Saint Delafield**. The sign step offers three styles to pick from (Mrs Saint Delafield, Homemade Apple, Caveat), or Draw. The picked style is used on the signed box.
- **Tested:**
  - The adopt boxes start empty with the three placeholders.
  - Typing the name gives initials GS and unlocks Adopt.
  - The rest of the flow and the layout checks pass. No errors.

## 2026-11-06 — v5
Stephen: "let's just do Dancing Script....also some things still get cut off in teh terms part when you are scrolling through the initials so let's really clean that up to make it readable while signging"
- **Signature:** Dancing Script only (PandaDoc's default look). The style picker is gone; the sign step is "Use this" or Draw.
- **Terms while initialing:** each Next scrolls the whole term to the top of the screen (not just its box), and the term being initialed gets a cream highlight with a yellow edge. On phones the terms text is 15px with tighter spacing so long terms fit.
- **Tested (iPhone 13 and iPhone SE):** all 5 terms land fully visible above the bottom bar and are highlighted. v4 cut off Payment and Damages. The signature renders in Dancing Script. No errors.

## 2026-11-06 — v6
Stephen: "looks like the description of the terms gets cut off during the flow"
- **Cause:** on iPad and computer screens the black top bar stays pinned, and v5 scrolled each term to the very top of the window — under the bar. Only the last line of the term showed. (Phones were fine; the bar scrolls away there. The v5 test measured against the window top, so it missed this.)
- **Fix:** the page measures the pinned bar and sets the scroll padding to its height, so terms and proofs stop just below it.
- **Tested** (iPhone 13, iPhone 14 Pro Max, iPad portrait and landscape, 1440×900, 1280×720): every term lands fully between the top bar and the bottom bar. v5 cut every term on iPad and desktop. Full flow signs, no errors.

## 2026-11-06 — v7
Stephen: "still skips 1 - Terms section that says Please take the time...."
- After adopting a signature, the first step used to jump straight to the first term, so the "1 · Terms" heading and the "Please take the time to look over your proofs…" intro scrolled away unread.
- Now the first step lands on the "1 · Terms" heading, so the intro and the first term (with its box) show together. If a screen is too short for all of that, the whole first term is kept in view instead (`showFirstTerm`).
- **Tested** (iPhone 13, 14 Pro Max, SE, iPad portrait and landscape, 1440×900, 1280×720): the heading and intro are visible, the first term is fully above the bottom bar, and the later terms are still whole. Full flow signs, no errors.

## 2026-11-06 — v8
Stephen: "let's do one more scan to see if things get cut off with the next bar on any text"
- **Scan:** walked all 10 steps on 8 screens (iPhone 13, 14 Pro Max, SE, Pixel 7, iPad portrait and landscape, 1440×900, 1280×720). At each step it checks that everything the step needs sits between the top bar and the Next bar: the term and its box; the proof title, image, specs, box and "Request a change"; the total, the signing note and the sign box; the name and date.
- **Found in v7:**
  - On short wide screens (1280×720 laptop, iPad landscape), the proof image was too tall, which pushed the specs and the Approve box under the Next bar.
  - The "By signing you approve…" line sat below the name and date, so it was cut, and it came after signing.
  - Lines of the next item were sliced in half at the Next bar's edge.
- **Fixed:**
  - The proof image height is capped so the whole proof fits between the bars.
  - The signing note now sits above the signature box, so it's read before signing.
  - A 28px white fade above the Next bar, so text running under it reads as "more below" instead of chopped.
- **v8 scan:** nothing a step needs is under either bar on any of the 8 screens. Full flow signs, no errors.

## 2026-11-06 — v9: desktop version
Stephen: "can we work on the desktop version now!" · "also on mobile the next bar sits on top the the name and date at the bottom after you sign" · "and on desktop let's really fill up the screen"
- **Desktop (1100px and wider)**
  - Fills the whole window.
  - A sticky **order panel** on the right with:
    - order #, customer, total, due date and ship method
    - the 3 steps with live counts (click a step to jump to it; a green ✓ when it's done; yellow for the current step)
    - the progress bar
    - the one yellow Next/Finish button (the bottom bar is hidden on desktop)
  - Proofs: the image on the left, and the specs, Approve box and "Request a change" on the right.
  - The invoice and the signature sit side by side.
  - The welcome screen is two columns at full height, with a bigger headline.
  - At 1500px and wider, the terms are in two columns.
- **Mobile Next bar over the name/date**
  - Cause: real iPhones add the home-indicator space under the Next bar (about 34px). The page assumed a fixed 96px clearance and the phone emulator doesn't add that space, so it wasn't caught.
  - Fix: the page now measures the bar and sets `scroll-padding-bottom` to its real height, and the bottom padding includes `env(safe-area-inset-bottom)`.
  - Scan with a home-bar-height bar: v8 had the sign box and name/date under the bar on every iPhone; v9 is clear.
- **Flow:** signing now fills in the printed name and today's date together, so the next tap is Finish.
- **Fixes**
  - The welcome card could reappear under the steps (`display:grid`/`flex` beat `[hidden]`).
  - The v8 white fade drew a band over the cream gaps on wide screens, so it's now phones only.
- **Tested**
  - Scan on 9 screens (including 1920×1080) with an iPhone-height bar: everything each step needs is visible. The only flag is iPhone SE + home bar on the last term, a combination that doesn't exist (the SE has a home button).
  - Desktop: Finish from the panel reaches the Thank-you screen.
  - Phones: full flow signs, no errors.

## 2026-11-06 — v10: real proofs, one initial per page
Stephen tested with a real order ("Can we do a test with our actual proofs and invoices?"), then: "Fix away and initial per page like we currently do".
- **Test with real order 11157 (already signed in PandaDoc)**
  - Sources:
    - the 3 proof PDFs from the order's Drive Proofs folder (Illustrator sheets: a proof sheet plus a close-up page per print)
    - the invoice lines from the PandaDoc packet
    - sizes and ASAP from Airtable
  - Built as a private file in the session scratchpad only. Customer data and art stay out of this public repo.
- **One initial per proof page**, as in our PandaDoc packets.
  - 11157 has 7 proof pages, so 5 terms + 7 pages + signature/name/date = 15 steps.
  - Data: `proof.pages=[{img, label, appr, ar}]`, with keys `p:<proof>:<page>`.
  - Request a change still covers the whole proof.
  - The audit says "Proof 1 page 3 approved".
- **The sheet's printed APPROVED box takes the initials.**
  - `appr` is the white box as fractions of the page.
  - For Illustrator PDFs it's found from the word APPROVED (pdftotext) and then the box edges in the pixels; Mockup Maker PDFs already store it (PINE-INKS "appr", v194).
  - The box pulses yellow while it's the next one, can be tapped, and shows the initials once approved.
- **Tall pages on phones:** the first Next shows the page; if the Approve box isn't on screen, the next Next brings it into view.
- **Invoice:** each line shows its sizes (`l.sz`, e.g. S 5 · M 15 · L 17 · XL 13).
- **Proofs counter:** "x of 7 pages initialed" when proofs have close-ups.
- **Tap any page to see it full size.**
- **Tested**
  - 11157 on desktop and iPhone: every page's box reachable, the printed box tap works, Finish shows the per-page audit, no errors.
  - Sample page: scan clean on 9 screens; signs and finishes.

## 2026-11-06 — v11
Stephen: "I think we should move away from those boxes and do it like we had before with this new flow. It is netter"
- Removed the v10 initials-in-the-printed-APPROVED-box overlay. Each page is initialed with our own yellow Approve button only.
- Everything else from v10 stays:
  - one initial per page
  - Next shows a tall page, then its box
  - sizes on the invoice
  - the page counter
  - tap to enlarge
- Tested: the real-order private test on desktop and iPhone (all 7 pages, per-page audit, no errors); the sample-page scan on 9 screens; full flow.

## 2026-11-08 — v12: questions go back to the email
Stephen: "Since they will click this from an email. Can the have questions take them back to that email?" → "Let's build"
- **A Question? button on every screen:**
  - the top bar (desktop and iPad)
  - next to the progress count in the phone's Next bar
  - the desktop order panel
  - the welcome screen
- **It opens a panel with three things:**
  - **Email <rep>** starts a reply to the approval email: `mailto:` to `O.repEmail` with the subject "Re: " + `O.subject`, so it usually files into the same thread, and a body with the order # and the step they're on (e.g. "question about Proof 2, page 3 — AS Colour 5026 · Cypress").
  - The address is shown as text with Copy, since mail links can do nothing on some phones.
  - Back to my order.
- **Progress is kept in this tab (sessionStorage).** A trip to the email app and back, or a reload, resumes where they left off. It's cleared on Finish.
- The live version needs `repEmail` and `subject` (the approval email's subject) from the order.
- **Tested** (iPhone and desktop):
  - the link's subject and body
  - Copy, and its fallback of selecting the address
  - reloading mid-flow resumes at the same step
  - Finish clears the saved progress
  - the scan on 9 screens and the full flow pass with no errors

## 2026-11-10 — v13: name and email fill in again
Stephen: "can we put back the name email auto fill in the approval app."
- "Who's signing?" starts with the order's contact name and email filled in (v4 had made them grey hints only). The signer can change either; the initials follow the name unless typed.
- If the signer already adopted a name in this tab, theirs is shown instead.
- Tested: prefill Garrett Sample / garrett@sample.co → GS; typing a new name updates the initials; no errors.

## 2026-11-12 · v14 · previews real orders from Line Item Review
Stephen: "create a practice line item review with the approval concept built in … see how our mockups and invoices work with
some real jobs".
- `approve-v14.html?preview=1`, opened by Line Item Review v57's **Preview approval**, waits for the order's packet from the
  page that opened it (postMessage, same site only). Packet: proof pages as pictures `{blob, ar, label, appr:[x,y,w,h]}`,
  invoice rows `{d, q, p, t, sz}`, `totals:{sub, tax, total, paid, rows:[[label, amount]]}`, contact, rep, repEmail, due, ship.
- Yellow note: "Preview of order N from Line Item Review. Nothing you enter here is saved or sent to the customer."
  Its own saved progress key, cleared on load.
- Spec cells with no value are left out, since real proofs carry size, placement and colors on the sheet. Quantities show
  per proof. The invoice uses each row's own total and the order's totals rows; "Balance due" when payments were received.
- Without `?preview=1` it's the v13 sample page, as before. `approve.html` → v14.

## 2026-11-12 · v15 · preview progress, the tapped page fits the screen
- While Line Item Review builds the preview, the yellow note shows its progress ("Getting proofs… 3 of 8").
- Stephen: "when you tap to preview … can we work on making that fill the page? right now it is so large it becomes scrollable
  on a laptop". A tapped proof page now opens scaled to fit the screen, centred, with no scrolling: 1123×868 on 1440×900,
  890×688 on 1280×720, full width on a phone (pinch to zoom in). It closes with ×, Esc or a tap.
- `approve.html` → v15.

## 2026-11-12 · v16 · Download invoice (PDF)
- When the packet carries `invoicePdf` (from Line Item Review v59), "⬇ Download invoice (PDF)" sits under the invoice table.
  It's our own invoice template, for customers who want the familiar invoice or need it for their books.
- The live version should also attach it, with the signed approval, to the copy we email the signer.
- `approve.html` → v16.

## 2026-11-12 · v17 · preview waiting screen
- While the preview builds, the welcome card shows a spinner, "Getting your proofs ready…" and Line Item Review's progress.
  Let's go is greyed out and the empty order badge is hidden (it was an empty black card).
- If the build fails, the card says "This preview couldn't be built" and the reason.
- `approve.html` → v17.

## 2026-11-12 · v18 · initials on the proofs and the invoice
Stephen: "When they click through the approval can we add code to add the initials to the proofs and invoice?"
- **On screen:** each proof page's own printed APPROVED box (`appr`, from the PDF) is a tap target over the picture.
  - The next one pulses yellow.
  - Once approved, the signer's initials sit in it, in the signature style (Dancing Script).
  - The "Approve — initial here" button beside it still works.
- **Signed copy:** Finish builds a PDF in the browser (pdf-lib from cdnjs):
  1. an approval record page: signer, email, consent, time, every Terms initial and proof page with its time, the
     invoice total, and the signature;
  2. every proof page with the initials and time in its APPROVED box (a small APPROVED stamp in the corner when the page
     has no box);
  3. our invoice with the signature on its signature line, plus the printed name and date (Line Item Review v61 passes
     where they sit: `invoiceSig`).
  "⬇ Download signed copy (PDF)" appears on the done screen. In the preview nothing leaves the browser; the live version
  will email it to the signer and save it to the order's Drive folder and Airtable.
- Fix along the way: the printed name and date are kept before the done screen replaces the form.
- Tested (preview of a mock order with a real 4-page Mockup Maker proof):
  - 4 APPROVED boxes on screen; the box pulses, takes the tap, and shows "DS";
  - signed copy: 6 pages (record, 4 proof pages, invoice), 642 KB; initials and time in each box; the signature,
    "Name: Dana Smith" and the date on the invoice.
  - No errors.

## 2026-11-12 · v19 · initials only in the boxes
Stephen: "working great! Can we remove the date and time in the initials boxes". On the signed copy, each APPROVED box (and
the corner stamp) now holds only the initials, sized to fill it. Every initial's time stays on the record page.
- Tested: proof pages 2–5 of the signed copy have no time text; the record page still lists all 11 times. No errors.

## 2026-12-10 · v20 · "Click here to pay" on the thank-you screen
Stephen: "best ways to get them the quickbook payments link in the Thank You for signing page with something like 'click here to pay!'" → "it should be instant" → "90% of all customers are pay in full....only a few bigger clients are net 30 and the Quickbooks for that customer should say that on the account" → "Let's practice away ... 'click here to pay' is a little softer ... keep brainstorming verbiage".
- **Checked in QuickBooks** (through Zapier, read-only):
  - the invoice number is the order number (e.g. 11131)
  - each invoice has its own customer pay link (`InvoiceLink`), with card, bank transfer and Affirm allowed
  - the balance comes with it
  - the 4 invoices on Dec 8 were created by an automation (Stephen: a Zap after signing), emailed at once, and paid within 4–30 minutes
- **Pay card** under "Signed — thank you!" (not after "changes sent"). It shows the amount due · invoice #, a big yellow **Click here to pay**, "Pay now and we'll get your order on the schedule right away.", and "🔒 Secure payment through QuickBooks · card or bank transfer".
  - **Net 30** (QuickBooks terms on the customer): "You're on Net 30 terms, so it's due <date>. It's in your email too.", with a quieter **Pay early** button.
  - **Already paid:** "Paid — thank you!", no button.
  - The intro line drops "and your invoice comes next".
- **This preview:** a pretend QuickBooks. The button explains what would open. Preview the other versions with `&pay=net30` or `&pay=paid`.
- **The live version (to build):** the worker creates the QuickBooks invoice the moment the customer signs, the way the Zap does now. It returns the pay link, balance and terms, so the button shows instantly.
  - If invoice #<order> already exists, it's reused (no duplicates).
  - If QuickBooks fails, the page says the invoice is on its way by email, and finance gets a note.
  - **Needs:** screenshots of the Zap's trigger and its QuickBooks Create Invoice step (taxes, shipping, class), then one real test invoice, voided after.
  - When Approve goes live, the PandaDoc Zap stays for PandaDoc orders only.
- **Wording to keep brainstorming:** "Click here to pay" (now) · "Pay your invoice" · "Pay now · $X" · "One last step: pay & we start printing".
- Tested on an iPhone 13 screen (full / Net 30 / paid, plus the preview pop-up). No page errors.

## 2026-12-10 · the invoice Zap (review only, nothing built)
Stephen shared the Zap that makes the QuickBooks invoice after a PandaDoc signing. Outline from the screenshot:
1. **Trigger:** PandaDoc "Order Documents are Completed".
2. **Lookups:** Formatter (first 4 characters) → Pipedrive Find Deal → Filter → Pipedrive Find Organizations → Formatter (order # from Pipedrive) → Formatter (PandaDoc shared URL, second shared URL).
3. **Paths:**
   - **Exempt or Anywhere but Denver**, split again:
     - **Shipping:** Airtable Find Order → QBO Find Customer → **QBO Create Invoice** → Airtable status "Sent - …" → Pipedrive deal stage and value → **QBO Journal Entry**
     - **Pick-Up / Delivery / Fulfillment:** the same, without the journal entry
   - **Non-Exempt Shipping to Denver:** Airtable Find Order → QBO Find Customer → **QBO Create Invoice** → Airtable status → Pipedrive → Filter (non-pickup and sales…) → **QBO Journal Entry**
- **For an instant pay link, the plan is option B:** the worker creates only the QuickBooks invoice at signing, matching the three paths, then starts a trimmed copy of this Zap with a webhook for the Airtable status, Pipedrive and journal entry. Option A, the worker doing everything, is the alternative.
- **Still needed:** expanded screenshots of the path conditions (steps 10, 12, 19, 25, 31), the Create Invoice steps (15, 22, 28) and the Journal Entry steps (18, 32).

## 2026-12-10 · invoice read-through (read-only, nothing changed)
Stephen sent the Zap's step 15 (Create Invoice) and asked for a read-through of the real invoices. I read 6 QuickBooks invoices (11255, 11263, 11267, 11272, 11296, 11298), the recent journal entries, and the Airtable formulas the Zap uses. Nothing was written anywhere.

**Step 15 field by field** (the "Exempt or Anywhere but Denver" path):

| Invoice field | Comes from |
|---|---|
| Customer | QBO Find Customer (step 14) |
| Email | PandaDoc recipient email |
| Shipping address, Ship Via | Pipedrive deal (shipping street/city/state/ZIP, Delivery Method) |
| Terms | Orders › `[QBO] Terms Code Generator`: **3 = Net 30** when Payment Terms is "Net 30", else **1 = Due on receipt** |
| Invoice number | Orders › `Invoice / Order Number` |
| Item / line | "Cleanprinting", qty 1, "Order <#> - <Pipedrive org name>" |
| Amount | Orders › `[CC] Line Total Rollup` |
| Tax | typed in as `NON` on this path (the line and the shipping) |
| Class | Orders › `[QBO] Class Code Generator`: Fort Collins unless the tax status is Service Sales, Licensed Dealers or Gov't/Religious/Charitable |
| Discount | Orders › `Discount Amount` (Discounts % × line price rollup) |
| Shipping | Orders › `Retail Delivery Fee`: **$0.31** when not Pick-Up and there's sales tax (was $0.28 before 2026-07-01), else $0 |
| Bank transfer / card | on · tax "TaxExcluded" |

**What the real invoices show:**
- **Tax codes by path:** untaxed orders get line `NON` with QuickBooks tax code 27 (0%). Taxable pick-ups get line `TAX` with code 130, and taxable shipped orders get code 136. Both codes charge **2.9% + 1.05% = 3.95%**.
- **Terms:** all six are "Due on receipt", emailed straight away, with card, bank transfer and Affirm on. Payment came 4–30 minutes later; one order paid in 7 parts.
- **Pay link:** `InvoiceLink` is there the moment the invoice is created, so the worker can hand it straight to the thank-you page.
- **Journal entry:** `CRDF-<order#>`, "Colorado Retail Delivery Fee - Order <#>". It moves $0.31 from Pine Brand Income to "Retail Delivery Fee Payable", one per shipped order.

**Questions for Garrett / the bookkeeper (not fixing anything):**
1. **The invoice tax doesn't match the quote's tax.** Airtable (and so the Approve page) uses the Sales Tax Status or TaxJar rate on the subtotal after discounts. QuickBooks charges 3.95% on the amount *before* discounts (`ApplyTaxAfterDiscount: false`).
   | Order | Airtable tax | Invoice tax |
   |---|---|---|
   | 11263 (pick-up) | $98.89 (3.7%) | $105.57 |
   | 11255 (shipped in CO) | $45.85 (5.335%) | $33.95 |
   | 11267 (shipped in CO, 5% discount) | $150.69 (4.5% after discount) | $139.24 (on the full amount) |

   So the total a customer signs for can differ from the invoice total by a few dollars.
2. **The $0.31 delivery fee journal entry also posts on orders that weren't charged it.** Examples: untaxed and out-of-state orders (11272 to GA, 11298 to KY). Pine pays that $0.31 itself. It may be intended.

**What this means for instant pay:** almost everything the invoice needs is already a field on the Airtable order. The worker would only add the Pipedrive address and org name, the QuickBooks customer lookup, and the path's tax code (27 / 130 / 136). The Net 30 card can read Orders › Payment Terms, the same field the Zap uses.
- **Steps 22 and 28 (Stephen's screenshots, same day)** confirm the three invoice shapes:

| Step | Path | Tax | Addresses | Seen on |
|---|---|---|---|---|
| 15 | untaxed shipped (exempt or out of state) | `NON` typed in | ship-to from Pipedrive | 11272, 11298 (tax code 27) |
| 22 | Pick-Up / Delivery / Fulfillment | `[QBO] TAX or NON Generator` | bill-to from Pipedrive, ship-to typed in as Pine's shop | 11263, 11296 (code 130) |
| 28 | taxable shipped (called "Shipping to Denver", but 11255 went to Boulder) | `[QBO] TAX or NON Generator`, plus Tax Code = `[QBO] Tax Code Generator` (25 Fort Collins, else 8) | none mapped, and no email field either | 11255, 11267 (code 136, no ship-to on the invoice) |

  - All three: Terms, Invoice #, Cleanprinting line, Amount, Class, Discount and the delivery fee come from the same Airtable fields. The shipping line is always `NON`, and all use TaxExcluded with card and bank transfer on.
  - Step 28 sends tax code 8/25, but the invoices come back with 136 at 3.95%. So QuickBooks picks the rate itself. A worker copy would get the same numbers as the Zap; the quote-vs-invoice gap (question 1) is a QuickBooks/Airtable setup question, not a Zap bug.
  - Step 28 maps no email. QuickBooks presumably uses the email on the customer record.
- **Still useful:** the path conditions (steps 10/12/19/25/31) and the journal entry steps (18/32). The journal entries' output is already clear from QuickBooks, so these are low priority.

## 2026-12-10 · v21 · "Is this address right?" at Finish
Stephen: "adding one more is this address correct pop up to confirm and they can either update it approve it or make a note that shipping will be TBA" → "publish away so we can play around with it in preview".
- **Pop-up at Finish** on orders that ship. It shows the address on file with three choices:
  - **Yes, ship here** (yellow): finishes signing.
  - **Change the address:** a form with the current address filled in (street, city, state and ZIP required), then **Ship here & finish**.
  - **Not sure yet:** "Your sales rep will get the address from you before your order ships. It won't hold up printing." Optional note, then **Finish · address to come**.
- **Pick-up orders** skip it. **No address on file:** it opens straight to "Where should we ship it?", with "Not sure yet" still offered.
- **Thank-you screen:** the address (or "to come" + their note) shows under the pay card, so paying stays first. It's also in the record.
- **Preview variants:** `?ship=pickup`, `?ship=none`.
- **Live version (not built):**
  - A new address goes to the Pipedrive deal (the invoice Zap reads the address there) and to the Airtable order, plus a note to the rep. Writing the Airtable address fires the Address Bot, so plan around it.
  - "Not sure yet" ticks the existing **Address TBD On Ship Date** shipping option and saves the note. That option already drives the "address TBD" email at Completed.
  - Needs Stephen's OK on those writes.
- **Tested** on an iPhone 13 screen: all 8 cases (ask, required-field check, not sure, confirmed, changed, to come, pick-up, no address). No page errors.
