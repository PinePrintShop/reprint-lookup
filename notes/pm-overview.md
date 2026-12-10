# Production Overview (`pm-overview.html` → `pine-pm-overview-v1.html`)

The production manager's view of the whole shop, with notes and reminders on jobs. Desktop, two panes.

## 2026-12-09 · v1
Stephen: "a big overview for the production manager as well with the option for them to put notes and reminders into jobs since some things are verbally communicated but are hard to keep track of if that got done or where a reprint is at or if we are waiting on garments etc".
Agreed: add a new table; only the production manager writes the notes (from Slack or said out loud); only for them; separate from the Damage Log.

**Airtable: new table Job Notes (`tbltDTszZtoWBYn0y`)**, created 12/09 with Stephen's OK. No automation watches it.

| Field | ID | Type |
|---|---|---|
| Note (primary) | `fldiotIhWDDkO8daQ` | long text |
| Order | `fldWA4vTXKntGqVWd` | link to Orders (adds the "Job Notes" field `fldfQUPyiRdj4hlZK` on Orders) |
| About | `fldAheAabLOleJR55` | General · Garments · Reprint · Pre-press · Press · Shipping · Customer |
| From | `fldMBmPgloFRaTapq` | Slack · Verbal · Email · Other |
| Follow Up | `fldhiSY5pze9UU2n3` | date (a reminder) |
| Done | `fld5SDnOgiHoSYb8C` | checkbox |
| Done At | `fldeMzZ30JGcLRYnN` | date-time |
| Created | `fldlL3Oq0r4m3fvdf` | created time |
| Order # / Customer | `fld61sQMH1Beh6ggR` / `fld8cpxd4sXDvwXWD` | lookups |

**Left pane: every open order**
- Which orders: Ready to Order through Caught - Awaiting Ship, Delayed and Partially Completed included.
- Tabs:
  - **Reminders:** open notes due today or overdue, then coming up, then open notes with no date. Each has a ✓. **+ General reminder** is for notes not tied to an order.
  - **Garments:** the Garments step isn't done. Shows not ordered, not in (PO, expected date), mis-ship and backorder.
  - **Reprints:** each reprint line through Approved → Garments ordered → Garments in → Screens & inks → Scheduled → Done. Built from:
    - Order Issues with RE-PRINT
    - the line item's Replacements Ordered, Re-Print Garments Received, PO # (For Reprints) and Reprint Qty
    - the imprint's [REPRINT] Sep'd, Screens Burned, Inks Ready and [For RE-PRINT] Scheduled?
  - **Issues:** Order Issues that are Awaiting Review or In progress.
  - **Late & at risk:** same rules as My Orders.
  - **Today / tomorrow:** prints scheduled today or tomorrow that aren't finished, with their pre-press gaps.
  - **All**
- Search covers order # and customer. The open-note count shows on each row.

**Right pane: the order**
- The header, the 7-step bar and blockers (the Order page's own rules, copied from Order v2), its reprint lines, and **Notes & reminders**.
- An open reprint is shown as where the order is ("Reprint · Garments in"), instead of the old step.
- **Add a note:**
  - type it
  - About and From (remembered between notes)
  - Remind me: none, next work day, in 2 days, next Monday, or a date
  - Save note (Ctrl/⌘+Enter)
- **Each note:** ✓ Done (writes Done + Done At), Undo, and Snooze (follow-up moves to the next work day). Done notes fold under "n done notes".

**Saving and loading**
- Writes go only to Job Notes: one POST per note and one PATCH per Done, Undo or Snooze. A failed write is undone on screen and says why.
- Orders, line items, imprints, backorders and Order Issues are only read.
- Practice mode (`?practice=1`) keeps notes on screen and sends nothing.
- It reloads every 5 minutes while open, unless a note is being typed.

**Tested** with mocked Airtable on a 1440-wide screen, 10 orders, in live-mocked and practice modes:
- the Reminders list (overdue, today, general, no date)
- the Reprints tab and a reprint order's detail
- adding a note with a reminder, which sent 1 POST to Job Notes with the right field IDs
- ✓ Done, which sent 1 PATCH with Done + Done At
- practice mode sent 0 writes
- no page errors

## 2026-12-09 · v2: a to-do list first, tasks vs updates
Stephen: "a way to also just add tasks etc to a list as well as notes and updates for orders". The production manager sets the tasks; all managers can open it to see what needs doing today or this week (when the production manager is out); no repeating tasks; the to-do list is the first screen. On the mock-up: reset the due day after each task; "close enough to build out"; publish.

**Airtable:** Job Notes has a new field, **Kind** (`fldlkBVX1R7ndh7Mh`): Task / Update. A note saved by v1 (no Kind) counts as a Task.

**To do (first screen)**
- Adding a task:
  - one box, Enter or Add; typing `#11307` in the text links that open order
  - Due: No date · Today · Tomorrow · Friday · Next Mon · a date (resets to No date after each task)
  - From: Slack · Verbal · Email · Other
- Groups: Overdue (red) → Today → This week (through Sunday) → Later → No date.
- Tick to finish (Done + Done At); tick again to undo. Finished tasks fold under "n finished tasks" (the last 60 days).
- Clicking a task that has an order opens that order on the right. With nothing open, the right side shows **At a glance**: tasks due today or overdue, more this week, open orders and how many to check with production.

**Orders**
- Every open order, one line each, as in My Orders v3: where it is, due date / Late, red "Check · <reasons>", and a yellow "n tasks" tag when open tasks are attached.
- Filters: All · Check with production · Garments · Reprints. Search covers order # and customer.
- Clicking an order shows on the right:
  - where it is
  - Check with production
  - what it's waiting on (up to 4 lines, from the Order page rules)
  - reprint steps
  - **Updates & tasks:** add one (An update / A task with a due day / From), newest first
  - An update is something that happened (grey dot). A task has a tick box and is also on the to-do list.

**Fixes from v1**
- Order issues name their prints ("11306-A"), not record IDs. Imprint IDs is a lookup of a link, so the API sends record IDs; v2 matches them to the loaded prints, else uses the line.
- NO ACTION issues (covered by extras) aren't treated as open problems.
- After a 429 it waits about 30 s and retries.
- Loads run one after another, and the to-do list shows before the orders finish loading.

**Not changed:** writes go only to Job Notes; practice mode fakes them; it refreshes every 5 minutes when idle.

**Tested** with mocked Airtable on a laptop and an iPhone 13 screen, 10 orders:
- 2 tasks added (one linked with #11307 and due Today, one with the due day reset to No date)
- an update saved on a reprint order, and the Reprints filter
- North Gym's REFUND issue reads "11306-A"
- 3 POSTs to Job Notes, all with Kind set
- no page errors

## 2026-12-09 · v3: To do means just the tasks
Stephen: "when i select an order and go back to tasks the order just stays around vs just focusing on tasks".
- Switching tabs, or tapping To do again, closes the open order, and the right side goes back to At a glance. Clicking a task that has an order still opens it.
- Tested (mocked Airtable, laptop + iPhone 13): open an order, tap To do, and the right side reads "At a glance". No page errors.

## 2026-12-09 · v4: a print date that has passed
Stephen, on 11168, which read "On the schedule · Thu Dec 3" on Dec 9: it printed and wasn't marked finished, or it was bumped and the schedule wasn't moved. Either way a rep could promise a date that's gone.
- When the earliest unprinted print date is before today, the line reads **"Scheduled · Thu Dec 3 · not marked printed"**, and "schedule passed" is added to Check with production. Reprinting orders get the same wording.
- Tested (mocked Airtable, laptop + iPhone 13), an order scheduled 6 days ago and not finished: "Scheduled · Thu Dec 3 · not marked printed", Check with production · late, schedule passed. No page errors.

## 2026-12-10 · v5: the board (from Nicole's sketch)
Nicole sketched one screen: Master Sched (tall, left), Special Ship and Finishing (top right), notes (bottom right). Stephen: the third box is "finishing / and really all those outliner jobs like waiting on stuff"; Special Ship = Hard Deadlines plus hand-added; Master Sched = today and tomorrow with a way through the week; laptop; ticks saved (option A); title "Notes"; "Publish and we will R&D it". Nicole trials it and we adjust from there.

**Airtable:** Job Notes has a new field, **List** (`fld2UaRpYVZp1cxPY`): Notes / Special Ship / Finishing. Empty = Notes.

**Board (first screen)**
- **Master schedule:** Today and Tomorrow (Friday → Monday), grouped by press. Each job shows time, #order customer, print · location · qty, and Printed ✓ / Caught ✓ / On press / red "Not marked printed".
  - **This week ›** shows one day at a time: ‹ › steps through work days (up to 6 ahead); **Today & tomorrow** returns.
  - Clicking a job opens the order in a side panel (v4's order view: where it is, waiting on, reprints, updates & tasks). ✕, Esc or a click outside closes it.
- **Special ship:**
  - automatic: open orders marked Hard Deadline (not Partially Completed), soonest ship-by first
  - hand-added: Tasks with List = Special Ship (`#11320` in the text links the order)
- **Finishing & waiting:**
  - automatic, one line per reason:
    - Finishing prints not finished
    - Transfers / trims not in
    - Garments late (ordered, not in, past the expected arrival)
    - Mis-ship
    - Backorder (open)
    - Delayed statuses
    - Not marked printed (a passed print date)
  - plus hand-added (List = Finishing)
- **Notes:** the to-do list (List = Notes or empty): add with a due day (it resets after each task), grouped Overdue / Today / This week / Later / No date.

**Ticks (option A)**
- A hand-added item is ticked with Done + Done At.
- Ticking an automatic item saves a done Task with its List, Order and the item's exact words. The same words on the same order stay ticked on any laptop. A new or changed reason shows up again unticked.
- Unticking sets Done off.
- Done items fold under "n done items" (the last 60 days).
- Nothing on the order changes.

**Orders tab:** unchanged from v4.

**Loading:** Job Notes, orders, line items, imprints, open backorders, then the issues, one after another.

**Tested** with mocked Airtable on a 1440-wide screen, 14 orders:
- all four boxes filled as expected (2 jobs today, 1 tomorrow; 2 hard deadlines; 5 waiting reasons; overdue and today notes)
- ticking a hard deadline: 1 POST, done, List Special Ship, the order linked
- adding "#11320 ship to the store…": linked to the order
- adding a note due Today
- stepping through the week
- opening and closing an order from the schedule
- 3 writes, all to Job Notes; no page errors

## 2026-12-10 · v6: one screen, boxes scroll inside
Stephen: "the scroll is pretty long....can we make sure this is just on the one screen and maybe the individual boxes can scroll inside them?"
- The board is now the window's height, below the bar and tabs (at least 520px tall).
- Each box keeps its title, add box and due chips at the top and scrolls its own list. Scroll positions are kept when something is ticked or added.
- Under 1100px wide the boxes still stack, each at most 70% of the screen tall.
- Tested on a 1440×1000 screen (mocked Airtable) with 17 notes: the page is exactly the window's height and the Notes box scrolls. No page errors.

## 2026-12-10 · v7: an order pop-up from every box, with more info
Stephen: "also can these have a pop up for more order info in them".
- Clicking anywhere on an item in Special ship, Finishing & waiting or Notes (not only its #order tag) opens the order panel, as schedule jobs already did. Ticking still uses the box on the left.
- The panel adds **Order info**:
  - sales rep, ship method, pieces
  - garments (All in · Ordered · expected … · n of m lines in · Not ordered yet), with the PO
  - every print with its location, type and qty, and its status: Scheduled <day time> · <press> / On press now / Printed <day> / Caught <day> / Finishing · not done / Not scheduled yet / red "Was scheduled … · not marked printed"
- The Orders tab's panel shows it too.
- Tested (mocked Airtable, 1440×1000): clicking a Finishing & waiting item opened #11168 with its Order info. No page errors.

## 2026-12-10 · v8: mock-ups in the order pop-up
Stephen: "maybe even the mockup etc. just to also have a visual queue as well".
- A row of thumbnails sits at the top of the order panel, one per line. It uses Airtable's thumbnails of the line's own **Proof Images** first, else its **Signed Proof** page. Proof first, so a signed page saved on the wrong line (as on 11246) can't stand in for the line's own proof.
- Each thumbnail is captioned with the line's print IDs and garment, and a tap opens the file. The row scrolls sideways when an order has many lines.
- Tested (mocked Airtable): the pop-up showed the line's proof thumbnail above the status. No page errors.
