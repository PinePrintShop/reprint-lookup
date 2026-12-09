# My Orders (`my-orders.html` → `pine-my-orders-v1.html`)

A sales rep's own orders in production, on their phone or laptop. Read-only.

## 2026-12-09 · v1
Stephen: "Ways to track orders and status so sales can see where an order is at in the process ... a dashboard for the sales reps". Then: "Own orders. Phone would be best and laptop as well. They both have the key. Looking for just orders in production only. No slack or email they can just look at the app".

- **Who:** the rep picks their name once (from Orders › Sales Person, `fldSPnWlnzz48ZZDD`). It's remembered on the device (`pine_myorders_rep`) and can be changed from the menu at the top.
- **Which orders:** Order Status from Ready to Order through Caught - Awaiting Ship, Delayed statuses included. Proofing and awaiting payment are left out, and so are Shipped, Completed, Partially Completed and Cancelled.
- **Top row:** All · Needs you · At risk · Late (tap to filter, tap again for All) and a search box (order # or customer).
  - **At risk:** not late, due within 3 work days, and not printed yet.
  - **Late:** past the due date.
- **Needs you first.** Only what a rep can sort out:
  - an Order Issue Awaiting Review
  - an open backorder
  - a signed proof marked CHECK or NOT INITIALED
  - Hard Deadline with no due date (replaces the Slack sweep that was switched off)
  - ship method Address TBD
- **Then by where the order is:** Garments → Pre-press → Waiting for a press slot → Scheduled / printing → Catching → Ready to ship / pick up. Each group is sorted by due date.
- **Each card:**
  - order #, customer, due date with work days left (or late)
  - Late / At risk / Hard / Delayed tags
  - a small 7-step bar, NOW and its detail ("On the schedule · tomorrow 3p")
  - one line: what needs the rep, else a problem, else what the step is waiting on, else ✓ On track
  - Tapping it opens the Order page (`order.html?order=…`).
- **Changed:** a yellow chip ("→ Printing", "New") on orders that moved a step since the rep last looked. The last-seen state is kept on the device (`pine_myorders_seen_<rep>`) and saved when the app is closed or hidden.
- **Same rules as the Order page:** v1 copies Order v2's field maps and `stages()` as they are, so the two always agree. Loading: the orders in production (1 list), then that rep's line items, imprints, Order Issues and Backorders by record ID (batches of 40). GET only; practice mode shows the tag.
- **Tested** with mocked Airtable on a laptop (1440 wide), an iPhone 13 and the name picker. Two reps, 9 orders spread across every step, including an order issue, a backorder, a not-initialed proof, Hard with no date, late, at risk, pick-up and a "changed" order. No page errors, 0 writes.
- **Not in v1 (on purpose):** Slack or email, orders before production, other reps' orders (they can switch names if they need to cover).

## 2026-12-09 · v2: a way back
Stephen: "there is no back button on my orders". On a phone's home-screen app there's no browser back, so a tapped card was a dead end.
- Cards open `order.html?order=N&back=my-orders.html`. Order v3 shows **← My Orders** in its top bar, which goes back (keeping practice). From My Orders, the Order page also hides its shop-wide search row.
- Tested on an iPhone 13 screen: card → Order page → ← My Orders → back on the list (8 cards). No page errors.

## 2026-12-09 · v3: just a quick status
Stephen: "making it even simpler and just a quick status. Idea is customer reaches out asking how it is going". Then: one list; reps say it in their own words; no customer sentence. On the mock-up: "I like it".
- **One line per order** (the rep's own, in production, due soonest first): order #, customer, where it is, and the due date (or **Late**, was due …).
- **Where it is**, in plain words:
  - Getting garments
  - Getting ready
  - On the schedule · <day> (the earliest unprinted print date)
  - Printing
  - Printed, packing
  - Ready to ship / Ready for pick-up
  - Reprinting (any Delayed - Mis-Print status)
- **"Check with production · <reason>"** in small red: late, mis-print, mis-ship, garments short (fewer received than ordered), or damage being sorted (an open REFUND / RE-PRINT issue). It means ask before promising a date.
- **Top:** the rep's name and a search box. Tap a line for the Order page (← My Orders comes back).
- **Removed:** Needs you, the At risk / Late tabs, the step groups, the 7-step bar, the "Changed" chips.
- **Fixes from the v2 review:**
  - mis-print orders read Reprinting, not Ready to ship
  - no work-day count, so no "today" on a weekend
  - issue text isn't shown, so no raw record IDs
  - after a 429 the app waits about 30 s and retries instead of failing
  - line items, imprints and issues load one after another
  - the name picker says so when nobody has orders in production
- **Tested** with mocked Airtable on a laptop and an iPhone 13 screen, 10 orders across every state. No page errors, 0 writes.

## 2026-12-09 · v4: a print date that has passed
Stephen, on 11168, which read "On the schedule · Thu Dec 3" on Dec 9: it printed and wasn't marked finished, or it was bumped and the schedule wasn't moved. Either way a rep could promise a date that's gone.
- When the earliest unprinted print date is before today, the line reads **"Scheduled · Thu Dec 3 · not marked printed"**, and "schedule passed" is added to Check with production. Reprinting orders get the same wording.
- Tested (mocked Airtable, laptop + iPhone 13), an order scheduled 6 days ago and not finished: "Scheduled · Thu Dec 3 · not marked printed", Check with production · late, schedule passed. No page errors.

## 2026-12-09 · v5: a plain status card, not the Order page
Stephen, on 11246's Order page (signed-page notes, mock-ups, proof flags): "I don't think that information is needed ... strip this down to just a status in the production queue so sales can easily find where a job is at in production if there client asks". On the draft: "i like it".
- Tapping a line now opens a card **inside My Orders** (`#o=<order #>`, so the phone's back works):
  - order #, customer, due date (or Late · was due …)
  - where it is (big), plus "Check with production" when something's off
  - **Garments:** All in · Ordered · expected <date> · n of m in · Not ordered yet
  - **each print:** Not scheduled yet · Scheduled <day time> · On press now · Printed <day> · Caught <day> · Was scheduled <day> · not marked printed
- "← My orders" (or back) returns to the list. No mock-ups, no notes, no proof flags. The Order page is no longer linked from My Orders.
- Tested on an iPhone 13 screen (mocked Airtable): cards for an on-schedule order and a past-schedule order; ← My orders and the phone's back both return to the 10-row list. No page errors.

## 2026-12-09 · v6: the Airtable status words
Stephen: "what are the status we use in Airtable? maybe we can copy those for this so the language stays the same" → option B, "since you are right and sometimes people are slow to change a status".
- Where a job is still comes from its prints and garments, but it's named with the Order Status words. In order:

| Status shown | When | Small line |
|---|---|---|
| Delayed statuses (as in Airtable) | any Delayed status | prints <date> |
| Caught - Awaiting Ship | status says so, or everything printed and caught | ready for pick-up / waiting to ship |
| On-Press | everything printed, not all caught | printed, being caught |
| On-Press | something on press or partly printed | printing now / n of m printed |
| Scheduled, Screened, & Inbound | a print is scheduled, garments not all in | prints <date> · garments expected <date> |
| Received & Staged | a print is scheduled, garments in | prints <date> |
| Ready to Order | garments not all ordered | garments not ordered yet |
| Ordered - In Production | garments ordered, not all in | garments expected <date> |
| Pre-press | garments in, pre-press not done | garments in · not scheduled yet |
| Received & Staged | garments in, pre-press done | not scheduled yet |

- A passed print date still adds "not marked printed" and "schedule passed".
- Tested (mocked Airtable, laptop + iPhone 13), 10 orders, one in each state. No page errors.
- The Production Overview still uses the plain-words version (it wasn't asked for).
