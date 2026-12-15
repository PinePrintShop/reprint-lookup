# Damage Log (`damage-log.html`)

The production manager's desk view of Order Issues. Used mostly on a laptop, sometimes on an iPad.

## What it does
- **Orders tab:** Order Issues from the chosen date range, grouped by order and then by line item. Each line shows ordered / extras / damaged / final per size, and each issue shows its refund math.
- **Filters:**
  - Refund needs approval
  - Not sent to bookkeeper
  - Awaiting review
  - Check these (possible duplicates, negative quantities)
  - Rules differ (cost rule vs today's rule)
  - Reprints
  - No action
  - All
- **Writes to Airtable:**
  - Approve Resolution: single, Approve all on an order, or a batch of checked orders. This fires the *Order Issue Resolutions* automation.
  - Change Resolution.
  - Delete a duplicate issue and its Damage Detail.
  - Mark a reprint done (Status = Completed).
  - Orders > Refund Issued.
  - The one-per-order refund request on the Order (Refund Request Amount / Details / Count / At). The *Refund Request* automation emails finance when this is written. Background: `plan-one-refund-email.md`.
  - Since v25: *+ Add damage* creates an Order Issue + Damage Detail (the same records Catching creates), or adds to an open one. Before v25 the app never created Order Issues.
- **Trends tab:**
  - Apparel vs bandanas.
  - Damaged pieces by reason, accountability and garment.
  - Cost by month.
  - Wow cost of extras sent.
  - Year-to-date totals with the same method: `damages-ytd.md`.
- Airtable token comes from `pine_at_key` in the browser, the same as the other apps. `?practice=1` fakes every write.

## 2026-10-15 · v18
**Why:** move to Pine style v2 and self-update, and fix a double-email risk.
- **Pine style v2:**
  - `pine-style-v2.css` and Poppins replace `pine-design-v1.css`.
  - The black top bar has the logo square, DAMAGE LOG, the version, the practice pill, the Orders/Trends tabs, Refresh, Practice and the token gear.
  - Colors: green "done" tags became black, amber "waiting" tags became yellow, and red stays only for real problems (refund not sent, possible duplicate, negative quantity, short counts).
  - Order numbers use the black-and-yellow ID badge. Charts are black.
  - Nothing is under 12px. Buttons, chips and selects are at least 44px.
  - The only yellow button is *Approve selected* on the batch bar.
- **Self-update:** loads `pine-update.js` (link `damage-log.html`). The new **Refresh** button reloads from Airtable and checks for a new version.
  - The app counts as busy while a save runs, orders are checked, the token box is open, a resolution is being picked, a card is open or a search is typed. When busy, it shows the "Update now" bar instead of reloading.
- **Bug: a double tap sent two refund emails.** In v17, tapping *Send to bookkeeper* twice while the first save was still running wrote two refund requests, so finance got two emails. Tested with a slow mock: v17 made 2 Order writes, v18 makes 1. Now any write is ignored while another is saving, and the app says "Still saving…".
- **Practice:**
  - Shows the practice pill.
  - The Practice button says *Leave practice* when practice is on (it used to say "Practice on", which read like an instruction).
  - Turning practice on or off now updates the URL, so an app update or reload keeps it.
  - Practice approvals of refunds now also fake the refund request. Before, the card turned red with "Refund not sent" right after a practice approve.
- **Small fixes:**
  - Toasts no longer stack on top of each other. The newest one replaces the last.
  - A refund request no longer says "Additional to $0.00 already requested".
  - A search with no results says so, instead of "everything has been sent to the bookkeeper".
  - Switching to Trends scrolls to the top.
  - Marking a refund issued no longer shows "Couldn't save" after a successful save when the order wasn't loaded.
- **Say it once:**
  - "Refund not sent" and the send button are one note.
  - The repeated totals at the bottom of an open order are gone, since the card header shows them.
  - The per-issue "Awaiting review" tag is gone when the Approve button is right there.
  - The duplicate and open-issue notes are shorter.
  - *Select all N to approve* replaces "Select all N shown".
  - Cards without a checkbox keep their order number aligned.
- **Removed:** the packing slip code and its embedded logo (about 30 KB). Nothing has opened the slip since v6, when it moved to Catching.
- **Phone:** the filter chips scroll sideways in one row, issue rows stack, and the trend tiles sit two per row.
- **Tested** (Playwright, mocked Airtable, made-up customers):
  - Approve one issue, send an unsent refund, change a resolution, delete a duplicate, batch approve, mark a reprint done, mark a refund issued, and Trends.
  - The live write payloads match v17 field for field. The one difference is the dropped "$0.00" line.
  - Practice mode sent 0 writes. There were no page errors.
  - Screens at 1440×900, 1024×768, 768×1024 and 390×844. No text under 12px, no horizontal scroll, no visible control under 44px.

## 2026-10-15 · v19
**Why:** "Mark refund issued" showed while the refund was still waiting for approval, or approved but not sent. The bookkeeper can't issue a refund they haven't been asked for.
- **QuickBooks step after the request:** *Copy refund for QuickBooks* and *Mark refund issued* now show only once a refund request has gone to the bookkeeper (at least one refund issue on the order is *In Refund Request*), or once the order is already marked Refund Issued (so *Undo refund issued* stays reachable).
  - Copy goes with Mark issued because both belong to the bookkeeper's QuickBooks step.
  - The *QuickBooks invoice* link and *Order in Airtable* still show at every step.
- **Tested** (same mocks as v18):
  - The live write payloads match v18 field for field.
  - Practice mode sent 0 writes. There were no page errors.
  - At 1440×900 and 1024×768: hidden on an order needing approval (10501) and on an approved-but-unsent order (10503), shown on an order already sent (10506).

## 2026-10-15 · v20
**Why:** the Pine page kit, so the Damage Log feels like the other apps (same bar, one filter row, one list card, yellow only for your next move).
- **Bar:** logo square, DAMAGE LOG, version, practice pill, then *Orders* (with the order count) / *Trends* as bar views, then *↻ Refresh* and *⚙*.
  - The token and the practice switch moved into the ⚙ menu (the separate *Practice* / *Leave practice* button and the token strip are gone). The menu opens by itself when there's no token, and closes on a tap outside or Esc.
- **One filter row:** search · date range · filter chips. The chips stay on one line and scroll sideways (they used to wrap to two rows on iPads). On Trends the *All / Apparel / Bandanas* switch is the chips (the separate "Show:" row is gone) and sits on the same line as the range.
- **Page head:** ORDERS · "7 orders · $126.00 refunds need approval" · *Select all N to approve* on the right.
- **Order cards** are the kit list card: checkbox · order # badge · customer, with "Last issue Oct 13 · 2 issues · 5 pcs" under it · Refund / Reprint would cost / Bandanas · one action. Status tags sit on the second row.
  - The action is *Approve all N*. With nothing left to approve but a refund not sent, it's *✉ Send to bookkeeper*, so that takes one tap from the list.
  - Cards open in place, one at a time. The tapped card stays put on screen when the one above it closes.
  - Bandanas only shows when there are bandana costs. Selected cards get a yellow wash.
- **Say it once:** the "N awaiting review" tag is gone (the *Approve all N* button says it), and so is the "N issues · N pcs" tag (it's in the line under the customer).
- **Tag colors follow the kit:** "Reprint needs approval" is yellow (it needs you, it isn't a problem), and "Reprint in progress" is cream (a fact). Red stays for refund not sent, possible duplicate and negative qty.
- *Approve selected* on the batch bar is still the only yellow button.
- **Small fixes:**
  - The batch bar stays visible when a filter or search hides the selected orders.
  - The "didn't send" toast now names the real button (*Send to bookkeeper*).
  - On iPad portrait, the mockup thumbnails on the card header are hidden and the money labels wrap, so the customer name has room.
- **Tested** (Playwright, mocked Airtable, made-up customers):
  - The v19 flows ran on v20: approve, send an unsent refund, change a resolution, delete a duplicate, batch approve, mark a reprint done, mark a refund issued, and Trends. The live write payloads match v19 field for field (13 writes), with the same confirm texts.
  - Practice sent 0 writes. A double tap on Send still makes 1 Order write. There were no page errors.
  - Checked: no token, the ⚙ practice switch, a tap outside the menu, and one card open at a time.
  - Screens at 1440×900, 1024×768, 768×1024 and 390×844: no text under 12px, no horizontal scroll, no control under 44px (the bar view tabs are 36px, as the kit sets them), chips on one line, and one yellow button.

## 2026-10-15 · v21
**Why:** Stephen uses the Damage Log on a wide desktop screen. v20 capped the page at 1100px, so about 2000px wide meant big empty margins, and the filter chips were cut off ("Reprints 4 (") even though there was room.
- **1400px and wider: two panes.**
  - The order list sits on the left (560–640px, its own scroll). The picked order's full detail fills the right (its own scroll, under the filter row).
  - Click a card to show it on the right. ↑/↓ move between orders. The first order is picked by default.
  - The picked card has a black edge and a cream head. A yellow wash still means "checked for approval".
  - Checkboxes, *Select all* and the batch bar work as before. A picked order doesn't count as "busy" for self-update.
- **Below 1400px:** orders still open in place (v20). The page is now full width with 24px gutters (16px on phones) instead of the 1100px cap.
  - Why no cap: screens this size (iPads, laptops) are at most about 1400px wide, and the list cards already handle that width.
  - The filter row and the list now line up, and the chips get the whole row.
- **Filter row:** full width with 24px gutters. The chips fit on one line whenever there is room (1440 and 1920). On narrower screens they still scroll sideways.
- **Trends:** the four charts sit side by side (3–4 across on desktop).
- **Kit candidate:** the two-pane CSS (`.p-split`, `.p-split-list`, `.p-split-detail`, `.p-split-empty`, `--p-split-top`) is in the app under a "KIT CANDIDATE" comment, ready to move into `pine-style-v2.css`.
- **Tested** (same mocks):
  - At 1440, 1920 and 1024, the 13 live writes match v20 field for field. Practice mode sent 0 writes, and a double tap still sends one refund request. There were no page errors.
  - At 1920, 1440, 1024 and 390: nothing under 12px, no horizontal scroll. At 1920 and 1440: no page scroll in two-pane mode and no clipped chips.

## 2026-10-19 · v22
**Why:** a refund request that failed halfway could email finance twice, and "This month" could include the evening of the last day of the month before.
- **One email per refund request, even after a failed save.**
  - The email comes from the "Refund Request (one per order)" automation. It fires when the Order's *Refund Request At* changes (checked in Airtable, read-only). Approving an issue only posts the Slack alert. It doesn't email finance.
  - v21 wrote the Order (with *Refund Request At*) first and marked the issues *In Refund Request* after. If marking the issues failed, the email had already gone, but the refund still showed "Refund not sent". *Send to bookkeeper* then emailed finance again, as an "(additional)" request.
  - v22 marks the issues first. Then it writes the amount, details, count and *Refund Request At* together in one save, so the email goes last, once.
  - The request is remembered on this computer from the moment it starts. If anything fails, the order shows "Refund request didn't finish — the bookkeeper hasn't been emailed $X yet" and the button says *Finish sending*.
  - *Finish sending* picks up the same request (same amount and text). It re-reads the Order first. If *Refund Request Count* already shows this request (the save landed but the answer got lost), it writes nothing more.
  - On another computer, a first request that stopped halfway is still caught: issues are *In Refund Request* but the Order has no request yet. A stuck additional request only shows on the computer that started it.
- **Months use the shop's clock.** *This month* and *Year to date* start at local midnight (v21 used UTC midnight, which is 6pm the day before in Denver). The "Damage cost by month" chart groups by local month. An entry at 7:30pm on Oct 31 now counts in October.
- **Pine confirm box** (pine-confirm.js) replaces the browser's grey confirm pop-ups. It names the action on the yes button: *Approve*, *Send to bookkeeper*, *Mark done*, *Mark issued*. *Delete* (duplicate) is red.
- **Tested** (Playwright, mocked Airtable, 1440×900, Denver time):
  - Marking the issues fails, so no *Refund Request At* write. The order shows *Finish sending*, and still does after a reload. Retrying makes exactly 1 email-field write (amount $20, count 1), after the issues.
  - The Order save landed but answered 500, so the retry re-read it and wrote nothing (1 write in total).
  - The Order save failed, so the retry wrote once (count 1). The issues were marked only once.
  - Approve with the new confirm: Cancel writes nothing. Approve writes *Approve Resolution* plus one refund request.
  - Practice made 0 writes and saved nothing on the computer.
  - The month start is 2026-10-01 06:00Z (Oct 1 at midnight in Denver). There were no page errors.

## 2026-10-20 · v23: top bar and filter row to the Pine standard
Stephen: "review ... the first ones that we did with the new brand colors to make sure to clean up the top bar that we did for the last few". The references are Line Item Review v35, Shipping v11, Seps v45 and Screens v30.
- **Filter row:** the chips now sit between the search and the date range (`.p-chips-inline`, as in Seps). In v22 they came after the range and dropped below the whole row.
  - When they don't all fit, the chips wrap to a second row inside the band. The search and the range stay on line 1, top right.
  - No filter is ever hidden off to the side. This is the production manager's main screen, so hidden filters are worse than a taller band.
  - At 1440 and 1280 the band is 123px, with the 8 Orders chips in 2 rows. On Trends it is one line (71px).
  - The search is capped at 280px on desktop, because "Order # or customer" is short.
  - On a phone the order is the same as before: search, then the range, then the chips on their own line, scrolling sideways.
- **⚙ menu:** now the kit's `.p-menu` (Airtable token, Practice), the same as Seps, Receiving and Reprints. v22 used its own `.menu p-card` card. The same ids are kept, so the token, practice and pineBusy work as before.
- Nothing else changed: the same filters, two panes, refund flow and Airtable writes.
- **Tested** (Playwright, mocked Airtable). The v22 test (`test_dl.js`: refund retry A–C, approve D, practice E with 0 writes, month start F) passes on v23, 29/29, three runs. The first run timed out once on a click, then passed on reruns. At 1440, 1280 and 390, on Orders and Trends, the bar is 64px (116 on a phone, where the Orders/Trends views get their own row, as in Seps), and there are no console errors.

## 2026-11-13 · v24: the shared side pane (346 at 1440)
Rollout step 4 of `notes/side-panel.md`. Stephen (2026-11-10): the standard 346, "since it is when they open that is the most important".
- **Two panes from 1100px** (was 1400). The order list is the standard width: 320 / 346 / 420 at 1100 / 1440 / 1920 (was 640). The picked order gets the rest (1030px at 1440, was 728).
  - Page gutter 16px (24px from 1400), 16px between the panes, and each pane scrolls on its own under the filter row.
  - Built with the kit's `.p-panes` / `.p-pane-side` / `.p-pane-main`. v21's own `.p-split` copy is gone.
- **Top of the list:** ORDERS + count, with Select all on the right. One hint line gives the refunds that need approval ("$64.50 in refunds need approval").
- **Compact card** (`.p-lc.is-compact`):
  - select box (only when something can be approved) and the order # badge
  - the customer in bold
  - garment · what's damaged ("3001 SS Tee · Misprint, Ink smear"; "+1" when more garments have issues; the sizes when no reason was entered), up to two lines
  - **Short** on the right: pieces short after extras on the lines with issues
  - the status tags as before: Refund needs approval · $, Sent to bookkeeper, Refund not sent, Possible duplicate, Negative qty, Cost rule differs, Reprint needs approval, Reprint in progress
- **Moved off the list card into the picked order** (already there, nothing lost):
  - Refund, Reprint would cost, Bandanas and Approve all N
  - "Last issue · N issues · N pcs" (the picked order also says "· N short")
  - the mockup thumbnails (on each line)
- Below 1100px orders open in place as in v23. On a phone the list header is the same, with "Select all N to approve" full width.
- **Not done:** "Waiting on vendor" from the side-panel table. The Damage Log has no vendor-waiting state, so the tags stay the app's own (refund and reprint steps). To confirm with the production manager.
- **Tested** (Playwright, mocked Airtable):
  - The same scripted run on v23 and v24 makes identical requests at 1440, 1100 and 390: 14 each, including the approve → In Refund Request → refund request writes (load, open an order, the All / Reprints / Awaiting review chips, search, approve a refund, Trends, a 30-day range).
  - Practice: 0 writes.
  - Screenshots at 1100 / 1440 / 1920 / 390. No sideways scroll, nothing under 12px, no console errors.

## 2026-11-16 · v25: + Add damage
Stephen: damage found after a job was marked complete in Catching (by shipping, or reported by the customer) had to be typed straight into Airtable's Order Issues table. Now the production manager logs it here.
- **Where:**
  - *+ Add damage* on the picked / open order (next to *Order in Airtable*).
  - *+ Add damage* in the top bar (next to Refresh; just "+" on a phone): type the order #, and the order and its line items load, also when the order isn't in the list.
  - A search for an order # with no issues offers *+ Add damage to order N*.
  - The filter band is unchanged (same height as v24 at 1440 / 1100 / 390).
- **The form** (the kit's pop-up, one yellow button: Save):
  - Line item: garment · colour · pcs (picked for you when the order has one line).
  - Found by: *Found by us* (QC Initiated) / *Customer reported* (Customer Initiated). Saved to Order Issues › Category.
  - Team: Print team / Other, with the machine (Screen print / Embroidery / Heat press) picking Catching's reason list and team label ("Embroidery Team"). Embroidered line items start on Embroidery. Heat press can't be told from the line item, so it's picked by hand.
  - Reason: the same buttons as Catching for that machine and team.
  - Damaged pieces: − / number / + for the line's own sizes (4XL–6XL included), with how many were made.
  - Note (optional). A "Saves as" line shows the description before saving.
- **What it saves:** the same records as Catching (`buildIssuePayloads` + `writePair` in Catching v174). The test ran Catching's own code on the same damage and compared the fields.
  - **Order Issue:**
    - Affected Line Item and Affected Order.
    - Status Awaiting Review.
    - Accountability (Print Team / Other).
    - QC Reasons (legacy), plus QC Reasons – Print Team or – Other.
    - The [RP] size counts.
    - Description in Catching's format, e.g. "2 damaged (Print Team) [1M, 1L]: Smudge", with "Notes: …" when there is a note.
    - **Plus Category.**
    - **Not Originator:** the app doesn't know who is signed in. Catching writes "Quality Control".
  - **Damage Detail**, linked to the issue: line item, accountability, reasons, per-size counts (6XL only here, as in Catching) and the note.
- **No duplicate emails:**
  - Before creating, the app asks Airtable for an open issue (not approved, not Resolved / Completed) on the same line item + team + category. Catching's issues count as QC Initiated through Category (auto).
  - Found: the form says so and offers *Add to open issue* (yellow) or *Separate issue*.
    - Adding writes the new size totals, the combined reasons and the rebuilt description to the issue, and adds the counts to its Damage Detail. That is a PATCH, so no new email.
    - The description and the Damage Detail notes get "Added Nov 16 in the Damage Log: +2 [1M, 1XL]".
  - Can't ask Airtable: nothing is saved, and the form says try again.
  - The create confirm says a new Order Issue emails people (Airtable automation).
  - If the Damage Detail fails after the issue was created, the button becomes *Finish saving*. It only saves the Damage Detail, so there's no second issue and no second email.
- **After saving:**
  - The order is picked / opened with the new issue Awaiting Review.
  - If the current filter doesn't show it, the filter switches to *Awaiting review*.
  - Approve / Change to work on it as usual.
- Practice: the issue (or the addition) shows on screen only. Nothing is written.
- **Tested** (Playwright, mocked Airtable, made-up customers, 1440×900 and 1100×800, plus a 390 check):
  1. **2 pieces on a line of an order in the list:** 1 check, then 2 writes (POST Order Issue, POST Damage Detail). The fields match Catching's payload for the same damage, apart from Originator (not sent) and Category (added). It showed Awaiting Review, and Approve made the usual 3 writes.
  2. **An order not in the list** (found by order #): 2XL + 6XL, Other, Customer Initiated, with a note. The fields match Catching's, and 6XL went to the Damage Detail only.
  3. **An open issue for that line, team and category:** "Add to open issue" made 2 PATCHes (the issue and its Damage Detail) and 0 creates.
  4. **Practice:** 0 writes for both the create and the add.
  5. **The v24 scripted run** (load, open, chips, search, approve, Trends, range) made the same 14 requests on v25 at 1440, 1100 and 390.
  - **Also:** a Damage Detail failure then *Finish saving* made 1 issue and 2 Damage Detail tries. A failed duplicate check made 0 writes. There were no page errors.
  - **Layout:** nothing under 12px, no sideways scroll, one yellow button per screen.
- **Open:**
  - Originator for these issues: leave it empty, or add a "Logged by" (Patrick / Chris / Josh / Stephen)? Category (auto) already reads Customer Initiated for those names.
  - Does the "new Order Issue" email automation filter on Originator?
  - Catching's "Update QC" rewrites its own issue's totals for 8 days, so it would undo an addition made here to a Catching issue during that time.
  - Photos skipped.


Checked 2026-11-16 (automations): "New Order Issue Notification" emails on every Order Issue created, with no condition, so issues made here still send it. "Categorize Order Issues & Status" only acts when Originator is set, so the Category written here is kept.

## 2026-12-07 · Audit (no new version) + worker v59
- 60 days: 208 issues (195 from QC). The approval automation ran with no failures.
- **Refunds approved in Airtable never reached the bookkeeper.** 23 orders since Sep 24 (about $2.9k) had no Refund Request; the email automation last ran on Oct 13. Only the Damage Log's Approve writes the request. Fix: worker v59 sends the request for refunds approved anywhere, one per order, within ~15–25 minutes. The backlog is handled by hand.
- 28 issues were Awaiting Review on Dec 7 (oldest 20 days). 13 customer-reported issues have no team or reason. Possible duplicates: 11121 (Mill Flaw), 10986 (Wrinkle), 11097 (36 pcs).
- 11131: the refund formula shows $1,000 (50 hats × price). The rep's note asks for 50% ($500). Set the per-piece override before it's paid.

## 2026-12-08 · Backlog cleanup + v26
- **Airtable cleanup (Stephen OK'd):** 245 Order Issues logged before Nov 12 that were stuck on blank, "Awaiting Review" or "In progress" set to Resolved (242) or Completed (3 old reprints: 10797 ×2, 10876). Only Status changed; no automation watches it, so no emails or Slack went out. Everything logged Nov 12 or later was left alone.
- **v26:** after the cleanup, "Not sent to bookkeeper" jumped to 88 with old orders (9492, 9446, 9028 …, Jan–Feb) showing **Finish sending**. These refunds went out the old way (before the one-request-per-order email in v17): their issues are In Refund Request, but the order never got a Refund Request Count, so `reqJobFor` read them as a request that didn't finish. Tapping Finish sending would have emailed finance about refunds paid months ago. Now only issues logged on or after **Nov 12, 2026** (`ORPHAN_SINCE`, when bookkeeping stopped getting the old emails) can count as unfinished; older ones count as sent.
- Tested with Playwright and mocked Airtable (an old sent-the-old-way refund, a new one in the same state, and an unsent approved refund): v25 listed 3, v26 lists 2 (the old one is gone, the new one still shows), 0 writes, no page errors.
- Still open: the 15 refunds logged before Nov 12 that were never sent (list in chat, $756.28) are waiting on bookkeeping to say which were paid.

## 2026-12-10 · v27 · Edit amount + Close · handled outside
Stephen: "would it be possible to edit the refund amount in the Damage log for instances that are more custom" → "Let's build". Then: "also maybe a way to close out a damage like Topo that catalouge the damages but it should have been assigned no action since it is handled outside of the damage log" → "Let's publish!"
- **Airtable (Stephen OK'd):** Order Issues got **Refund Amount (override $)** (currency) and **Refund Override Note** (long text). The **Refund Amount** formula uses the dollar override first, then Refund Pieces (override), then the normal rules. Checked: 256 refunds before and after, spot values unchanged. Only the approval automation watches Order Issues edits (the Approved field), so the new fields trigger nothing.
- **Edit amount** (refund issues not yet In Refund Request):
  - Shows the formula amount, quick 50% / 25% buttons, a dollar box and a required "why".
  - Save writes both fields in one PATCH. The note reads "<why> (formula $X → $Y, <date>)". "Back to formula amount" clears both.
  - The issue shows "Custom amount · <note>". The refund request details and the QuickBooks copy say "custom" instead of short × price.
  - Locked once the refund is In Refund Request, re-checked in Airtable right before saving.
- **Close · handled outside** (open issues, and approved refunds not yet sent):
  - One confirm, then Change Resolution = NO ACTION (re-read to confirm) and Approved if not approved yet.
  - The automation's NO ACTION branch only sets Status = Resolved: no Slack, no email, no refund.
  - The damage still counts in Trends. Topo's last 90 days (12 issues) were already Resolved, so nothing needed cleaning up.
- **Tested** (Playwright, mocked Airtable, 1440):
  - Edit: save = 1 PATCH, clear = 1 PATCH, empty save blocked with a message, the box reopens with the why.
  - Close: an open issue = 2 PATCHes; an approved refund = 1 PATCH.
  - Practice = 0 writes. No buttons on refunds already sent. No page errors.
  - Fixed during testing: a quick-pick now clears an old error message.

## 2026-12-10 · 11068 "needs approval" with no Approve button (data fix, no new version)
- 11068 had two refund issues on the same line, logged a second apart on Nov 11. The $14.91 one (3 pcs, Print Team) was approved and sent to the bookkeeper on Dec 7. The **$24.84 one** (5 pcs, Other team: Jawn, Dryer Grease) was never approved. The Dec 8 backlog cleanup (issues before Nov 12) set it to Resolved anyway.
- The app counts every unapproved refund as "needs approval" but only shows Approve on issues that aren't Resolved or Completed, so it was stuck. It was the only issue in the base in that state.
- **Fix:** set that one issue's Status back to Awaiting Review. Nothing watches Order Issue Status, so nothing was sent. Stephen decides in the Damage Log: Approve (sends finance an additional $24.84 request) or Close · handled outside.
