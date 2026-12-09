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
