/**
 * Pine Central - Vendor Proxy v59
 *
 * v59 CHANGES (2026-12-07): refunds reach the bookkeeper wherever they're approved (Stephen, after the Damage Log audit
 *   found ~23 orders of approved refunds since October with no request: they were approved in Airtable, and only the Damage
 *   Log's Approve sent the request). The 15-minute cron finds approved REFUND issues with an amount that aren't In Refund
 *   Request and haven't changed for 10 minutes, and writes each order's Refund Request fields once (amount, details,
 *   count + 1, at) -> the existing "Refund Request (one per order)" automation emails finance. Up to 8 orders a run.
 *   The first run only remembers the refunds already approved and unsent (KV rr:skip) and sends nothing; those are
 *   handled by hand. A Damage Log approval sends its own request within seconds, so the 10-minute wait means no double email.
 *
 * v58 CHANGES (2026-12-01): the DST list is kept in KV and kept up to date in the background, so Reprints' "Has DST"
 *   opens in about a second (Stephen: "it is taking a long time to read the drive" — each tap searched the whole drive and
 *   walked hundreds of folders). The 15-minute cron adds only .DST files changed since its last run (one Drive search, a few
 *   folder reads; the folders already seen are kept too) and rebuilds the whole list once a day so deleted files drop off.
 *   GET /proxy/drive/dst answers from KV; ?fresh=1 updates it first. Same rules as v57 (Embroidery folders only).
 *
 * v57 CHANGES (2026-12-01): /proxy/drive/dst counts only the stitch files in an order's Embroidery folder (or an imprint
 *   folder inside it, e.g. 11131 › Embroidery › 11131-A). A .DST in Client Provided is the customer's original file, so it's
 *   left out (Stephen: "Folder embroidery the customer folder is for the OG file they send").
 *
 * v56 CHANGES (2026-12-01): GET /proxy/drive/dst - every embroidery stitch file (.DST) in the shared drive, with the order
 *   (and imprint, when it sits in an imprint folder like "11131-A") it belongs to (Stephen: Reprints "only look up folders
 *   that have DST files in them. This will help the dept find past ones quicker"; they live in the order's Embroidery
 *   folder). Read-only, Airtable-token gated like the other drive routes. One Drive search (name contains 'dst', kept
 *   only when the name ends in .dst), then each file's folders are read up to 3 levels to find the order number. Kept
 *   10 minutes in memory; ?fresh=1 skips that.
 *   -> {ok, at, files:[{id,name,url,modified,order,imprint,folder,folderUrl}], orders:{"11131":n}}
 *
 * v55 CHANGES (2026-11-18): order confirmations that are the email itself (AS Colour; LA Apparel and SLC sometimes) can be
 *   read without a Google sign-in (Stephen: a preview anyone can review, no Google login).
 *   - GET /proxy/invoices/email?id=<message> (Airtable token, like /invoices/attachment; only emails under the invoice labels;
 *     read-only, GET only) -> {ok, id, from, to, subject, date, vendorLabel, html, text, attachments:[{filename, mimeType,
 *     size, isPdf}]}. html is the email's text/html part cleaned on the worker (invSanitize): only plain layout tags are kept
 *     (tables, paragraphs, lists, bold...), no scripts, styles, frames, forms or embeds, no on* attributes, no links (the
 *     address goes in a title), no images (the alt text stays), and inline styles lose anything that loads (url(), @import,
 *     expression, javascript:). text is the text/plain part (or the html as text). Bodies are decoded from Gmail's base64url,
 *     then quoted-printable or base64 if still encoded, then their charset (utf-8, iso-8859-1/windows-1252, us-ascii, others
 *     the runtime knows). Over 1.5 MB (INV_EMAIL_MAX) -> 413 too_big. Purchasing v123 shows it in a sandboxed frame.
 *   - QuickBooks bill send: when the bill's email has no PDF, the confirmation itself is attached instead, as a text file
 *     "<Vendor> <doc #> confirmation.txt" (headers + the email text), through the same Attachable upload. As with the PDF, a
 *     failed attachment doesn't undo the bill (the note says "Confirmation not attached: ..."). The answer also has
 *     attachedAs: "pdf" | "txt" (attached stays true/false).
 *   Every v54 route answers as before. /proxy/version -> 55.
 *
 * v54 CHANGES (2026-11-18): the backorder stock watch (notes/backorders.md; Stephen approved the Backorders table and its
 *   Slack ping on 2026-11-18). Table Backorders tblYvkScMwZ8HwdDP. The worker only ever writes four of its fields: Status,
 *   Stock Found, Stock Checked At, Status Changed At. And Status only ever goes Waiting -> Back in stock or Waiting -> ETA
 *   reached: a record in any other status is never touched, so nothing flips back and forth (the Airtable automation
 *   "SLACK: Backorder back in stock / ETA" pings Slack when a record starts matching those two statuses; that is intended).
 *   - In the 15-minute cron, backorderSweep, with its own call budget BACKORDER_BUDGET (default 10) next to the folder
 *     sweep's 30 and the signed sweep's 10. The invoice cron is unchanged.
 *   - Stock (Vendor S&S / SanMar / AS Colour): up to BACKORDER_MAX (default 4) Waiting records a run, the oldest Stock
 *     Checked At first (never checked first), each at most every STOCK_EVERY_H hours (default 3). The vendor's stock for
 *     the style + colour + each missing size (Sizes "M:2, L:4"), summed over warehouses, with the best warehouses noted:
 *       S&S      /products/?styleid= (the style id from /styles/?search=, remembered for the isolate's life)
 *       SanMar   getInventoryQtyForStyleColorSize (+ productinfo for the full colour names, as Purchasing v109)
 *       AS Colour catalog/products/<style>/variants + inventory/items?skuFilter=
 *     Every missing size has stock >= its qty + BACKORDER_CUSHION (default 0) -> Status Back in stock, Stock Found
 *     "S&S: XL 14 (KS 9, NV 5) · checked 11/18 2:15p", Stock Checked At + Status Changed At = now. Otherwise only Stock
 *     Found ("S&S: XL 0 · checked ...", "L 3 of 4") and Stock Checked At. Colours are matched with Purchasing's rules
 *     (exact, abbreviations, word order, cut short, one typo, every word; finish words like Heather must agree). A style or
 *     colour that can't be matched writes "couldn't match at S&S: <why> · checked ..." once and isn't tried again for 24 h.
 *     A vendor that doesn't answer writes nothing (tried again next run).
 *   - ETA (SLC, Carolina Creative, Mill direct, Other, or no vendor: no stock feed): every Waiting record whose Estimated
 *     Restock is today (Fort Collins time) or earlier -> Status ETA reached, Status Changed At = now (Stock Found stays).
 *     One filtered query a run, at most 10 records a run.
 *   - Right before a status write, the records' Status is read again; one that left Waiting meanwhile keeps its status.
 *   - Uses AIRTABLE_WRITE_TOKEN (else AIRTABLE_TOKEN) like the other sweeps; the vendor secrets as before.
 *   - GET /proxy/backorders/check?id=rec... (Airtable token, like the drive routes): runs one check now (no 3 h / 24 h wait)
 *     and returns the result without writing. &write=1 also writes it, with the same rules, using the caller's Airtable
 *     sign-in (the worker's token as a fallback). For Purchasing's "Check stock now".
 *   - /proxy/health also has "backorders": the last run (counts only).
 *   Every v53 route answers as before. /proxy/version -> 54.
 *
 * v53 CHANGES (2026-11-16): signed packets come from the sales reps' Drive folders, not PandaDoc (the flow agreed with
 *   Stephen on 2026-11-05: "the worker attaches it to the order's Signed Packet: empty ones only, never overwriting, a few
 *   per run. No PandaDoc downloads").
 *   - The 15-minute cron no longer runs the PandaDoc sweep (pdSweep). Since the 15-minute Cron Trigger went in (v41) it ran
 *     there every 15 minutes, storing PandaDoc's download as "<n> signed (completed).pdf". GET|POST /proxy/pandadoc/sweep
 *     still works when asked, but never replaces a packet that came from Drive ("<n> signed (drive).pdf").
 *   - In its place, signedPacketSweep: the PDFs in the reps' "Pipedrive (Pine Printshop)" folders (SIGNED_FOLDERS, as
 *     v40) made in the last SIGNED_SWEEP_DAYS (default 30) and named "<order #> | ..." (the leading number: 11139, never
 *     111390). An order with several PDFs (signed again) takes the newest. Orders that are Shipped / Completed /
 *     Cancelled / Partially Completed are skipped, and so is any order whose Signed Packet already has a file (except the
 *     old PandaDoc sweep's own copies, below). At most SIGNED_SWEEP_MAX (default 3) orders a run: Signed Packet = that PDF, and Signed At = the
 *     file's created time when Signed At is empty. No PandaDoc calls. It has its own call budget, SIGNED_SWEEP_BUDGET
 *     (default 10), next to the folder sweep's 30 (free plan: 50 a run); the invoice run keeps its own Cron Trigger.
 *   - GET /proxy/drive/signedlink/<file id>?exp=&sig= serves that one PDF to Airtable's attachment fetcher (no token, like
 *     v33's PandaDoc link): HMAC-signed with a key derived from SIGNED_LINK_KEY (else GOOGLE_SA_KEY), expires in 2 days,
 *     and only a PDF whose folder is one of the sales folders.
 *   - Packets the old PandaDoc sweep stored ("<n> signed (completed).pdf" or "<n> signed.pdf", the worker's own names;
 *     they may be PandaDoc's watermarked download) are replaced by the rep's Drive copy, Signed At kept. Any other file
 *     (attached by hand) is never touched. SIGNED_REPLACE_PANDADOC=0 turns the replacing off.
 *   - GET /proxy/mockups (the box-label QR, keyless, read-only): each line's Signed Proof comes first in mockups[] with
 *     signed:true; each item also has signed (true/false) and notInitialed (its Signed Check starts "NOT INITIALED");
 *     the order's Signed Packet link comes back as packet. Everything that was there before is still there, in the same
 *     shape, so the old mockups.html works unchanged.
 *   - GET /proxy/drive/signed/packets (Airtable token, read-only): the last run, and what the next run would attach.
 *   - /proxy/health also has "signed": the last signed-packet run (counts only).
 *   Every other v52 route answers as before. /proxy/version -> 53.
 *
 * v52 CHANGES (2026-11-16): bill matching keeps a split order's bills apart even when a total doesn't add up (SLC 1443434,
 *   "FOR 11022": once its PO was filled in, the re-match took every line on PO 110526, including the line bill 1443481 had
 *   already matched exactly and a line from another order).
 *   - A bill whose printed PO or notes name an order ("FOR 11022") keeps only that order's lines from the PO, when it has any.
 *   - Lines another bill has claimed are always left out: a bill matched exactly (cart = total), or one marked "Picked by
 *     hand". If what's left doesn't add up to the bill, the bill keeps what's left and says "Needs a look" instead of taking
 *     the whole PO.
 *   Every v51 route answers as before. /proxy/version -> 52.
 *
 * v51 CHANGES (2026-11-16): a "Production Files" folder inside Seps (Stephen: "creating a new folder in the seps folder for
 *   production files and all of these get stored there"; Mockup Maker v274 saves the files for seps there).
 *   - Every new order folder gets Seps › Production Files (the folder tree, NF_TREE).
 *   - POST /proxy/drive/mkdir?parent=<folder id>&name=Production%20Files (Airtable token, as every drive route) makes that
 *     folder in an order that doesn't have it yet. Only that one name is allowed, only inside Pine's shared drive; if the
 *     folder is already there it is handed back and nothing is made.
 *   Every v50 route answers as before. /proxy/version -> 51.
 *
 * v50 CHANGES (2026-11-13): two fixes from v49's first night (checked with /proxy/health and Vendor Bills).
 *   - No second bill for the same invoice. LA Apparel sends one invoice number in two emails (L0642753-00 and L0642751-00
 *     were each saved twice, seconds apart): the save only asked "is THIS email saved already?". It now also asks "is there
 *     a bill with this vendor and document # already?" ({Bill} = "<vendor> <document #>") and, if so, saves nothing
 *     ("already", as for the same email). A bill with no document # is still saved by email only.
 *   - Re-matching takes turns. It fixes 2 bills a run, but always picked the first 2 in the list, and bills it can't fix
 *     (a price that differs from the cart, a duplicate) came first every hour, so other bills (the two 11022 SLC bills)
 *     never got a turn. A bill tried is skipped for 20 hours (kept in the same "inv:doneset" entry, no extra KV calls).
 *   Every v49 route answers as before. /proxy/version -> 50.
 *
 * v49 CHANGES (2026-11-12): the hourly invoice run stays inside its call budget. v48 fixed the two split SLC bills in tests but
 *   not live: each run checked every invoice email of the last 3 days against its own KV "done" marker (one KV read each,
 *   which count toward the per-run limit on the free plan), then re-matched with the supplier list read again per bill.
 *   - The done list is ONE KV entry ("inv:doneset", ids with their day; 30 days kept), read once and written once per run.
 *     The old "inv:done:<id>" markers are folded into it the first time (one list call). Failures count in the same entry.
 *   - The supplier list is read once per run, not once per bill.
 *   - Re-matching: at most 2 bills a run, skipping one already fixed as another bill's sibling in that run.
 *   - GET /proxy/health -> counts only (when each sweep last ran, how many bills saved / re-matched / errors, calls used),
 *     no names or amounts, so a run can be checked without the Cloudflare logs.
 *   Every v48 route answers as before. /proxy/version -> 49.
 *
 * v48 CHANGES (2026-11-12): matching from the first automatic run (two SLC invoices, both "FOR 11022", each matched to both of
 *   that order's lines on PO 110526, with no Pine PO, so they couldn't go to QuickBooks).
 *   - Several lines found: the bill keeps only the lines whose Total Line Cost adds up to its total (within $0.50, one answer
 *     only). Lines another bill already accounts for exactly are left out first, so the second bill of a split order gets
 *     the rest. When a bill is narrowed this way, other bills on the same lines are matched again once.
 *   - A bill with no Pine PO takes the PO # of its matched lines when they all share one (110526); QuickBooks then numbers a
 *     second bill on that PO 110526-2, as before.
 *   - The hourly sweep also re-matches up to 3 recent New bills that have no Pine PO or whose Cart total is off by more than
 *     $0.50 from their total (so bills saved by v47 get fixed without anyone clicking).
 *   Every v47 route answers as before. /proxy/version -> 48.
 *
 * v47 CHANGES (2026-11-12):
 *   1. Order folders. 11198 got two Drive folders: the new-order hook made "11198 - "<Name>, Inc."" (quote marks
 *      and all) at 16:05, before any 11198 folder existed, and at 16:07 sales renamed an existing folder to 11198.
 *      - The name loses the quote marks Airtable's Customer Name puts round a name with a comma.
 *      - Every folder the worker makes is remembered for 3 days (PINE_KV "nf:made:<order>"). The hourly folder sweep looks once
 *        for recently changed folders in the shared drive; when another folder for one of those orders shows up and the
 *        worker's own is still empty (only its empty inside folders, no files anywhere), the worker's copy goes to Drive's
 *        trash (restorable for 30 days) and the order's Artwork Folder Link points at the other one. A worker folder with
 *        anything in it is never touched (logged as "kept both"). Stephen: "1 and 3 sound like a plan".
 *   2. Vendor invoices read themselves. A second Cron Trigger (INVOICE_CRON, default "30 * * * *", so it has its own
 *      subrequest budget) reads new emails under "2. Invoices/…" from the last 3 days and saves each as a Vendor Bills record
 *      (Status New), as "Save as a bill" does. Skipped without saving: shipment / tracking notices, and order confirmations
 *      except AS Colour and LA Apparel (they invoice by confirmation). Each email is done once (PINE_KV "inv:done:<id>",
 *      30 days); a failing one is tried 3 times. INVOICE_SWEEP_BUDGET (default 45) caps the calls per run. Also
 *      POST /proxy/invoices/sweep (the apps' Airtable sign-in) to run it now. Needs AIRTABLE_WRITE_TOKEN (a key that can add
 *      Vendor Bills), GOOGLE_SA_KEY, ANTHROPIC_API_KEY and PINE_KV.
 *   3. Each saved bill is matched to the Purchasing lines it pays (POST /proxy/invoices/match?rec= runs it on one bill):
 *      Ordered Line Items of that vendor's suppliers whose PO # carries the bill's Pine PO ("Exact PO"); else a PO one typo
 *      away, a digit off or two swapped ("PO fixed"); else the order number written in the PO box, "FOR 11060" ("By order #");
 *      else "Needs a look". It writes Match, Supplier, Line item IDs and Cart total (the lines' Total Line Cost). A bill
 *      someone matched by hand ("Picked by hand") is left alone.
 *   4. Bills to QuickBooks get Terms (SalesTermRef from "Net 30" etc., and a due date from it when the invoice has none), and
 *      the warehouse in the description is a short place ("Lockport, IL"), never a street address.
 *   Every v46 route answers as before. /proxy/version -> 47.
 *
 * v46 CHANGES (2026-11-11): the duplicate check finds bills purchasing typed with -1 / -2 (Stephen was about to test a live SLC
 *   invoice; QuickBooks already had SLC "110526-2" $290.79 — v45 only looked for bill no. "110526" exactly and would have made a
 *   second bill). Now it reads this vendor's bills from 45 days before to 15 days after the invoice date and stops when one has
 *   the same total and either the same PO (110526, 110526-1, 110526-2 …) or a date within 3 days. A new bill's number is the PO,
 *   or the next free -n when that PO is already used for this vendor. Every v45 route answers as before. /proxy/version -> 46.
 *
 * v45 CHANGES (2026-11-10): Vendor Bills are saved and updated with the Airtable sign-in of the person clicking (the token
 *   the Pine apps already write with), the worker's own AIRTABLE_WRITE_TOKEN / AIRTABLE_TOKEN only as a fallback.
 *   Stephen's first "Save as a bill" got Airtable 403 with the worker's token. A bill that reached QuickBooks is never reported
 *   as failed because the Airtable write-back failed: the answer says airtableSaved:false and the page writes it back.
 *   The connected page says "vendor bills" (Stephen: "is bills what we are sending...or is this talking about billing").
 *   Every v44 route answers as before. /proxy/version -> {"version":45}.
 *
 * v44 CHANGES (2026-11-10): QuickBooks Online, direct from the worker (Stephen: "can we just send bills directly to quickbooks
 *   since we can connect it to our api"; "create the vendor bills").
 *   Needs: secrets QBO_CLIENT_ID + QBO_CLIENT_SECRET (Intuit app keys), KV binding PINE_KV. Optional plain variable QBO_ENV:
 *   "production" = Pine's real QuickBooks; unset = Intuit's sandbox test company (start here).
 *   Pages Intuit sends people to (registered in the Intuit app):
 *     /qbo/connect (launch + connect/reconnect URL), /qbo/callback (redirect URI), /qbo/disconnected (disconnect URL)
 *   API (Airtable token + Pine's site only):
 *     GET  /proxy/qbo/start      -> {url} to Intuit's sign-in, with a one-time state (CSRF check at /qbo/callback)
 *     GET  /proxy/qbo/status     -> {connected, company, realm, env, refreshExpires, errors[last 10]}
 *     POST /proxy/qbo/disconnect -> revokes the token at Intuit and forgets it
 *     GET  /proxy/qbo/vendors?q= , GET /proxy/qbo/accounts   (lookups)
 *     POST /proxy/qbo/bill {rec} -> one Bill for a Vendor Bills record (Status "Checked", no QuickBooks bill ID yet):
 *          vendor (mapped name), Bill no. = Pine PO (-2, -3 when the vendor already has that PO), bill + due dates,
 *          one line to "Pine MFG COGS" (Samples: "Pine MFG COGS:Samples") for the total, description = invoice # + warehouse,
 *          the vendor's PDF attached. Writes the bill ID + "Sent to QuickBooks" back; on failure Status "Error" + the message and
 *          intuit_tid in Read notes. Same vendor + PO + total already in QuickBooks -> not sent again.
 *          Production never creates vendors or accounts; the sandbox creates a missing vendor and uses its own COGS account.
 *   Tokens: endpoints from Intuit's discovery document; refreshed when under 5 minutes are left, a 401 gets one refresh + retry,
 *   invalid_grant marks the connection disconnected (the page asks to reconnect); the Cron Trigger refreshes daily so the
 *   100-day refresh token never lapses. Last 50 QuickBooks errors (with intuit_tid) kept in PINE_KV "qbo:errors".
 *   Also: POST /proxy/invoices/save?id=<message>[&att=] -> reads it (as /read) and saves a Vendor Bills record (Status New);
 *   the same email is never saved twice. Every v43 route answers exactly as before. /proxy/version -> {"version":44}.
 *
 * (v43 header follows)
 *
 * v43 CHANGES (2026-11-10): read an invoice into bill fields (Stephen: AS Colour and LA Apparel "order confirmation is the
 *   invoice"; "SAMPLES is what purchasing types for sample orders"; "it is best to find SLC invoices that match our PO").
 *     GET /proxy/invoices/read?id=<message>[&att=<attachment>]
 *       -> {ok, id, vendor, source:{pdf}|{email}, doc:{kind, vendor_name, document_number, document_date, due_date, terms,
 *           po_as_printed, pine_po, ship_from_warehouse, subtotal, freight, tax, other_charges, total, line_count, lines[], notes}}
 *     Sends the email's PDF (or, with no PDF, its text, e.g. AS Colour confirmations) to Claude (ANTHROPIC_API_KEY, the same key
 *     as the order-from-email route) with a fixed JSON schema; pine_po is Pine's MMDDYY[-n] or SAMPLES found inside the printed
 *     PO (SLC prints e.g. 6041-110526). Same rules as /list: Airtable token, GET only, only emails under the invoice labels.
 *     Nothing is saved anywhere; ~1-3 cents per read. Every v42 route answers exactly as before. /proxy/version -> {"version":43}.
 *
 * v42 CHANGES (2026-11-10): vendor invoices from the purchasing inbox, READ-ONLY (Stephen: "Let's do the Worker route since
 *   I am an admin"; "all invoice go to purchasing@pineprintshop.com and get filtered to an invoice section"). First step of
 *   vendor bills -> QuickBooks: this only lists invoice emails and opens their attachments. Nothing is sent, changed or deleted.
 *     GET /proxy/invoices/status                         -> {ok, mailbox, root, labels:[{name, vendor}]}
 *     GET /proxy/invoices/list?vendor=S%26S&max=10&after=2026-11-01
 *         -> {ok, count, messages:[{id, vendor, date, from, subject, snippet, attachments:[{filename, mimeType, size, url}]}]}
 *         (no vendor: the newest 3 per vendor label; vendor: up to 20)
 *     GET /proxy/invoices/attachment?id=<message>&att=<attachment>  -> the file (PDF), only for emails under the invoice labels
 *   Auth: the Airtable token, like the Drive routes. Google: the same service account (GOOGLE_SA_KEY) signs in AS the one
 *   mailbox INVOICE_MAILBOX (default purchasing@pineprintshop.com) with scope gmail.readonly, through Google Workspace
 *   domain-wide delegation (admin.google.com > Security > API controls > Domain-wide delegation: the service account's
 *   client ID + https://www.googleapis.com/auth/gmail.readonly; and the Gmail API enabled in the pine-apps project).
 *   Only labels named INVOICE_LABEL_ROOT (default "2. Invoices") or under it are read; the vendor is the sub-label's name
 *   without " Invoices" ("2. Invoices/S&S Invoices" -> "S&S"). Optional plain variables: INVOICE_MAILBOX, INVOICE_LABEL_ROOT.
 *   Errors: gmail_signin_failed (502, e.g. delegation not set up yet), no_invoice_label (404), not_an_invoice (403).
 *   Every v41 route answers exactly as before. /proxy/version -> {"version":42}.
 *
 * v41 CHANGES (2026-11-10): each new order's Google Drive folder is made on its own, and its link saved in Airtable
 *   (Stephen asked for it and approved each choice below). Sales used to make the folder by hand.
 *     POST|GET /proxy/drive/neworder?rec=recXXXXXXXXXXXXXX   (NO Airtable token: an Airtable automation calls it on
 *       "Orders record created", so no key sits in the automation)
 *       -> {ok, action:'linked'|'created'|'skipped'|'pending', reason?, folder?:{id,name,url}}
 *       Safe without a token: it only acts on an order that exists, was created less than 6 hours ago, on or after
 *       FOLDERS_SINCE, and whose Artwork Folder Link is blank. Anything else is a no-op that says why (skipped).
 *     What it does for that order (ensureOrderFolder):
 *       1. The order's own folder already in the shared drive ("11185 - …" / "11185 Name"; not an imprint folder like
 *          "11185-B", same orderRank as v38)? Save its link and stop (linked). Sales sometimes make it by hand.
 *       2. Otherwise make "<order #> - <Customer Name>" in ORDER_FOLDER_PARENT (default 1lhVl349gMbi7PSCajptMFaO6snRVQTYf,
 *          "Proofs & Artwork" in the Printshop shared drive), with these folders inside (no files):
 *            Client Provided/{unused previous art files, For Proof/unused}, Proofs/{unused, working files}, Seps,
 *            Embroidery/{unused, For Proof}, Sales
 *          and save https://drive.google.com/drive/folders/<id> in Artwork Folder Link (created). The shared drive is
 *          searched again right before making it, so a folder made meanwhile is linked instead of doubled.
 *       3. Customer name still blank (the name formula can fill a moment after the record is made): the hook reads the
 *          order again up to 3 times, 4 s apart; still blank -> pending (the cron makes it later). The cron skips it.
 *     scheduled(): the PandaDoc sweep runs exactly as before, and a folder sweep runs next to it: orders with a blank
 *       link, made in the last 3 days but over 10 minutes ago (the hook goes first) and on/after FOLDERS_SINCE, at most
 *       10 a run, oldest first. It keeps to a subrequest budget (30 a run, so it fits the free plan's 50 with the
 *       PandaDoc sweep; optional plain variable FOLDER_SWEEP_BUDGET raises it on the paid plan); the rest wait for the
 *       next run. One failure never stops the others or the PandaDoc sweep. One log line: [pine-folders] sweep ...
 *     Settings (all optional): FOLDERS_SINCE (date, default 2026-11-10, midnight Fort Collins time: older orders never
 *       get a folder), ORDER_FOLDER_PARENT (folder id or link). Uses AIRTABLE_WRITE_TOKEN || AIRTABLE_TOKEN, and
 *       GOOGLE_SA_KEY + GOOGLE_DRIVE_ID as before. The service account needs Contributor or higher on the shared drive.
 *   Every v40 route answers exactly as before. /proxy/version -> {"version":41}.
 *
 * v40 CHANGES (2026-11-05): the sales reps' signed PandaDocs, read from their Pipedrive Drive folders (Stephen: "get me the
 *   new worker ... so we can see about getting into Chris's folder since I did share it with that google connection").
 *   Pipedrive saves each signed PandaDoc there seconds after signing, as "11139 | <customer>.pdf", without
 *   PandaDoc's watermark. These folders are in the reps' own Drive, not Pine's shared drive, so v39 refused them.
 *   READ-ONLY, and only these folders (anything else is still refused):
 *     GET /proxy/drive/signed/status       -> {ok, account, folders:[{id,label,ok,name?,count?,newest?:{name,modifiedTime}, error?,code?}]}
 *     GET /proxy/drive/signed?order=11139  -> {ok, files:[{id,name,modifiedTime,size,folder:label,webViewLink}]} (the order # first in the name)
 *     GET /proxy/drive/signed/file?id=...  -> the PDF's bytes (only a PDF whose parent is one of these folders; 25 MB max)
 *   The folders: Chris (sales@) 1YxDfnUUoYDDEMkQqzJtKq9XIddndXWcD and Patrick (hello@) 1UPMct3fRUQky2AjZZxlbyrAaPPGs4o79;
 *   optional setting SIGNED_FOLDERS (comma-separated "label:folderId") replaces the list. Each folder must be shared
 *   (Viewer is enough) with the service account. Nothing is written to Airtable yet. /proxy/version -> {"version":40}.
 *
 * v39 CHANGES (2026-11-03): vendor size specs (Stephen: "let's try and always use the actual product specs and not just a
 *   filler we decide"). NEW GET /proxy/doc?u=<SanMar spec sheet PDF> - SanMar's measurements PDF (docs.companycasuals.com
 *   or sanmar.com, PDF only, 10 MB max) with CORS headers, so Mockup Maker can read body length / width per size. /proxy/img
 *   also allows AS Colour's second store address (store-hsi95a83fz.mybigcommerce.com), where some size guides live (5080).
 *   /proxy/version -> {"version":39}.
 *
 * v38 CHANGES (2026-11-03): an order's own Drive folder first (Stephen, 11131: "should it be trying to open the main
 *   customer folder and not a specific letter" … "let's change the worker since that is cleaner"). GET drive/search?order=
 *   sorted newest first, so the imprint folders made inside an order ("11131-A", "11131-B" in 11131 › Embroidery, made
 *   later) came back ahead of "11131 - Lydia Cruz Illustration", and every app (Mockup Maker, Sep Maker, Seps, Screens,
 *   Line Item Review) opened — and saved into — the empty 11131-B. Now: the order's folder ("11131 - …", "10940 Lunar
 *   Outpost") first, then other names with the number, imprint-letter folders ("11131-B", "11131 B") last; newest first
 *   within each. drive/mkorder's "already has a folder" check skips imprint folders the same way.
 *   /proxy/version -> {"version":38}.
 *
 * v37 CHANGES (2026-10-28): a reprint's own Drive folder (Stephen: "when customer folder is [not] created yet in Google
 *   Drive but it is just a reprint....can we have it create one for that reprint and then have it match all the same
 *   folders etc and then drop this in the new proof section?").
 *     POST /proxy/drive/mkorder?from=<original order's folder id>&order=<new order #>&old=<original order #>
 *   Makes a folder for the new order next to the original (same parent folder in Pine's shared drive), named like the
 *   original with the old order number swapped for the new one ("10940 Lunar Outpost" -> "11101 Lunar Outpost"), and
 *   inside it the same folders as the original, three levels deep at most (names only — no files are copied; numbers
 *   swapped the same way). If the new order already has a folder, nothing is made and that folder comes back
 *   (exists:true). Same Airtable-token gate and shared-drive check as the other Drive routes.
 *   /proxy/version -> {"version":37}.
 *
 * v36 CHANGES (2026-10-28): the signed PDF itself (Stephen, comparing 11045's stored packet with the proof: "here is the
 *   new signed one still missing the signature"). v33–v35 used PandaDoc's plain /download, which came back without the
 *   customer's initials and with a "for demo purposes only … Powered by PandaDoc" watermark across every page. Completed
 *   documents now come from /documents/<id>/download-protected (PandaDoc's signed copy of a completed document); the
 *   plain download is only a fallback. Packets stored before v36 are stored again ("… signed (completed).pdf"), 10 a run.
 *   /proxy/version -> {"version":36}.
 *
 * v35 CHANGES (2026-10-28): a signed packet that didn't arrive is tried again. On the first run 84 orders were matched at
 *   once; Airtable's fetch of some PDFs failed (PandaDoc turns away bursts), leaving PandaDoc ID set with no Signed Packet,
 *   and v33/v34 counted those as done. Now an order counts as done only when it has the ID and the file; at most 10
 *   packets are stored per run (the rest next run), and a PandaDoc 429 on the signed link answers 503 + Retry-After.
 *   /proxy/version -> {"version":35}.
 *
 * v34 CHANGES (2026-10-28): the 15-minute signed-PandaDoc sweep also runs with the worker's existing AIRTABLE_TOKEN when
 *   there's no AIRTABLE_WRITE_TOKEN (Stephen: "We have that read and write to Pine base already in Cloudflare"). If that
 *   token can only read, the write is refused by Airtable and logged; nothing else changes. /proxy/version -> {"version":34}.
 *
 * v33 CHANGES (2026-10-28): signed PandaDoc packets come back into Airtable (Stephen: "how can we make sure the signed
 *   PandaDoc mockup gets back into Airtable so we can use the actual signed mockups?").
 *     GET|POST /proxy/pandadoc/sweep   (Airtable token, like the other PandaDoc routes)
 *       Lists PandaDoc's completed documents (last 45 days), matches each to its order by the number in its name
 *       ("11093 | Customer", the same match the QuickBooks zap uses) and, for orders that aren't Shipped / Completed /
 *       Cancelled / Partially Completed, writes PandaDoc ID, Signed At and Signed Packet (the signed PDF) on the order.
 *       A newer completed document for the same order replaces the older one. The write uses the caller's Airtable
 *       token, so it runs whenever Line Item Review or Screens asks for it; ?dry=1 only reports.
 *     GET /proxy/pandadoc/signed/<id>?exp=&sig=   the completed PDF itself. No Airtable token (Airtable's own
 *       attachment fetcher calls it): the link is HMAC-signed with a key derived from PANDADOC_KEY and expires in 2 days.
 *       Only completed documents are served.
 *     scheduled(): the same sweep every time the worker's Cron Trigger fires, if an AIRTABLE_WRITE_TOKEN secret is set
 *       (a PAT with data.records:read + write on the Pine base). Without it the cron does nothing.
 *   /proxy/version -> {"version":33}. No other route changes.
 *
 * v32 CHANGES (2026-10-27): POST /proxy/drive/copy?id=<file id>&to=<folder id>&name=<new name> copies a file into another
 *   folder of Pine's shared drive under a new name (Drive's own copy: no size limit, nothing downloaded), for Sep Maker's
 *   "Save as 11075-A" on a reprint's old sep (Stephen: "was hoping it would pull it into the App to quickly review and
 *   then save with the new number"). Same auth and shared-drive checks as trash / move; files only; the original is
 *   untouched. /proxy/version -> {"version":32}.
 *
 * v31 CHANGES (2026-10-27): tidy up proofs in the order's Drive folder from Mockup Maker (Stephen: "I was clicking a lot
 *   and ended up putting in doubles of the mockups in teh folder....can we add a way to delete proofs in the folders or
 *   move them around"). Same auth and shared-drive check as the other Drive routes. Files only, never folders.
 *     POST /proxy/drive/trash?id=<file id>                 -> moves the file to Drive's trash (recoverable for 30 days)
 *     POST /proxy/drive/restore?id=<file id>               -> takes it back out of the trash (the app's Undo)
 *     POST /proxy/drive/move?id=<file id>&to=<folder id>   -> moves the file into another folder in the shared drive
 *   Nothing is ever deleted for good. Trash needs the service account to be a Content manager on the shared drive;
 *   if it's only a Contributor, Google says no and the route answers 403 no_access.
 *   Also: /proxy/version is let through the route guard (v30 shipped with it blocked) -> {"version":31}.
 *
 * v30 CHANGES (2026-10-25): GET /proxy/drive/file now streams files up to 200 MB (was 25 MB) so Mockup Maker can
 *   open big Photoshop and Illustrator files straight from the order's Drive folder. The file is streamed, not held
 *   in memory. Uploads stay at 25 MB (they are held in memory to build the request).
 *   /proxy/img also takes AS Colour's product photos (their BigCommerce store CDN: cdnNN.bigcommerce.com/s-hsi95a83fz/...),
 *   so AS Colour garments get real photos in Mockup Maker. Only that store's path is allowed.
 *   NEW GET /proxy/version -> {"version":30}, so worker-copy.html can tell when a pasted worker is live.
 *
 * v29 CHANGES (2026-10-24): NEW GET /proxy/img?u=<image url> - hands a vendor's garment photo back with CORS headers
 *   so Sep Maker can draw it into a proof and save the proof as a PDF (a browser canvas can't export pictures from
 *   sites that don't send CORS headers). Only vendor image hosts: S&S (ssactivewear.com), SanMar (sanmar.com) and
 *   AS Colour (ascolour.*), https only, images only, up to 15 MB. Anything else -> 403 host_not_allowed / 415 not_image.
 *   No key needed (the same photos are public on the vendors' sites). Nothing else changed.
 *
 * v28 CHANGES (2026-10-20): NEW GET /proxy/drive/file?id=<file id> - streams one file's bytes so Line Item Review
 *   can preview PDFs and images in the app. Same auth as the other Drive routes (Pine Airtable token) and the same
 *   shared-drive check. Files only: a folder -> 400 not_a_file; Google Docs/Sheets/Slides (application/vnd.google-apps.*)
 *   can't be downloaded as bytes -> 415 not_downloadable; over 25 MB -> 413 too_big (checked from the metadata size
 *   before downloading). Read-only. Nothing else changed.
 *
 * v27 CHANGES (2026-10-20): GOOGLE_DRIVE_ID is read forgivingly (spaces, line breaks or the whole Drive address all
 *   work), and drive/status's "drive not found" message shows a safe hint of the ID in use (first/last 3 characters
 *   and the length) so a folder ID or a bad paste is easy to spot. Nothing else changed.
 *
 * v26 CHANGES (2026-10-20, Google Drive: clear errors, status, find the order's folder):
 *   Stephen saved an order's Drive folder in Line Item Review and got "Can't read this folder". v25 answered every
 *   Drive problem with code folder_not_found, so a bad key, an unshared folder and a Google outage looked the same.
 *   1. Clear error codes on every Drive route ({error, code}):
 *        drive_signin_failed (502) - the worker couldn't sign in to Google (bad GOOGLE_SA_KEY, invalid_grant ...);
 *                                    the message carries Google's reason, never the key or a token
 *        folder_not_found    (404) - Google says no such folder (or it isn't shared with the service account)
 *        no_access           (403) - Google refused: share the folder / shared drive with the service account
 *        not_in_shared_drive (403) - unchanged: the folder is outside Pine's shared drive
 *        drive_error         (502) - anything else Google said
 *   2. NEW GET /proxy/drive/status -> {ok:true, drive:{name}, account:<service account email>}
 *        Signs in and reads the shared drive GOOGLE_DRIVE_ID (drives.get, useDomainAdminAccess=false).
 *        Errors: the codes above, drive_id_missing (GOOGLE_DRIVE_ID not set), drive_not_found (404 on the drive:
 *        wrong ID or the account isn't a member). Error answers also carry "account" when the key can be read.
 *   3. NEW GET /proxy/drive/search?order=11029 -> {ok:true, folders:[{id,name,webViewLink,modifiedTime}]}
 *        Folders in the shared drive whose name contains the order number on its own ("11029 Deppen Brewing",
 *        "11029 - Deppen", "#11029"; not 110290 or 211029). Newest first, at most 10. order = 3-7 digits.
 *        Needs GOOGLE_DRIVE_ID (else drive_id_missing). Read-only.
 *   list / thumb / upload work as in v25. The cached Google token is now tied to the key, so a new key signs in again.
 *   Same auth for all Drive routes: the Pine Airtable token (must read base appJkaLk8DykjsgHR).
 *
 * v25 CHANGES (2026-10-20, Google Drive for the art department):
 *   Line Item Review v28 shows the order's Drive art folder and saves each proof into it (Stephen: sales makes the
 *   folder and adds the customer's art, art grabs it, makes the mockup, attaches it to Airtable AND uploads it to Drive).
 *   Routes (all need the Pine Airtable token, same check as Pipedrive: it must read base appJkaLk8DykjsgHR):
 *     GET  /proxy/drive/list?folder=<folder URL or id>   -> {ok, folder:{id,name,url}, files:[{id,name,mimeType,
 *                                                            modifiedTime,size,webViewLink,iconLink,thumb}]}
 *     GET  /proxy/drive/thumb?id=<file id>               -> the file's thumbnail image (or 404)
 *     GET  /proxy/drive/file?id=<file id>                -> the file's bytes (v28; files only, 25 MB max)
 *     POST /proxy/drive/upload?folder=<id>&name=<file name>   body = the raw file, Content-Type = its type
 *                                                         -> {ok, file:{id,name,webViewLink}}   (25 MB max)
 *   Only folders/files in Pine's SHARED drive are reachable (GOOGLE_DRIVE_ID; anything else -> 403). Nothing is
 *   deleted or overwritten: upload always adds a new file.
 *   SECRETS (Cloudflare -> pine-workers -> Settings -> Variables):
 *     GOOGLE_SA_KEY   - the service account's JSON key (paste the whole file), secret
 *     GOOGLE_DRIVE_ID - the shared drive's id (the part after /drive/folders/ when the shared drive itself is open)
 *   Without GOOGLE_SA_KEY every drive route answers 503 {code:"drive_not_connected"} and the apps just hide Drive.
 *
 * v24 CHANGES (2026-10-19, security + Line Item Review):
 *   1. ShipStation route locked. /proxy/shipstation/* used to answer anyone (customer names, addresses,
 *      phones, emails; label buying on Pine's account). It now needs the same Airtable token as the
 *      Pipedrive routes, and that token must be able to read the Pine base. No current app uses this
 *      route (only the retired July pine-shipping-v5 did).
 *   2. Pipedrive, PandaDoc and AI routes: the token check used to be Airtable "whoami", which ANY Airtable
 *      account passes (a free one too). pdCallerOk now requires a token that can read base appJkaLk8DykjsgHR
 *      (rcBaseOk, the Reconnect check from v23; cached per token for 10 minutes).
 *   3. GET /proxy/pipedrive/deal?order= also returns deal.sendToClient: the deal's "Send to client" task,
 *      which Pipedrive adds when a deal moves to Awaiting Approval and the rep ticks once the proof is
 *      out (however they sent it). {done:true|false, doneAt, dueDate} or null when the deal has no
 *      such task. Read-only.
 *
 * v23 CHANGE: Reconnect v4 gets Patrick's Pipedrive conditions (owner, last activity, last email sent,
 *   customer tier, workflows) for every customer org. READ-ONLY; nothing in Pipedrive can change from here.
 *   GET /proxy/pipedrive/reconnect
 *     -> {ok:true, asOf, orgs:[{id, name, owner, lastActivity, lastEmailSent, tier, workflows:[...]}],
 *         counts:{...}, notes:[...]}
 *        Only organizations with 1+ won deal. No emails, phones or person names: dates and labels only.
 *     AUTH: the Airtable-token Bearer gate the other Pipedrive routes use (whoami), PLUS the token must be
 *       able to read base appJkaLk8DykjsgHR (1 Orders record, 1 field), cached per token for 10 minutes.
 *       401 without a working token, 403 when it can't read the Pine base.
 *     CORS: this route only answers https://pineprintshop.github.io (all other routes unchanged).
 *     KEY: PIPEDRIVE_RECONNECT_KEY if set, else PIPEDRIVE_KEY (sales@ = Chris, who sees every organization:
 *       checked Oct 15). The optional secret is for a Pipedrive admin key if that ever changes.
 *     WHERE EACH FIELD COMES FROM (custom field keys looked up by name, with Oct 15 keys as fallback):
 *       - won deals, owner, Customer Tier, last activity id: organizations (API v2, ids in batches of 100,
 *         include_fields=won_deals_count,last_activity_id, custom_fields=<Customer Tier>)
 *       - lastActivity: the due date of the org's last DONE activity (API v2 activities, ids in batches of 100)
 *       - workflows: "Enroll in Workflow" (a deal field; leads share deal fields) on ANY of the org's deals
 *         and leads, as one list
 *       - lastEmailSent: newest "Last email sent" (last_outgoing_mail_time) across the org's deals. Organizations
 *         have no such field; persons do, but reading persons means reading contact details, and emails sync
 *         onto the person's deal. An email linked only to a person with no deal is missed.
 *       - which orgs: the orgs of all non-deleted deals (API v2 deals, 500 a page, only org_id, status, the
 *         workflow field and last_outgoing_mail_time), kept when they have a won deal.
 *     CACHE: the finished answer is kept 1 hour (module memory + Cache API when available).
 *     SUBREQUESTS: about 3 (field lists, users) + ~45 deal pages + a few lead pages + ~30 org batches +
 *       ~30 activity batches = roughly 110 Pipedrive calls for one full read. Cloudflare's free plan allows
 *       50 per request, so the read is done in steps of RECONNECT_BUDGET calls (default 40). Until it is
 *       finished the route answers 202 {ok:false, partial:true, progress, retryMs} and the page asks again;
 *       the next request carries on where the last one stopped (same worker instance). On the paid plan set
 *       the plain variable RECONNECT_BUDGET=400 to finish in one request. A 429 from Pipedrive waits once
 *       (Retry-After, max 5 s), then stops the step and the page retries.
 *
 * (v22 notes follow)
 *
 * v22 CHANGE: the email reader's open questions come with a fix (Create order v7).
 *   POST /proxy/ai/order-from-email now returns
 *     lines[].qty_total  - total pieces asked for when there's no size breakdown (e.g. "75 tees")
 *     questions[]        - {text, ask_customer, kind, lines:[line index], prints:[print ref]}
 *       kind: sizes | same_art | print_details | artwork | scope | other
 *       ask_customer = the question as you'd write it to the customer.
 *   Create order turns kind + lines + prints into one-tap fixes ("put the hat embroidery on the
 *   Olive Gray hat", "fill Pine's usual size mix"). Older Create order versions still read text.
 *   The reader is also told not to ask what the thread already answers (e.g. the rep wrote
 *   "both hats get the same design"): apply it instead.
 *
 * (v21 notes follow)
 *
 * v21 CHANGE: the order's Pipedrive DEAL is the source (Create order v4).
 *   GET /proxy/pipedrive/deal?order=10998   (Airtable-token gated, read-only)
 *     Finds the deal titled "10998 | …" and returns
 *       {ok, deal:{id,title,owner,stage,status,value,url,delivery,deadline,dueDate,description}|null,
 *        messages:[{id,subject,from,to,date,snippet,text,cust}]}
 *     messages = only emails LINKED TO THAT DEAL (one order's conversation; no other orders, no other
 *     reps' unrelated mail). Read with every Pipedrive key the worker has (PIPEDRIVE_KEY + any
 *     PIPEDRIVE_KEY_*), because synced mail is private to the rep who synced it; merged by id.
 *     Full text for the 8 newest (the customer's first). An email that isn't on the deal (e.g. sent to
 *     another rep) shows once someone links it to the deal in Pipedrive.
 *   The v20 /emails route is unchanged (Create order v3 still uses it).
 *
 * (v20 notes follow)
 *
 * v20 CHANGE: Pipedrive emails for Create order v3.
 *   - Each message carries mail_thread_id, so the page can show whole conversations.
 *   - Full text for the newest 8 messages (was 3), customer replies first: on 10999 UpSlope the order
 *     details were in an older sales@ thread, newer than nothing the customer wrote in hello@.
 *   - Group sends (newsletters) were already skipped; unchanged.
 *   - /ai/order-from-email also takes currentLines (what's already on the Create order screen, e.g. after
 *     Reorder) so a reorder email ("same tees: S 20, M 18…") fills those lines instead of inventing new ones.
 *   - PRIVACY: &inbox=<the rep's Pine addresses, comma list> (Patrick: hello@,patrick@ · Chris: sales@,chris@).
 *     Returned: the rep's own conversations (minus anything written by OTHER Pine addresses), plus emails the
 *     CUSTOMER wrote to any other Pine address (e.g. Jon's reorder to chris@ on Patrick's order), with quoted
 *     earlier messages cut off and marked outside:true. Other reps' own writing never leaves the worker.
 *     (Stephen, Oct 13: "customer's emails only".)
 *   - ONE PIPEDRIVE KEY PER INBOX: Pipedrive email sync is private per user, so the sales@ key (Chris) can't
 *     see Patrick's conversations. With &inbox=hello@pineprintshop.com the worker uses secret
 *     PIPEDRIVE_KEY_HELLO (from the Pipedrive user that syncs hello@ = Patrick); sales@ uses
 *     PIPEDRIVE_KEY_SALES, else PIPEDRIVE_KEY. Rule: PIPEDRIVE_KEY_ + the part before @, upper-case.
 *     If that inbox's secret is missing it falls back to PIPEDRIVE_KEY (still filtered to that inbox) and
 *     says so in "keyNote". /proxy/pipedrive/me?inbox=... shows which Pipedrive user a key belongs to.
 *
 * (v19 notes follow)
 *
 * v19 CHANGE: Create order v2 support.
 *   1. /proxy/pipedrive/emails messages now carry to[] and cc[] (email addresses) and deal_id, so the page
 *      can show the order's rep's thread first (Patrick = hello@, Chris = sales@) instead of whoever the
 *      customer emailed last.
 *   2. NEW POST /proxy/ai/order-from-email  (Airtable-token gated, like Pipedrive/PandaDoc)
 *      Body: {customer, rep, emails:[{from,date,subject,text}], pastImprints:[{id,nick,loc,type,inks}],
 *             locations:[...], types:[...]}
 *      Reads the emails with Claude and returns a DRAFT order, nothing is written anywhere:
 *        {ok, draft:{summary, lines:[{style,brand,color,sizes:[{size,qty}],womens,youth,prints:[ref],notes}],
 *                    prints:[{ref,nickname,location,type,colors,underbase,inks,repeat_of,print_notes}],
 *                    questions:[...]}, model, usage}
 *      SECRET: ANTHROPIC_API_KEY (console.anthropic.com > API keys). Without it the route answers 500
 *      "ANTHROPIC_API_KEY is not set" and the rest of the worker is unaffected.
 *      Model claude-opus-5-5, structured JSON output, refusal fallback on. ~1-3 cents per read.
 *
 * (v18 notes follow)
 *
 * v18 CHANGE: Pipedrive, READ-ONLY, so Create order can show the customer's emails
 *   (sizes, ink notes) next to the form. Nothing in Pipedrive can be changed from here.
 *   - AUTH: same Airtable-token gate as PandaDoc (`Authorization: Bearer <pine_at_key>`).
 *   - SECRET: PIPEDRIVE_KEY (Pipedrive > Personal preferences > API, from the
 *     sales@pineprintshop.com user). The token only sees what that user sees, so
 *     emails show only if they are synced in Pipedrive and linked to the person.
 *   - ROUTES (GET only):
 *       /proxy/pipedrive/me            -> {ok, user:{name}} token check, no customer data
 *       /proxy/pipedrive/emails?email=<customer email>[&limit=5]
 *            Finds the Pipedrive person by exact email (Airtable has no Pipedrive IDs;
 *            Orders carry the customer email), then returns
 *            {ok, person:{id,name}|null, deals:[{id,title,status,stage,updated}],
 *             messages:[{id,subject,from,date,snippet,text}]}
 *            newest first, without bulk sends or robot senders (Airtable, ShipStation).
 *            Bodies (as plain text, 6000 chars max) for the newest 3. One key sees every
 *            mailbox synced into Pipedrive (hello@, sales@, reps), not only its own.
 *   - CACHE: module-level Map, 2 min per email.
 *
 * v17 CHANGE: GET /proxy/pandadoc/file?url=<Airtable attachment URL> streams a proof PDF
 *   back to the browser so Line Item Review can build the signing packet (Airtable
 *   attachment URLs may not allow cross-origin reads). Same Airtable-token gate as the
 *   other pandadoc routes; only https://*.airtableusercontent.com URLs are fetched.
 *   Also: a document made with the SANDBOX key (PandaDoc names it "[DEV] …") is never sent
 *   unless the request says allowSandbox:true (the test page does; Line Item Review doesn't),
 *   so a customer can't get a watermarked test doc. Response then has {sandbox:true}.
 *
 * v16 CHANGE: GET /proxy/pandadoc/documents/<id> on a document whose processing failed
 *   now returns PandaDoc's status record (status + any error/info message) instead of
 *   only "Document creation failed", so a bad packet says WHY it failed.
 *
 * v15 CHANGE: PandaDoc route, for sending order packets (terms + proofs + invoice)
 *   for signature from Line Item Review. First route that WRITES to an outside
 *   service, so it is locked down:
 *   - AUTH: caller must send `Authorization: Bearer <Airtable token>` (the same
 *     token every Pine app already keeps in pine_at_key). The worker checks it with
 *     Airtable's whoami endpoint and caches a pass for 10 min. No token, no PandaDoc.
 *   - SECRET: PANDADOC_KEY (Settings > Integrations > API in PandaDoc). Start with
 *     the Sandbox key (free, watermarked, 10 req/min); swap in the Production key to
 *     go live ($2 per API document on Pine's plan).
 *   - ROUTES:
 *       POST /proxy/pandadoc/documents   multipart: file=<PDF>, data=<JSON>
 *            data = {name, recipients:[{email,first_name,last_name,role,...}],
 *                    send:{subject,message,silent} | null, tags:[...]}
 *            Recipients pass straight through to PandaDoc (so CC options can be
 *            tested without redeploying). Field tags in the PDF become fields; the
 *            tag role must match a recipient role. With `send`, the worker waits
 *            for document.draft (PandaDoc needs ~3-5 s) then sends.
 *            -> {ok, id, status, sent, link}
 *       GET  /proxy/pandadoc/documents/<id>   -> {ok, id, name, status, recipients,
 *            fields:[{type, role, name}], counts:{signature, initials, ...}}
 *            (used to confirm the tags really became fields)
 *   - 25 MB file cap. Nothing else in PandaDoc is reachable through the worker.
 *
 * v14 CHANGE: read-only vendor routes. The proxy used to forward ANY method and path
 *   to S&S / AS Colour with Pine's credentials, so anyone with the URL could place
 *   orders or read account data. Now:
 *     - S&S:       GET/HEAD only, and only catalog paths (styles, products, inventory,
 *                  categories, brands, specs). orders/invoices/returns/etc. -> 403.
 *     - AS Colour: GET only, catalog/ and inventory/ paths only.
 *     - SanMar:    GET only (pricing / productinfo / inventory were already read-only).
 *     - SLC:       POST only to productdata / inventory / pricing (lookup SOAP calls);
 *                  a bad body now returns a JSON 400 instead of an uncaught 500.
 *   ShipStation, leadtime and mockups are unchanged (ShipStation gets caller auth next).
 *
 * v13 CHANGE: Mockups route for the receiving-label QR. First route that serves
 *   staff who have NO Airtable login: the QR opens mockups.html on GitHub Pages,
 *   which asks this route for the order's designs.
 *   - ROUTE: GET /proxy/mockups?o=recXXXXXXXXXXXXXX  (Orders RECORD ID)
 *   - KEY: the record ID, not the order number, so nobody can walk
 *     10893 -> 10894 and browse other customers' designs.
 *   - AUTH: AIRTABLE_TOKEN (same read-only PAT as /leadtime). No new secrets.
 *   - RETURNS: {ok, order, customer, count, cached, items:[{garment, imprints,
 *     location, total, sizes:[{size, qty}], mockups:[{name, type, image, full}]}]}
 *     qty = ordered + extras (what physically arrives for that line).
 *     image/full are Airtable attachment URLs. They expire after a few hours,
 *     which is why the page calls this route on every open instead of the QR
 *     holding image links.
 *   - CACHE: module-level Map, 5 min (well inside the attachment URL lifetime).
 *
 * v12 CHANGE: SanMar product info + inventory added (for Price-O-Matic colors,
 *   photos and stock). Both STREAM SanMar's XML straight through, like SLC -
 *   the browser parses with DOMParser. Deliberate: a full-style product info
 *   response (PC54 = 738 rows with long descriptions) is multiple MB, and
 *   parsing that in the worker risks the CPU limit and the buffering trap.
 *   - GET /proxy/sanmar/productinfo?style=PC54[&color=][&size=]
 *       -> getProductInfoByStyleColorSize (SanMarProductInfoServicePort)
 *       Per SKU: full color name, catalog (mainframe) color, images, status.
 *       Note SanMar spells the error flag "errorOccured" in this response.
 *   - GET /proxy/sanmar/inventory?style=PC54[&color=][&size=]
 *       -> getInventoryQtyForStyleColorSize (SanMarWebServicePort)
 *       Per SKU per warehouse qty (max 3000 shown per warehouse). Color here
 *       is the CATALOG color, not the full name.
 *   - /proxy/sanmar/pricing unchanged (still parsed to JSON in the worker).
 *
 * v11 CHANGE: SanMar added (Web Services, SanMar standard getPricing).
 *   - ROUTE: GET /proxy/sanmar/pricing?style=PC54[&color=][&size=]
 *            [&nocache=1] bypass cache  [&raw=1] SanMar XML untouched (smoke tests)
 *   - AUTH: customer number + sanmar.com username/password in the SOAP body
 *     (arg1). SANMAR_PASS is the sanmar.com password, NOT the FTP password.
 *   - RETURNS: {ok:true, style, count, cached, items:[{style, color, size,
 *     inventoryKey, sizeIndex, myPrice, piecePrice, casePrice, incentivePrice,
 *     salePrice, saleStartDate, saleEndDate}]}. myPrice = Pine's customer-specific
 *     cost; quote against it. salePrice expires (SanMar updates sales Mon + Wed).
 *   - PARSE: worker returns JSON, unlike SLC which streams XML to the browser.
 *     Workers have no DOMParser; getPricing's response is flat scalar tags inside
 *     <listResponse> blocks, so tag extraction is safe. Do NOT reuse that parser
 *     for nested PromoStandards responses.
 *   - BUFFERS the upstream body (one style's SKUs, small). Deliberate exception
 *     to the stream-through rule. Never copy this to bulk calls (CF 1101).
 *   - CACHE: module-level Map, 12h TTL, same reason as leadTimeCache.
 *   - UPSTREAM PORT 8080. SLC on :444 works from this worker, so a non-standard
 *     port should too; first smoke test confirms.
 *   - SANMAR_ENV = "edev" (plain variable, optional) points at SanMar's test
 *     environment, which has its own credentials.
 *   - Source: SanMar Web Services Integration Guide v24.6, pp. 66-69.
 *
 * v10 CHANGE: Lead-time endpoint added. First non-vendor route on this worker.
 *   - ROUTE: GET /proxy/leadtime -> Airtable Orders, returns computed medians
 *   - AUTH: AIRTABLE_TOKEN secret (read-only PAT). The point of putting this
 *     on the worker is that sales' browsers never hold an Airtable token.
 *   - RETURNS: {inFlight:{median,p75,n}, completed:{median,p75,n}, asOf, windowDays}
 *     Either block is null when its sample is under MIN_SAMPLE. Consumers must
 *     fail closed - a stale lead-time number is worse than none, because sales
 *     keeps quoting from it.
 *   - CACHE: module-level variable, 12h TTL. NOT the Cache API - caches.default
 *     is a no-op on workers.dev subdomains, so cache.put/match would silently
 *     do nothing and every POM page load would hit Airtable. Same instance-level
 *     pattern as asTokenCache; cold starts recompute.
 *   - Signature change: fetch(request, env) -> fetch(request, env, ctx). Nothing
 *     else uses ctx today; it's there for future waitUntil work.
 *   - Consumed by price-o-matic-v78.html (topbar turnaround chip).
 *
 * v9 CHANGE: ShipStation V1 added alongside S&S, AS Colour, and SLC.
 *   - ROUTE: POST/GET /proxy/shipstation/<v1-path> -> ssapi.shipstation.com
 *   - AUTH: HTTP Basic, base64(SHIPSTATION_KEY:SHIPSTATION_SECRET). NOTE the
 *     distinct secret names - do NOT reuse the SS_ prefix (that's S&S).
 *   - BODY: small JSON for rates/labels/void; buffered via arrayBuffer (same
 *     approach as the AS Colour handler) so POSTs proxy cleanly. Streamed
 *     through on the response side like every other vendor.
 *   - Used by pine-shipping-v1.html: order lookup (GET /orders?orderNumber=),
 *     rates (POST /shipments/getrates), buy (POST /orders/createlabelfororder),
 *     void (POST /shipments/voidlabel).
 *
 * v8 CHANGE: SLC support provided canonical envelopes - mirror them exactly.
 *   - PRICING: Reverted alphabroder canonical shape (from v6). SLC's working
 *     envelope uses the SAME shape as productdata: default xmlns on operation
 *     element, <shar:> prefixed children. Localization fields are PRESENT
 *     (we were wrong in v5 to strip them - the real culprit was missing
 *     configurationType, not localization). Added <shar:configurationType>
 *     as a required field. Element order matches SLC's sample exactly:
 *     wsVersion / id / password / productId / currency / fobId / priceType /
 *     localizationCountry / localizationLanguage / configurationType.
 *   - GETPRODUCTSELLABLE: Restored <shar:> prefix on all filter children
 *     (v7 was wrong to strip it - SLC's sample uses shar: throughout).
 *     Element order matches SLC's sample: wsVersion / id / password /
 *     localization / productId / lineName / isSellable.
 *   - Process learning: PromoStandards "Unexpected subelement" faults can
 *     mean "required element BEFORE this is missing" not "this element is
 *     in the wrong namespace." When a fault names an element, try ADDING
 *     elements before it (matching supplier's sample exactly), not removing
 *     or renamespacing.
 *
 * v7 CHANGE (REVERTED in v8): getProductSellable namespace fix - turned
 *   out SLC's parser accepts <shar:> prefix; v7 was a misdiagnosis.
 *
 * v6 CHANGE (PARTIALLY REVERTED in v8): pricing alphabroder canonical shape -
 *   not needed; SLC uses the same default-xmlns shape as productdata.
 *
 * v5 CHANGE (REVERTED in v8): pricing localization removed - was wrong, SLC
 *   requires localization fields. The real fix is adding configurationType.
 *
 * v4 CHANGE: SLC Activewear added alongside S&S and AS Colour.
 *
 * v3 CHANGE: AS Colour added alongside S&S.
 *
 * v2 CHANGE: stream S&S's response body straight through to the browser
 *   instead of reading it into worker memory first. Large product responses
 *   (e.g. Comfort Colors 1717 with 500+ SKU rows) were crashing the worker
 *   on `await ssResponse.text()` - Cloudflare Error 1101.
 *
 * SLC ROUTING:
 *   POST /proxy/slc/productdata    -> ProductDataService            (v 2.0.0)
 *   POST /proxy/slc/inventory      -> InventoryServiceV2            (v 2.0.0)
 *   POST /proxy/slc/pricing        -> PricingAndConfigurationService (v 1.0.0)
 *
 * SLC PROTOCOL:
 *   Client sends JSON. Worker translates to SOAP 1.1 XML server-side.
 *   This keeps creds out of the browser and isolates SOAP knowledge to the worker.
 *
 *   Client request body (JSON):
 *     {
 *       "operation": "getProduct" | "getProductSellable" | "getInventoryLevels" | "getConfigurationAndPricing",
 *       "productId": "31225",
 *       "partId":    "31225003",       // optional
 *       "lineName":  "Dri Duck",       // optional, getProductSellable only
 *       "isSellable": true,            // optional, getProductSellable only
 *       "currency":  "USD",            // pricing only (default USD)
 *       "fobId":     "1",              // pricing only (default 1)
 *       "priceType": "Customer"        // pricing only (default Customer)
 *     }
 *
 *   Worker emits SOAP envelope with:
 *     - service-specific xmlns + xmlns:shar (each service has its OWN namespace URI)
 *     - <shar:wsVersion> matching the service version
 *     - <shar:id> + <shar:password> from secrets (NEVER in client request)
 *     - <shar:localizationCountry>US</shar:localizationCountry>  (where applicable)
 *     - <shar:localizationLanguage>en</shar:localizationLanguage>
 *     - operation-specific child nodes
 *
 *   POSTed to the right service URL with:
 *     - Content-Type: text/xml; charset=utf-8
 *     - SOAPAction: "<operation>"
 *
 *   Response is XML, streamed through unchanged. Client parses with DOMParser.
 *
 * SLC AUTH:
 *   Credentials live in the SOAP body on every request. No session, no token cache.
 *   Worker injects SLC_USER / SLC_PASS into <shar:id>/<shar:password> at envelope build time.
 *
 * REQUIRED SECRETS (Cloudflare Dashboard -> pine-workers -> Settings -> Variables and Secrets):
 *   SS_ACCOUNT             - Pine's S&S account number
 *   SS_API_KEY             - Pine's S&S API key
 *   AS_SUBSCRIPTION_KEY    - Pine's AS Colour API subscription key
 *   AS_EMAIL               - Pine's AS Colour account email
 *   AS_PASSWORD            - Pine's AS Colour account password
 *   SLC_USER               - Pine's SLC PromoStandards user id      (v4)
 *   SLC_PASS               - Pine's SLC PromoStandards password     (v4)
 *   SHIPSTATION_KEY        - Pine's ShipStation V1 API key          (v9)
 *   SHIPSTATION_SECRET     - Pine's ShipStation V1 API secret       (v9)
 *   AIRTABLE_TOKEN         - Airtable PAT, data.records:read on
 *                            appJkaLk8DykjsgHR                      (v10)
 *   SANMAR_CUSTOMER        - Pine's SanMar customer number          (NEW in v11)
 *   SANMAR_USER            - sanmar.com username                    (NEW in v11)
 *   SANMAR_PASS            - sanmar.com password (not FTP password) (NEW in v11)
 *   SANMAR_ENV             - optional plain variable; "edev" = test (NEW in v11)
 *   (v12 adds no secrets - product info + inventory reuse the SANMAR_* set)
 *   (v13 adds no secrets - mockups reuse AIRTABLE_TOKEN)
 *   PANDADOC_KEY           - PandaDoc API key                       (v15)
 *   PIPEDRIVE_KEY          - Pipedrive API token, sales@ user       (NEW in v18)
 *   PIPEDRIVE_RECONNECT_KEY - optional, Pipedrive key for /pipedrive/reconnect (v23; else PIPEDRIVE_KEY)
 *   RECONNECT_BUDGET       - optional plain variable, Pipedrive calls per request for reconnect (v23; default 40)
 *   SIGNED_SWEEP_BUDGET / SIGNED_SWEEP_MAX / SIGNED_SWEEP_DAYS - optional plain variables for the signed-packet sweep
 *                            (v53; defaults 10 calls, 3 orders a run, 30 days)
 *   SIGNED_LINK_KEY        - optional secret for the signed Drive links (v53; else derived from GOOGLE_SA_KEY)
 *   SIGNED_REPLACE_PANDADOC - optional plain variable (v53): "0" stops the Drive PDF replacing a packet the old PandaDoc
 *                            sweep stored ("<n> signed (completed).pdf" / "<n> signed.pdf"). On by default.
 *
 * DEPLOY:
 *   dash.cloudflare.com -> Workers & Pages -> pine-workers -> Edit Code
 *   Paste this entire file. Save and Deploy.
 */

const SS_BASE = 'https://api.ssactivewear.com/v2';
const AS_BASE = 'https://api.ascolour.com/v1';
const AS_AUTH_PATH = '/api/authentication';
const SLC_BASE = 'https://connect.slcactivewear.com:444/promostandard/services';
const SHIPSTATION_BASE = 'https://ssapi.shipstation.com';

// SanMar (NEW in v11)
const SANMAR_HOSTS = {
  prod: 'https://ws.sanmar.com:8080',
  edev: 'https://edev-ws.sanmar.com:8080',
};
const SANMAR_PRICING_PATH = '/SanMarWebService/SanMarPricingServicePort';
const SANMAR_CACHE_MS = 12 * 60 * 60 * 1000;
const SANMAR_TIMEOUT_MS = 20000;
const SANMAR_ITEM_FIELDS = [
  'style', 'color', 'size', 'inventoryKey', 'sizeIndex',
  'myPrice', 'piecePrice', 'casePrice', 'incentivePrice',
  'salePrice', 'saleStartDate', 'saleEndDate',
];
const SANMAR_NUMERIC = { myPrice: 1, piecePrice: 1, casePrice: 1, incentivePrice: 1, salePrice: 1 };

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// Worker-instance-level token cache. Persists between requests within the same
// instance. Cold starts re-auth on first AS Colour call; that's fine for our
// usage volume (single-digit calls per hour). For higher volume, swap to KV.
let asTokenCache = null;

// Same instance-level pattern for the lead-time payload. See LT_CACHE_MS.
let leadTimeCache = { at: 0, body: null };

// Same instance-level pattern for SanMar pricing, keyed per style/color/size. (v11)
const sanmarCache = new Map(); // key -> { at, body }

// SLC service registry. Each service has its OWN namespace URI and version.
// shared = the .../SharedObjects/ NS used for shar: prefixed elements.
// root   = the operation's default namespace (same URI minus /SharedObjects/).
const SLC_SERVICES = {
  productdata: {
    path: 'ProductDataService',
    wsVersion: '2.0.0',
    shared: 'http://www.promostandards.org/WSDL/ProductDataService/2.0.0/SharedObjects/',
    root:   'http://www.promostandards.org/WSDL/ProductDataService/2.0.0/',
  },
  inventory: {
    path: 'InventoryServiceV2',
    wsVersion: '2.0.0',
    shared: 'http://www.promostandards.org/WSDL/Inventory/2.0.0/SharedObjects/',
    root:   'http://www.promostandards.org/WSDL/Inventory/2.0.0/',
  },
  pricing: {
    path: 'PricingAndConfigurationService',
    wsVersion: '1.0.0',
    shared: 'http://www.promostandards.org/WSDL/PricingAndConfiguration/1.0.0/SharedObjects/',
    root:   'http://www.promostandards.org/WSDL/PricingAndConfiguration/1.0.0/',
  },
};

// Operation registry. Maps operation -> which service it lives on + the request element name.
// requestElement is the outer XML element name the docs show, e.g. <GetProductRequest>.
const SLC_OPERATIONS = {
  getProduct:                  { service: 'productdata', requestElement: 'GetProductRequest' },
  getProductSellable:          { service: 'productdata', requestElement: 'GetProductSellableRequest' },
  getInventoryLevels:          { service: 'inventory',   requestElement: 'GetInventoryLevelsRequest' },
  getConfigurationAndPricing:  { service: 'pricing',     requestElement: 'GetConfigurationAndPricingRequest' },
};

// -----------------------------------------------------------------------------
// Lead-time config (NEW in v10)
//
// SEMANTICS - read before changing anything.
//
// Workday counts here are INCLUSIVE, matching Airtable's WORKDAY_DIFF
// (same day = 1, not 0). Deliberate: the Orders turnaround formula
// fldgqHgqks65JXTid uses WORKDAY_DIFF, so this endpoint agrees with any
// Airtable view or Interface showing the same thing. Switch to true elapsed
// days and every surface reading turnaround shifts by one.
//
// inFlight  = live orders (no completion date) with a payment date and a
//             scheduled print date, measured payment -> last scheduled print,
//             plus LT_PRINT_TO_DONE for the finishing/ship tail.
//             Forward-looking, but it only covers orders ALREADY SCHEDULED,
//             so a job quoted today enters behind them. It is a floor, not a
//             forecast, and consumer copy must say so.
//
// completed = trailing window of finished orders, payment -> completion.
//             Sanity check. If the two diverge by more than ~2 days, the
//             divergence is itself the signal worth looking at.
//
// Measured 9/17/26: completed median 17 workdays, in-flight 15-16. Turnaround
// ran 8 -> 17 between April and September 2026, which is why this is computed
// live rather than hardcoded - anything baked in goes stale within two months,
// and stale in the direction that makes sales promise dates the shop can't hit.
// -----------------------------------------------------------------------------
const LT_BASE   = 'appJkaLk8DykjsgHR';
const LT_ORDERS = 'tbl8Tf0AeS9gnHOOS';

const LT_F = {
  payment:   'fld5RAeEEGMltdES0', // Payment Received  (dateTime)
  lastPrint: 'fld2TdBbnTrGmlIsy', // MAX scheduled start across imprints (dateTime)
  completed: 'fldaqChiFnKJ5HN1N', // completion date   (date)
  status:    'fldhS4z28CdGmS1j5', // Order Status      (singleSelect)
};

const LT_WINDOW_DAYS   = 60;      // trailing window for the completed median
const LT_STALE_BACK    = 14;      // drop live orders whose print date is >14d past (zombies)
const LT_HORIZON_DAYS  = 120;     // drop live orders scheduled absurdly far out (seasonal pre-books)
const LT_MIN_SAMPLE    = 15;      // under this, return null rather than a number
const LT_PRINT_TO_DONE = 1;       // observed tail, last print -> completion (stable ~1 workday)
const LT_CACHE_MS      = 12 * 60 * 60 * 1000;

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS' && /^\/proxy\/pipedrive\/reconnect\/?$/.test(new URL(request.url).pathname)) {
      return new Response(null, { status: 204, headers: RC_CORS });   // v23: this route answers Pine's site only
    }
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (/^\/qbo\//.test(url.pathname)) return handleQboPages(request, env, url.pathname.split('/')[2] || '', url.searchParams);   // v44: Intuit's browser pages
    const pathRaw = url.pathname.replace(/^\/proxy\/?/, '');

    if (!pathRaw) {
      return jsonError('Missing path. Try /proxy/products/?style=3001', 400);
    }

    const segments = pathRaw.split('/');
    const firstSegment = segments[0];

    // v14: vendor routes are lookups only (see header). Decide before routing.
    const denied = vendorGuard(request.method, firstSegment, segments);
    if (denied) return jsonError(denied, 403);

    // Route by first segment
    if (firstSegment === 'ascolour') {
      // Strip the 'ascolour/' prefix; remainder + query goes to AS Colour
      const asPath = segments.slice(1).join('/');
      return handleAscolour(request, env, asPath, url.search);
    }

    if (firstSegment === 'slc') {
      // /proxy/slc/<service>  - service is one of: productdata, inventory, pricing
      const service = segments[1] || '';
      return handleSlc(request, env, service);
    }

    if (firstSegment === 'shipstation') {
      // /proxy/shipstation/<v1-path>  -> ShipStation V1 API (Basic auth)
      const ssPath = segments.slice(1).join('/');
      return handleShipstation(request, env, ssPath, url.search);
    }

    if (firstSegment === 'leadtime') {
      // /proxy/leadtime -> computed turnaround medians from Airtable (v10)
      return handleLeadtime(request, env);
    }

    if (firstSegment === 'sanmar') {
      // /proxy/sanmar/<service> -> SanMar Web Services, JSON out (v11)
      const service = (segments[1] || '').toLowerCase();
      return handleSanmar(request, env, service, url.searchParams);
    }

    if (firstSegment === 'pandadoc') {
      // /proxy/pandadoc/documents[/<id>] -> PandaDoc, Airtable-token gated (v15)
      return handlePandadoc(request, env, segments.slice(1));
    }

    if (firstSegment === 'pipedrive') {
      // /proxy/pipedrive/emails?email=... -> customer's synced emails, read-only (v18)
      return handlePipedrive(request, env, segments.slice(1), url.searchParams);
    }

    if (firstSegment === 'ai') {
      // /proxy/ai/order-from-email -> draft lines + imprints from customer emails (v19)
      return handleAi(request, env, segments.slice(1));
    }

    if (firstSegment === 'qbo') {
      // /proxy/qbo/start|status|disconnect|vendors|accounts|bill -> QuickBooks Online (v44, Airtable-token gated, Pine's site only)
      return handleQbo(request, env, segments.slice(1), url.searchParams);
    }

    if (firstSegment === 'invoices') {
      // /proxy/invoices/status|list|attachment -> vendor invoice emails in purchasing@ (v42, read-only, Airtable-token gated)
      return handleInvoices(request, env, segments.slice(1), url.searchParams);
    }

    if (firstSegment === 'drive' && segments[1] === 'signedlink') {
      // /proxy/drive/signedlink/<file id>?exp=&sig= -> one signed PDF for Airtable's attachment fetcher (v53). No token; HMAC link.
      return sgServeDrive(request, env, segments[2] || '');
    }

    if (firstSegment === 'drive' && segments[1] === 'neworder') {
      // /proxy/drive/neworder?rec=recXXXXXXXXXXXXXX -> the new order's Drive folder (v41). No token; see the v41 notes.
      return handleNewOrder(request, env, url.searchParams);
    }

    if (firstSegment === 'drive') {
      // /proxy/drive/list|thumb|file|upload|status|search -> Google Drive (shared drive only), Airtable-token gated (v25, v26, v28)
      return handleDrive(request, env, segments.slice(1), url.searchParams);
    }

    if (firstSegment === 'backorders') {
      // /proxy/backorders/check?id=rec...[&write=1] -> one backorder stock / ETA check now (v54, Airtable-token gated)
      return handleBackorders(request, env, segments.slice(1), url.searchParams);
    }

    if (firstSegment === 'health') {   // v49: counts only, no names or amounts
      let inv = null, nf = null, sg = null; try { if (env.PINE_KV) { inv = JSON.parse(await env.PINE_KV.get('health:inv') || 'null'); nf = JSON.parse(await env.PINE_KV.get('health:nf') || 'null');
        const l = JSON.parse(await env.PINE_KV.get('sg:last') || 'null'); if (l) sg = { at: l.at, attached: (l.attached || []).length, waiting: l.later || 0, errors: (l.errors || []).length, calls: l.calls }; } } catch (e) {}   // v53: + signed packets (counts only)
      let bo = null; try { if (env.PINE_KV) bo = JSON.parse(await env.PINE_KV.get('bo:last') || 'null'); } catch (e) {}   // v54: + backorder stock watch (counts only)
      return new Response(JSON.stringify({ version: 58, invoices: inv, folders: nf, signed: sg, backorders: bo }), { status: 200, headers: Object.assign({}, CORS_HEADERS, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }) });
    }
    if (firstSegment === 'version') {
      // /proxy/version -> which worker is live, so the worker-copy page can confirm a deploy (v30). No data.
      return new Response(JSON.stringify({ version: 58 }), { status: 200, headers: Object.assign({}, CORS_HEADERS, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }) });
    }

    if (firstSegment === 'doc') {
      // /proxy/doc?u=<SanMar spec sheet PDF> (v39)
      return handleDoc(request, url.searchParams);
    }

    if (firstSegment === 'img') {
      // /proxy/img?u=<vendor image url> -> the image with CORS headers (v29)
      return handleImg(request, url.searchParams);
    }

    if (firstSegment === 'mockups') {
      // /proxy/mockups?o=recXXXXXXXXXXXXXX -> order mockups, sizes, locations (v13)
      return handleMockups(request, env, url.searchParams);
    }

    // Default: S&S passthrough (unchanged from v2)
    return handleSS(request, env, pathRaw, url.search);
  },
  // v33: the Cron Trigger stores signed PandaDoc packets on their orders (needs AIRTABLE_WRITE_TOKEN) · v53: from the reps' Drive folders
  // v41: plus the new-order Drive folder sweep, alongside (never instead of) the PandaDoc sweep
  async scheduled(event, env, ctx) {
    // v47: the invoice sweep runs on its own Cron Trigger (INVOICE_CRON), so it never eats the folder / PandaDoc budget
    if (event && event.cron && event.cron.trim() === String(env.INVOICE_CRON || '30 * * * *').trim()) {
      if (env.GOOGLE_SA_KEY && env.ANTHROPIC_API_KEY && (env.AIRTABLE_WRITE_TOKEN || env.AIRTABLE_TOKEN))
        ctx.waitUntil(invSweep(env, {}).then(r => console.log('[pine-invoices] sweep ' + JSON.stringify(r).slice(0, 700))).catch(e => console.log('[pine-invoices] sweep failed', e && e.message)));
      return;
    }
    ctx.waitUntil(qboKeepAlive(env).then(r => console.log('[pine-qbo] keepalive', r)).catch(e => console.log('[pine-qbo] keepalive failed', e && e.message)));   // v44
    const tok = env.AIRTABLE_WRITE_TOKEN || env.AIRTABLE_TOKEN;   // v34: the existing token, if it can write
    if (tok && env.GOOGLE_SA_KEY) {
      ctx.waitUntil(Promise.resolve().then(() => folderSweep(env, tok)).then(r => console.log(nfSweepLine(r))).catch(e => console.log('[pine-folders] sweep failed', e && e.message)));
    }
    // v53: no PandaDoc sweep here any more (it downloaded from PandaDoc every 15 minutes); the reps' Drive PDFs instead
    if (tok && env.GOOGLE_SA_KEY)
      ctx.waitUntil(Promise.resolve().then(() => signedPacketSweep(env, tok, {})).then(r => console.log(sgSweepLine(r))).catch(e => console.log('[pine-signed] sweep failed', e && e.message)));
    // v54: the backorder stock watch + ETA check, with its own small budget (BACKORDER_BUDGET)
    if (tok)
      ctx.waitUntil(Promise.resolve().then(() => backorderSweep(env, tok, {})).then(r => console.log(boSweepLine(r))).catch(e => console.log('[pine-backorders] sweep failed', e && e.message)));
    // v59: refunds approved anywhere (Damage Log or straight in Airtable) go to the bookkeeper, one request per order
    if (tok && env.PINE_KV)
      ctx.waitUntil(Promise.resolve().then(() => refundSweep(env, tok, {})).then(r => console.log('[pine-refunds] sweep ' + JSON.stringify(r).slice(0, 500))).catch(e => console.log('[pine-refunds] sweep failed', e && e.message)));
    // v58: keep the DST list for Reprints up to date (new stitch files since the last run; the whole list once a day)
    ctx.waitUntil(Promise.resolve().then(() => dstSweep(env)).then(r => console.log('[pine-drive] dst sweep ' + r)).catch(e => console.log('[pine-drive] dst sweep failed', e && e.message)));
  },
};

// -----------------------------------------------------------------------------
// v14: read-only guard for vendor routes. Returns an error message, or null if allowed.
// -----------------------------------------------------------------------------
const SS_READ_PATHS = ['styles', 'products', 'inventory', 'categories', 'brands', 'specs'];
const AS_READ_PATHS = ['catalog', 'inventory'];
const SLC_READ_SERVICES = ['productdata', 'inventory', 'pricing'];

function vendorGuard(method, first, segments) {
  const m = (method || 'GET').toUpperCase();
  const isRead = m === 'GET' || m === 'HEAD';
  if (first === 'shipstation' || first === 'leadtime' || first === 'mockups') return null;  // unchanged in v14
  if (first === 'img') return isRead ? null : 'Image proxy is read-only';                  // v29
  if (first === 'doc') return isRead ? null : 'Spec sheet proxy is read-only';             // v39
  if (first === 'pandadoc') return null;  // v15: own auth (Airtable token) inside handlePandadoc
  if (first === 'backorders') return isRead ? null : 'Backorders route is GET only';   // v54: own auth (Airtable token) inside handleBackorders
  if (first === 'version' || first === 'health') return null;   // v31: v30's /version was blocked here · v49: /health
  if (first === 'drive') return null;     // v25: own auth (Airtable token + Pine base) inside handleDrive
  if (first === 'invoices') return (isRead || (m === 'POST' && ['save', 'sweep', 'match'].includes(segments[1] || ''))) ? null : 'Invoices route is read-only';   // v42; v44: POST /save · v47: /sweep, /match
  if (first === 'qbo') return null;   // v44: own auth (Airtable token + Pine's site) inside handleQbo
  if (first === 'pipedrive') return isRead ? null : 'Pipedrive proxy is read-only';  // v18
  if (first === 'ai') return (method || '').toUpperCase() === 'POST' ? null : 'AI route accepts POST only';  // v19: own auth
  if (first === 'ascolour') {
    if (!isRead) return 'AS Colour proxy is read-only';
    if (!AS_READ_PATHS.includes((segments[1] || '').toLowerCase())) return 'AS Colour path not allowed: ' + (segments[1] || '(none)');
    return null;
  }
  if (first === 'sanmar') return isRead ? null : 'SanMar proxy is read-only';
  if (first === 'slc') {
    if (m !== 'POST') return 'SLC proxy accepts POST lookups only';
    if (!SLC_READ_SERVICES.includes((segments[1] || '').toLowerCase())) return 'SLC service not allowed: ' + (segments[1] || '(none)');
    return null;
  }
  // default route = S&S
  if (!isRead) return 'S&S proxy is read-only';
  if (!SS_READ_PATHS.includes((first || '').toLowerCase())) return 'S&S path not allowed: ' + (first || '(none)');
  return null;
}

// -----------------------------------------------------------------------------
// S&S passthrough - identical to v3 behavior
// -----------------------------------------------------------------------------
async function handleSS(request, env, path, query) {
  const ssUrl = `${SS_BASE}/${path}${query}`;
  const auth = 'Basic ' + btoa(`${env.SS_ACCOUNT}:${env.SS_API_KEY}`);

  const headers = {
    'Authorization': auth,
    'Accept': 'application/json',
  };

  let body = null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    headers['Content-Type'] = 'application/json';
    body = request.body;
  }

  let ssResponse;
  try {
    ssResponse = await fetch(ssUrl, {
      method: request.method,
      headers,
      body,
    });
  } catch (e) {
    return jsonError(`Failed to reach S&S: ${e.message}`, 502);
  }

  console.log(`[pine-ss] ${request.method} ${ssUrl} -> ${ssResponse.status}`);

  return streamThrough(ssResponse);
}

// -----------------------------------------------------------------------------
// ShipStation: V1 REST passthrough, HTTP Basic auth (key:secret). (NEW in v9)
// Mirrors the S&S passthrough shape: GET for order lookup, POST for
// rates / labels / void. Body buffered via arrayBuffer (same as AS Colour)
// since the money-path calls are JSON POSTs. Response streamed through.
// -----------------------------------------------------------------------------
async function handleShipstation(request, env, path, query) {
  // v24: locked to Pine's Airtable token (was open to anyone).
  if (!(await pdCallerOk(request))) return jsonError('Send your Airtable token as "Authorization: Bearer ..."', 401);
  if (!path) {
    return jsonError('Missing ShipStation path. Try /proxy/shipstation/orders?orderNumber=9921', 400);
  }
  if (!env.SHIPSTATION_KEY || !env.SHIPSTATION_SECRET) {
    return jsonError('SHIPSTATION_KEY and SHIPSTATION_SECRET secrets are not set on the worker', 500);
  }

  const ssUrl = `${SHIPSTATION_BASE}/${path}${query}`;
  const auth = 'Basic ' + btoa(`${env.SHIPSTATION_KEY}:${env.SHIPSTATION_SECRET}`);

  const headers = {
    'Authorization': auth,
    'Accept': 'application/json',
  };

  let body = null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    try {
      body = await request.arrayBuffer();
    } catch (e) {
      return jsonError(`Could not read request body: ${e.message}`, 400);
    }
    headers['Content-Type'] = 'application/json';
  }

  let resp;
  try {
    resp = await fetch(ssUrl, { method: request.method, headers, body });
  } catch (e) {
    return jsonError(`Failed to reach ShipStation: ${e.message}`, 502);
  }

  console.log(`[pine-shipstation] ${request.method} ${ssUrl} -> ${resp.status}`);

  return streamThrough(resp);
}

// -----------------------------------------------------------------------------
// Lead time: Airtable Orders -> turnaround medians in workdays. (NEW in v10)
//
// The only route here that talks to Airtable rather than a vendor, and the
// only one that computes rather than proxies. Both are deliberate: the point
// is that the Airtable token stays server-side and the browser gets four
// numbers instead of 400 records.
// -----------------------------------------------------------------------------
async function handleLeadtime(request, env) {
  if (request.method !== 'GET') {
    return jsonError('Lead time is GET only', 405);
  }
  if (!env.AIRTABLE_TOKEN) {
    return jsonError('AIRTABLE_TOKEN secret is not set on the worker', 500);
  }

  // Instance-level cache. NOT the Cache API - caches.default is a no-op on
  // workers.dev subdomains, so cache.put/match would silently do nothing.
  const now = Date.now();
  if (leadTimeCache.body && (now - leadTimeCache.at) < LT_CACHE_MS) {
    console.log('[pine-leadtime] cache hit');
    return jsonOk(leadTimeCache.body);
  }

  const today = new Date();
  const shift = (d) => {
    const x = new Date(today);
    x.setUTCDate(x.getUTCDate() + d);
    return x.toISOString().slice(0, 10);
  };
  const dp = (iso) => `DATETIME_PARSE("${iso}","YYYY-MM-DD")`;

  // Live, scheduled, not cancelled, print date in a sane band around today.
  const fLive =
    `AND({${LT_F.completed}}=BLANK(),` +
    `{${LT_F.payment}}!=BLANK(),` +
    `{${LT_F.lastPrint}}!=BLANK(),` +
    `{${LT_F.status}}!="Cancelled / Voided",` +
    `IS_AFTER({${LT_F.lastPrint}},${dp(shift(-LT_STALE_BACK))}),` +
    `IS_BEFORE({${LT_F.lastPrint}},${dp(shift(LT_HORIZON_DAYS))}))`;

  // Completed inside the trailing window.
  const fDone =
    `AND({${LT_F.completed}}!=BLANK(),` +
    `{${LT_F.payment}}!=BLANK(),` +
    `{${LT_F.status}}!="Cancelled / Voided",` +
    `IS_AFTER({${LT_F.completed}},${dp(shift(-LT_WINDOW_DAYS))}))`;

  let liveRecs, doneRecs;
  try {
    [liveRecs, doneRecs] = await Promise.all([
      ltFetchAll(env, fLive),
      ltFetchAll(env, fDone),
    ]);
  } catch (e) {
    return jsonError(`Failed to reach Airtable: ${e.message}`, 502);
  }

  const body = {
    inFlight: ltSummarize(
      liveRecs.map(r => ltWorkdayDiff(r.fields[LT_F.payment], r.fields[LT_F.lastPrint])),
      true
    ),
    completed: ltSummarize(
      doneRecs.map(r => ltWorkdayDiff(r.fields[LT_F.payment], r.fields[LT_F.completed])),
      false
    ),
    asOf: today.toISOString().slice(0, 10),
    windowDays: LT_WINDOW_DAYS,
  };

  console.log(
    `[pine-leadtime] live=${liveRecs.length} done=${doneRecs.length} ` +
    `inFlight=${body.inFlight ? body.inFlight.median : 'null'} ` +
    `completed=${body.completed ? body.completed.median : 'null'}`
  );

  // Only cache a usable answer, so a transient Airtable failure doesn't pin
  // an empty payload in memory for twelve hours.
  if (body.inFlight || body.completed) {
    leadTimeCache = { at: now, body };
  }

  return jsonOk(body);
}

// Airtable v0 list with pagination. Field IDs are used in filterByFormula -
// Airtable's formula parser resolves them, and it avoids quoting field names
// containing slashes and spaces. If this ever 422s, swap to field names.
async function ltFetchAll(env, filterFormula) {
  const fieldParams = Object.values(LT_F).map(f => 'fields%5B%5D=' + f).join('&');
  let out = [];
  let offset = null;
  let guard = 0;

  do {
    const url = `https://api.airtable.com/v0/${LT_BASE}/${LT_ORDERS}` +
      `?returnFieldsByFieldId=true&pageSize=100&${fieldParams}` +
      `&filterByFormula=${encodeURIComponent(filterFormula)}` +
      (offset ? `&offset=${offset}` : '');

    const r = await fetch(url, {
      headers: { 'Authorization': `Bearer ${env.AIRTABLE_TOKEN}` },
    });

    if (!r.ok) {
      const detail = await r.text();
      console.log(`[pine-leadtime] Airtable ${r.status}: ${detail.slice(0, 200)}`);
      return out;
    }

    const j = await r.json();
    out = out.concat(j.records || []);
    offset = j.offset || null;
  } while (offset && ++guard < 40);

  return out;
}

// Inclusive business-day count, matching Airtable WORKDAY_DIFF.
// Same day -> 1. Backwards -> negative.
function ltWorkdayDiff(from, to) {
  if (!from || !to) return null;
  const a = new Date(from);
  const b = new Date(to);
  if (isNaN(a.getTime()) || isNaN(b.getTime())) return null;
  a.setUTCHours(0, 0, 0, 0);
  b.setUTCHours(0, 0, 0, 0);

  const sign = b < a ? -1 : 1;
  const cursor = new Date(sign === 1 ? a : b);
  const end = sign === 1 ? b : a;

  let n = 0;
  while (cursor <= end) {
    const d = cursor.getUTCDay();
    if (d !== 0 && d !== 6) n++;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return sign * n;
}

function ltPercentile(sorted, p) {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

// Returns null below LT_MIN_SAMPLE so consumers can fail closed on a thin
// sample instead of rendering a number built from a handful of records.
function ltSummarize(values, addTail) {
  const v = values
    .filter(x => x != null && isFinite(x) && x > 0)
    .sort((a, b) => a - b);

  if (v.length < LT_MIN_SAMPLE) return null;

  const tail = addTail ? LT_PRINT_TO_DONE : 0;
  return {
    median: Math.round(ltPercentile(v, 0.5) + tail),
    p75: Math.round(ltPercentile(v, 0.75) + tail),
    n: v.length,
  };
}

// -----------------------------------------------------------------------------
// AS Colour: subscription-key always, bearer token when available, retry on 401
// (Identical to v3 behavior.)
// -----------------------------------------------------------------------------
async function handleAscolour(request, env, path, query) {
  if (!path) {
    return jsonError('Missing AS Colour path. Try /proxy/ascolour/catalog/products/1001', 400);
  }

  // Don't expose the auth endpoint through the proxy directly. The worker
  // handles auth internally; clients don't need this route.
  if (path === 'api/authentication' || path.startsWith('api/authentication/')) {
    return jsonError('Auth is handled internally by the worker, not exposed', 403);
  }

  const asUrl = `${AS_BASE}/${path}${query}`;

  // Read body once into a buffer so we can replay it on retry.
  // (request.body is a ReadableStream - single-use.)
  let bodyBuf = null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    try {
      bodyBuf = await request.arrayBuffer();
    } catch (e) {
      return jsonError(`Could not read request body: ${e.message}`, 400);
    }
  }

  // First attempt - uses cached token if any.
  let resp = await ascolourFetch(env, request.method, asUrl, bodyBuf, asTokenCache);

  // 401? Clear cache, re-auth, retry once.
  if (resp.status === 401) {
    console.log(`[pine-as] 401 on ${asUrl} - re-authing`);
    asTokenCache = null;
    const newToken = await ascolourLogin(env);
    if (!newToken) {
      return jsonError('AS Colour authentication failed', 502);
    }
    asTokenCache = newToken;
    resp = await ascolourFetch(env, request.method, asUrl, bodyBuf, asTokenCache);
  }

  console.log(`[pine-as] ${request.method} ${asUrl} -> ${resp.status}`);

  return streamThrough(resp);
}

// Issue an AS Colour API request with subscription key (always) + bearer (if any).
async function ascolourFetch(env, method, url, bodyBuf, token) {
  const headers = {
    'Subscription-Key': env.AS_SUBSCRIPTION_KEY,
    'Accept': 'application/json',
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const init = { method, headers };
  if (bodyBuf) {
    headers['Content-Type'] = 'application/json';
    init.body = bodyBuf;
  }

  try {
    return await fetch(url, init);
  } catch (e) {
    // Network-level failure - synthesize a Response so caller treats it uniformly.
    return new Response(JSON.stringify({ error: 'Failed to reach AS Colour: ' + e.message }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

// POST to AS Colour's auth endpoint with email/password from secrets.
// Returns the token string on success, null on failure.
async function ascolourLogin(env) {
  const authUrl = `${AS_BASE}${AS_AUTH_PATH}`;
  let resp;
  try {
    resp = await fetch(authUrl, {
      method: 'POST',
      headers: {
        'Subscription-Key': env.AS_SUBSCRIPTION_KEY,
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify({ email: env.AS_EMAIL, password: env.AS_PASSWORD }),
    });
  } catch (e) {
    console.log(`[pine-as] auth network error: ${e.message}`);
    return null;
  }
  if (!resp.ok) {
    console.log(`[pine-as] auth returned ${resp.status}`);
    return null;
  }
  let data;
  try {
    data = await resp.json();
  } catch (e) {
    console.log(`[pine-as] auth response not JSON: ${e.message}`);
    return null;
  }
  if (!data || !data.token) {
    console.log(`[pine-as] auth response had no token field`);
    return null;
  }
  console.log(`[pine-as] auth ok, token cached`);
  return data.token;
}

// -----------------------------------------------------------------------------
// SLC: PromoStandards SOAP/XML (NEW in v4)
//
// Client posts JSON like:
//   {"operation":"getProduct","productId":"31225"}
// Worker builds the matching SOAP envelope server-side and POSTs to SLC.
// -----------------------------------------------------------------------------
async function handleSlc(request, env, service) {
  if (request.method !== 'POST') {
    return jsonError('SLC requires POST. Send JSON {operation, productId, ...}.', 405);
  }
  const svc = SLC_SERVICES[service];
  if (!svc) {
    return jsonError(
      `Unknown SLC service "${service}". Use one of: ${Object.keys(SLC_SERVICES).join(', ')}`,
      400
    );
  }
  if (!env.SLC_USER || !env.SLC_PASS) {
    return jsonError('SLC_USER and SLC_PASS secrets are not set on the worker', 500);
  }

  let payload;
  try {
    payload = await request.json();
  } catch (e) {
    return jsonError(`Body must be JSON: ${e.message}`, 400);
  }
  if (!payload || typeof payload !== 'object') {
    return jsonError('Body must be a JSON object', 400);
  }

  const operation = payload.operation;
  if (!operation) {
    return jsonError('Missing "operation" field in body', 400);
  }
  const opMeta = SLC_OPERATIONS[operation];
  if (!opMeta) {
    return jsonError(
      `Unknown operation "${operation}". Use one of: ${Object.keys(SLC_OPERATIONS).join(', ')}`,
      400
    );
  }
  if (opMeta.service !== service) {
    return jsonError(
      `Operation "${operation}" belongs to /proxy/slc/${opMeta.service}, not /proxy/slc/${service}`,
      400
    );
  }

  // Build SOAP envelope.
  let xmlBody;
  try {
    xmlBody = buildSlcEnvelope(svc, opMeta, payload, env.SLC_USER, env.SLC_PASS);
  } catch (e) {
    return jsonError(`Bad SLC request: ${e.message}`, 400);  // v14: was an uncaught 500
  }

  const slcUrl = `${SLC_BASE}/${svc.path}/`;

  let resp;
  try {
    resp = await fetch(slcUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        // SOAPAction: PromoStandards convention. Quoted, value = bare operation name.
        'SOAPAction': `"${operation}"`,
        'Accept': 'text/xml, application/xml',
      },
      body: xmlBody,
    });
  } catch (e) {
    return jsonError(`Failed to reach SLC: ${e.message}`, 502);
  }

  console.log(`[pine-slc] POST ${slcUrl} op=${operation} -> ${resp.status}`);

  return streamThrough(resp);
}

// Build a SOAP 1.1 envelope wrapping the PromoStandards request body.
// The docs show only the inner request element; real HTTP-SOAP needs the wrapper.
//
// v8: All three services use the SAME envelope shape - default xmlns on the
// operation element, <shar:> prefixed children throughout. SLC support
// confirmed this for pricing 4/28/26; previous v6 alphabroder shape was an
// over-correction based on a fault that was actually about missing fields.
function buildSlcEnvelope(svc, opMeta, payload, slcUser, slcPass) {
  const inner = buildSlcRequestBody(svc, opMeta, payload, slcUser, slcPass);
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">',
    '  <soapenv:Body>',
    inner,
    '  </soapenv:Body>',
    '</soapenv:Envelope>',
  ].join('\n');
}

// Build the inner <GetXxxRequest> element with its children.
// Operation-specific shapes are handled here.
//
// v8: localization is emitted PER-OPERATION in the correct schema-ordered
// position, because each service has different ordering:
//   - getProduct / getProductSellable (productdata): localization AFTER creds,
//     BEFORE productId
//   - getInventoryLevels (inventory): no localization at all (WSDL doesn't define)
//   - getConfigurationAndPricing (pricing): localization AFTER priceType,
//     BEFORE configurationType
function buildSlcRequestBody(svc, opMeta, payload, slcUser, slcPass) {
  const reqEl = opMeta.requestElement;
  const lines = [];
  lines.push(
    `  <${reqEl} xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"` +
    ` xmlns:shar="${svc.shared}" xmlns="${svc.root}">`
  );
  lines.push(`    <shar:wsVersion>${svc.wsVersion}</shar:wsVersion>`);
  lines.push(`    <shar:id>${xmlEscape(slcUser)}</shar:id>`);
  lines.push(`    <shar:password>${xmlEscape(slcPass)}</shar:password>`);

  // Operation-specific body - branch on the request element name.
  if (reqEl === 'GetProductRequest') {
    if (!payload.productId) {
      throw new Error('getProduct requires productId');
    }
    // SLC canonical order: localization BEFORE productId
    lines.push(`    <shar:localizationCountry>US</shar:localizationCountry>`);
    lines.push(`    <shar:localizationLanguage>en</shar:localizationLanguage>`);
    lines.push(`    <shar:productId>${xmlEscape(String(payload.productId))}</shar:productId>`);
    if (payload.partId) {
      lines.push(`    <shar:partId>${xmlEscape(String(payload.partId))}</shar:partId>`);
    }
    if (payload.colorName) {
      lines.push(`    <shar:colorName>${xmlEscape(String(payload.colorName))}</shar:colorName>`);
    }
  } else if (reqEl === 'GetProductSellableRequest') {
    // SLC support confirmed canonical envelope (4/28/26): filter children DO
    // use shar: prefix. v7 was wrong to strip it. Element order matches SLC's
    // sample: localization, productId, lineName, isSellable.
    lines.push(`    <shar:localizationCountry>US</shar:localizationCountry>`);
    lines.push(`    <shar:localizationLanguage>en</shar:localizationLanguage>`);
    if (payload.productId) {
      lines.push(`    <shar:productId>${xmlEscape(String(payload.productId))}</shar:productId>`);
    }
    if (payload.partId) {
      lines.push(`    <shar:partId>${xmlEscape(String(payload.partId))}</shar:partId>`);
    }
    if (payload.lineName) {
      lines.push(`    <shar:lineName>${xmlEscape(String(payload.lineName))}</shar:lineName>`);
    }
    if (typeof payload.isSellable !== 'undefined') {
      lines.push(`    <shar:isSellable>${payload.isSellable ? 'true' : 'false'}</shar:isSellable>`);
    }
  } else if (reqEl === 'GetInventoryLevelsRequest') {
    if (!payload.productId) {
      throw new Error('getInventoryLevels requires productId');
    }
    lines.push(`    <shar:productId>${xmlEscape(String(payload.productId))}</shar:productId>`);
    // Optional partId filter - docs show a <Filter><partIdArray>...</partIdArray></Filter> wrapper.
    if (Array.isArray(payload.partIds) && payload.partIds.length) {
      lines.push(`    <shar:Filter>`);
      lines.push(`      <shar:partIdArray>`);
      for (const pid of payload.partIds) {
        lines.push(`        <shar:partId>${xmlEscape(String(pid))}</shar:partId>`);
      }
      lines.push(`      </shar:partIdArray>`);
      lines.push(`    </shar:Filter>`);
    }
  } else if (reqEl === 'GetConfigurationAndPricingRequest') {
    if (!payload.productId) {
      throw new Error('getConfigurationAndPricing requires productId');
    }
    // SLC support confirmed canonical envelope (4/28/26). Element order is:
    //   productId / [partId] / currency / fobId / priceType /
    //   localizationCountry / localizationLanguage / configurationType
    // Localization comes AFTER priceType (different from getProduct which
    // puts it before productId). configurationType is REQUIRED and was the
    // real culprit behind the v5/v6 faults - the worker was missing it,
    // not localization.
    lines.push(`    <shar:productId>${xmlEscape(String(payload.productId))}</shar:productId>`);
    if (payload.partId) {
      lines.push(`    <shar:partId>${xmlEscape(String(payload.partId))}</shar:partId>`);
    }
    const currency  = payload.currency  || 'USD';
    const fobId     = payload.fobId     || '1';
    const priceType = payload.priceType || 'Customer';
    const configurationType = payload.configurationType || 'Blank';
    lines.push(`    <shar:currency>${xmlEscape(currency)}</shar:currency>`);
    lines.push(`    <shar:fobId>${xmlEscape(String(fobId))}</shar:fobId>`);
    lines.push(`    <shar:priceType>${xmlEscape(priceType)}</shar:priceType>`);
    lines.push(`    <shar:localizationCountry>US</shar:localizationCountry>`);
    lines.push(`    <shar:localizationLanguage>en</shar:localizationLanguage>`);
    lines.push(`    <shar:configurationType>${xmlEscape(configurationType)}</shar:configurationType>`);
  }

  lines.push(`  </${reqEl}>`);
  return lines.join('\n');
}

function xmlEscape(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// ---------------------------------------------------------------------------
// SanMar: Web Services SOAP, worker parses to JSON. (NEW in v11)
//
// Only service today: pricing -> SanMar standard getPricing (guide pp. 66-69).
// One call with just a style returns every SKU for it. Auth goes in arg1 of
// the body. Errors come back two ways and are kept distinct (SLC lesson):
//   - <Fault>                 routing/parser layer rejected the request
//   - errorOccurred = true    handler ran and said no (bad creds, bad style)
// ---------------------------------------------------------------------------
async function handleSanmar(request, env, service, params) {
  if (request.method !== 'GET') {
    return jsonError('SanMar routes are GET only', 405);
  }
  if (service !== 'pricing' && service !== 'productinfo' && service !== 'inventory') {
    return jsonError(`Unknown SanMar service "${service}". Use: pricing, productinfo, inventory`, 404);
  }
  if (!env.SANMAR_CUSTOMER || !env.SANMAR_USER || !env.SANMAR_PASS) {
    return jsonError('SANMAR_CUSTOMER, SANMAR_USER and SANMAR_PASS secrets are not set on the worker', 500);
  }
  if (service === 'productinfo' || service === 'inventory') {
    return handleSanmarStream(env, service, params); // v12
  }

  const q = {
    style: (params.get('style') || '').trim(),
    color: (params.get('color') || '').trim(),
    size:  (params.get('size')  || '').trim(),
  };
  if (!q.style) {
    return jsonError('style is required. Try /proxy/sanmar/pricing?style=PC54', 400);
  }

  const raw = params.get('raw') === '1';
  const noCache = params.get('nocache') === '1';
  const envName = env.SANMAR_ENV === 'edev' ? 'edev' : 'prod';
  const cacheKey = [envName, q.style, q.color, q.size].join('|').toLowerCase();

  if (!raw && !noCache) {
    const hit = sanmarCache.get(cacheKey);
    if (hit && (Date.now() - hit.at) < SANMAR_CACHE_MS) {
      console.log(`[pine-sanmar] cache hit ${cacheKey}`);
      return jsonOk({ ...hit.body, cached: true });
    }
  }

  const smUrl = SANMAR_HOSTS[envName] + SANMAR_PRICING_PATH;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SANMAR_TIMEOUT_MS);
  let resp, xml;
  try {
    resp = await fetch(smUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        'SOAPAction': '""',
        'Accept': 'text/xml, application/xml',
      },
      body: buildSanmarPricingEnvelope(env, q),
      signal: ctrl.signal,
    });
    // Deliberate buffer: one style's SKUs is small, and we parse to JSON here.
    xml = await resp.text();
  } catch (e) {
    const why = e && e.name === 'AbortError'
      ? `timed out after ${SANMAR_TIMEOUT_MS / 1000}s (check port 8080 reachability)`
      : e.message;
    return jsonError(`Failed to reach SanMar: ${why}`, 502);
  } finally {
    clearTimeout(timer);
  }

  console.log(`[pine-sanmar] POST ${smUrl} style=${q.style} env=${envName} -> ${resp.status}`);

  if (raw) {
    return new Response(xml, {
      status: resp.status,
      headers: { ...CORS_HEADERS, 'Content-Type': 'text/xml' },
    });
  }

  const parsed = parseSanmarPricing(xml);
  if (!parsed.ok) {
    return jsonError(parsed.error, 502);
  }

  const body = {
    ok: true,
    style: q.style.toUpperCase(),
    count: parsed.items.length,
    cached: false,
    items: parsed.items,
  };
  sanmarCache.set(cacheKey, { at: Date.now(), body });
  return jsonOk(body);
}

// v12: product info + inventory, XML streamed through (see header).
const SANMAR_STREAM = {
  productinfo: { path: '/SanMarWebService/SanMarProductInfoServicePort', build: buildSanmarProductInfoEnvelope },
  inventory:   { path: '/SanMarWebService/SanMarWebServicePort',        build: buildSanmarInventoryEnvelope },
};

async function handleSanmarStream(env, service, params) {
  const q = {
    style: (params.get('style') || '').trim(),
    color: (params.get('color') || '').trim(),
    size:  (params.get('size')  || '').trim(),
  };
  if (!q.style) {
    return jsonError(`style is required. Try /proxy/sanmar/${service}?style=PC54`, 400);
  }
  const envName = env.SANMAR_ENV === 'edev' ? 'edev' : 'prod';
  const svc = SANMAR_STREAM[service];
  const smUrl = SANMAR_HOSTS[envName] + svc.path;

  let resp;
  try {
    resp = await fetch(smUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        'SOAPAction': '""',
        'Accept': 'text/xml, application/xml',
      },
      body: svc.build(env, q),
    });
  } catch (e) {
    return jsonError(`Failed to reach SanMar: ${e.message}`, 502);
  }
  console.log(`[pine-sanmar] POST ${smUrl} ${service} style=${q.style} -> ${resp.status}`);
  return streamThrough(resp);
}

// Guide p.24. Optional color is the CATALOG color; size e.g. "XL".
function buildSanmarProductInfoEnvelope(env, q) {
  return '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
    'xmlns:impl="http://impl.webservice.integration.sanmar.com/">' +
    '<soapenv:Header/>' +
    '<soapenv:Body>' +
      '<impl:getProductInfoByStyleColorSize>' +
        '<arg0>' +
          `<style>${xmlEscape(q.style)}</style>` +
          (q.size ? `<size>${xmlEscape(q.size)}</size>` : '') +
          (q.color ? `<color>${xmlEscape(q.color)}</color>` : '') +
        '</arg0>' +
        '<arg1>' +
          `<sanMarCustomerNumber>${xmlEscape(env.SANMAR_CUSTOMER)}</sanMarCustomerNumber>` +
          `<sanMarUserName>${xmlEscape(env.SANMAR_USER)}</sanMarUserName>` +
          `<sanMarUserPassword>${xmlEscape(env.SANMAR_PASS)}</sanMarUserPassword>` +
        '</arg1>' +
      '</impl:getProductInfoByStyleColorSize>' +
    '</soapenv:Body>' +
    '</soapenv:Envelope>';
}

// Guide p.51-53. Different namespace from the other SanMar services
// (webservice..., no "impl."), and creds are flat arg0-arg2.
function buildSanmarInventoryEnvelope(env, q) {
  return '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
    'xmlns:web="http://webservice.integration.sanmar.com/">' +
    '<soapenv:Header/>' +
    '<soapenv:Body>' +
      '<web:getInventoryQtyForStyleColorSize>' +
        `<arg0>${xmlEscape(env.SANMAR_CUSTOMER)}</arg0>` +
        `<arg1>${xmlEscape(env.SANMAR_USER)}</arg1>` +
        `<arg2>${xmlEscape(env.SANMAR_PASS)}</arg2>` +
        `<arg3>${xmlEscape(q.style)}</arg3>` +
        (q.color ? `<arg4>${xmlEscape(q.color)}</arg4>` : '') +
        (q.size ? `<arg5>${xmlEscape(q.size)}</arg5>` : '') +
      '</web:getInventoryQtyForStyleColorSize>' +
    '</soapenv:Body>' +
    '</soapenv:Envelope>';
}

// Envelope shape copied from guide p.68, including the empty tags it sends.
function buildSanmarPricingEnvelope(env, q) {
  return '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
    'xmlns:impl="http://impl.webservice.integration.sanmar.com/">' +
    '<soapenv:Header/>' +
    '<soapenv:Body>' +
      '<impl:getPricing>' +
        '<arg0>' +
          '<casePrice/>' +
          `<color>${xmlEscape(q.color)}</color>` +
          '<dozenPrice/>' +
          '<inventoryKey/>' +
          '<myPrice/>' +
          '<piecePrice/>' +
          '<salePrice/>' +
          `<size>${xmlEscape(q.size)}</size>` +
          '<sizeIndex/>' +
          `<style>${xmlEscape(q.style)}</style>` +
        '</arg0>' +
        '<arg1>' +
          `<sanMarCustomerNumber>${xmlEscape(env.SANMAR_CUSTOMER)}</sanMarCustomerNumber>` +
          `<sanMarUserName>${xmlEscape(env.SANMAR_USER)}</sanMarUserName>` +
          `<sanMarUserPassword>${xmlEscape(env.SANMAR_PASS)}</sanMarUserPassword>` +
        '</arg1>' +
      '</impl:getPricing>' +
    '</soapenv:Body>' +
    '</soapenv:Envelope>';
}

function xmlUnescape(s) {
  return String(s)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

// First <tag>...</tag> in a chunk, tolerating an optional namespace prefix.
function sanmarTag(chunk, tag) {
  const re = new RegExp(
    '<(?:[\\w-]+:)?' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?' + tag + '>'
  );
  const m = chunk.match(re);
  return m ? xmlUnescape(m[1].trim()) : null;
}

// Flat-response parser. Returns { ok, items } or { ok:false, error }.
function parseSanmarPricing(xml) {
  if (/<(?:[\w-]+:)?Fault[\s>]/.test(xml)) {
    return { ok: false, error: 'SanMar SOAP Fault: ' + (sanmarTag(xml, 'faultstring') || 'unknown') };
  }
  const message = sanmarTag(xml, 'message');
  if (sanmarTag(xml, 'errorOccurred') === 'true') {
    return { ok: false, error: 'SanMar: ' + (message || 'reported an error') };
  }
  const blocks = xml.match(/<(?:[\w-]+:)?listResponse[\s>][\s\S]*?<\/(?:[\w-]+:)?listResponse>/g) || [];
  const items = blocks.map(b => {
    const it = {};
    for (const f of SANMAR_ITEM_FIELDS) {
      const v = sanmarTag(b, f);
      it[f] = (v === null || v === '') ? null : (SANMAR_NUMERIC[f] ? Number(v) : v);
    }
    return it;
  });
  if (!items.length) {
    return { ok: false, error: 'SanMar: ' + (message || 'no pricing returned for that style') };
  }
  return { ok: true, items };
}

// -----------------------------------------------------------------------------
// Helpers (unchanged from v3)
// -----------------------------------------------------------------------------
function streamThrough(upstream) {
  // Stream the upstream response body to the client; do NOT buffer with .text().
  // (Large responses crash the worker with CF Error 1101.)
  const responseHeaders = new Headers(CORS_HEADERS);
  const ct = upstream.headers.get('Content-Type');
  if (ct) responseHeaders.set('Content-Type', ct);
  const cl = upstream.headers.get('Content-Length');
  if (cl) responseHeaders.set('Content-Length', cl);

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

function jsonOk(obj) {
  return new Response(JSON.stringify(obj), {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

// -----------------------------------------------------------------------------
// v29: vendor garment photos with CORS, for proofs drawn in the browser
// -----------------------------------------------------------------------------
const IMG_HOSTS = [/(^|\.)ssactivewear\.com$/i, /(^|\.)sanmar\.com$/i, /(^|\.)ascolour\.(com|com\.au|co\.nz|us)$/i];
const IMG_MAX_BYTES = 15 * 1024 * 1024;
async function handleImg(request, params) {
  let target;
  try { target = new URL(params.get('u') || ''); } catch (e) { return jsonError('Give the image address as ?u=https://...', 400); }
  if (target.protocol !== 'https:') return jsonError('https image addresses only', 400);
  // v30: AS Colour's product photos live on its BigCommerce store's CDN (store s-hsi95a83fz) — that store only
  const ascStore = (/^cdn\d*\.bigcommerce\.com$/i.test(target.hostname) && target.pathname.startsWith('/s-hsi95a83fz/')) || /^store-hsi95a83fz\.mybigcommerce\.com$/i.test(target.hostname);   // v39: its second address too
  if (!ascStore && !IMG_HOSTS.some(re => re.test(target.hostname))) {
    return new Response(JSON.stringify({ error: 'Only S&S, SanMar and AS Colour images', code: 'host_not_allowed' }),
      { status: 403, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
  }
  let r;
  try { r = await fetch(target.toString(), { headers: { 'Accept': 'image/*' }, redirect: 'follow', cf: { cacheTtl: 86400, cacheEverything: true } }); }
  catch (e) { return jsonError('Could not reach the vendor: ' + e.message, 502); }
  if (!r.ok) return jsonError('Vendor answered ' + r.status, r.status === 404 ? 404 : 502);
  const type = r.headers.get('Content-Type') || '';
  if (!/^image\//i.test(type)) {
    return new Response(JSON.stringify({ error: 'Not an image', code: 'not_image' }),
      { status: 415, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
  }
  const len = Number(r.headers.get('Content-Length') || 0);
  if (len > IMG_MAX_BYTES) return jsonError('Image is over 15 MB', 413);
  const h = new Headers(CORS_HEADERS);
  h.set('Content-Type', type);
  h.set('Cache-Control', 'public, max-age=86400');
  return new Response(r.body, { status: 200, headers: h });
}

// v39: a vendor's spec sheet PDF (SanMar measurements), read-only, PDFs only
const DOC_HOSTS = [/(^|\.)companycasuals\.com$/i, /(^|\.)sanmar\.com$/i];
async function handleDoc(request, params) {
  let target;
  try { target = new URL(params.get('u') || ''); } catch (e) { return jsonError('Give the spec sheet address as ?u=https://...', 400); }
  if (target.protocol !== 'https:') return jsonError('https addresses only', 400);
  if (!DOC_HOSTS.some(re => re.test(target.hostname))) return new Response(JSON.stringify({ error: 'Only SanMar spec sheets', code: 'host_not_allowed' }), { status: 403, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
  let r;
  try { r = await fetch(target.toString(), { headers: { 'Accept': 'application/pdf' }, redirect: 'follow', cf: { cacheTtl: 604800, cacheEverything: true } }); }
  catch (e) { return jsonError('Could not reach the vendor: ' + e.message, 502); }
  if (!r.ok) return jsonError('Vendor answered ' + r.status, r.status === 404 ? 404 : 502);
  const type = r.headers.get('Content-Type') || '';
  if (!/pdf/i.test(type) && !/\.pdf$/i.test(target.pathname)) return new Response(JSON.stringify({ error: 'Not a PDF', code: 'not_pdf' }), { status: 415, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
  const len = Number(r.headers.get('Content-Length') || 0);
  if (len > 10 * 1024 * 1024) return jsonError('Spec sheet is over 10 MB', 413);
  const h = new Headers(CORS_HEADERS); h.set('Content-Type', 'application/pdf'); h.set('Cache-Control', 'public, max-age=604800');
  return new Response(r.body, { status: 200, headers: h });
}

function jsonError(message, status) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}


// -----------------------------------------------------------------------------
// Mockups: one order's line items with mockups, sizes and print location. (v13)
//
// ROUTE:   GET /proxy/mockups?o=recXXXXXXXXXXXXXX   (Orders record ID)
// USED BY: mockups.html on GitHub Pages, opened from the receiving-label QR.
// WHY:     anyone on the floor can scan a box and see the designs without an
//          Airtable login. The Airtable token stays here, read-only.
// KEY:     the Orders RECORD ID, not the order number, so nobody can walk
//          10893 -> 10894 and browse other customers' designs.
// RETURNS: {ok, order, customer, items:[{garment, imprints, location, total,
//          sizes:[{size, qty}], mockups:[{name, type, image, full}]}]}
//          qty = ordered + extras (what physically arrives for that line).
//          image/full are Airtable attachment URLs; they expire after a few
//          hours, which is why the page asks this route on every open.
// CACHE:   module-level Map, 5 min, well inside the attachment URL lifetime.
// -----------------------------------------------------------------------------
const MK_BASE   = 'appJkaLk8DykjsgHR';
const MK_ORDERS = 'tbl8Tf0AeS9gnHOOS';
const MK_LINES  = 'tblJx5UlwO7oMSk5H';

const MK_O = {
  orderNum: 'fld4S3B5yJANKlE7l', // Invoice / Order Number (formula)
  customer: 'fldoRraeYHsgfeWhj', // [TEXT] Customer Name
  lines:    'fldU6fgrz6sU3wyIZ', // Line Items (links)
};

const MK_L = {
  garment:   'fldKhz9uZgXwfeIto', // "" & {Garment Type} -> Manufacturer + product - colorway
  imprints:  'fldmGRcdXyvheWjmv', // Imprint IDs
  location:  'fldOUb7DhzLBv2fC6', // Print Location Rollup
  locActual: 'fldxeFKe9GI4txtHD', // Actual Print Location (fallback)
  total:     'fldFfuKAcduwWQp8g', // Total Quantity
  proofs:    'flddhvdkKI31tFTdX', // Proof Images (PDF mockups)
  signed:    'fldYeu8XZgBNSQ3N6', // v53: Signed Proof (the line's page(s) of the signed packet)
  check:     'fldzHcS22EcdZ3xwN', // v53: Signed Check ("NOT INITIALED · …" when the customer skipped the initials)
};
const MK_PACKET = 'fldSwLl9yIMSXcT0Y';   // v53: the order's Signed Packet

// [size, ordered field, extras field]. Same fields the Receiving app reads.
const MK_SIZES = [
  ['XS',   'fldVA9ZmYxhDxtnYZ', 'fldKcVhxgaclD1csp'],
  ['S',    'fldCZr5lB6Jx80lfG', 'fldgf19Xi1VDqro4Q'],
  ['M',    'fldzTs1qKe9IBxxSn', 'fldWxiQEIFsqwxFW1'],
  ['L',    'fldnRLJxjUDa1mQTj', 'fldclPpJQpcXuT4Wn'],
  ['XL',   'fldTRgdexcpBXXQPv', 'fldWjibddJoIC1JGu'],
  ['2XL',  'fldin7j6uGO0uRTec', 'fldgd2JZCSS3YBYX2'],
  ['3XL',  'fldpltq9fdRkrvIvt', 'fldbht14x4cRBPRVL'],
  ['4XL',  'fldrsci7JnToa43Zd', 'fldLyB756Va085UDj'],
  ['5XL',  'fldchnRSKFukouW6N', 'fldHZ0WmjhzF34noZ'],
  ['6XL',  'fldI8gTtsEJwg33BI', null],
  ['OSFA', 'fld2bgIlmPbANgLVK', 'fldKS4Jk6aZvxR4Nn'],
];

const MK_CACHE_MS = 5 * 60 * 1000;
const mockupCache = new Map(); // orderRecId -> { at, body }
const MK_REC_RE = /^rec[A-Za-z0-9]{14}$/;

async function handleMockups(request, env, params) {
  if (request.method !== 'GET') {
    return jsonError('Mockups is GET only', 405);
  }
  if (!env.AIRTABLE_TOKEN) {
    return jsonError('AIRTABLE_TOKEN secret is not set on the worker', 500);
  }
  const orderId = (params.get('o') || '').trim();
  if (!MK_REC_RE.test(orderId)) {
    return jsonError('Missing or invalid order link. Scan the QR on the label again.', 400);
  }

  const hit = mockupCache.get(orderId);
  if (hit && (Date.now() - hit.at) < MK_CACHE_MS) {
    return jsonOk({ ...hit.body, cached: true });
  }

  const headers = { 'Authorization': `Bearer ${env.AIRTABLE_TOKEN}` };
  const api = `https://api.airtable.com/v0/${MK_BASE}`;

  // 1. The order itself.
  let order;
  try {
    const r = await fetch(`${api}/${MK_ORDERS}/${orderId}?returnFieldsByFieldId=true`, { headers });
    if (r.status === 404) return jsonError('Order not found', 404);
    if (!r.ok) {
      console.log(`[pine-mockups] order ${orderId} -> Airtable ${r.status}`);
      return jsonError(`Airtable returned ${r.status}`, 502);
    }
    order = await r.json();
  } catch (e) {
    return jsonError(`Failed to reach Airtable: ${e.message}`, 502);
  }
  const of = order.fields || {};
  const lineIds = (of[MK_O.lines] || [])
    .map(x => (typeof x === 'string' ? x : x && x.id))
    .filter(id => MK_REC_RE.test(id || ''));

  // 2. Its line items, 40 per request to keep the formula URL short.
  const fieldIds = [
    MK_L.garment, MK_L.imprints, MK_L.location, MK_L.locActual, MK_L.total, MK_L.proofs, MK_L.signed, MK_L.check,   // v53: + signed
  ];
  MK_SIZES.forEach(([, o, e]) => { fieldIds.push(o); if (e) fieldIds.push(e); });
  const fieldParams = fieldIds.map(f => 'fields%5B%5D=' + f).join('&');

  const byId = {};
  try {
    for (let i = 0; i < lineIds.length; i += 40) {
      const chunk = lineIds.slice(i, i + 40);
      const formula = 'OR(' + chunk.map(id => `RECORD_ID()='${id}'`).join(',') + ')';
      const r = await fetch(
        `${api}/${MK_LINES}?returnFieldsByFieldId=true&pageSize=100&${fieldParams}` +
        `&filterByFormula=${encodeURIComponent(formula)}`,
        { headers }
      );
      if (!r.ok) {
        const detail = await r.text();
        console.log(`[pine-mockups] lines -> Airtable ${r.status}: ${detail.slice(0, 200)}`);
        return jsonError(`Airtable returned ${r.status}`, 502);
      }
      const j = await r.json();
      (j.records || []).forEach(rec => { byId[rec.id] = rec.fields || {}; });
    }
  } catch (e) {
    return jsonError(`Failed to reach Airtable: ${e.message}`, 502);
  }

  // Keep the order's own line-item order.
  const items = lineIds.filter(id => byId[id]).map(id => {
    const f = byId[id];
    const sizes = [];
    MK_SIZES.forEach(([size, o, e]) => {
      const q = mkNum(f[o]) + (e ? mkNum(f[e]) : 0);
      if (q > 0) sizes.push({ size, qty: q });
    });
    const sizeTotal = sizes.reduce((a, s) => a + s.qty, 0);
    const mk = signed => a => {
      const large = a.thumbnails && a.thumbnails.large;
      const isImage = /^image\//.test(a.type || '');
      const m = {
        name: a.filename || 'Mockup',
        type: a.type || '',
        image: (large && large.url) || (isImage ? a.url : ''),
        full: a.url || '',
      };
      if (signed) m.signed = true;   // v53
      return m;
    };
    const signedPages = (Array.isArray(f[MK_L.signed]) ? f[MK_L.signed] : []).map(mk(true));   // v53: the signed page first
    const mockups = signedPages.concat((Array.isArray(f[MK_L.proofs]) ? f[MK_L.proofs] : []).map(mk(false)));
    return {
      garment: mkText(f[MK_L.garment]) || 'Garment',
      imprints: mkList(f[MK_L.imprints]),
      location: mkText(f[MK_L.location]) || mkText(f[MK_L.locActual]),
      total: sizeTotal || mkNum(f[MK_L.total]),
      sizes,
      mockups,
      signed: signedPages.length > 0,                                    // v53
      notInitialed: /^\s*NOT INITIALED/.test(String(f[MK_L.check] || '')),   // v53
    };
  });

  const body = {
    ok: true,
    order: mkText(of[MK_O.orderNum]),
    customer: mkText(of[MK_O.customer]),
    count: items.length,
    cached: false,
    items,
    packet: ((Array.isArray(of[MK_PACKET]) && of[MK_PACKET][0]) || {}).url || '',   // v53: the whole signed packet
  };
  console.log(`[pine-mockups] ${orderId} order=${body.order} items=${items.length}`);
  mockupCache.set(orderId, { at: Date.now(), body });
  return jsonOk(body);
}

// Airtable returns lookups/rollups as arrays, selects as {name}, formulas as
// strings or numbers. Flatten all of them to plain text.
function mkList(v) {
  if (v === null || v === undefined || v === '') return [];
  if (Array.isArray(v)) {
    return v.flatMap(mkList);
  }
  if (typeof v === 'object') {
    return v.name ? [String(v.name)] : [];
  }
  return String(v).split(',').map(s => s.trim()).filter(Boolean);
}
function mkText(v) {
  return [...new Set(mkList(v))].join(', ');
}
function mkNum(v) {
  if (Array.isArray(v)) v = v[0];
  const n = Number(v);
  return isFinite(n) ? n : 0;
}


// -----------------------------------------------------------------------------
// v15: PandaDoc. Create a document from an uploaded PDF (field tags -> fields),
// optionally send it, and read back what fields PandaDoc made.
// -----------------------------------------------------------------------------
const PD_BASE = 'https://api.pandadoc.com/public/v1';
const PD_MAX_BYTES = 25 * 1024 * 1024;
const pdAuthCache = new Map(); // sha-256(token) -> passedAt

async function pdCallerOk(request) {
  const h = request.headers.get('Authorization') || '';
  const tok = h.replace(/^Bearer\s+/i, '').trim();
  if (!tok || tok.length < 20) return false;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tok));
  const key = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  const at = pdAuthCache.get(key);
  if (at && Date.now() - at < 10 * 60 * 1000) return true;
  // v24: must be able to read the Pine base (whoami alone passes any Airtable account).
  if (!(await rcBaseOk(request))) return false;
  pdAuthCache.set(key, Date.now());
  return true;
}

function pdHeaders(env, json) {
  const h = { Authorization: 'API-Key ' + env.PANDADOC_KEY };
  if (json) h['Content-Type'] = 'application/json';
  return h;
}

async function pdJson(r) {
  const text = await r.text();
  try { return JSON.parse(text); } catch (e) { return { raw: text.slice(0, 500) }; }
}

async function handlePandadoc(request, env, rest) {
  if (!env.PANDADOC_KEY) return jsonError('PANDADOC_KEY secret is not set on the worker', 500);
  if (rest[0] === 'signed') return pdServeSigned(request, env, rest[1] || '');   // v33: Airtable's fetcher has no token; HMAC link
  if (!(await pdCallerOk(request))) return jsonError('Send your Airtable token as "Authorization: Bearer ..."', 401);
  if (rest[0] === 'sweep') {
    const tok = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    const dry = new URL(request.url).searchParams.get('dry') === '1';
    try { return jsonOk(await pdSweep(env, tok, dry)); } catch (e) { return jsonError('Sweep failed: ' + (e && e.message), 502); }
  }
  if (rest[0] === 'file') {
    // v17: proof attachments for the packet. Airtable attachment hosts only.
    let u;
    try { u = new URL(new URL(request.url).searchParams.get('url') || ''); } catch (e) { return jsonError('Bad url', 400); }
    if (u.protocol !== 'https:' || !/(^|\.)airtableusercontent\.com$/.test(u.hostname)) return jsonError('Only Airtable attachment URLs', 403);
    const fr = await fetch(u.toString());
    if (!fr.ok) return jsonError('Attachment ' + fr.status, fr.status);
    return new Response(fr.body, { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': fr.headers.get('Content-Type') || 'application/octet-stream' } });
  }
  if (rest[0] !== 'documents') return jsonError('PandaDoc path not allowed', 403);
  const id = rest[1] || '';
  const m = request.method.toUpperCase();

  if (m === 'GET' && id) {
    if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return jsonError('Bad document id', 400);
    const r = await fetch(`${PD_BASE}/documents/${id}/details`, { headers: pdHeaders(env) });
    const d = await pdJson(r);
    if (!r.ok) {
      // v16: failed uploads have no details; the status record carries the reason.
      const sr = await fetch(`${PD_BASE}/documents/${id}`, { headers: pdHeaders(env) });
      const st = await pdJson(sr);
      return jsonError('PandaDoc ' + r.status + ' (status: ' + (st.status || '?') + '): ' + JSON.stringify(st).slice(0, 900), r.status);
    }
    const fields = (d.fields || []).map(f => ({ type: f.type, role: f.assigned_to && f.assigned_to.role || f.role || '', name: f.name || f.field_id || '' }));
    const counts = {};
    fields.forEach(f => { counts[f.type] = (counts[f.type] || 0) + 1; });
    return jsonOk({ ok: true, id: d.id, name: d.name, status: d.status,
      recipients: (d.recipients || []).map(x => ({ email: x.email, role: x.role, type: x.recipient_type })),
      fields, counts, link: `https://app.pandadoc.com/a/#/documents/${d.id}` });
  }

  if (m === 'POST' && !id) {
    let form;
    try { form = await request.formData(); } catch (e) { return jsonError('Expected multipart form-data with file + data', 400); }
    const file = form.get('file');
    let data;
    try { data = JSON.parse(form.get('data') || '{}'); } catch (e) { return jsonError('data must be JSON', 400); }
    if (!file || typeof file === 'string') return jsonError('file (PDF) is required', 400);
    if (file.size > PD_MAX_BYTES) return jsonError('PDF is over 25 MB', 413);
    if (!data.name || !Array.isArray(data.recipients) || !data.recipients.length) return jsonError('name and recipients are required', 400);

    const out = new FormData();
    out.append('file', file, file.name || (data.name + '.pdf'));
    out.append('data', JSON.stringify({
      name: String(data.name).slice(0, 250),
      recipients: data.recipients,
      parse_form_fields: false,
      tags: Array.isArray(data.tags) ? data.tags : ['pine-line-item-review'],
    }));
    const cr = await fetch(`${PD_BASE}/documents`, { method: 'POST', headers: pdHeaders(env), body: out });
    const doc = await pdJson(cr);
    if (!cr.ok) return jsonError('PandaDoc create ' + cr.status + ': ' + JSON.stringify(doc).slice(0, 400), cr.status);
    const link = `https://app.pandadoc.com/a/#/documents/${doc.id}`;
    const sandbox = /^\[DEV\]/.test(doc.name || '');
    if (!data.send) return jsonOk({ ok: true, id: doc.id, status: doc.status, sent: false, sandbox, link });
    if (sandbox && !data.allowSandbox) return jsonOk({ ok: true, id: doc.id, status: doc.status, sent: false, sandbox: true, link, note: 'Worker is on the PandaDoc Sandbox key, so nothing was sent. Put the Production key in PANDADOC_KEY to go live.' });

    // PandaDoc processes the upload for a few seconds; sending before document.draft returns 409.
    let status = doc.status;
    for (let i = 0; i < 20 && status !== 'document.draft'; i++) {
      await new Promise(res => setTimeout(res, 1500));
      const sr = await fetch(`${PD_BASE}/documents/${doc.id}`, { headers: pdHeaders(env) });
      const s = await pdJson(sr);
      status = s.status;
      if (status === 'document.error') return jsonError('PandaDoc could not process the PDF', 502);
    }
    if (status !== 'document.draft') return jsonOk({ ok: true, id: doc.id, status, sent: false, link, note: 'Still processing - send it from PandaDoc' });
    const sendBody = {
      subject: data.send.subject || data.name,
      message: data.send.message || '',
      silent: !!data.send.silent,
    };
    const xr = await fetch(`${PD_BASE}/documents/${doc.id}/send`, { method: 'POST', headers: pdHeaders(env, true), body: JSON.stringify(sendBody) });
    const xs = await pdJson(xr);
    if (!xr.ok) return jsonOk({ ok: true, id: doc.id, status, sent: false, link, sendError: 'PandaDoc send ' + xr.status + ': ' + JSON.stringify(xs).slice(0, 300) });
    console.log(`[pine-pandadoc] sent ${doc.id} "${data.name}"`);
    return jsonOk({ ok: true, id: doc.id, status: xs.status || 'document.sent', sent: true, sandbox, link });
  }

  return jsonError('PandaDoc route: POST documents or GET documents/<id>', 405);
}

// -----------------------------------------------------------------------------
// v33: signed packets back into Airtable
// -----------------------------------------------------------------------------
const SG_BASE = 'appJkaLk8DykjsgHR', SG_ORDERS = 'tbl8Tf0AeS9gnHOOS';
const SG_F = { num: 'fld4S3B5yJANKlE7l', status: 'fldhS4z28CdGmS1j5', pdUrl: 'fldqIIPwPEJXL7Efu',
  pdId: 'fldfQJ8QwtNXxGPE5', signedAt: 'fld2h7L1aqDHPfcQM', packet: 'fldSwLl9yIMSXcT0Y' };
const SG_DONE = ['Shipped', 'Completed', 'Cancelled / Voided', 'Partially Completed'];
const SG_SELF = 'https://pine-workers.stephen-dab.workers.dev/proxy';
const SG_LINK_MS = 2 * 24 * 3600 * 1000;

async function sgHmac(env, msg) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('pine-signed-v1|' + env.PANDADOC_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}
async function sgLink(env, id) {
  const exp = Date.now() + SG_LINK_MS;
  return `${SG_SELF}/pandadoc/signed/${id}?exp=${exp}&sig=${await sgHmac(env, id + '|' + exp)}`;
}
async function pdServeSigned(request, env, id) {
  const q = new URL(request.url).searchParams, exp = +q.get('exp') || 0, sig = q.get('sig') || '';
  if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return jsonError('Bad document id', 400);
  if (!exp || exp < Date.now() || exp > Date.now() + SG_LINK_MS + 60000) return jsonError('Link expired', 403);
  if (sig.length !== 40 || sig !== await sgHmac(env, id + '|' + exp)) return jsonError('Bad signature', 403);
  const st = await pdJson(await fetch(`${PD_BASE}/documents/${id}`, { headers: pdHeaders(env) }));
  if (st.status !== 'document.completed') return jsonError('Not a completed document', 409);
  let r = await fetch(`${PD_BASE}/documents/${id}/download-protected`, { headers: pdHeaders(env) });   // v36: the signed copy
  if (!r.ok && r.status !== 429) r = await fetch(`${PD_BASE}/documents/${id}/download`, { headers: pdHeaders(env) });
  if (r.status === 429) return new Response(JSON.stringify({ ok: false, error: 'PandaDoc is busy' }), { status: 503, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Retry-After': '60' } });   // v35
  if (!r.ok) return jsonError('PandaDoc download ' + r.status, r.status);
  return new Response(r.body, { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/pdf', 'Cache-Control': 'private, max-age=600' } });
}
// the order number in a document name: "11093 | Customer", "V2 11093 | …", "API-TEST-10955" -> 11093 / 10955
function sgOrderNum(name) { const m = String(name || '').match(/(?:^|\D)(\d{4,6})(?=\D|$)/); return m ? +m[1] : 0; }

async function pdSweep(env, atToken, dry) {
  const at = (path, opt) => fetch(`https://api.airtable.com/v0/${SG_BASE}/${path}`, Object.assign({}, opt, { headers: { Authorization: 'Bearer ' + atToken, 'Content-Type': 'application/json' } }));
  // 1. PandaDoc: completed documents, newest first
  const since = new Date(Date.now() - 45 * 24 * 3600 * 1000).toISOString();
  const docs = [];
  for (let page = 1; page <= 5; page++) {
    const r = await fetch(`${PD_BASE}/documents?status=2&count=100&page=${page}&order_by=-date_modified&modified_from=${encodeURIComponent(since)}`, { headers: pdHeaders(env) });
    const j = await pdJson(r); if (!r.ok) throw new Error('PandaDoc list ' + r.status);
    const res = j.results || []; docs.push(...res); if (res.length < 100) break;
  }
  const byNum = {};
  docs.filter(d => !/^\[DEV\]/.test(d.name || '')).forEach(d => {
    const n = sgOrderNum(d.name); if (!n) return;
    const t = Date.parse(d.date_completed || d.date_modified || 0) || 0;
    if (!byNum[n] || t > byNum[n].t) byNum[n] = { id: d.id, name: d.name, t, when: d.date_completed || '' };
  });
  const nums = Object.keys(byNum);
  const out = { ok: true, dry: !!dry, completedDocs: docs.length, matched: 0, stored: [], unchanged: 0, noOrder: [] };
  if (!nums.length) return out;
  // 2. Airtable: those orders, unless finished
  const recs = [];
  for (let i = 0; i < nums.length; i += 40) {
    const part = nums.slice(i, i + 40);
    const f = `AND(OR(${part.map(n => `{Invoice / Order Number}=${+n}`).join(',')}),NOT(OR(${SG_DONE.map(x => `{Order Status}='${x.replace(/'/g, "\\'")}'`).join(',')})))`;
    let offset = '';
    do {
      const q = `${SG_ORDERS}?returnFieldsByFieldId=true&pageSize=100&filterByFormula=${encodeURIComponent(f)}${[SG_F.num, SG_F.pdId, SG_F.status, SG_F.packet].map(x => '&fields%5B%5D=' + x).join('')}${offset ? '&offset=' + offset : ''}`;
      const r = await at(q); const j = await r.json(); if (!r.ok) throw new Error('Airtable ' + r.status + ' ' + JSON.stringify(j).slice(0, 200));
      recs.push(...(j.records || [])); offset = j.offset || '';
    } while (offset);
  }
  const seen = new Set(recs.map(r => String(r.fields[SG_F.num])));
  out.noOrder = nums.filter(n => !seen.has(String(n))).length;   // finished, or not an order number
  // 3. store the newest completed packet on each order that doesn't have it yet
  const writes = [];
  for (const r of recs) {
    const n = r.fields[SG_F.num], d = byNum[n]; if (!d) continue; out.matched++;
    const pk = Array.isArray(r.fields[SG_F.packet]) ? r.fields[SG_F.packet] : [], has = pk.length && /\(completed\)/.test(pk[0].filename || '');   // v36: pre-v36 files are the unsigned download
    if (r.fields[SG_F.pdId] === d.id && has) { out.unchanged++; continue; }   // v35: the ID without the file = try again
    if (pk.length && /\(drive\)/.test(pk[0].filename || '')) { out.unchanged++; continue; }   // v53: never replace the rep's Drive copy
    if (writes.length >= 10) { out.later = (out.later || 0) + 1; continue; }   // v35: PandaDoc turns away bursts
    let when = d.when;
    if (!when) {   // the list doesn't always carry date_completed
      const det = await pdJson(await fetch(`${PD_BASE}/documents/${d.id}/details`, { headers: pdHeaders(env) }));
      when = det.date_completed || when;
    }
    const link = await sgLink(env, d.id);
    writes.push({ id: r.id, fields: { [SG_F.pdId]: d.id, [SG_F.signedAt]: when || null, [SG_F.packet]: [{ url: link, filename: `${n} signed (completed).pdf` }] } });
    out.stored.push({ order: n, rec: r.id, doc: d.id, name: d.name, replaced: !!r.fields[SG_F.pdId] && r.fields[SG_F.pdId] !== d.id, retry: r.fields[SG_F.pdId] === d.id, link });
  }
  if (!dry) for (let i = 0; i < writes.length; i += 10) {
    const r = await at(SG_ORDERS, { method: 'PATCH', body: JSON.stringify({ records: writes.slice(i, i + 10) }) });
    if (!r.ok) throw new Error('Airtable write ' + r.status + ' ' + (await r.text()).slice(0, 200));
  }
  if (!dry && out.stored.length) console.log(`[pine-pandadoc] stored ${out.stored.length} signed packet(s): ${out.stored.map(x => x.order).join(', ')}`);
  return out;
}


// -----------------------------------------------------------------------------
// v18: Pipedrive, read-only. The customer's synced emails for Create order.
// -----------------------------------------------------------------------------
const PIPE_BASE = 'https://api.pipedrive.com/v1';
const PIPE_CACHE_MS = 2 * 60 * 1000;
const pipeCache = new Map(); // email -> {at, body}

async function pipeGet(env, path, params) {
  const u = new URL(PIPE_BASE + path);
  Object.entries(params || {}).forEach(([k, v]) => u.searchParams.set(k, String(v)));
  u.searchParams.set('api_token', env.PIPEDRIVE_KEY);
  const r = await fetch(u.toString(), { headers: { Accept: 'application/json' } });
  let j = null;
  try { j = await r.json(); } catch (e) { j = null; }
  if (!r.ok || !j || j.success === false) {
    const why = (j && (j.error || j.error_info)) || ('HTTP ' + r.status);
    const err = new Error('Pipedrive ' + path.split('?')[0] + ': ' + why);
    err.status = r.status;
    throw err;
  }
  return j;
}

// Email HTML -> readable plain text (keeps line breaks so size lists stay on their lines).
function pipeText(html) {
  return String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    .slice(0, 6000);
}

// v20: quoted earlier messages ("On … wrote:", "> …", Outlook "From: … Sent:") cut off, so a customer's
// email shown to another rep doesn't carry that rep's writing along with it.
function stripQuoted(t) {
  const s = String(t || '');
  const cut = s.search(/\n\s*(On .{4,200}wrote:|-{2,}\s*Original Message|From:\s.{2,200}\n\s*(Sent|Date):)/i);
  return (cut > 0 ? s.slice(0, cut) : s).split('\n').filter(l => !/^\s*>/.test(l)).join('\n').trim();
}

// v21: one order's deal + only the emails linked to it.
const pipeFieldCache = { at: 0, byName: null };
async function pipeDealFields(env) {
  if (pipeFieldCache.byName && Date.now() - pipeFieldCache.at < 6 * 3600 * 1000) return pipeFieldCache.byName;
  const j = await pipeGet(env, '/dealFields', { limit: 500 });
  const byName = {};
  (j.data || []).forEach(f => { byName[String(f.name || '').toLowerCase()] = { key: f.key, options: f.options || null }; });
  pipeFieldCache.byName = byName; pipeFieldCache.at = Date.now();
  return byName;
}
async function handlePipeDeal(env, params) {
  const order = String(params.get('order') || '').trim();
  if (!/^\d{3,7}$/.test(order)) return jsonError('Pass ?order=<Airtable order number>', 400);
  const ck = 'deal|' + order;
  const hit = pipeCache.get(ck);
  if (hit && Date.now() - hit.at < PIPE_CACHE_MS) return jsonOk({ ...hit.body, cached: true });
  const keys = [...new Set([env.PIPEDRIVE_KEY].concat(Object.keys(env).filter(k => /^PIPEDRIVE_KEY_/.test(k)).map(k => env[k])).filter(k => typeof k === 'string' && k))];
  const withKey = k => Object.assign({}, env, { PIPEDRIVE_KEY: k });
  const sr = await pipeGet(env, '/deals/search', { term: order, fields: 'title', limit: 10 });
  const cands = ((sr.data && sr.data.items) || []).map(x => x.item).filter(d => d && new RegExp('^\\s*' + order + '\\b').test(String(d.title || '')));
  const body = { ok: true, order, deal: null, messages: [], keys: keys.length };
  if (!cands.length) { pipeCache.set(ck, { at: Date.now(), body }); return jsonOk(body); }
  const pick = cands.find(d => d.status === 'open') || cands[0];
  const [dj, fields] = await Promise.all([pipeGet(env, '/deals/' + pick.id), pipeDealFields(env).catch(() => ({}))]);
  const d = dj.data || {};
  const cf = name => { const f = fields[name]; if (!f) return null; let v = d[f.key]; if (v == null || v === '') return null;
    if (f.options) { const o = f.options.find(x => String(x.id) === String(v)); if (o) v = o.label; } return v; };
  body.deal = {
    id: d.id, title: d.title || '', status: d.status || '', value: d.value || 0,
    owner: (d.user_id && (d.user_id.name || d.user_id)) || '', stage: d.stage_id || null,
    url: 'https://pineprintshop.pipedrive.com/deal/' + d.id,
    delivery: cf('[big4] delivery method'), deadline: cf('hard deadline or asap'), dueDate: d.expected_close_date || null,
    description: cf('project description'),
    person: (d.person_id && d.person_id.name) || '', personEmail: ((d.person_id && d.person_id.email) || []).map(e => e && e.value).filter(Boolean)[0] || '',
  };
  // v24: the "Send to client" task (Pipedrive adds it at Awaiting Approval; reps tick it when the proof is out).
  try {
    const aj = await pipeGet(env, '/deals/' + d.id + '/activities', { limit: 100 });
    const stc = (aj.data || []).filter(a => a && /send\s*to\s*client/i.test(String(a.subject || '')))
      .sort((a, b) => String(b.add_time || '').localeCompare(String(a.add_time || '')));
    const done = stc.find(a => a.done);
    const t = done || stc[0];
    body.deal.sendToClient = t ? { done: !!t.done, doneAt: (t.done && t.marked_as_done_time) || null, dueDate: t.due_date || null } : null;
  } catch (e) { body.deal.sendToClient = null; body.deal.sendToClientError = e.message || String(e); }
  const robot = /(no-?reply|airtableemail|shipstation|mailer-daemon)/i;
  const seen = new Map();
  const lists = await Promise.all(keys.map(k => pipeGet(withKey(k), '/deals/' + d.id + '/mailMessages', { limit: 50 }).then(j => ({ k, j })).catch(() => ({ k, j: { data: [] } }))));
  lists.forEach(({ k, j }) => (j.data || []).map(x => x.data || x).forEach(m => {
    if (!m || !m.id || m.draft_flag || m.group_sending_flag || robot.test(((m.from || [])[0] || {}).email_address || '')) return;
    if (!seen.has(m.id)) seen.set(m.id, { m, k });
  }));
  const pine = a => /@pineprintshop\.com$/i.test(a || '');
  const all = [...seen.values()].sort((a, b) => String(b.m.message_time || b.m.add_time || '').localeCompare(String(a.m.message_time || a.m.add_time || ''))).slice(0, 15);
  body.messages = all.map(({ m }) => { const from = String((((m.from || [])[0]) || {}).email_address || '').toLowerCase();
    return { id: m.id, subject: m.subject || '', from, to: (m.to || []).map(x => (x && x.email_address) || '').filter(Boolean),
      date: m.message_time || m.add_time || '', snippet: m.snippet || '', text: '', cust: !pine(from) }; });
  const keyOf = new Map(all.map(x => [x.m.id, x.k]));
  const want = [...new Set(body.messages.filter(m => m.cust).slice(0, 5).concat(body.messages.slice(0, 3)))];
  await Promise.all(want.map(async m => { try { const one = await pipeGet(withKey(keyOf.get(m.id)), '/mailbox/mailMessages/' + m.id, { include_body: 1 }); m.text = pipeText(one.data && one.data.body); } catch (e) { m.text = ''; } }));
  pipeCache.set(ck, { at: Date.now(), body });
  return jsonOk(body);
}

async function handlePipedrive(request, env, rest, params) {
  if (rest[0] === 'reconnect') return handleReconnect(request, env);   // v23 (own auth + CORS, below)
  // v20 privacy: &inbox= is the order rep's Pine addresses (comma list, e.g. hello@…,patrick@…).
  //  - threads the rep is part of: everything except mail written by OTHER Pine addresses
  //  - anything else: only messages the CUSTOMER wrote (quotes cut), e.g. Jon's reorder sent to chris@
  //  Each rep's own Pipedrive key reads their private synced mail: PIPEDRIVE_KEY_<part before @>, e.g.
  //  PIPEDRIVE_KEY_HELLO. Customer-written mail is gathered with every Pipedrive key the worker has.
  const repAddrs = (params.get('inbox') || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean);
  if (repAddrs.some(a => !/^[^@\s]+@pineprintshop\.com$/.test(a))) return jsonError('inbox must be pineprintshop.com addresses', 400);
  const keyNameOf = a => 'PIPEDRIVE_KEY_' + a.split('@')[0].replace(/[^a-z0-9]/g, '_').toUpperCase();
  const repKeyName = repAddrs.map(keyNameOf).find(k => env[k]) || '';
  const keyNote = repAddrs.length && !repKeyName ? repAddrs.map(keyNameOf).join(' / ') + ' not set; using PIPEDRIVE_KEY, so that rep\'s private emails are hidden' : '';
  const repKey = repKeyName ? env[repKeyName] : env.PIPEDRIVE_KEY;
  if (!repKey) return jsonError('PIPEDRIVE_KEY secret is not set on the worker', 500);
  const withKey = k => Object.assign({}, env, { PIPEDRIVE_KEY: k });
  const allKeys = [...new Set([repKey, env.PIPEDRIVE_KEY].concat(Object.keys(env).filter(k => /^PIPEDRIVE_KEY_/.test(k)).map(k => env[k])).filter(k => typeof k === 'string' && k))];
  if (!(await pdCallerOk(request))) return jsonError('Send your Airtable token as "Authorization: Bearer ..."', 401);
  try {
    if (rest[0] === 'me') {
      const j = await pipeGet(withKey(repKey), '/users/me');
      return jsonOk({ ok: true, user: { name: j.data && j.data.name, email: j.data && j.data.email }, key: repKeyName || 'PIPEDRIVE_KEY', keyNote, keys: allKeys.length });
    }
    if (rest[0] === 'deal') return await handlePipeDeal(Object.assign({}, env, { PIPEDRIVE_KEY: env.PIPEDRIVE_KEY || repKey }), params);   // v21
    if (rest[0] !== 'emails') return jsonError('Pipedrive path not allowed', 403);
    const email = (params.get('email') || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return jsonError('Pass ?email=customer@example.com', 400);
    const limit = Math.min(Math.max(parseInt(params.get('limit') || '5', 10) || 5, 1), 15);
    const ck = email + '|' + limit + '|' + repAddrs.join(',') + '|' + (repKeyName || 'shared') + '|' + allKeys.length;
    const hit = pipeCache.get(ck);
    if (hit && Date.now() - hit.at < PIPE_CACHE_MS) return jsonOk({ ...hit.body, cached: true });

    const ps = await pipeGet(withKey(repKey), '/persons/search', { term: email, fields: 'email', exact_match: 'true', limit: 5 });
    const items = (ps.data && ps.data.items) || [];
    const person = items.length ? items[0].item : null;
    let body = { ok: true, email, person: null, deals: [], messages: [] };
    if (repAddrs.length) { body.inbox = repAddrs.join(','); if (keyNote) body.keyNote = keyNote; }
    if (person) {
      body.person = { id: person.id, name: person.name };
      const [dj, ...mjs] = await Promise.all([
        pipeGet(withKey(repKey), '/persons/' + person.id + '/deals', { status: 'all_not_deleted', limit: 10, sort: 'update_time DESC' }).catch(() => ({ data: [] })),
        ...allKeys.map(k => pipeGet(withKey(k), '/persons/' + person.id + '/mailMessages', { limit: 50 }).then(j => ({ k, j })).catch(e => ({ k, j: { data: [] }, err: e.message }))),
      ]);
      body.deals = (dj.data || []).map(d => ({ id: d.id, title: d.title, status: d.status, stage: d.stage_id, updated: d.update_time }));
      const repErr = mjs.find(x => x.k === repKey && x.err); if (repErr) body.mailError = repErr.err;
      // Skip bulk sends (anniversary blasts) and robots (Airtable, ShipStation): sales want the conversation.
      const robot = /(no-?reply|airtableemail|shipstation|mailer-daemon)/i;
      const seen = new Map();   // id -> {m, k}; the rep's own key wins
      mjs.forEach(({ k, j }) => (j.data || []).map(x => x.data || x).forEach(m => {
        if (!m || !m.id || m.group_sending_flag || m.draft_flag || robot.test(((m.from || [])[0] || {}).email_address || '')) return;
        if (!seen.has(m.id) || k === repKey) seen.set(m.id, { m, k });
      }));
      const fromOf = m => String((((m.from || [])[0]) || {}).email_address || '').toLowerCase();
      const addrs = m => [].concat(m.from || [], m.to || [], m.cc || []).map(x => String((x && x.email_address) || '').toLowerCase());
      const pine = a => /@pineprintshop\.com$/.test(a);
      const all = [...seen.values()].sort((a, b) => String(b.m.message_time || b.m.add_time || '').localeCompare(String(a.m.message_time || a.m.add_time || '')));
      let kept = all.map(x => ({ ...x, outside: false }));
      if (repAddrs.length) {
        const repThreads = new Set(all.filter(x => addrs(x.m).some(a => repAddrs.includes(a))).map(x => x.m.mail_thread_id || ('m' + x.m.id)));
        kept = [];
        all.forEach(x => {
          const f = fromOf(x.m), inRep = repThreads.has(x.m.mail_thread_id || ('m' + x.m.id));
          if (inRep && !(pine(f) && !repAddrs.includes(f))) kept.push({ ...x, outside: false });   // rep's conversation, minus other reps' writing
          else if (!inRep && f === email) kept.push({ ...x, outside: true });                        // the customer writing to another Pine address
        });
      }
      const shown = kept.slice(0, limit);
      body.messages = shown.map(({ m, outside }) => ({
        id: m.id,
        subject: m.subject || '',
        from: fromOf(m),
        to: outside ? (m.to || []).map(x => (x && x.email_address) || '').filter(a => !pine(String(a).toLowerCase())) : (m.to || []).map(x => (x && x.email_address) || '').filter(Boolean),
        cc: outside ? [] : (m.cc || []).map(x => (x && x.email_address) || '').filter(Boolean),
        deal_id: m.deal_id || null,
        thread: m.mail_thread_id || null,
        outside,                                                   // true = customer's email to another Pine inbox
        date: m.message_time || m.add_time || '',
        snippet: outside ? stripQuoted(m.snippet || '') : (m.snippet || ''),
        text: '',
      }));
      // Full text for the customer's newest 5 + the newest 3 overall (the sizes are in the replies).
      const keyOf = new Map(shown.map(x => [x.m.id, x.k]));
      const fromCust = body.messages.filter(m => m.from === email).slice(0, 5);
      const want = [...new Set(fromCust.concat(body.messages.slice(0, 3)))];
      await Promise.all(want.map(async (m) => {
        try {
          const one = await pipeGet(withKey(keyOf.get(m.id) || repKey), '/mailbox/mailMessages/' + m.id, { include_body: 1 });
          m.text = pipeText(one.data && one.data.body);
          if (m.outside) m.text = stripQuoted(m.text);
        } catch (e) { m.text = ''; }
      }));
    }
    pipeCache.set(ck, { at: Date.now(), body });
    return jsonOk(body);
  } catch (e) {
    return jsonError(e.message, e.status === 401 ? 502 : 502);
  }
}


// -----------------------------------------------------------------------------
// v19: read customer emails with Claude -> a DRAFT order for Create order v2.
// Raw HTTP on purpose: this worker is pasted into the Cloudflare dashboard (no npm/bundler).
// Nothing is written anywhere; the page shows the draft and the person applies/edits it.
// -----------------------------------------------------------------------------
const AI_MODEL = 'claude-opus-5-5';
const AI_SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', 'OSFA'];

function aiSchema(locations, types) {
  const str = { type: 'string' };
  return {
    type: 'object',
    additionalProperties: false,
    required: ['summary', 'lines', 'prints', 'questions'],
    properties: {
      summary: str,
      lines: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['style', 'brand', 'color', 'sizes', 'qty_total', 'womens', 'youth', 'prints', 'notes'],
          properties: {
            style: str, brand: str, color: str, qty_total: { type: 'integer' },
            sizes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['size', 'qty'],
              properties: { size: { type: 'string', enum: AI_SIZES }, qty: { type: 'integer' } } } },
            womens: { type: 'boolean' }, youth: { type: 'boolean' },
            prints: { type: 'array', items: str },
            notes: str,
          },
        },
      },
      prints: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['ref', 'nickname', 'location', 'type', 'colors', 'underbase', 'inks', 'repeat_of', 'print_notes'],
          properties: {
            ref: str, nickname: str,
            location: locations.length ? { type: 'string', enum: locations } : str,
            type: types.length ? { type: 'string', enum: types } : str,
            colors: { type: 'integer' }, underbase: { type: 'boolean' },
            inks: str, repeat_of: str, print_notes: str,
          },
        },
      },
      questions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'ask_customer', 'kind', 'lines', 'prints'],
          properties: {
            text: str, ask_customer: str,
            kind: { type: 'string', enum: ['sizes', 'same_art', 'print_details', 'artwork', 'scope', 'other'] },
            lines: { type: 'array', items: { type: 'integer' } },
            prints: { type: 'array', items: str },
          },
        },
      },
    },
  };
}

const AI_SYSTEM = `You help a screen print shop (Pine) turn a customer's emails into a draft order. Sales will check every field before anything is saved, so be accurate rather than complete: leave a field empty ("" or 0 or []) when the emails don't say it, and put what's unclear in "questions".

- lines: one per garment + color (the same shirt in two colors is two lines). style = the style number as written (e.g. 1717, 5001, BAN1202). brand only if named. sizes only from the newest request, never totals you had to guess; one-size items (hats, bandanas, totes) use OSFA. womens/youth only when stated. prints = the refs of the prints on that line. notes = anything for the proofer that isn't a print (placement tweaks, "same as last year", tags).
- prints: one per distinct artwork + location. ref is your own short label ("P1", "P2") used by lines. nickname = a short name for the art (customer's words). location and type must be from the allowed lists. For screen prints: colors = number of ink colors, underbase true when printing light inks on dark garments or when asked; type "No Base W/B" for light garments, "EZP Base + W/B" when an underbase is needed, "Discharge" only if asked. inks = the ink colors / Pantones named. repeat_of = the Imprint ID from pastImprints when the customer clearly asks for the same art as before, else "". print_notes = size, placement and other press details for that print.
- If an email is a reply chain, the newest message wins. Read the newest request from the customer; older emails about a past order's proofs, invoices or payment are background only.
- currentLines are garments already on the order screen (often copied from a past order for a reorder). When the customer's request is for those same garments, return lines with the same style and color so they get filled, and use repeat_of for their prints instead of describing the art again.
- qty_total = the total pieces asked for on that line (e.g. "75 tees" with no sizes gives 75; sizes given gives their sum); 0 if not said.
- questions: only what is truly still open. If the thread already answers it (the customer or the Pine rep says e.g. "both hats get the same design"), apply it to the lines and prints and do NOT ask. Each question has:
  text = short, for Pine sales; ask_customer = the same question written plainly to the customer (no internal jargon);
  lines = the indexes (0-based, into your lines array) it is about; prints = the print refs it is about;
  kind = "sizes" (no size breakdown, or the customer asked Pine to suggest one), "same_art" (a print probably also goes on other lines: put the print in prints and the lines that might get it in lines), "print_details" (locations, ink colors, Pantones, thread colors), "artwork" (print-ready files not received), "scope" (is something part of this order or a later one), "other".
- summary = one sentence of what the customer wants.`;

async function handleAi(request, env, rest) {
  if (!env.ANTHROPIC_API_KEY) return jsonError('ANTHROPIC_API_KEY is not set on the worker', 500);
  if (!(await pdCallerOk(request))) return jsonError('Send your Airtable token as "Authorization: Bearer ..."', 401);
  if (rest[0] !== 'order-from-email') return jsonError('AI path not allowed', 403);
  let body;
  try { body = await request.json(); } catch (e) { return jsonError('Send JSON', 400); }
  const emails = (Array.isArray(body.emails) ? body.emails : []).slice(0, 6)
    .map(m => ({ from: String(m.from || ''), date: String(m.date || ''), subject: String(m.subject || ''), text: String(m.text || '').slice(0, 8000) }))
    .filter(m => m.text || m.subject);
  if (!emails.length) return jsonError('No email text to read', 400);
  const locations = (Array.isArray(body.locations) ? body.locations : []).map(String).slice(0, 40);
  const types = (Array.isArray(body.types) ? body.types : []).map(String).slice(0, 40);
  const past = (Array.isArray(body.pastImprints) ? body.pastImprints : []).slice(0, 60)
    .map(p => ({ id: String(p.id || ''), nick: String(p.nick || ''), loc: String(p.loc || ''), type: String(p.type || ''), inks: String(p.inks || '') }));
  const current = (Array.isArray(body.currentLines) ? body.currentLines : []).slice(0, 20)
    .map(l => ({ style: String(l.style || ''), color: String(l.color || ''), prints: (Array.isArray(l.prints) ? l.prints : []).map(String).slice(0, 8) }));
  const user = 'Customer: ' + String(body.customer || '') + '\nSales rep: ' + String(body.rep || '') +
    '\n\ncurrentLines (already on screen): ' + JSON.stringify(current) +
    '\n\nAllowed locations: ' + JSON.stringify(locations) + '\nAllowed print types: ' + JSON.stringify(types) +
    '\n\npastImprints (this customer):\n' + JSON.stringify(past) +
    '\n\nEmails, newest first:\n' + emails.map((m, i) => '--- Email ' + (i + 1) + ' · ' + m.date + ' · from ' + m.from + ' · ' + m.subject + '\n' + m.text).join('\n\n');

  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'server-side-fallback-2026-07-01',
    },
    body: JSON.stringify({
      model: AI_MODEL,
      max_tokens: 16000,
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: aiSchema(locations, types) } },
      system: AI_SYSTEM,
      messages: [{ role: 'user', content: user }],
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return jsonError('Claude ' + r.status + ': ' + ((j.error && j.error.message) || 'request failed'), 502);
  if (j.stop_reason === 'refusal') return jsonError('Claude declined to read these emails', 502);
  if (j.stop_reason === 'max_tokens') return jsonError('Draft was too long to finish; try fewer emails', 502);
  const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  let draft;
  try { draft = JSON.parse(text); } catch (e) { return jsonError('Claude answer was not readable JSON', 502); }
  return jsonOk({ ok: true, draft, model: j.model, usage: j.usage });
}


// -----------------------------------------------------------------------------
// v23: GET /proxy/pipedrive/reconnect - Patrick's Pipedrive conditions per customer org, read-only.
// See the v23 notes at the top for where each field comes from and the subrequest budget.
// -----------------------------------------------------------------------------
const RC_ORIGIN = 'https://pineprintshop.github.io';
const RC_CORS = {
  'Access-Control-Allow-Origin': RC_ORIGIN,
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization',
  'Access-Control-Max-Age': '600',
  'Vary': 'Origin',
};
const RC_BASE = 'appJkaLk8DykjsgHR';
const RC_ORDERS = 'tbl8Tf0AeS9gnHOOS';
const RC_PROBE_FIELD = 'fldhS4z28CdGmS1j5';   // Order Status: harmless, only proves the token can read the base
const RC_V1 = 'https://api.pipedrive.com/v1';
const RC_V2 = 'https://api.pipedrive.com/api/v2';
const RC_CACHE_MS = 60 * 60 * 1000;           // finished answer: 1 hour
const RC_STATE_MS = 20 * 60 * 1000;           // a half-finished read older than this starts over
const RC_AUTH_MS = 10 * 60 * 1000;
const RC_BUDGET = 40;                         // Pipedrive calls per request (free plan: 50 subrequests in all)
const RC_CACHE_KEY = 'https://pine-workers.internal/pipedrive-reconnect-v23';
// Field keys and options as of 2026-10-15 (Pipedrive getAccountContext). Used only if the field lists can't be read.
const RC_FALLBACK = {
  workflowKey: '2f26550d7edc8a22440943c7de00bc4c7139288c',   // deal (and lead) field "Enroll in Workflow" (set)
  tierKey: '7c11d4250a7bf5660103564fdca4db1945428fd0',       // organization field "Customer Tier" (enum)
  tiers: { 169: 'Platinum', 170: 'Gold', 171: 'Silver', 172: 'Bronze' },
  workflows: { 143: 'Breweries Drip', 144: 'Bars / Restaurants Drip', 173: 'Coffee Drip', 145: 'Bike Industry Drip',
    146: 'Gym / Martial Arts Drip', 147: 'Band Drip', 148: 'Music Festival Drip', 149: 'Race / Run Drip', 175: '2nd Cold Drip',
    162: 'Inactive Customer', 163: 'Dark Lead', 164: 'Platinum Customer', 165: 'Gold Customer', 166: 'Silver Customer',
    167: 'Bronze Customer', 168: 'Social Media Leads', 176: 'CSU Contact Procurement', 206: 'Reptile Tradeshow Leads', 219: 'Josh Contact Drip' },
};
const rcAuthCache = new Map();   // sha-256(token) -> passedAt (base check)
let rcDone = null;               // {at, body}
let rcState = null;              // the read in progress (see rcNew)
let rcRun = null;                // one step at a time per instance

function rcJson(obj, status) {
  return new Response(JSON.stringify(obj), { status: status || 200, headers: { ...RC_CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

async function rcBaseOk(request) {
  const tok = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!tok) return false;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('rc|' + tok));
  const key = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  const at = rcAuthCache.get(key);
  if (at && Date.now() - at < RC_AUTH_MS) return true;
  const u = `https://api.airtable.com/v0/${RC_BASE}/${RC_ORDERS}?maxRecords=1&pageSize=1&returnFieldsByFieldId=true&fields%5B%5D=${RC_PROBE_FIELD}`;
  const r = await fetch(u, { headers: { Authorization: 'Bearer ' + tok } });
  if (!r.ok) return false;
  rcAuthCache.set(key, Date.now());
  return true;
}

async function rcCacheGet() {
  try {
    if (typeof caches === 'undefined' || !caches.default) return null;
    const r = await caches.default.match(RC_CACHE_KEY);
    if (!r) return null;
    const body = await r.json();
    const at = Date.parse(body.asOf);
    return body && body.ok && Date.now() - at < RC_CACHE_MS ? { at, body } : null;
  } catch (e) { return null; }
}
async function rcCachePut(body) {
  try {
    if (typeof caches === 'undefined' || !caches.default) return;
    await caches.default.put(RC_CACHE_KEY, new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=3600' } }));
  } catch (e) { /* workers.dev / no cache: memory only */ }
}

async function handleReconnect(request, env) {
  const key = env.PIPEDRIVE_RECONNECT_KEY || env.PIPEDRIVE_KEY;
  if (!key) return rcJson({ error: 'PIPEDRIVE_KEY secret is not set on the worker' }, 500);
  if (!(await pdCallerOk(request))) return rcJson({ error: 'Send your Airtable token as "Authorization: Bearer ..."' }, 401);
  if (!(await rcBaseOk(request))) return rcJson({ error: 'This Airtable token can\'t read the Pine base' }, 403);
  if (rcDone && Date.now() - rcDone.at < RC_CACHE_MS) return rcJson({ ...rcDone.body, cached: true });
  const shared = await rcCacheGet();
  if (shared) { rcDone = shared; return rcJson({ ...shared.body, cached: true }); }
  const budget = Math.max(5, Math.min(900, parseInt(env.RECONNECT_BUDGET || '', 10) || RC_BUDGET));
  if (!rcRun) rcRun = rcStep(key, budget).finally(() => { rcRun = null; });
  let out;
  try { out = await rcRun; } catch (e) { return rcJson({ error: e.message || String(e) }, 502); }
  if (out.done) return rcJson(out.body);
  return rcJson({ ok: false, partial: true, progress: out.progress, retryMs: out.retryMs }, 202);
}

function rcNew() {
  return { at: Date.now(), stage: 'fields', f: null, users: {}, cursor: null, start: 0, agg: {}, orgIds: null, orgIdx: 0,
    orgs: {}, actIds: null, actIdx: 0, acts: {}, pages: { deals: 0, leads: 0, orgs: 0, activities: 0 }, notes: [] };
}

async function rcGet(st, key, url, params) {
  const u = new URL(url);
  Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v)); });
  u.searchParams.set('api_token', key);
  for (let tries = 0; ; tries++) {
    if (st.left <= 0) { const e = new Error('budget'); e.budget = true; throw e; }
    st.left--;
    const r = await fetch(u.toString(), { headers: { Accept: 'application/json' } });
    if (r.status === 429) {
      const wait = Math.min(5, Math.max(1, parseInt(r.headers.get('retry-after') || '2', 10) || 2));
      if (tries < 1 && st.left > 0) { await new Promise(res => setTimeout(res, wait * 1000)); continue; }
      const e = new Error('rate'); e.rate = true; e.wait = wait; throw e;
    }
    let j = null;
    try { j = await r.json(); } catch (e) { j = null; }
    if (!r.ok || !j || j.success === false) {
      const e = new Error('Pipedrive ' + u.pathname + ': ' + ((j && (j.error || j.error_info)) || ('HTTP ' + r.status)));
      e.status = r.status; throw e;
    }
    return j;
  }
}

// Set / enum values come as an array of ids, an array of {id,label}, a number, or "162,165".
function rcIds(v) {
  if (v === null || v === undefined || v === '') return [];
  const a = Array.isArray(v) ? v : String(v).split(',');
  return a.map(x => (x && typeof x === 'object') ? (x.id != null ? x.id : x.label) : x).map(x => String(x).trim()).filter(Boolean);
}
function rcDay(v) { const s = String(v || ''); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null; }
function rcMax(a, b) { return !a ? b : !b ? a : (a > b ? a : b); }

async function rcStep(key, budget) {
  if (!rcState || Date.now() - rcState.at > RC_STATE_MS) rcState = rcNew();
  const st = rcState;
  st.left = budget;
  const progress = () => ({ stage: st.stage, pages: { ...st.pages }, orgs: st.orgIds ? st.orgIds.length : null });
  try {
    if (st.stage === 'fields') {
      const f = { workflowKey: RC_FALLBACK.workflowKey, tierKey: RC_FALLBACK.tierKey, tiers: { ...RC_FALLBACK.tiers }, workflows: { ...RC_FALLBACK.workflows } };
      const opts = o => { const m = {}; (o || []).forEach(x => { m[String(x.id)] = x.label; }); return m; };
      try {
        const df = await rcGet(st, key, RC_V1 + '/dealFields', { limit: 500 });
        const w = (df.data || []).find(x => /^enroll in workflow$/i.test(String(x.name || '').trim()));
        if (w) { f.workflowKey = w.key; f.workflows = opts(w.options); }
      } catch (e) { if (e.budget || e.rate) throw e; st.notes.push('deal fields not readable; using the Oct 15 workflow key'); }
      try {
        const of = await rcGet(st, key, RC_V1 + '/organizationFields', { limit: 500 });
        const t = (of.data || []).find(x => /^customer tier$/i.test(String(x.name || '').trim()));
        if (t) { f.tierKey = t.key; f.tiers = opts(t.options); }
      } catch (e) { if (e.budget || e.rate) throw e; st.notes.push('organization fields not readable; using the Oct 15 tier key'); }
      const us = await rcGet(st, key, RC_V1 + '/users');
      (us.data || []).forEach(u => { st.users[String(u.id)] = String(u.name || '').trim(); });
      st.f = f; st.stage = 'deals'; st.cursor = null;
    }
    if (st.stage === 'deals') {
      for (;;) {
        const j = await rcGet(st, key, RC_V2 + '/deals', { limit: 500, cursor: st.cursor, custom_fields: st.f.workflowKey, include_fields: 'last_outgoing_mail_time' });
        st.pages.deals++;
        (j.data || []).forEach(d => {
          const org = d.org_id && typeof d.org_id === 'object' ? d.org_id.value || d.org_id.id : d.org_id;
          if (!org || d.is_deleted) return;
          const a = st.agg[org] || (st.agg[org] = { won: 0, wf: {}, mail: null });
          if (d.status === 'won') a.won++;
          rcIds((d.custom_fields || {})[st.f.workflowKey]).forEach(id => { a.wf[st.f.workflows[id] || id] = 1; });
          a.mail = rcMax(a.mail, rcDay(d.last_outgoing_mail_time));
        });
        st.cursor = (j.additional_data && j.additional_data.next_cursor) || null;
        if (!st.cursor) break;
      }
      st.stage = 'leads'; st.start = 0;
    }
    if (st.stage === 'leads') {
      try {
        for (;;) {
          const j = await rcGet(st, key, RC_V1 + '/leads', { limit: 500, start: st.start });
          st.pages.leads++;
          (j.data || []).forEach(l => {
            const org = l.organization_id;
            if (!org) return;
            const v = l[st.f.workflowKey] !== undefined ? l[st.f.workflowKey] : (l.custom_fields || {})[st.f.workflowKey];
            const ids = rcIds(v);
            if (!ids.length) return;
            const a = st.agg[org] || (st.agg[org] = { won: 0, wf: {}, mail: null });
            ids.forEach(id => { a.wf[st.f.workflows[id] || id] = 1; });
          });
          const pg = j.additional_data && j.additional_data.pagination;
          if (!pg || !pg.more_items_in_collection || !(j.data || []).length) break;
          st.start = pg.next_start != null ? pg.next_start : st.start + (j.data || []).length;
        }
      } catch (e) { if (e.budget || e.rate) throw e; st.notes.push('leads not readable (' + e.message + '); workflows come from deals only'); }
      st.stage = 'orgs'; st.orgIds = Object.keys(st.agg).filter(id => st.agg[id].won > 0); st.orgIdx = 0;
    }
    if (st.stage === 'orgs') {
      while (st.orgIdx < st.orgIds.length) {
        const ids = st.orgIds.slice(st.orgIdx, st.orgIdx + 100);
        const j = await rcGet(st, key, RC_V2 + '/organizations', { ids: ids.join(','), limit: 100, include_fields: 'won_deals_count,last_activity_id', custom_fields: st.f.tierKey });
        st.pages.orgs++;
        (j.data || []).forEach(o => { if (!o || o.is_deleted) return; st.orgs[o.id] = o; });
        st.orgIdx += ids.length;
      }
      st.stage = 'activities';
      st.actIds = [...new Set(Object.values(st.orgs).map(o => o.last_activity_id).filter(Boolean).map(String))]; st.actIdx = 0;
    }
    if (st.stage === 'activities') {
      try {
        while (st.actIdx < st.actIds.length) {
          const ids = st.actIds.slice(st.actIdx, st.actIdx + 100);
          const j = await rcGet(st, key, RC_V2 + '/activities', { ids: ids.join(','), limit: 100 });
          st.pages.activities++;
          (j.data || []).forEach(a => { if (a && a.id) st.acts[a.id] = rcDay(a.due_date) || rcDay(a.marked_as_done_time) || rcDay(a.update_time); });
          st.actIdx += ids.length;
        }
      } catch (e) { if (e.budget || e.rate) throw e; st.notes.push('activities not readable (' + e.message + '); no last activity dates'); }
      st.stage = 'done';
    }
    // Assemble. Only orgs with a won deal; dates and labels only (no contact details).
    const orgs = Object.values(st.orgs).filter(o => (o.won_deals_count == null ? st.agg[o.id].won : o.won_deals_count) > 0).map(o => {
      const a = st.agg[o.id] || { wf: {}, mail: null };
      const ownerId = o.owner_id && typeof o.owner_id === 'object' ? o.owner_id.id || o.owner_id.value : o.owner_id;
      const tierId = rcIds((o.custom_fields || {})[st.f.tierKey])[0];
      return {
        id: o.id, name: String(o.name || '').trim(), owner: st.users[String(ownerId)] || '',
        lastActivity: o.last_activity_id ? (st.acts[o.last_activity_id] || null) : null,
        lastEmailSent: a.mail || null,
        tier: tierId ? (st.f.tiers[tierId] || tierId) : null,
        workflows: Object.keys(a.wf).sort(),
      };
    }).sort((x, y) => x.name.localeCompare(y.name));
    const body = { ok: true, asOf: new Date().toISOString(), orgs,
      counts: { orgs: orgs.length, dealPages: st.pages.deals, leadPages: st.pages.leads, orgBatches: st.pages.orgs, activityBatches: st.pages.activities },
      notes: st.notes };
    rcDone = { at: Date.now(), body };
    rcState = null;
    await rcCachePut(body);
    return { done: true, body };
  } catch (e) {
    if (e.budget) return { done: false, progress: progress(), retryMs: 300 };
    if (e.rate) return { done: false, progress: progress(), retryMs: (e.wait || 2) * 1000 };
    throw e;
  }
}


// -----------------------------------------------------------------------------
// v25: Google Drive (service account, shared drive only). See the v25 notes at the top.
// -----------------------------------------------------------------------------
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const DRIVE_MAX_BYTES = 25 * 1024 * 1024;        // uploads (held in memory)
const DRIVE_FILE_MAX_BYTES = 200 * 1024 * 1024;  // v30: downloads (streamed)
let driveTok = null;   // {token, exp, key}   v26: tied to the key, so a changed GOOGLE_SA_KEY signs in again

function driveErr(message, status, code, extra) {
  return new Response(JSON.stringify(Object.assign({ error: message, code }, extra || {})), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
}
function b64url(bytes) {
  let s = ''; const a = bytes instanceof Uint8Array ? bytes : new TextEncoder().encode(bytes);
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
// v26: the service account's email (not secret), or '' when the key can't be read
function driveAccount(env) {
  try { const k = JSON.parse(env.GOOGLE_SA_KEY); return (k && typeof k.client_email === 'string') ? k.client_email : ''; } catch (e) { return ''; }
}
// v26: every failure here is a sign-in failure (e.signin). Messages are our own words or Google's reason, never the key.
function signinFail(why) { const e = new Error('Google sign-in failed: ' + why); e.signin = true; return e; }
async function driveToken(env) {
  if (driveTok && driveTok.key === env.GOOGLE_SA_KEY && Date.now() < driveTok.exp - 60000) return driveTok.token;
  let key; try { key = JSON.parse(env.GOOGLE_SA_KEY); } catch (e) { throw signinFail('GOOGLE_SA_KEY is not valid JSON (paste the whole key file)'); }
  if (!key || typeof key !== 'object') throw signinFail('GOOGLE_SA_KEY is not a service account key file');
  if (!key.client_email) throw signinFail('GOOGLE_SA_KEY has no client_email (paste the whole key file)');
  if (!key.private_key) throw signinFail('GOOGLE_SA_KEY has no private_key (paste the whole key file)');
  let pk;
  try {
    const pem = String(key.private_key).replace(/-----[^-]+-----/g, '').replace(/\\n/g, '').replace(/\s+/g, '');
    const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
    pk = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  } catch (e) { throw signinFail('the private_key in GOOGLE_SA_KEY can\'t be read (paste the whole key file again)'); }
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ iss: key.client_email, scope: 'https://www.googleapis.com/auth/drive', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pk, new TextEncoder().encode(head + '.' + body)));
  let r;
  try {
    r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + body + '.' + b64url(sig) });
  } catch (e) { throw signinFail('Google\'s sign-in server didn\'t answer'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    const why = [j.error, j.error_description].filter(x => typeof x === 'string' && x).join(': ').slice(0, 300);
    throw signinFail(why || ('HTTP ' + r.status));
  }
  driveTok = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000, key: env.GOOGLE_SA_KEY };
  return driveTok.token;
}
// v27: GOOGLE_DRIVE_ID may be pasted with spaces, a line break or as the whole Drive address; use just the ID.
function sharedDriveId(env) { const raw = String(env.GOOGLE_DRIVE_ID || '').trim(); return driveId(raw) || raw.replace(/[?#].*$/, ''); }
// a safe hint of the ID in use (first 3 + last 3 characters and the length), so a wrong paste is easy to spot
function driveIdHint(env) { const v = sharedDriveId(env); return v ? v.slice(0, 3) + '…' + v.slice(-3) + ' (' + v.length + ' characters)' : 'none'; }
function driveId(v) {
  v = String(v || '').trim();
  const m = v.match(/\/folders\/([A-Za-z0-9_-]{10,})/) || v.match(/[?&]id=([A-Za-z0-9_-]{10,})/) || v.match(/\/d\/([A-Za-z0-9_-]{10,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{10,}$/.test(v) ? v : '';
}
// v26: noAllDrives = don't add supportsAllDrives (drives.get doesn't take it)
async function driveGet(env, path, noAllDrives) {
  const tok = await driveToken(env);
  const r = await fetch(DRIVE_API + path + (noAllDrives ? '' : (path.includes('?') ? '&' : '?') + 'supportsAllDrives=true'), { headers: { Authorization: 'Bearer ' + tok } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.message) || ('Drive ' + r.status)); e.status = r.status; throw e; }
  return j;
}
const DRIVE_NO_ACCESS = 'Pine\'s Drive connection can\'t open this folder — share it (or the shared drive) with the service account';
// v26: one place that turns a Google failure into a clear {error, code}. what = 'folder' | 'drive'
function driveFail(env, e, what) {
  const account = driveAccount(env), extra = account ? { account } : {};
  if (e && e.signin) return driveErr(String(e.message).slice(0, 400), 502, 'drive_signin_failed', extra);
  const st = e && e.status;
  if (what === 'drive' && st === 404) return driveErr('Check GOOGLE_DRIVE_ID is the shared drive\'s ID (starts 0A) and the service account is a member. ID in use: ' + driveIdHint(env), 404, 'drive_not_found', extra);
  if (st === 404) return driveErr('Folder not found (or not shared with Pine\'s Drive connection)', 404, 'folder_not_found', extra);
  if (st === 403) return driveErr(what === 'drive' ? 'Pine\'s Drive connection can\'t open the shared drive — add the service account as a member' : DRIVE_NO_ACCESS, 403, 'no_access', extra);
  return driveErr('Google Drive error: ' + String((e && e.message) || e).slice(0, 300), 502, 'drive_error', extra);
}
// The item must live in Pine's shared drive (GOOGLE_DRIVE_ID when set; otherwise any shared drive the account can see).
// v51: one named subfolder (only "Production Files") inside a shared-drive folder; an existing one is handed back
const MKDIR_OK = /^production files$/i;
async function driveMkdir(env, params) {
  const id = driveId(params.get('parent')), name = String(params.get('name') || '').trim();
  if (!id) return driveErr('Pass ?parent=<folder id>', 400, 'bad_folder');
  if (!MKDIR_OK.test(name)) return driveErr('Only a "Production Files" folder can be made here', 400, 'bad_name');
  const c = await driveCheck(env, id, true); if (c.err) return c.err;
  const q = encodeURIComponent("'" + id + "' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false");
  const j = await driveGet(env, '/files?q=' + q + '&includeItemsFromAllDrives=true&corpora=allDrives&pageSize=100&fields=files(id,name)');
  const hit = (j.files || []).find(f => MKDIR_OK.test(String(f.name || '').trim()));
  if (hit) return jsonOk({ ok: true, exists: true, folder: { id: hit.id, name: hit.name }, made: 0 });
  const tok = await driveToken(env);
  const r = await fetch(DRIVE_API + '/files?supportsAllDrives=true&fields=id,name', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Production Files', mimeType: 'application/vnd.google-apps.folder', parents: [id] }) });
  const k = await r.json().catch(() => ({}));
  if (!r.ok) return driveErr((k.error && k.error.message) || ('Drive ' + r.status), r.status === 403 ? 403 : 502, 'mkdir_failed');
  return jsonOk({ ok: true, exists: false, folder: { id: k.id, name: k.name }, made: 1 });
}
async function driveCheck(env, id, wantFolder, moreFields) {   // v28: moreFields (e.g. ',size') only for drive/file
  let m;
  try { m = await driveGet(env, '/files/' + encodeURIComponent(id) + '?fields=id,name,mimeType,driveId,webViewLink,thumbnailLink,trashed' + (moreFields || '')); }
  catch (e) { return { err: driveFail(env, e, 'folder') }; }
  if (!m.driveId || (sharedDriveId(env) && m.driveId !== sharedDriveId(env))) return { err: driveErr('That folder isn\'t in Pine\'s shared drive', 403, 'not_in_shared_drive') };
  if (m.trashed) return { err: driveErr('That folder is in the trash', 404, 'folder_not_found') };
  if (wantFolder && m.mimeType !== 'application/vnd.google-apps.folder') return { err: driveErr('That link is a file, not a folder', 400, 'not_a_folder') };
  return { meta: m };
}
const DRIVE_ID_MISSING = 'GOOGLE_DRIVE_ID isn\'t set on the worker (the shared drive\'s ID, starts 0A)';
// v26: GET drive/status - sign in, then read the shared drive
async function driveStatus(env) {
  const account = driveAccount(env);
  try { await driveToken(env); } catch (e) { return driveFail(env, e, 'drive'); }
  if (!sharedDriveId(env)) return driveErr(DRIVE_ID_MISSING, 503, 'drive_id_missing', account ? { account } : {});
  let d;
  try { d = await driveGet(env, '/drives/' + encodeURIComponent(sharedDriveId(env)) + '?fields=id,name&useDomainAdminAccess=false', true); }
  catch (e) { return driveFail(env, e, 'drive'); }
  return jsonOk({ ok: true, drive: { name: d.name || '' }, account });
}
// v38: how much a folder name looks like the order's own folder: 0 "11131 - Lydia Cruz" / "10940 Lunar Outpost",
// 1 anything else with the number ("PO11029", "V2 11029 …"), 2 an imprint folder inside an order ("11131-B", "11131 B")
function orderRank(name, order) {
  const n = String(name || '').trim();
  if (new RegExp('^' + order + '\\s*-?\\s*[A-Za-z]{1,2}$').test(n)) return 2;
  if (new RegExp('^' + order + '(\\s+-\\s+|\\s+)\\S').test(n)) return 0;
  return 1;
}
// v56: GET drive/dst - the .DST stitch files in the shared drive and the order / imprint each one belongs to
// v58: built in the background and kept in KV (dst:index, dst:folders); the route answers from KV
async function dstBuild(env, prev, since) {
  const files = []; let token = '', pages = 0;
  do {
    const q = encodeURIComponent("name contains 'dst' and mimeType != 'application/vnd.google-apps.folder' and trashed=false" + (since ? " and modifiedTime > '" + since + "'" : ''));
    const j = await driveGet(env, '/files?q=' + q + '&corpora=drive&driveId=' + encodeURIComponent(sharedDriveId(env))
      + '&includeItemsFromAllDrives=true&pageSize=1000&orderBy=modifiedTime%20desc&fields=nextPageToken,files(id,name,parents,webViewLink,modifiedTime)'
      + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
    (j.files || []).forEach(f => { if (/\.dst$/i.test(String(f.name || ''))) files.push(f); });
    token = j.nextPageToken || ''; pages++;
  } while (token && pages < 6);
  let meta = {};   // folder id -> {name, parents, webViewLink}; kept between runs so an update reads only new folders
  if (env.PINE_KV) { try { meta = JSON.parse((await env.PINE_KV.get('dst:folders')) || '{}') || {}; } catch (e) { meta = {}; } }
  let metaDirty = false;
  async function folder(id) { if (!id) return null; if (meta[id] !== undefined) return meta[id];
    meta[id] = null; try { const m = await driveGet(env, '/files/' + encodeURIComponent(id) + '?fields=id,name,parents,webViewLink'); meta[id] = { name: m.name, parents: m.parents || [], webViewLink: m.webViewLink }; metaDirty = true; } catch (e) {} return meta[id]; }
  async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k]); } })); }
  let reads = 0;   // Cloudflare caps sub-requests per request: read folders only until the order is known, at most 700
  const found = [];
  await pool(files, 8, async f => {
    let order = '', imprint = '', home = null;
    const take = nm => { nm = String(nm || '');
      const im = nm.match(/(?:^|[^0-9])(\d{4,6})-([A-Z]{1,2})(?![A-Za-z0-9])/); if (im && !imprint) { imprint = im[1] + '-' + im[2]; if (!order) order = im[1]; }
      const om = nm.match(/^\s*(\d{4,6})(?![0-9])/); if (om && !order) order = om[1]; };
    let cur = (f.parents || [])[0], emb = false, client = false;
    for (let d = 0; d < 3 && cur && !(order && (emb || imprint)); d++) {
      const known = meta[cur] !== undefined; if (!known && reads >= 700) break; if (!known) reads++;
      const m = await folder(cur); if (!m) break; if (!home) home = m;
      const nm = String(m.name || ''); if (/^\s*embroidery\b/i.test(nm)) emb = true; if (/client\s*provided/i.test(nm)) client = true;
      take(nm); cur = (m.parents || [])[0]; }
    if (client || !(emb || imprint)) return;   // v57: only our stitch files (Embroidery), never the customer's originals
    if (!order) { const fm = String(f.name || '').match(/(?:^|[^0-9])(\d{4,6})(?:-([A-Z]{1,2}))?(?![0-9])/); if (fm) { order = fm[1]; if (fm[2] && !imprint) imprint = fm[1] + '-' + fm[2]; } }
    found.push({ id: f.id, name: f.name, url: f.webViewLink, modified: f.modifiedTime, order, imprint,
      folder: home ? home.name : '', folderUrl: home ? home.webViewLink : '' });
  });
  // an update merges into the saved list (a file seen again replaces its old entry)
  const byId = {}; if (since && prev && prev.files) prev.files.forEach(x => { byId[x.id] = x; }); found.forEach(x => { byId[x.id] = x; });
  const outFiles = Object.values(byId).sort((a, b) => String(b.modified || '').localeCompare(String(a.modified || '')));
  const orders = {}; outFiles.forEach(f => { if (f.order) orders[f.order] = (orders[f.order] || 0) + 1; });
  const now = new Date().toISOString();
  const body = { ok: true, at: now, full: since ? (prev && prev.full) || now : now, files: outFiles, orders, more: !!token || reads >= 700 };
  if (env.PINE_KV) {
    try { await env.PINE_KV.put('dst:index', JSON.stringify(body)); } catch (e) { console.log('[pine-drive] dst index not saved', e && e.message); }
    if (metaDirty) { try { await env.PINE_KV.put('dst:folders', JSON.stringify(meta)); } catch (e) {} }
  }
  console.log(`[pine-drive] dst ${since ? 'update' : 'full'}: ${found.length} new/changed, ${outFiles.length} files, ${Object.keys(orders).length} orders, ${reads} folder reads`);
  return body;
}
async function dstSaved(env) { if (!env.PINE_KV) return null; try { return JSON.parse((await env.PINE_KV.get('dst:index')) || 'null'); } catch (e) { return null; } }
// the cron: an update since the last run (a minute's overlap), or the whole list when none / older than a day
async function dstSweep(env) {
  if (!env.GOOGLE_SA_KEY || !sharedDriveId(env)) return 'skipped';
  const prev = await dstSaved(env);
  const fullDue = !prev || !prev.full || Date.now() - Date.parse(prev.full) > 24 * 3600 * 1000;
  const since = fullDue ? '' : new Date(Date.parse(prev.at) - 60 * 1000).toISOString();
  const r = await dstBuild(env, prev, since);
  return (since ? 'update' : 'full') + ' ' + r.files.length;
}
async function driveDst(env, params) {
  if (!sharedDriveId(env)) return driveErr(DRIVE_ID_MISSING, 503, 'drive_id_missing');
  try {
    const prev = await dstSaved(env);
    if (prev && params.get('fresh') !== '1') return jsonOk(Object.assign({}, prev, { cached: true }));
    const since = prev && prev.at ? new Date(Date.parse(prev.at) - 60 * 1000).toISOString() : '';
    return jsonOk(await dstBuild(env, prev, since));
  } catch (e) { return driveFail(env, e, 'drive'); }
}

// v26: GET drive/search?order=11029 - the order's folder(s) in the shared drive, the number standing alone in the name
async function driveSearch(env, params) {
  const order = String(params.get('order') || '').trim();
  if (!/^\d{3,7}$/.test(order)) return driveErr('Pass ?order=<Pine order number> (3 to 7 digits)', 400, 'bad_order');
  if (!sharedDriveId(env)) return driveErr(DRIVE_ID_MISSING, 503, 'drive_id_missing');
  const q = encodeURIComponent("mimeType='application/vnd.google-apps.folder' and name contains '" + order + "' and trashed=false");
  let j;
  try {
    j = await driveGet(env, '/files?q=' + q + '&corpora=drive&driveId=' + encodeURIComponent(sharedDriveId(env))
      + '&includeItemsFromAllDrives=true&pageSize=100&orderBy=modifiedTime%20desc&fields=files(id,name,webViewLink,modifiedTime)');
  } catch (e) { return driveFail(env, e, 'folder'); }
  const alone = new RegExp('(^|[^0-9])' + order + '(?![0-9])');   // like \b11029\b, but "PO11029" counts too; 110290 doesn't
  const folders = (j.files || []).filter(f => alone.test(String(f.name || '')))
    .sort((a, b) => orderRank(a.name, order) - orderRank(b.name, order) || String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || '')))   // v38: the order's own folder first
    .slice(0, 10).map(f => ({ id: f.id, name: f.name, webViewLink: f.webViewLink, modifiedTime: f.modifiedTime }));
  return jsonOk({ ok: true, folders });
}

// v40: the reps' Pipedrive Drive folders, where each signed PandaDoc lands ("11139 | <customer>.pdf").
// Read-only; only these folders. SIGNED_FOLDERS ("Chris:1Yx…,Patrick:1UP…") replaces the defaults.
const SIGNED_DEFAULT = [{ label: 'Chris', id: '1YxDfnUUoYDDEMkQqzJtKq9XIddndXWcD' }, { label: 'Patrick', id: '1UPMct3fRUQky2AjZZxlbyrAaPPGs4o79' }];
function signedFolders(env) {
  const raw = String(env.SIGNED_FOLDERS || '').trim(); if (!raw) return SIGNED_DEFAULT;
  const out = raw.split(/[,\n]+/).map(x => x.trim()).filter(Boolean).map((x, i) => {
    const m = x.match(/^([^:\/]+):(?!\/\/)\s*(.+)$/), label = m ? m[1].trim() : 'Folder ' + (i + 1), id = driveId(m ? m[2] : x);   // "Chris: <id or link>" or just the id / link
    return id ? { label, id } : null; }).filter(Boolean);
  return out.length ? out : SIGNED_DEFAULT;
}
const SIGNED_MAX = 25 * 1024 * 1024;
async function driveSigned(env, sub, params) {
  const folders = signedFolders(env), account = driveAccount(env);
  try { await driveToken(env); } catch (e) { return driveFail(env, e, 'folder'); }
  if (sub === 'status') {
    const out = [];
    for (const f of folders) {
      try {
        const m = await driveGet(env, '/files/' + encodeURIComponent(f.id) + '?fields=id,name,mimeType,trashed');
        if (m.trashed || m.mimeType !== 'application/vnd.google-apps.folder') { out.push({ id: f.id, label: f.label, ok: false, code: 'folder_not_found', error: 'Not a folder (or in the trash)' }); continue; }
        const q = encodeURIComponent("'" + f.id + "' in parents and trashed=false and mimeType='application/pdf'");
        const j = await driveGet(env, '/files?q=' + q + '&includeItemsFromAllDrives=true&corpora=allDrives&pageSize=5&orderBy=modifiedTime%20desc&fields=files(name,modifiedTime)');
        const fs = j.files || [];
        out.push({ id: f.id, label: f.label, ok: true, name: m.name, recent: fs.map(x => ({ name: x.name, modifiedTime: x.modifiedTime })), newest: fs[0] ? { name: fs[0].name, modifiedTime: fs[0].modifiedTime } : null });
      } catch (e) {
        if (e && e.signin) return driveFail(env, e, 'folder');
        const st = e && e.status;
        out.push({ id: f.id, label: f.label, ok: false, code: st === 404 ? 'folder_not_found' : st === 403 ? 'no_access' : 'drive_error',
          error: st === 404 || st === 403 ? 'Not shared with ' + (account || 'the service account') + ' yet (share the folder with it as Viewer)' : 'Google Drive error: ' + String((e && e.message) || e).slice(0, 200) });
      }
    }
    return jsonOk({ ok: out.some(f => f.ok), account, folders: out });
  }
  if (sub === 'file') {
    const id = driveId(params.get('id'));
    if (!id) return driveErr('Pass ?id=<file id>', 400, 'bad_file');
    let m;
    try { m = await driveGet(env, '/files/' + encodeURIComponent(id) + '?fields=id,name,mimeType,parents,size,trashed'); }
    catch (e) { return driveFail(env, e, 'folder'); }
    const ids = folders.map(f => f.id);
    if (m.trashed || !(m.parents || []).some(p => ids.includes(p))) return driveErr('That file isn\'t in a sales folder', 403, 'not_signed_folder');
    if (m.mimeType !== 'application/pdf') return driveErr('Only the signed PDFs', 400, 'not_pdf');
    if (m.size && +m.size > SIGNED_MAX) return driveErr('That PDF is over 25 MB', 413, 'too_big');
    const tok = await driveToken(env);
    const r = await fetch(DRIVE_API + '/files/' + encodeURIComponent(id) + '?alt=media&supportsAllDrives=true', { headers: { Authorization: 'Bearer ' + tok } });
    if (!r.ok) return driveErr('Google Drive error: HTTP ' + r.status, 502, 'drive_error');
    const h = new Headers(CORS_HEADERS); h.set('Content-Type', 'application/pdf'); h.set('Cache-Control', 'private, max-age=300');
    h.set('Content-Disposition', 'inline; filename="' + String(m.name || 'signed.pdf').replace(/["\\\r\n]/g, '') + '"');
    return new Response(r.body, { status: 200, headers: h });
  }
  if (sub === '') {
    const order = String(params.get('order') || '').trim();
    if (!/^\d{3,7}$/.test(order)) return driveErr('Pass ?order=<Pine order number> (3 to 7 digits)', 400, 'bad_order');
    const starts = new RegExp('^\\s*#?' + order + '(?![0-9])'), files = [], errors = [];
    for (const f of folders) {
      try {
        const q = encodeURIComponent("'" + f.id + "' in parents and trashed=false and mimeType='application/pdf' and name contains '" + order + "'");
        const j = await driveGet(env, '/files?q=' + q + '&includeItemsFromAllDrives=true&corpora=allDrives&pageSize=50&orderBy=modifiedTime%20desc&fields=files(id,name,modifiedTime,size,webViewLink)');
        (j.files || []).filter(x => starts.test(String(x.name || ''))).forEach(x => files.push({ id: x.id, name: x.name, modifiedTime: x.modifiedTime, size: x.size ? +x.size : null, folder: f.label, webViewLink: x.webViewLink }));
      } catch (e) { if (e && e.signin) return driveFail(env, e, 'folder'); errors.push({ label: f.label, code: e && e.status === 403 || e && e.status === 404 ? 'no_access' : 'drive_error' }); }
    }
    files.sort((a, b) => String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || '')));
    return jsonOk({ ok: true, order, files, errors });
  }
  return driveErr('Unknown signed route', 404, 'bad_route');
}

// v53: signed packets from the reps' Drive folders onto their orders (Signed Packet, Signed At). No PandaDoc calls.
// Never overwrites: only orders whose Signed Packet is empty, and Signed At only when it's empty.
const SGD_LINK_MS = 2 * 24 * 3600 * 1000;
const SGD_NAME = /^\s*#?(\d{4,6})\s*\|/;   // "11139 | Customer.pdf": the leading order number, then the pipe (not 111390, not "PO 11139")
const SGD_DEFAULTS = { budget: 10, max: 3, days: 30 };
async function sgdHmac(env, msg) {
  const secret = env.SIGNED_LINK_KEY || env.GOOGLE_SA_KEY || '';
  if (!secret) throw new Error('no link key');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('pine-drive-signed-v1|' + secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}
async function sgdLink(env, id) {
  const exp = Date.now() + SGD_LINK_MS;
  return `${SG_SELF}/drive/signedlink/${encodeURIComponent(id)}?exp=${exp}&sig=${await sgdHmac(env, id + '|' + exp)}`;
}
function sgdSame(a, b) { if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }
// GET /proxy/drive/signedlink/<id>?exp=&sig= : Airtable's fetcher has no token, so the link itself is the key, for this file only
async function sgServeDrive(request, env, id) {
  const q = new URL(request.url).searchParams, exp = +q.get('exp') || 0, sig = String(q.get('sig') || '');
  try { id = decodeURIComponent(id); } catch (e) { id = ''; }
  if (!/^[A-Za-z0-9_-]{10,100}$/.test(id)) return jsonError('Bad file id', 400);
  if (!env.GOOGLE_SA_KEY) return jsonError('Google Drive isn\'t connected on the worker', 503);
  if (!exp || exp < Date.now() || exp > Date.now() + SGD_LINK_MS + 60000) return jsonError('Link expired', 403);
  if (sig.length !== 40 || !sgdSame(sig, await sgdHmac(env, id + '|' + exp))) return jsonError('Bad signature', 403);
  let m;
  try { m = await driveGet(env, '/files/' + encodeURIComponent(id) + '?fields=id,name,mimeType,parents,size,trashed'); }
  catch (e) { return jsonError(e && e.status === 404 ? 'Not found' : 'Google Drive error', e && e.status === 404 ? 404 : 502); }
  const ids = signedFolders(env).map(f => f.id);
  if (m.trashed || !(m.parents || []).some(p => ids.includes(p)) || m.mimeType !== 'application/pdf') return jsonError('Not a signed PDF', 403);
  if (m.size && +m.size > SIGNED_MAX) return jsonError('That PDF is over 25 MB', 413);
  const tok = await driveToken(env);
  const r = await fetch(DRIVE_API + '/files/' + encodeURIComponent(id) + '?alt=media&supportsAllDrives=true', { headers: { Authorization: 'Bearer ' + tok } });
  if (!r.ok) return jsonError('Google Drive error: HTTP ' + r.status, r.status === 429 ? 503 : 502);
  const num = (String(m.name || '').match(SGD_NAME) || [])[1] || 'order';
  return new Response(r.body, { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/pdf', 'Cache-Control': 'private, max-age=600',
    'Content-Disposition': 'inline; filename="' + num + ' signed (drive).pdf"' } });   // the order number only, never the customer's name
}
function sgdOpts(env) {
  const n = (v, d, lo, hi) => { const x = parseInt(v, 10); return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d; };
  return { budget: n(env.SIGNED_SWEEP_BUDGET, SGD_DEFAULTS.budget, 6, 900), max: n(env.SIGNED_SWEEP_MAX, SGD_DEFAULTS.max, 1, 10), days: n(env.SIGNED_SWEEP_DAYS, SGD_DEFAULTS.days, 1, 120) };
}
// The cron (and, dry, the packets report): newest signed PDF per order -> empty Signed Packets, a few a run, within its budget.
async function signedPacketSweep(env, tok, opts) {
  opts = opts || {}; const o = sgdOpts(env), dry = !!opts.dry, st = { n: 0 };
  const repl = !/^(0|false|no|off)$/i.test(String(env.SIGNED_REPLACE_PANDADOC || '').trim());   // on unless SIGNED_REPLACE_PANDADOC=0
  const out = { ok: true, dry, files: 0, orders: 0, attached: [], has: 0, finished: 0, tooBig: [], later: 0, errors: [], calls: 0 };
  const spend = k => { if (st.n + k > o.budget) return false; st.n += k; return true; };
  // 1. the sales folders: PDFs made in the last N days, newest per order number
  spend(1); await driveToken(env);   // Google sign-in (counted even when cached)
  const since = new Date(Date.now() - o.days * 864e5).toISOString().replace(/\.\d+Z$/, 'Z'), byNum = {};
  for (const f of signedFolders(env)) {
    let page = '', k = 0;
    do {
      if (!spend(1)) { out.errors.push(f.label + ': out of calls'); break; }
      const q = encodeURIComponent("'" + f.id + "' in parents and trashed=false and mimeType='application/pdf' and createdTime > '" + since + "'");
      let j;
      try { j = await driveGet(env, '/files?q=' + q + '&includeItemsFromAllDrives=true&corpora=allDrives&pageSize=100&orderBy=createdTime%20desc'
        + '&fields=nextPageToken,files(id,name,createdTime,modifiedTime,size)' + (page ? '&pageToken=' + encodeURIComponent(page) : '')); }
      catch (e) { if (e && e.signin) throw e; out.errors.push(f.label + ': ' + (e && (e.status === 403 || e.status === 404) ? 'not shared' : 'Drive error')); break; }
      for (const x of j.files || []) {
        out.files++;
        const m = String(x.name || '').match(SGD_NAME); if (!m) continue;
        const num = +m[1], when = x.createdTime || x.modifiedTime || '', t = Date.parse(when) || 0;
        if (!byNum[num] || t > byNum[num].t) byNum[num] = { id: x.id, t, created: when, size: x.size ? +x.size : null, folder: f.label };   // signed again: the newest
      }
      page = j.nextPageToken || ''; k++;
    } while (page && k < 2);
  }
  const nums = Object.keys(byNum).map(Number).sort((a, b) => byNum[b].t - byNum[a].t);   // the most recently signed first
  out.orders = nums.length;
  if (!nums.length) return sgdDone(env, out, st, dry);
  // 2. Airtable: those orders, unless finished
  const recs = [];
  for (let i = 0; i < nums.length; i += 40) {
    if (st.n + 3 > o.budget) { out.later += nums.length - i; break; }   // keep 1 for the write and 1 for the log
    const part = nums.slice(i, i + 40);
    const fm = `AND(OR(${part.map(n => `{Invoice / Order Number}=${n}`).join(',')}),NOT(OR(${SG_DONE.map(x => `{Order Status}='${x.replace(/'/g, "\\'")}'`).join(',')})))`;
    spend(1);
    const r = await fetch(`https://api.airtable.com/v0/${SG_BASE}/${SG_ORDERS}?returnFieldsByFieldId=true&pageSize=100&filterByFormula=${encodeURIComponent(fm)}`
      + [SG_F.num, SG_F.packet, SG_F.signedAt].map(x => '&fields%5B%5D=' + x).join(''), { headers: { Authorization: 'Bearer ' + tok } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error('Airtable ' + r.status + ' ' + JSON.stringify(j.error || j).slice(0, 160));
    recs.push(...(j.records || []));
  }
  const open = new Set(recs.map(r => +r.fields[SG_F.num]));
  out.finished = nums.filter(n => !open.has(n)).length;   // finished orders, or not an order number
  // 3. empty Signed Packets get the newest PDF; never one that has a file
  const writes = [];
  for (const n of nums) for (const r of recs.filter(x => +x.fields[SG_F.num] === n)) {
    const pk = r.fields[SG_F.packet];
    const swap = repl && Array.isArray(pk) && pk.length === 1 && new RegExp('^' + n + ' signed( \\(completed\\))?\\.pdf$').test(pk[0].filename || '');   // the old PandaDoc sweep's own file names only
    if (Array.isArray(pk) && pk.length && !swap) { out.has++; continue; }
    const d = byNum[n];
    if (d.size && d.size > SIGNED_MAX) { out.tooBig.push(n); continue; }
    if (writes.length >= o.max) { out.later++; continue; }
    const fields = { [SG_F.packet]: [{ url: await sgdLink(env, d.id), filename: `${n} signed (drive).pdf` }] };
    if (!r.fields[SG_F.signedAt] && d.created) fields[SG_F.signedAt] = d.created;
    writes.push({ id: r.id, fields });
    out.attached.push({ order: n, rec: r.id, folder: d.folder, created: d.created, signedAt: !!fields[SG_F.signedAt], replaced: swap || undefined });
  }
  if (writes.length && !dry) {
    spend(1);
    const r = await fetch(`https://api.airtable.com/v0/${SG_BASE}/${SG_ORDERS}`, { method: 'PATCH', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ records: writes }) });
    if (!r.ok) { out.ok = false; out.errors.push('Airtable write ' + r.status + ' ' + (await r.text()).slice(0, 160)); out.attached = []; }
  }
  return sgdDone(env, out, st, dry);
}
async function sgdDone(env, out, st, dry) {
  out.calls = st.n;
  if (!dry && env.PINE_KV) { st.n++; out.calls = st.n;
    try { await env.PINE_KV.put('sg:last', JSON.stringify({ at: new Date().toISOString(), attached: out.attached.map(x => x.order), has: out.has, later: out.later, tooBig: out.tooBig, errors: out.errors.map(e => String(e).slice(0, 80)), calls: st.n })); } catch (e) {} }
  return out;
}
function sgSweepLine(r) {
  return `[pine-signed] sweep files=${r.files} orders=${r.orders} attached=${r.attached.length}${r.attached.length ? ' (' + r.attached.map(x => x.order).join(', ') + ')' : ''} has=${r.has} finished=${r.finished} later=${r.later} tooBig=${r.tooBig.length} errors=${r.errors.length}${r.errors.length ? ' (' + r.errors.join('; ') + ')' : ''} calls=${r.calls}`.slice(0, 700);
}
// GET /proxy/drive/signed/packets (read-only): the last cron run, and what the next one would attach (a dry run with the caller's token)
async function sgPacketsReport(env, tok) {
  let last = null; try { if (env.PINE_KV) last = JSON.parse(await env.PINE_KV.get('sg:last') || 'null'); } catch (e) {}
  let next = null; try { next = await signedPacketSweep(env, tok, { dry: true }); next.attached = next.attached.map(x => ({ order: x.order, folder: x.folder, created: x.created })); } catch (e) { next = { ok: false, error: String(e && e.message).slice(0, 200) }; }
  return { ok: true, settings: sgdOpts(env), last, next };
}

// v37: a reprint's own folder, next to the original's, with the original's folders (no files)
async function driveMkOrder(env, params) {
  const from = driveId(params.get('from')), order = String(params.get('order') || '').trim(), old = String(params.get('old') || '').trim();
  if (!from) return driveErr('Pass ?from=<the original order\'s folder id>', 400, 'bad_folder');
  if (!/^\d{3,7}$/.test(order) || !/^\d{3,7}$/.test(old) || order === old) return driveErr('Pass &order=<new order #>&old=<original order #>', 400, 'bad_order');
  if (!sharedDriveId(env)) return driveErr(DRIVE_ID_MISSING, 503, 'drive_id_missing');
  // already has one? hand it back, make nothing
  try {
    const q = encodeURIComponent("mimeType='application/vnd.google-apps.folder' and name contains '" + order + "' and trashed=false");
    const j = await driveGet(env, '/files?q=' + q + '&corpora=drive&driveId=' + encodeURIComponent(sharedDriveId(env)) + '&includeItemsFromAllDrives=true&pageSize=20&fields=files(id,name,webViewLink)');
    const alone = new RegExp('(^|[^0-9])' + order + '(?![0-9])'), hit = (j.files || []).filter(f => alone.test(String(f.name || '')) && orderRank(f.name, order) < 2).sort((a, b) => orderRank(a.name, order) - orderRank(b.name, order))[0];   // v38: not an imprint folder
    if (hit) return jsonOk({ ok: true, exists: true, folder: { id: hit.id, name: hit.name, url: hit.webViewLink }, made: 0 });
  } catch (e) { return driveFail(env, e, 'folder'); }
  let m;
  try { m = await driveGet(env, '/files/' + encodeURIComponent(from) + '?fields=id,name,mimeType,driveId,parents,trashed'); }
  catch (e) { return driveFail(env, e, 'folder'); }
  if (m.mimeType !== 'application/vnd.google-apps.folder' || m.trashed) return driveErr('That isn\'t a folder', 400, 'not_a_folder');
  if (!m.driveId || m.driveId !== sharedDriveId(env)) return driveErr('That folder isn\'t in Pine\'s shared drive', 403, 'not_in_shared_drive');
  const parent = (m.parents || [])[0]; if (!parent) return driveErr('The original folder has no parent folder', 400, 'bad_folder');
  const swap = n => { const re = new RegExp('(^|[^0-9])' + old + '(?![0-9])', 'g'); return re.test(n) ? n.replace(new RegExp('(^|[^0-9])' + old + '(?![0-9])', 'g'), (x, p) => p + order) : n; };
  const nm = String(m.name || '');
  const name = new RegExp('(^|[^0-9])' + old + '(?![0-9])').test(nm) ? swap(nm) : (order + ' ' + nm);
  const tok = await driveToken(env);
  const mk = async (nm2, par) => {
    const r = await fetch(DRIVE_API + '/files?supportsAllDrives=true&fields=id,name,webViewLink', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: String(nm2).slice(0, 200), mimeType: 'application/vnd.google-apps.folder', parents: [par] }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error((j.error && j.error.message) || ('Drive ' + r.status)); e.status = r.status; throw e; }
    return j;
  };
  const kids = async id => { const q = encodeURIComponent("'" + id + "' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false");
    const j = await driveGet(env, '/files?q=' + q + '&corpora=drive&driveId=' + encodeURIComponent(sharedDriveId(env)) + '&includeItemsFromAllDrives=true&pageSize=100&fields=files(id,name)');
    return j.files || []; };
  let made = 0, top;
  try {
    top = await mk(name, parent); made++;
    const walk = async (src, dst, depth) => { if (depth > 3 || made >= 60) return;
      for (const k of await kids(src)) { if (made >= 60) return; const n2 = await mk(swap(String(k.name || 'Folder')), dst.id); made++; await walk(k.id, n2, depth + 1); } };
    await walk(from, top, 1);
  } catch (e) { if (!top) return driveFail(env, e, 'folder'); console.log('[pine-drive] mkorder partly made', e && e.message); }
  console.log(`[pine-drive] mkorder ${nm} -> ${name} (${made} folders)`);
  return jsonOk({ ok: true, exists: false, folder: { id: top.id, name: top.name, url: top.webViewLink }, made });
}

// v31: trash / restore / move one FILE in Pine's shared drive. Never a folder, never a permanent delete.
async function driveTidy(env, what, params) {
  const id = driveId(params.get('id'));
  if (!id) return driveErr('Pass ?id=<file id>', 400, 'bad_file');
  let m;
  try { m = await driveGet(env, '/files/' + encodeURIComponent(id) + '?fields=id,name,mimeType,driveId,trashed,parents'); }
  catch (e) { return driveFail(env, e, 'folder'); }
  if (!m.driveId || (sharedDriveId(env) && m.driveId !== sharedDriveId(env))) return driveErr('That file isn\'t in Pine\'s shared drive', 403, 'not_in_shared_drive');
  if (m.mimeType === 'application/vnd.google-apps.folder') return driveErr('Folders can\'t be changed from here — open Drive', 400, 'not_a_file');
  let path = '/files/' + encodeURIComponent(id) + '?supportsAllDrives=true&fields=id,name,trashed,parents', body = {};
  if (what === 'copy') {   // v32: a copy in another folder, under a new name
    if (m.trashed) return driveErr('That file is in the trash', 404, 'file_not_found');
    const to = driveId(params.get('to')), name = String(params.get('name') || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200);
    if (!to || !name) return driveErr('Pass &to=<folder id>&name=<new name>', 400, 'bad_folder');
    const c = await driveCheck(env, to, true); if (c.err) return c.err;
    if (c.meta.driveId !== m.driveId) return driveErr('That folder isn\'t in Pine\'s shared drive', 403, 'not_in_shared_drive');
    const tok = await driveToken(env);
    const r = await fetch(DRIVE_API + '/files/' + encodeURIComponent(id) + '/copy?supportsAllDrives=true&fields=id,name,webViewLink', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ name, parents: [to] }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error((j.error && j.error.message) || ('Drive ' + r.status)); e.status = r.status; return driveFail(env, e, 'folder'); }
    console.log(`[pine-drive] copy ${m.name} -> ${name} (${j.id})`);
    return jsonOk({ ok: true, file: { id: j.id, name: j.name, webViewLink: j.webViewLink } });
  }
  if (what === 'trash') { if (m.trashed) return jsonOk({ ok: true, file: { id, name: m.name, trashed: true } }); body = { trashed: true }; }
  else if (what === 'restore') { if (!m.trashed) return jsonOk({ ok: true, file: { id, name: m.name, trashed: false } }); body = { trashed: false }; }
  else {
    if (m.trashed) return driveErr('That file is in the trash', 404, 'file_not_found');
    const to = driveId(params.get('to'));
    if (!to) return driveErr('Pass &to=<folder id>', 400, 'bad_folder');
    const c = await driveCheck(env, to, true); if (c.err) return c.err;
    if (c.meta.driveId !== m.driveId) return driveErr('That folder isn\'t in Pine\'s shared drive', 403, 'not_in_shared_drive');
    path += '&addParents=' + encodeURIComponent(to) + '&removeParents=' + encodeURIComponent((m.parents || []).join(','));
  }
  const tok = await driveToken(env);
  const r = await fetch(DRIVE_API + path, { method: 'PATCH', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.message) || ('Drive ' + r.status)); e.status = r.status; return driveFail(env, e, 'folder'); }
  console.log(`[pine-drive] ${what} ${m.name} (${id})`);
  return jsonOk({ ok: true, file: { id: j.id || id, name: j.name || m.name, trashed: !!j.trashed, parents: j.parents || [] } });
}

async function handleDrive(request, env, rest, params) {
  if (!(await pdCallerOk(request))) return jsonError('Send your Airtable token as "Authorization: Bearer ..."', 401);
  if (!env.GOOGLE_SA_KEY) return driveErr('Google Drive isn\'t connected on the worker yet', 503, 'drive_not_connected');
  const what = rest[0] || '';
  try {
    if (what === 'status' && request.method === 'GET') return await driveStatus(env);          // v26
    if (what === 'search' && request.method === 'GET') return await driveSearch(env, params);  // v26
    if (what === 'dst' && request.method === 'GET') return await driveDst(env, params);  // v56
    if (what === 'signed' && rest[1] === 'packets' && request.method === 'GET') return jsonOk(await sgPacketsReport(env, (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim()));   // v53: read-only
    if (what === 'signed' && request.method === 'GET') return await driveSigned(env, rest[1] || '', params);   // v40
    if (what === 'list' && request.method === 'GET') {
      const id = driveId(params.get('folder'));
      if (!id) return driveErr('Pass ?folder=<Drive folder link>', 400, 'bad_folder');
      const c = await driveCheck(env, id, true); if (c.err) return c.err;
      const q = encodeURIComponent("'" + id + "' in parents and trashed=false");
      const j = await driveGet(env, '/files?q=' + q + '&includeItemsFromAllDrives=true&corpora=allDrives&pageSize=200&orderBy=modifiedTime%20desc'
        + '&fields=files(id,name,mimeType,modifiedTime,size,webViewLink,iconLink,hasThumbnail)');
      return jsonOk({ ok: true, folder: { id, name: c.meta.name, url: c.meta.webViewLink },
        files: (j.files || []).map(f => ({ id: f.id, name: f.name, mimeType: f.mimeType, modifiedTime: f.modifiedTime, size: f.size ? +f.size : null,
          webViewLink: f.webViewLink, iconLink: f.iconLink, thumb: f.hasThumbnail ? '/proxy/drive/thumb?id=' + encodeURIComponent(f.id) : null })) });
    }
    if (what === 'thumb' && request.method === 'GET') {
      const id = driveId(params.get('id'));
      if (!id) return jsonError('Pass ?id=<file id>', 400);
      const c = await driveCheck(env, id, false); if (c.err) return c.err;
      if (!c.meta.thumbnailLink) return jsonError('No thumbnail', 404);
      const tok = await driveToken(env);
      const r = await fetch(c.meta.thumbnailLink.replace(/=s\d+$/, '=s400'), { headers: { Authorization: 'Bearer ' + tok } });
      if (!r.ok) return jsonError('No thumbnail', 404);
      const h = new Headers(CORS_HEADERS); h.set('Content-Type', r.headers.get('Content-Type') || 'image/png'); h.set('Cache-Control', 'private, max-age=600');
      return new Response(r.body, { status: 200, headers: h });
    }
    if (what === 'file' && request.method === 'GET') {   // v28: the file's bytes, for in-app previews
      const id = driveId(params.get('id'));
      if (!id) return driveErr('Pass ?id=<file id>', 400, 'bad_file');
      const c = await driveCheck(env, id, false, ',size'); if (c.err) return c.err;
      const mt = String(c.meta.mimeType || '');
      if (mt === 'application/vnd.google-apps.folder') return driveErr('That link is a folder, not a file', 400, 'not_a_file');
      if (mt.startsWith('application/vnd.google-apps.')) return driveErr('Google Docs, Sheets and Slides can\'t be downloaded — open it in Drive', 415, 'not_downloadable');
      if (c.meta.size != null && +c.meta.size > DRIVE_FILE_MAX_BYTES) return driveErr('File is over 200 MB — open it in Drive', 413, 'too_big');
      const tok = await driveToken(env);
      const r = await fetch(DRIVE_API + '/files/' + encodeURIComponent(id) + '?alt=media&supportsAllDrives=true', { headers: { Authorization: 'Bearer ' + tok } });
      if (!r.ok) { const j = await r.json().catch(() => ({})); const e = new Error((j.error && j.error.message) || ('Drive ' + r.status)); e.status = r.status; throw e; }
      const h = new Headers(CORS_HEADERS);
      h.set('Content-Type', mt || r.headers.get('Content-Type') || 'application/octet-stream');
      h.set('Cache-Control', 'private, max-age=600');
      h.set('X-Content-Type-Options', 'nosniff');
      return new Response(r.body, { status: 200, headers: h });
    }
    if (what === 'upload' && request.method === 'POST') {
      const id = driveId(params.get('folder'));
      const name = String(params.get('name') || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200);
      if (!id || !name) return driveErr('Pass ?folder=<id>&name=<file name>', 400, 'bad_folder');
      const c = await driveCheck(env, id, true); if (c.err) return c.err;
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (!bytes.length) return jsonError('Empty file', 400);
      if (bytes.length > DRIVE_MAX_BYTES) return jsonError('File is over 25 MB', 413);
      const type = (request.headers.get('Content-Type') || 'application/octet-stream').split(';')[0];
      const boundary = 'pine' + crypto.randomUUID().replace(/-/g, '');
      const enc = new TextEncoder();
      const pre = enc.encode('--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify({ name, parents: [id] })
        + '\r\n--' + boundary + '\r\nContent-Type: ' + type + '\r\n\r\n');
      const post = enc.encode('\r\n--' + boundary + '--');
      const body = new Uint8Array(pre.length + bytes.length + post.length);
      body.set(pre, 0); body.set(bytes, pre.length); body.set(post, pre.length + bytes.length);
      const tok = await driveToken(env);
      const r = await fetch(DRIVE_UPLOAD + '?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink', {
        method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'multipart/related; boundary=' + boundary }, body });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return jsonError('Drive upload failed: ' + ((j.error && j.error.message) || r.status), 502);
      console.log(`[pine-drive] uploaded ${name} (${bytes.length} bytes) to ${id}`);
      return jsonOk({ ok: true, file: { id: j.id, name: j.name, webViewLink: j.webViewLink } });
    }
    if ((what === 'trash' || what === 'restore' || what === 'move' || what === 'copy') && request.method === 'POST') return await driveTidy(env, what, params);   // v31
    if (what === 'mkorder' && request.method === 'POST') return await driveMkOrder(env, params);   // v37
    if (what === 'mkdir' && request.method === 'POST') return await driveMkdir(env, params);   // v51
    return jsonError('Drive path not allowed', 403);
  } catch (e) {
    return driveFail(env, e, 'folder');   // v26: clear code (was a bare 502)
  }
}



// -----------------------------------------------------------------------------
// v41: each new order's Drive folder, made on its own (hook + cron). See the v41 notes at the top.
// -----------------------------------------------------------------------------
const NF = { base: 'appJkaLk8DykjsgHR', orders: 'tbl8Tf0AeS9gnHOOS',
  num: 'fld4S3B5yJANKlE7l',       // Invoice / Order Number (formula, a number like 11185)
  cust: 'fldoRraeYHsgfeWhj',      // [TEXT] Customer Name (formula)
  link: 'flddst7TDoJfSqb0s',      // Artwork Folder Link (url)
  created: 'fldXUjQHSeRaW5per' }; // Creation Date (createdTime)
const NF_SINCE_DEFAULT = '2026-11-10';                         // FOLDERS_SINCE: older orders never get a folder
const NF_PARENT_DEFAULT = '1lhVl349gMbi7PSCajptMFaO6snRVQTYf'; // "Proofs & Artwork" in the Printshop shared drive
const NF_HOOK_MAX_AGE_MS = 6 * 3600 * 1000;                    // the hook only acts on orders made in the last 6 hours
const NF_CRON_DAYS = 3, NF_CRON_MIN_AGE_MS = 10 * 60 * 1000, NF_CRON_MAX = 10;
const NF_CRON_BUDGET = 30;   // subrequests a cron run may spend on folders (free plan: 50 per run, shared with PandaDoc)
const NF_PER_ORDER = 20;   // v51: + Production Files     // worst case for one order: read, search, re-check, 13 folders, 2 retries, save
const NF_REREADS = 3, NF_REREAD_MS = 4000;
const NF_REC_RE = /^rec[A-Za-z0-9]{14}$/;
const NF_FOLDER = 'application/vnd.google-apps.folder';
// the folders inside every new order folder (names only, no files)
const NF_TREE = [
  ['Client Provided', [['unused previous art files', []], ['For Proof', [['unused', []]]]]],
  ['Proofs', [['unused', []], ['working files', []]]],
  ['Seps', [['Production Files', []]]],   // v51
  ['Embroidery', [['unused', []], ['For Proof', []]]],
  ['Sales', []],
];
const nfInFlight = new Map();   // rec -> promise: the same order asked twice at once in this instance makes one folder

// FOLDERS_SINCE: a date (midnight in Fort Collins) or a full timestamp; unreadable -> the default, never earlier
function nfDenverMidnight(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  let t = Date.UTC(y, m - 1, d, 7);   // midnight MST
  try { if (+new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', hour: 'numeric', hourCycle: 'h23' }).format(new Date(t)) === 1) t -= 3600 * 1000; } catch (e) {}   // MDT
  return t;
}
function nfSinceMs(env) {
  const def = nfDenverMidnight(NF_SINCE_DEFAULT), raw = String(env.FOLDERS_SINCE || '').trim();
  if (!raw) return def;
  const t = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? nfDenverMidnight(raw) : Date.parse(raw);
  return Number.isFinite(t) ? t : def;
}
function nfText(v) {
  if (Array.isArray(v)) v = v.filter(x => typeof x === 'string' || typeof x === 'number').join(', ');
  return (typeof v === 'string' || typeof v === 'number') ? String(v).trim() : '';
}
function nfVals(r) {
  const f = (r && r.fields) || {}, num = nfText(f[NF.num]);
  return { num: /^\d{3,7}$/.test(num) ? num : '', name: nfText(f[NF.cust]), link: nfText(f[NF.link]),
    created: Date.parse(r.createdTime || f[NF.created] || '') || 0 };
}
// "<N> - <Customer Name>": no "/" (Drive shows it as a path) or control characters, at most 150 characters
function nfFolderName(num, name) {
  name = String(name || '').trim().replace(/^"([\s\S]*)"$/, '$1').replace(/""/g, '"');   // v47: Airtable puts quote marks round a customer name with a comma ("Acme Supply, Inc.")
  const clean = String(name || '').replace(/[\u0000-\u001f\u007f-\u009f\/]/g, ' ').replace(/\s+/g, ' ').trim();   // a line break or "/" becomes a space
  return (num + ' - ' + clean).slice(0, 150).trim();
}
function nfUrl(id) { return 'https://drive.google.com/drive/folders/' + id; }
function nfSleep(ms) { return new Promise(res => setTimeout(res, ms)); }
function nfFail(code, error, extra) { return Object.assign({ ok: false, code, error: String(error || '').slice(0, 400) }, extra || {}); }
function nfSkip(reason) { return { ok: true, action: 'skipped', reason }; }

async function nfAt(env, tok, st, path, opt) {
  st.n++;
  const r = await fetch(`https://api.airtable.com/v0/${NF.base}/${path}`, Object.assign({}, opt, { headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' } }));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error('Airtable ' + r.status + ' ' + JSON.stringify(j.error || j).slice(0, 200)); e.airtable = true; e.status = r.status; throw e; }
  return j;
}
async function nfRead(env, tok, st, rec) {
  try { return await nfAt(env, tok, st, `${NF.orders}/${rec}?returnFieldsByFieldId=true`); }
  catch (e) { if (e.status === 404) return null; throw e; }
}
async function nfSaveLink(env, tok, st, rec, id) {
  await nfAt(env, tok, st, `${NF.orders}/${rec}`, { method: 'PATCH', body: JSON.stringify({ fields: { [NF.link]: nfUrl(id) } }) });
}
// the order's own folder in the shared drive (v38 orderRank < 2: not "11185-B"), the same search as drive/mkorder
async function nfFind(env, st, order) {
  const q = encodeURIComponent("mimeType='" + NF_FOLDER + "' and name contains '" + order + "' and trashed=false");
  st.n++;
  const j = await driveGet(env, '/files?q=' + q + '&corpora=drive&driveId=' + encodeURIComponent(sharedDriveId(env))
    + '&includeItemsFromAllDrives=true&pageSize=100&fields=files(id,name,webViewLink,modifiedTime)');
  const alone = new RegExp('(^|[^0-9])' + order + '(?![0-9])');
  return (j.files || []).filter(f => alone.test(String(f.name || '')) && orderRank(f.name, order) < 2)
    .sort((a, b) => orderRank(a.name, order) - orderRank(b.name, order) || String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || '')))[0] || null;
}
// one folder, the same create call as drive/mkorder (supportsAllDrives). Busy answers get one more try (2 per order).
async function nfMk(env, st, name, parent) {
  for (;;) {
    const tok = await driveToken(env);
    st.n++;
    const r = await fetch(DRIVE_API + '/files?supportsAllDrives=true&fields=id,name,webViewLink', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: String(name).slice(0, 200), mimeType: NF_FOLDER, parents: [parent] }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    const why = (j.error && j.error.message) || ('Drive ' + r.status), busy = r.status === 429 || r.status >= 500 || (r.status === 403 && /rate ?limit/i.test(why));
    if (busy && st.retries < 2) { st.retries++; await nfSleep(1500); continue; }
    const e = new Error(why); e.status = r.status; throw e;
  }
}
function nfDriveFail(env, e) {
  if (e && e.signin) return nfFail('drive_signin_failed', e.message);
  if (e && e.airtable) return nfFail('airtable_error', e.message);
  const st = e && e.status, account = driveAccount(env);
  if (st === 403) return nfFail('no_access', 'Pine\'s Drive connection can\'t make folders there — the service account needs Contributor or higher on the shared drive' + (account ? ' (' + account + ')' : ''));
  if (st === 404) return nfFail('folder_not_found', 'The parent folder (ORDER_FOLDER_PARENT) wasn\'t found, or isn\'t shared with Pine\'s Drive connection');
  return nfFail('drive_error', 'Google Drive error: ' + String((e && e.message) || e).slice(0, 300));
}

// The core. rec = the order's record id. opts.mode: 'hook' (default; the Airtable automation) or 'cron' (the sweep).
// Never throws: {ok:true, action, reason?, folder?} or {ok:false, code, error}.
async function ensureOrderFolder(env, rec, opts) {
  const mode = opts && opts.mode === 'cron' ? 'cron' : 'hook';
  const st = (opts && opts.st) || { n: 0 };
  st.retries = 0;
  rec = String(rec || '');
  if (!NF_REC_RE.test(rec)) return nfFail('bad_rec', 'Pass ?rec=<the order\'s record id> ("rec" + 14 letters and digits)');
  const tok = env.AIRTABLE_WRITE_TOKEN || env.AIRTABLE_TOKEN;
  if (!tok) return nfFail('airtable_token_missing', 'The worker has no AIRTABLE_TOKEN / AIRTABLE_WRITE_TOKEN');
  if (!env.GOOGLE_SA_KEY) return nfFail('drive_not_connected', 'Google Drive isn\'t connected on the worker yet');
  if (!sharedDriveId(env)) return nfFail('drive_id_missing', DRIVE_ID_MISSING);
  const parent = driveId(env.ORDER_FOLDER_PARENT) || NF_PARENT_DEFAULT;
  try {
    let r = await nfRead(env, tok, st, rec);
    if (!r) return nfSkip('not_found');
    let v = nfVals(r);
    if (v.link) return nfSkip('has_link');
    if (!v.created || v.created < nfSinceMs(env)) return nfSkip('before_folders_since');
    if (mode === 'hook' && Date.now() - v.created > NF_HOOK_MAX_AGE_MS) return nfSkip('too_old');
    // the hook reads again while the formulas fill (3 times in all, 4 s apart)
    let rereads = 0;
    const reread = async () => { rereads++; await nfSleep(NF_REREAD_MS); r = await nfRead(env, tok, st, rec); if (r) v = nfVals(r); return !!r; };
    while (mode === 'hook' && !v.num && rereads < NF_REREADS) { if (!(await reread())) return nfSkip('not_found'); if (v.link) return nfSkip('has_link'); }
    if (!v.num) return nfSkip('no_order_number');
    // 1. a folder that's already there (sales sometimes make it by hand): link it
    let hit = await nfFind(env, st, v.num);
    if (hit) { await nfSaveLink(env, tok, st, rec, hit.id); return { ok: true, action: 'linked', folder: { id: hit.id, name: hit.name, url: nfUrl(hit.id) } }; }
    // 2. the customer's name
    while (mode === 'hook' && !v.name && rereads < NF_REREADS) { if (!(await reread())) return nfSkip('not_found'); if (v.link) return nfSkip('has_link'); }
    if (!v.name) return mode === 'hook' ? { ok: true, action: 'pending', reason: 'no_customer_name' } : nfSkip('no_customer_name');
    const name = nfFolderName(v.num, v.name);
    // 3. double-create guard: look again right before making it
    hit = await nfFind(env, st, v.num);
    if (hit) { await nfSaveLink(env, tok, st, rec, hit.id); return { ok: true, action: 'linked', folder: { id: hit.id, name: hit.name, url: nfUrl(hit.id) } }; }
    // 4. make it, then the folders inside
    const top = await nfMk(env, st, name, parent);
    const missing = [];
    const walk = async (kids, parentId, path) => {
      for (const [nm, sub] of kids) {
        let made = null;
        try { made = await nfMk(env, st, nm, parentId); } catch (e) { missing.push(path + nm + ' (' + String(e && e.message).slice(0, 80) + ')'); }
        if (made && sub.length) await walk(sub, made.id, path + nm + '/');
        else if (!made) sub.forEach(([s]) => missing.push(path + nm + '/' + s));
      }
    };
    await walk(NF_TREE, top.id, '');
    if (missing.length) console.log(`[pine-folders] ${name}: ${missing.length} inside folder(s) not made: ${missing.join('; ')}`);
    const folder = { id: top.id, name: top.name || name, url: nfUrl(top.id) };
    // 5. the link (the folder is there now, so a failed save is found and linked by the next try, not made twice)
    try { await nfSaveLink(env, tok, st, rec, top.id); }
    catch (e) { return nfFail('airtable_write_failed', e.message, { folder }); }
    console.log(`[pine-folders] made ${name} (${top.id}) for ${rec} [${mode}]`);
    if (env.PINE_KV) { try { await env.PINE_KV.put('nf:made:' + v.num, JSON.stringify({ id: top.id, rec, name, at: Date.now() }), { expirationTtl: 3 * 86400 }); } catch (e) {} }   // v47
    return Object.assign({ ok: true, action: 'created', folder }, missing.length ? { missing } : {});
  } catch (e) {
    return nfDriveFail(env, e);
  }
}

// POST|GET /proxy/drive/neworder?rec=recXXXXXXXXXXXXXX  (no token; see the v41 notes)
async function handleNewOrder(request, env, params) {
  if (request.method !== 'POST' && request.method !== 'GET') return jsonError('Use POST (or GET) /proxy/drive/neworder?rec=<record id>', 405);
  const rec = String(params.get('rec') || '').trim();
  let res;
  if (!NF_REC_RE.test(rec)) res = nfFail('bad_rec', 'Pass ?rec=<the order\'s record id> ("rec" + 14 letters and digits)');
  else {
    if (!nfInFlight.has(rec)) nfInFlight.set(rec, ensureOrderFolder(env, rec, { mode: 'hook' }).finally(() => nfInFlight.delete(rec)));
    res = await nfInFlight.get(rec);
  }
  if (res.ok) console.log(`[pine-folders] neworder ${rec}: ${res.action}${res.reason ? ' (' + res.reason + ')' : ''}${res.folder ? ' ' + res.folder.name : ''}`);
  else console.log(`[pine-folders] neworder ${rec}: ${res.code} ${res.error}`);
  const status = res.ok ? 200 : res.code === 'bad_rec' ? 400 : /missing|not_connected/.test(res.code) ? 503 : 502;
  return new Response(JSON.stringify(res), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

// The cron's backup sweep: orders with a blank link, made in the last 3 days but over 10 minutes ago, on or after
// FOLDERS_SINCE. At most 10 a run (oldest first), within the subrequest budget; the rest wait for the next run.
async function folderSweep(env, tok) {
  const st = { n: 1 };   // the Google sign-in
  const budget = Math.max(NF_PER_ORDER + 3, Math.min(900, +env.FOLDER_SWEEP_BUDGET || NF_CRON_BUDGET));
  const now = Date.now(), from = Math.max(nfSinceMs(env), now - NF_CRON_DAYS * 24 * 3600 * 1000), to = now - NF_CRON_MIN_AGE_MS;
  const recs = [];
  let offset = '';
  for (let page = 0; page < 3; page++) {
    const q = `${NF.orders}?returnFieldsByFieldId=true&pageSize=100&filterByFormula=${encodeURIComponent(`IS_AFTER(CREATED_TIME(), DATEADD(NOW(), -${NF_CRON_DAYS}, 'days'))`)}`
      + [NF.num, NF.link].map(x => '&fields%5B%5D=' + x).join('') + (offset ? '&offset=' + offset : '');
    const j = await nfAt(env, tok, st, q);
    recs.push(...(j.records || [])); offset = j.offset || '';
    if (!offset) break;
  }
  const eligible = recs.map(r => ({ id: r.id, v: nfVals(r) })).filter(x => !x.v.link && x.v.created >= from && x.v.created <= to)
    .sort((a, b) => a.v.created - b.v.created);
  const out = { ok: true, eligible: eligible.length, created: [], linked: [], skipped: [], pending: [], errors: [], later: 0 };
  for (const x of eligible.slice(0, NF_CRON_MAX)) {
    if (st.n + NF_PER_ORDER > budget) { out.later++; continue; }
    let res;
    try { res = await ensureOrderFolder(env, x.id, { mode: 'cron', st }); } catch (e) { res = nfFail('error', e && e.message); }
    const tag = x.v.num || x.id;
    if (!res.ok) out.errors.push(tag + ' ' + res.code);
    else if (res.action === 'created') out.created.push(tag);
    else if (res.action === 'linked') out.linked.push(tag);
    else if (res.action === 'pending') out.pending.push(tag);
    else out.skipped.push(tag + ' ' + res.reason);
  }
  out.later += Math.max(0, eligible.length - NF_CRON_MAX);
  out.dups = [];
  if (st.n + 16 <= budget) { try { out.dups = await nfDupSweep(env, tok, st, budget); } catch (e) { out.dups = ['check failed: ' + String(e && e.message).slice(0, 120)]; } }   // v47
  out.subrequests = st.n;
  try { if (env.PINE_KV) await env.PINE_KV.put('health:nf', JSON.stringify({ at: new Date().toISOString(), eligible: out.eligible, created: out.created.length, linked: out.linked.length, pending: out.pending.length, errors: out.errors.length, later: out.later, dups: (out.dups || []).length, calls: st.n })); } catch (e) {}   // v49: counts only
  return out;
}
// v47: a second folder for an order the worker made a folder for (sales made or renamed one by hand). The worker's copy goes to
// Drive's trash only while it's empty (just its own empty inside folders); the order's link then points at the other one.
async function nfDupSweep(env, tok, st, budget) {
  if (!env.PINE_KV) return [];
  const made = (await env.PINE_KV.list({ prefix: 'nf:made:' })).keys || [];
  if (!made.length) return [];
  const since = new Date(Date.now() - 3 * 86400e3 - 3600e3).toISOString();
  st.n++;
  const j = await driveGet(env, '/files?q=' + encodeURIComponent("mimeType='" + NF_FOLDER + "' and trashed=false and modifiedTime > '" + since + "'")
    + '&corpora=drive&driveId=' + encodeURIComponent(sharedDriveId(env)) + '&includeItemsFromAllDrives=true&pageSize=1000&fields=files(id,name,modifiedTime)');
  const recent = j.files || [], out = [];
  for (const k of made) {
    const num = k.name.slice('nf:made:'.length);
    const alone = new RegExp('(^|[^0-9])' + num + '(?![0-9])');
    let m; try { m = JSON.parse(await env.PINE_KV.get(k.name) || 'null'); } catch (e) { m = null; }
    if (!m || !m.id) continue;
    const others = recent.filter(f => f.id !== m.id && alone.test(String(f.name || '')) && orderRank(f.name, num) === 0)
      .sort((a, b) => String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || '')));
    if (!others.length) continue;
    if (st.n + 16 > budget) { out.push(num + ' later'); continue; }
    const empty = await nfEmpty(env, st, m.id);
    if (empty === null) { await env.PINE_KV.delete(k.name); out.push(num + ' (worker folder already gone)'); continue; }
    if (!empty) { await env.PINE_KV.delete(k.name); out.push(num + ' kept both (the worker folder has files)'); console.log(`[pine-folders] ${num}: two folders, kept both — "${m.name}" has files in it`); continue; }
    const keep = others[0];
    try {
      st.n++;
      const t = await driveToken(env);
      const r = await fetch(DRIVE_API + '/files/' + encodeURIComponent(m.id) + '?supportsAllDrives=true', { method: 'PATCH', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
      if (!r.ok) { const e = await r.json().catch(() => ({})); out.push(num + ' could not trash: ' + ((e.error && e.error.message) || r.status)); continue; }
      // the link: only when it's blank or still points at the worker's copy
      const o = await nfRead(env, tok, st, m.rec), link = o ? nfVals(o).link : '';
      if (o && (!link || link.indexOf(m.id) >= 0)) await nfSaveLink(env, tok, st, m.rec, keep.id);
      await env.PINE_KV.delete(k.name);
      out.push(num + ' trashed the empty "' + m.name + '", linked "' + keep.name + '"');
      console.log(`[pine-folders] ${num}: two folders — trashed the worker's empty "${m.name}" (${m.id}), order linked to "${keep.name}" (${keep.id})`);
    } catch (e) { out.push(num + ' error ' + String(e && e.message).slice(0, 100)); }
  }
  return out;
}
// true: only folders inside, no files at any depth; false: something's in it; null: it's gone / trashed
async function nfEmpty(env, st, id) {
  st.n++;
  let me; try { me = await driveGet(env, '/files/' + encodeURIComponent(id) + '?fields=id,trashed'); } catch (e) { if (e.status === 404) return null; throw e; }
  if (me.trashed) return null;
  const queue = [id]; let looked = 0;
  while (queue.length) {
    if (++looked > 20) return false;   // bigger than the worker ever makes: treat as not empty
    const p = queue.shift(); st.n++;
    const j = await driveGet(env, '/files?q=' + encodeURIComponent("'" + p + "' in parents and trashed=false") + '&includeItemsFromAllDrives=true&pageSize=100&fields=files(id,mimeType)');
    for (const f of j.files || []) { if (f.mimeType !== NF_FOLDER) return false; queue.push(f.id); }
  }
  return true;
}
function nfSweepLine(r) {
  const l = a => a.length + (a.length ? ' (' + a.join(', ') + ')' : '');
  return `[pine-folders] sweep eligible=${r.eligible} created=${l(r.created)} linked=${l(r.linked)} skipped=${l(r.skipped)} pending=${l(r.pending)} errors=${l(r.errors)} later=${r.later} dups=${l(r.dups || [])} subrequests=${r.subrequests}`.slice(0, 700);
}

// -----------------------------------------------------------------------------
// v42: vendor invoices from purchasing@ (read-only). See the v42 notes at the top.
// -----------------------------------------------------------------------------
const INV_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
let gmailTok = null;   // {token, exp, key, sub}
function invMailbox(env) { return String(env.INVOICE_MAILBOX || 'purchasing@pineprintshop.com').trim().toLowerCase(); }
function invRoot(env) { return String(env.INVOICE_LABEL_ROOT || '2. Invoices').trim(); }
async function gmailToken(env) {
  const sub = invMailbox(env);
  if (gmailTok && gmailTok.key === env.GOOGLE_SA_KEY && gmailTok.sub === sub && Date.now() < gmailTok.exp - 60000) return gmailTok.token;
  let key; try { key = JSON.parse(env.GOOGLE_SA_KEY); } catch (e) { throw signinFail('GOOGLE_SA_KEY is not valid JSON (paste the whole key file)'); }
  if (!key || !key.client_email || !key.private_key) throw signinFail('GOOGLE_SA_KEY is not a full service account key file');
  let pk;
  try {
    const pem = String(key.private_key).replace(/-----[^-]+-----/g, '').replace(/\\n/g, '').replace(/\s+/g, '');
    const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
    pk = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  } catch (e) { throw signinFail('the private_key in GOOGLE_SA_KEY can\'t be read'); }
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  // sub = the one mailbox this route reads (domain-wide delegation, gmail.readonly)
  const body = b64url(JSON.stringify({ iss: key.client_email, sub, scope: INV_SCOPE, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pk, new TextEncoder().encode(head + '.' + body)));
  let r;
  try {
    r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + body + '.' + b64url(sig) });
  } catch (e) { throw signinFail('Google\'s sign-in server didn\'t answer'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    const why = [j.error, j.error_description].filter(x => typeof x === 'string' && x).join(': ').slice(0, 300);
    const e = signinFail((why || ('HTTP ' + r.status)) + (/unauthorized_client/.test(why || '') ? ' (domain-wide delegation for gmail.readonly is not set up for this service account yet)' : ''));
    throw e;
  }
  gmailTok = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000, key: env.GOOGLE_SA_KEY, sub };
  return gmailTok.token;
}
async function gmailGet(env, path) {
  const t = await gmailToken(env);
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me' + path, { headers: { Authorization: 'Bearer ' + t } });
  if (!r.ok) { const j = await r.json().catch(() => ({})); const e = new Error('Gmail ' + r.status + ': ' + ((j.error && j.error.message) || '').slice(0, 200)); e.status = r.status; throw e; }
  return r.json();
}
// the labels under the invoice root ("2. Invoices/S&S Invoices" -> vendor "S&S"); only these are ever read
async function invLabels(env) {
  const root = invRoot(env), j = await gmailGet(env, '/labels');
  return (j.labels || []).filter(l => l.name === root || l.name.startsWith(root + '/'))
    .map(l => ({ id: l.id, name: l.name, vendor: l.name === root ? '' : l.name.slice(root.length + 1).replace(/\s+invoices?$/i, '').trim() }));
}
function invHeader(p, n) { const h = ((p && p.headers) || []).find(x => (x.name || '').toLowerCase() === n); return h ? h.value : ''; }
function invParts(p, out) { if (!p) return out; if (p.filename && p.body && p.body.attachmentId) out.push({ filename: p.filename, mimeType: p.mimeType, size: p.body.size || 0, att: p.body.attachmentId }); (p.parts || []).forEach(q => invParts(q, out)); return out; }
async function handleInvoices(request, env, rest, params) {
  if (!(await pdCallerOk(request))) return jsonError('Send your Airtable token as "Authorization: Bearer ..."', 401);
  if (request.method !== 'GET' && !(request.method === 'POST' && ['save', 'sweep', 'match'].includes(rest[0]))) return jsonError('Invoices route is read-only (GET)', 405);   // v44: POST /save · v47: /sweep, /match
  if (rest[0] === 'match' && request.method === 'POST') {   // v48: Airtable only, no Gmail sign-in needed
    const rec = String(params.get('rec') || ''); if (!/^rec[A-Za-z0-9]{14}$/.test(rec)) return driveErr('Pass ?rec=<Vendor Bills record>', 400, 'bad_params');
    try { return jsonOk(await vbMatch(vbEnv(request, env), rec)); } catch (e) { return driveErr(e.message || 'match failed', e.status && e.status < 500 ? e.status : 502, e.code || 'match_failed'); } }
  if (!env.GOOGLE_SA_KEY) return driveErr('Google isn\'t connected on the worker yet (GOOGLE_SA_KEY)', 503, 'google_not_connected');
  const what = rest[0] || 'status';
  try {
    const labels = await invLabels(env);
    if (!labels.length) return driveErr('No "' + invRoot(env) + '" label in ' + invMailbox(env), 404, 'no_invoice_label');
    if (what === 'status') return jsonOk({ ok: true, mailbox: invMailbox(env), root: invRoot(env), labels: labels.map(l => ({ name: l.name, vendor: l.vendor })) });
    if (what === 'list') {
      const want = String(params.get('vendor') || '').trim().toLowerCase();
      const use = labels.filter(l => l.vendor && (!want || l.vendor.toLowerCase() === want));
      if (!use.length) return driveErr('No invoice label for vendor "' + want + '"', 404, 'no_vendor_label');
      const per = Math.max(1, Math.min(want ? 20 : 3, +params.get('max') || (want ? 10 : 3)));
      const after = /^\d{4}-\d{2}-\d{2}$/.test(params.get('after') || '') ? '&q=' + encodeURIComponent('after:' + params.get('after').replace(/-/g, '/')) : '';
      const ids = [];
      for (const l of use) { const j = await gmailGet(env, '/messages?labelIds=' + encodeURIComponent(l.id) + '&maxResults=' + per + after); (j.messages || []).forEach(m => ids.push({ id: m.id, vendor: l.vendor })); }
      const seen = new Set(), out = [];
      for (const m of ids) { if (seen.has(m.id)) continue; seen.add(m.id);
        const g = await gmailGet(env, '/messages/' + encodeURIComponent(m.id) + '?format=full');
        out.push({ id: g.id, vendor: m.vendor, date: new Date(+g.internalDate || 0).toISOString(), from: invHeader(g.payload, 'from'), subject: invHeader(g.payload, 'subject'),
          snippet: String(g.snippet || '').slice(0, 200), attachments: invParts(g.payload, []).map(a => ({ filename: a.filename, mimeType: a.mimeType, size: a.size,
            url: '/proxy/invoices/attachment?id=' + encodeURIComponent(g.id) + '&att=' + encodeURIComponent(a.att) })) }); }
      out.sort((a, b) => b.date.localeCompare(a.date));
      return jsonOk({ ok: true, mailbox: invMailbox(env), count: out.length, messages: out });
    }
    if (what === 'read') return await invRead(env, labels, params);   // v43
    if (what === 'email') return await invEmail(env, labels, params);   // v55: the email itself, cleaned, for a preview
    if (what === 'save' && request.method === 'POST') return await invSave(vbEnv(request, env), labels, params);   // v44; v45 caller's token
    if (what === 'sweep' && request.method === 'POST') return jsonOk(await invSweep(vbEnv(request, env), { labels, days: Math.max(1, Math.min(14, +params.get('days') || 3)) }));   // v47
    if (what === 'match' && request.method === 'POST') { const rec = String(params.get('rec') || ''); if (!/^rec[A-Za-z0-9]{14}$/.test(rec)) return driveErr('Pass ?rec=<Vendor Bills record>', 400, 'bad_params'); return jsonOk(await vbMatch(vbEnv(request, env), rec)); }   // v47
    if (what === 'attachment') {
      const id = String(params.get('id') || ''), att = String(params.get('att') || '');
      if (!/^[A-Za-z0-9_-]{3,}$/.test(id) || !/^[A-Za-z0-9_-]{3,}$/.test(att)) return driveErr('Pass ?id=<message>&att=<attachment>', 400, 'bad_params');
      const g = await gmailGet(env, '/messages/' + encodeURIComponent(id) + '?format=full');
      const allowed = new Set(labels.map(l => l.id));
      if (!(g.labelIds || []).some(x => allowed.has(x))) return driveErr('That email is not under ' + invRoot(env), 403, 'not_an_invoice');
      const part = invParts(g.payload, []).find(a => a.att === att) || invParts(g.payload, [])[0];
      if (!part) return driveErr('No attachment', 404, 'no_attachment');
      const a = await gmailGet(env, '/messages/' + encodeURIComponent(id) + '/attachments/' + encodeURIComponent(part.att));
      const bin = Uint8Array.from(atob(String(a.data || '').replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
      return new Response(bin, { status: 200, headers: Object.assign({}, CORS_HEADERS, { 'Content-Type': part.mimeType || 'application/octet-stream',
        'Content-Disposition': 'inline; filename="' + String(part.filename || 'invoice').replace(/["\r\n]/g, '') + '"', 'Cache-Control': 'private, max-age=300' }) });
    }
    return jsonError('Unknown invoices route. Try /proxy/invoices/status, /list, /read or /attachment', 404);
  } catch (e) {
    if (e.signin) return driveErr(e.message, 502, 'gmail_signin_failed');
    return driveErr(e.message || 'Gmail error', e.status && e.status < 500 ? e.status : 502, 'gmail_error');
  }
}

// v43: read one invoice email (its PDF, or the email text when there is none) into bill fields with Claude. Read-only.
const INV_NUM = { type: ['number', 'null'] };
const INV_SCHEMA = { type: 'object', additionalProperties: false,
  required: ['kind', 'vendor_name', 'document_number', 'document_date', 'due_date', 'terms', 'po_as_printed', 'pine_po', 'ship_from_warehouse',
    'subtotal', 'freight', 'tax', 'other_charges', 'total', 'line_count', 'lines', 'notes'],
  properties: {
    kind: { type: 'string', enum: ['invoice', 'order_confirmation', 'shipment_notice', 'credit_memo', 'other'] },
    vendor_name: { type: 'string' }, document_number: { type: 'string' },
    document_date: { type: 'string', description: 'YYYY-MM-DD, or "" if not shown' }, due_date: { type: 'string', description: 'YYYY-MM-DD, or ""' },
    terms: { type: 'string' }, po_as_printed: { type: 'string' },
    pine_po: { type: 'string', description: 'Pine\'s PO found inside the customer PO: six digits MMDDYY, optionally with -n (e.g. 110526, 110326-2), or SAMPLES; "" if none' },
    ship_from_warehouse: { type: 'string' },
    subtotal: INV_NUM, freight: INV_NUM, tax: INV_NUM, other_charges: INV_NUM, total: INV_NUM,
    line_count: { type: 'integer' },
    lines: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['item', 'description', 'qty', 'unit_price', 'amount'],
      properties: { item: { type: 'string' }, description: { type: 'string' }, qty: INV_NUM, unit_price: INV_NUM, amount: INV_NUM } } },
    notes: { type: 'string', description: 'anything odd: backorders, partial shipment, credits, unreadable parts' } } };
const INV_SYSTEM = 'You read vendor documents (garment wholesalers: S&S Activewear, SanMar, SLC Activewear, AS Colour, Los Angeles Apparel, etc.) for '
  + 'Pine Print Shop\'s accounts payable. Copy values exactly as printed; never guess. Money as plain numbers (no $). Dates as YYYY-MM-DD. '
  + 'The customer PO ("PO #", "Purchase Order", "Customer PO") is typed by Pine as a date MMDDYY (e.g. 110526), sometimes with -1/-2, or SAMPLES; '
  + 'vendors may add their own prefix (e.g. 6041-110526). Put the printed value in po_as_printed and Pine\'s part in pine_po. '
  + 'freight = shipping/freight/delivery charges; other_charges = any other fee or surcharge; total = the amount due on this document. '
  + 'ship_from_warehouse = the warehouse or distribution center it ships from, as a short place name ("Lockport, IL", "Reno, NV"), never a street address; "" if not shown. List at most 60 lines.';
function invBodyText(p) { const out = [];
  (function walk(q) { if (!q) return; const d = q.body && q.body.data; if (d && /^text\/(plain|html)/.test(q.mimeType || '')) out.push({ html: /html/.test(q.mimeType), t: new TextDecoder().decode(Uint8Array.from(atob(d.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))) }); (q.parts || []).forEach(walk); })(p);
  const plain = out.find(x => !x.html), html = out.find(x => x.html);
  const t = plain ? plain.t : html ? html.t.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#36;|&dollar;/g, '$') : '';
  return t.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, 40000); }
async function invRead(env, labels, params) {
  if (!env.ANTHROPIC_API_KEY) return jsonError('ANTHROPIC_API_KEY is not set on the worker', 500);
  const id = String(params.get('id') || ''), att = String(params.get('att') || '');
  if (!/^[A-Za-z0-9_-]{3,}$/.test(id) || (att && !/^[A-Za-z0-9_-]{3,}$/.test(att))) return driveErr('Pass ?id=<message>[&att=<attachment>]', 400, 'bad_params');
  const g = await gmailGet(env, '/messages/' + encodeURIComponent(id) + '?format=full');
  const allowed = new Map(labels.map(l => [l.id, l.vendor]));
  const lab = (g.labelIds || []).find(x => allowed.has(x)); if (!lab) return driveErr('That email is not under ' + invRoot(env), 403, 'not_an_invoice');
  const parts = invParts(g.payload, []), pdf = (att ? parts.find(a => a.att === att) : null) || parts.find(a => /pdf/i.test(a.mimeType || '') || /\.pdf$/i.test(a.filename || ''));
  const head = 'Vendor label: ' + (allowed.get(lab) || '?') + '\nEmail from: ' + invHeader(g.payload, 'from') + '\nSubject: ' + invHeader(g.payload, 'subject') + '\nDate: ' + new Date(+g.internalDate || 0).toISOString().slice(0, 10);
  const content = [];
  if (pdf) { const a = await gmailGet(env, '/messages/' + encodeURIComponent(id) + '/attachments/' + encodeURIComponent(pdf.att));
    const b64 = String(a.data || '').replace(/-/g, '+').replace(/_/g, '/');
    if (b64.length > 30 * 1024 * 1024) return driveErr('That PDF is too big to read', 413, 'too_big');
    content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64 } }); }
  const body = invBodyText(g.payload);
  content.push({ type: 'text', text: head + (pdf ? '\nThe attached PDF is the document. Email text (may help):\n' + body.slice(0, 4000) : '\nNo PDF; the email text is the document:\n' + body) });
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'server-side-fallback-2026-07-01' },
    body: JSON.stringify({ model: AI_MODEL, max_tokens: 8000, fallbacks: 'default', output_config: { effort: 'low', format: { type: 'json_schema', schema: INV_SCHEMA } },
      system: INV_SYSTEM, messages: [{ role: 'user', content }] }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return jsonError('Claude ' + r.status + ': ' + ((j.error && j.error.message) || 'request failed'), 502);
  if (j.stop_reason === 'refusal') return jsonError('Claude declined to read this document', 502);
  const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  let doc; try { doc = JSON.parse(text); } catch (e) { return jsonError('Claude answer was not readable JSON', 502); }
  return jsonOk({ ok: true, id, vendor: allowed.get(lab) || '', source: pdf ? { pdf: pdf.filename } : { email: true }, doc, model: j.model, usage: j.usage });
}

// =============================================================================
// v55: the invoice email itself, for a preview without a Google sign-in (AS Colour's order confirmation is the email; LA
// Apparel and SLC sometimes). GET /proxy/invoices/email?id=<message>. Read-only. The html is cleaned here: an allowlist of
// layout tags and attributes, nothing that runs or loads. Purchasing shows it in a sandboxed frame (no scripts) as well.
// =============================================================================
const INV_EMAIL_MAX = 1.5 * 1024 * 1024;
const INV_CP1252 = { 128: 8364, 130: 8218, 131: 402, 132: 8222, 133: 8230, 134: 8224, 135: 8225, 136: 710, 137: 8240, 138: 352, 139: 8249, 140: 338, 142: 381,
  145: 8216, 146: 8217, 147: 8220, 148: 8221, 149: 8226, 150: 8211, 151: 8212, 152: 732, 153: 8482, 154: 353, 155: 8250, 156: 339, 158: 382, 159: 376 };
function invB64Bytes(s) { const b = atob(String(s || '').replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/=]/g, '')); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
function invLatin1(u) { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return s; }
function invQpBytes(u) {   // quoted-printable -> bytes ("=\r\n" soft breaks, "=XX" bytes)
  const s = invLatin1(u).replace(/=\r?\n/g, ''), out = new Uint8Array(s.length); let n = 0;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i);
    if (c === 61 && /^[0-9A-Fa-f]{2}$/.test(s.substr(i + 1, 2))) { out[n++] = parseInt(s.substr(i + 1, 2), 16); i += 2; } else out[n++] = c & 255; }
  return out.subarray(0, n); }
function invCharset(bytes, cs) {
  cs = String(cs || 'utf-8').trim().replace(/^["']|["']$/g, '').toLowerCase();
  if (/^(iso-?8859-1|latin-?1|l1|windows-1252|cp-?1252|us-ascii|ascii)$/.test(cs)) {
    let s = ''; for (let i = 0; i < bytes.length; i++) { const c = bytes[i]; s += String.fromCharCode(c >= 128 && c < 160 && INV_CP1252[c] ? INV_CP1252[c] : c); } return s; }
  try { return new TextDecoder(cs).decode(bytes); } catch (e) { return new TextDecoder('utf-8').decode(bytes); } }
// one text part -> a string: Gmail's base64url, then quoted-printable or base64 if the part is still encoded, then its charset
function invDecodePart(q, data) {
  let u = invB64Bytes(data);
  // Gmail normally hands the body over already decoded; decode again only when it still clearly looks encoded
  const cte = invHeader(q, 'content-transfer-encoding').trim().toLowerCase(), all = invLatin1(u);
  if (cte === 'quoted-printable' && /=\r?\n|=3D/i.test(all) && all.split(/\r?\n/).every(l => l.length <= 78)) u = invQpBytes(u);   // QP lines are at most 76
  else if (cte === 'base64' && u.length >= 16 && /^[A-Za-z0-9+/]+={0,2}$/.test(all.replace(/\r?\n/g, '')) && all.replace(/\r?\n/g, '').length % 4 === 0) {
    try { const d = invB64Bytes(all); new TextDecoder('utf-8', { fatal: true }).decode(d); u = d; } catch (e) {} }
  const cs = (invHeader(q, 'content-type').match(/charset\s*=\s*("?)([^";\s]+)\1/i) || [])[2] || 'utf-8';
  return invCharset(u, cs); }
// the first text/html and text/plain parts that aren't attachments; big ones Gmail keeps as an attachmentId are fetched
async function invEmailBodies(env, g) {
  const found = { html: null, plain: null };
  (function walk(q) { if (!q) return; const mt = String(q.mimeType || '').toLowerCase();
    if (!q.filename && /^text\/(html|plain)$/.test(mt)) { const k = mt === 'text/html' ? 'html' : 'plain'; if (!found[k]) found[k] = q; }
    (q.parts || []).forEach(walk); })(g.payload);
  const out = {};
  for (const k of ['html', 'plain']) { const q = found[k]; if (!q) continue;
    const size = (q.body && q.body.size) || 0;
    if (size > INV_EMAIL_MAX) { const e = new Error('That email is too big to preview (' + (size / 1048576).toFixed(1) + ' MB; the limit is 1.5 MB). Open it in Gmail.'); e.status = 413; e.code = 'too_big'; throw e; }
    let data = q.body && q.body.data;
    if (!data && q.body && q.body.attachmentId) data = (await gmailGet(env, '/messages/' + encodeURIComponent(g.id) + '/attachments/' + encodeURIComponent(q.body.attachmentId))).data;
    if (!data) continue;
    if (data.length * 0.75 > INV_EMAIL_MAX) { const e = new Error('That email is too big to preview (the limit is 1.5 MB). Open it in Gmail.'); e.status = 413; e.code = 'too_big'; throw e; }
    out[k] = invDecodePart(q, data); }
  return out; }
const INV_ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', colon: ':', tab: '\t', newline: '\n', lpar: '(', rpar: ')', sol: '/', bsol: '\\' };
function invUnent(s) { return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (m, e) => { if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; } const v = INV_ENT[e.toLowerCase()]; return v === undefined ? m : v; }); }
function invEsc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
const INV_TAGS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup', 'col', 'p', 'div', 'span', 'br', 'hr', 'b', 'strong', 'i', 'em', 'u', 's', 'strike',
  'small', 'big', 'sub', 'sup', 'font', 'center', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'blockquote', 'pre', 'code', 'address', 'a', 'img']);
const INV_VOID = new Set(['br', 'hr', 'col', 'img']);
const INV_ATTRS = new Set(['align', 'valign', 'width', 'height', 'colspan', 'rowspan', 'bgcolor', 'color', 'border', 'cellpadding', 'cellspacing', 'style', 'dir', 'title', 'face', 'size', 'nowrap', 'span', 'start', 'type']);
const INV_DROP = /<(script|style|iframe|frame|frameset|object|embed|applet|noscript|noembed|template|title|head|svg|math|textarea|select|option|video|audio|canvas|xml)\b[\s\S]*?<\/\1\s*>/gi;
function invCss(v) {   // inline style: keep only declarations that can't load or run anything
  return String(v).split(';').map(d => d.trim()).filter(d => { const m = d.match(/^([a-z-]+)\s*:\s*([\s\S]+)$/i); if (!m) return false;
    const p = m[1].toLowerCase(), val = m[2];
    if (/[\\@<>]|url\s*\(|expression|javascript|vbscript|image-set|-moz-binding|behavior|import/i.test(val)) return false;
    return !/^(position|behavior|-moz-binding|content|cursor|background-image|list-style-image|border-image|mask|filter)$/.test(p) && !/^(z-index)$/.test(p); }).join('; '); }
function invSanitize(html) {
  let s = String(html || '');
  s = s.replace(/<!--[\s\S]*?(-->|$)/g, '').replace(/<!\[CDATA\[[\s\S]*?(\]\]>|$)/g, '').replace(/<![^>]*>/g, '').replace(/<\?[\s\S]*?(\?>|$)/g, '');
  for (let k = 0; k < 3; k++) s = s.replace(INV_DROP, '');
  const bm = s.match(/<body\b[^>]*>([\s\S]*?)(<\/body\s*>|$)/i); if (bm) s = bm[1];
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?|\s*\/)*)\s*>/g;
  const attrRe = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  const openStack = []; let out = '', last = 0, m;
  const text = t => t.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  while ((m = tagRe.exec(s))) {
    out += text(s.slice(last, m.index)); last = tagRe.lastIndex;
    const close = !!m[1], tag = m[2].toLowerCase();
    if (!INV_TAGS.has(tag)) continue;   // unknown tags go; their text stays
    if (close) { if (INV_VOID.has(tag)) continue; const at = openStack.lastIndexOf(tag); if (at < 0) continue;
      while (openStack.length > at) { const t = openStack.pop(); out += '</' + (t === 'a' ? 'span' : t) + '>'; } continue; }
    const attrs = {}; let a; attrRe.lastIndex = 0; const src = m[3] || '';
    while ((a = attrRe.exec(src))) { const n = a[1].toLowerCase(); if (n === '/') continue; attrs[n] = invUnent(a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : a[4] !== undefined ? a[4] : ''); }
    if (tag === 'img') { const alt = String(attrs.alt || attrs.title || '').replace(/\s+/g, ' ').trim().slice(0, 200); if (alt) out += '<span class="img-alt">[' + invEsc(alt) + ']</span>'; continue; }
    let keep = '';
    for (const n of Object.keys(attrs)) {
      if (!INV_ATTRS.has(n) || /^on/.test(n)) continue;
      let v = attrs[n];
      if (n === 'style') { v = invCss(v); if (!v) continue; }
      else if (/javascript|vbscript|data:|url\s*\(|expression/i.test(v.replace(/[\s\x00-\x1f]+/g, ''))) continue;
      keep += ' ' + n + '="' + invEsc(v.slice(0, 1000)) + '"'; }
    let t = tag;
    if (tag === 'a') { t = 'span'; const h = String(attrs.href || '').trim(); if (/^(https?:|mailto:)/i.test(h)) keep += ' class="link" title="' + invEsc(h.slice(0, 500)) + '"'; }
    out += '<' + t + keep + '>';
    if (!INV_VOID.has(tag)) openStack.push(tag);
  }
  out += text(s.slice(last));
  while (openStack.length) { const t = openStack.pop(); out += '</' + (t === 'a' ? 'span' : t) + '>'; }
  return out.trim(); }
function invHtmlText(h) {
  return invUnent(String(h || '').replace(INV_DROP, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h\d|table|blockquote)>/gi, '\n').replace(/<\/t[dh]>/gi, '\t').replace(/<[^>]+>/g, ''))
    .replace(/ /g, ' ').replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, '  ').replace(/\n{3,}/g, '\n\n').trim(); }
async function invEmail(env, labels, params) {
  const id = String(params.get('id') || '');
  if (!/^[A-Za-z0-9_-]{3,}$/.test(id)) return driveErr('Pass ?id=<message>', 400, 'bad_params');
  const g = await gmailGet(env, '/messages/' + encodeURIComponent(id) + '?format=full');
  const allowed = new Map(labels.map(l => [l.id, l.vendor]));
  const lab = (g.labelIds || []).find(x => allowed.has(x)); if (!lab) return driveErr('That email is not under ' + invRoot(env), 403, 'not_an_invoice');
  if ((+g.sizeEstimate || 0) > INV_EMAIL_MAX * 20) return driveErr('That email is too big to preview. Open it in Gmail.', 413, 'too_big');
  let b; try { b = await invEmailBodies(env, g); } catch (e) { if (e.code === 'too_big') return driveErr(e.message, 413, 'too_big'); throw e; }
  const html = b.html ? invSanitize(b.html) : '';
  if (html.length > INV_EMAIL_MAX) return driveErr('That email is too big to preview (the limit is 1.5 MB). Open it in Gmail.', 413, 'too_big');
  const text = (b.plain != null ? b.plain.replace(/\r\n/g, '\n').trim() : invHtmlText(b.html)).slice(0, 300000);
  return jsonOk({ ok: true, id: g.id || id, from: invHeader(g.payload, 'from'), to: invHeader(g.payload, 'to'), subject: invHeader(g.payload, 'subject'),
    date: new Date(+g.internalDate || 0).toISOString(), vendorLabel: allowed.get(lab) || '', html, text,
    attachments: invParts(g.payload, []).map(a => ({ filename: a.filename, mimeType: a.mimeType, size: a.size, isPdf: /pdf/i.test(a.mimeType || '') || /\.pdf$/i.test(a.filename || '') })) });
}
// the confirmation as a text file for QuickBooks (headers + the email text)
async function invConfirmationText(env, g, vendor, docNo) {
  const b = await invEmailBodies(env, g);
  const body = b.plain != null ? b.plain.replace(/\r\n/g, '\n').trim() : invHtmlText(b.html);
  return [(vendor ? vendor + ' ' : '') + 'order confirmation' + (docNo ? ' ' + docNo : ''),
    'From: ' + invHeader(g.payload, 'from'), 'To: ' + invHeader(g.payload, 'to'), 'Date: ' + (invHeader(g.payload, 'date') || new Date(+g.internalDate || 0).toISOString()),
    'Subject: ' + invHeader(g.payload, 'subject'), '(The vendor sent this confirmation as an email with no PDF; saved by Pine Apps.)', '',
    body || '(no text in the email)'].join('\r\n').replace(/\r?\n/g, '\r\n') + '\r\n'; }
// =============================================================================
// v44: QuickBooks Online, direct (Stephen: "can we just send bills directly to quickbooks since we can connect it to our api").
// Intuit OAuth 2.0 (QBO_CLIENT_ID / QBO_CLIENT_SECRET secrets), tokens kept in the PINE_KV binding (key "qbo:tok").
// QBO_ENV = "production" for Pine's real books; anything else (default) = Intuit's sandbox test company.
// Writes ONLY: a Bill (+ its PDF attachment) for one Vendor Bills record that is Status "Checked" and has no QuickBooks bill ID.
// Never deletes, never edits existing QuickBooks records, never creates vendors or accounts in production.
// =============================================================================
const QBO_SCOPE = 'com.intuit.quickbooks.accounting';
const QBO_MINOR = 75;
const QBO_REDIRECT = 'https://pine-workers.stephen-dab.workers.dev/qbo/callback';
const QBO_CONNECT_PAGE = 'https://pineprintshop.github.io/reprint-lookup/invoice-check.html#quickbooks';
const VB = { base: 'appJkaLk8DykjsgHR', table: 'tbll36BD4hZelQIUL', f: {
  bill: 'fldugg6oDHepXXGdo', vendor: 'fldrx0wyrRSyxhZOW', kind: 'fldv4DcUSTfULau4Z', docNo: 'fldEkvijVS8Qib9Su', billDate: 'fld8OHOTvUmuPoB6D',
  dueDate: 'fld0oiqAArt30YEy8', terms: 'fldaCnsgn7KsFAy5I', poPrinted: 'fldNACEI531QCbZDH', pinePo: 'fldhheXqHEpcdRSzz', warehouse: 'fldK5okzK5kDfhmyh',
  subtotal: 'fldoVngv49Xvzlz2G', freight: 'fldbjLiQgoQ7Ca1T0', tax: 'fld0wPnKg8mFO7V7t', other: 'fldVGlutfJpE0HpvJ', total: 'fldu53CAULPMOItrk',
  lines: 'fldf56QMQ2eIizQJw', samples: 'fldnNU1kdK4QspXUG', match: 'fld3P4z4CyJfZv5K5', status: 'fldpB27IkisK7edJu', qboId: 'fldIvydySNXGgjJ3D',
  gmailId: 'fldYJeBU9S3JM1Mrz', notes: 'fldRBAmSRCe5gJUXI', linesJson: 'fldjqIeeC3ovzA5bN' } };
// Gmail label vendor -> the vendor's name in QuickBooks (exact DisplayName). Others are looked up by their label name.
const QBO_VENDORS = { 's&s': 'S&S Activewear, LLC', 'slc': 'SLC Activewear', 'sanmar': 'Sanmar, LLC', 'as colour': 'AS Colour Inc',
  'bandana': 'Carolina Creative Enterprises LLC', 'la apparel': 'Los Angeles Apparel, Inc.' };
const QBO_ACCOUNT = 'Pine MFG COGS', QBO_SAMPLES_ACCOUNT = 'Pine MFG COGS:Samples';

function qboProd(env) { return String(env.QBO_ENV || '').toLowerCase() === 'production'; }
function qboApi(env) { return qboProd(env) ? 'https://quickbooks.api.intuit.com' : 'https://sandbox-quickbooks.api.intuit.com'; }
let qboDisc = null;
async function qboDiscovery(env) {   // Intuit's discovery document: the current OAuth endpoints, never hard-coded
  const u = qboProd(env) ? 'https://developer.api.intuit.com/.well-known/openid_configuration' : 'https://developer.api.intuit.com/.well-known/openid_sandbox_configuration';
  if (qboDisc && qboDisc.u === u && Date.now() - qboDisc.at < 24 * 3600e3) return qboDisc.d;
  const r = await fetch(u); if (!r.ok) throw qboErr('Intuit discovery document ' + r.status, 502, 'qbo_discovery');
  const d = await r.json(); qboDisc = { u, at: Date.now(), d }; return d;
}
function qboErr(msg, status, code, tid) { const e = new Error(msg); e.status = status; e.code = code; e.tid = tid || ''; return e; }
function qboBasic(env) { return 'Basic ' + btoa(env.QBO_CLIENT_ID + ':' + env.QBO_CLIENT_SECRET); }
async function qboLog(env, route, e) {   // the last 50 QuickBooks errors, kept for Intuit support (intuit_tid)
  try { if (!env.PINE_KV) return; const list = JSON.parse((await env.PINE_KV.get('qbo:errors')) || '[]');
    list.unshift({ at: new Date().toISOString(), route, status: e.status || 0, code: e.code || '', tid: e.tid || '', msg: String(e.message || '').slice(0, 500) });
    await env.PINE_KV.put('qbo:errors', JSON.stringify(list.slice(0, 50))); } catch (x) {}
}
async function qboGetTok(env) { const t = env.PINE_KV ? await env.PINE_KV.get('qbo:tok') : null; return t ? JSON.parse(t) : null; }
async function qboPutTok(env, t) { await env.PINE_KV.put('qbo:tok', JSON.stringify(t)); }
async function qboTokenCall(env, body) {
  const d = await qboDiscovery(env);
  const r = await fetch(d.token_endpoint, { method: 'POST', headers: { Authorization: qboBasic(env), Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const j = await r.json().catch(() => ({})); const tid = r.headers.get('intuit_tid') || '';
  if (!r.ok || !j.access_token) {
    if (j.error === 'invalid_grant') throw qboErr('QuickBooks connection has expired or was removed. Reconnect QuickBooks.', 401, 'qbo_reconnect', tid);
    throw qboErr('Intuit token ' + r.status + ': ' + (j.error || '') + ' ' + (j.error_description || ''), 502, 'qbo_token', tid);
  }
  return j;
}
function qboSave(t, j) { const now = Date.now();
  return Object.assign({}, t, { access: j.access_token, refresh: j.refresh_token || t.refresh, accessExp: now + (j.expires_in || 3600) * 1000,
    refreshExp: now + (j.x_refresh_token_expires_in || 100 * 86400) * 1000, refreshedAt: now, disconnected: false, reason: '' }); }
// a usable access token: refreshed when it has under 5 minutes left (or when forced after a 401)
async function qboAccess(env, force) {
  const t = await qboGetTok(env);
  if (!t || t.disconnected || !t.refresh) throw qboErr('QuickBooks is not connected. Connect QuickBooks first.', 401, 'qbo_reconnect');
  if (!force && t.access && t.accessExp - Date.now() > 5 * 60e3) return t;
  let j; try { j = await qboTokenCall(env, 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(t.refresh)); }
  catch (e) { if (e.code === 'qbo_reconnect') { await qboPutTok(env, Object.assign({}, t, { disconnected: true, reason: e.message, access: '' })); } throw e; }
  const n = qboSave(t, j); await qboPutTok(env, n); return n;
}
// one QuickBooks API call; a 401 gets one token refresh and one retry
async function qboCall(env, method, path, body, raw) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const t = await qboAccess(env, attempt > 0);
    const sep = path.includes('?') ? '&' : '?';
    const h = { Authorization: 'Bearer ' + t.access, Accept: 'application/json' };
    if (body && !raw) h['Content-Type'] = 'application/json';
    if (raw) h['Content-Type'] = raw;
    const r = await fetch(qboApi(env) + '/v3/company/' + t.realm + path + sep + 'minorversion=' + QBO_MINOR, { method, headers: h, body: body ? (raw ? body : JSON.stringify(body)) : undefined });
    const tid = r.headers.get('intuit_tid') || '';
    if (r.status === 401 && attempt === 0) continue;
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.Fault) {
      const f = (j.Fault && j.Fault.Error && j.Fault.Error[0]) || {};
      throw qboErr('QuickBooks ' + r.status + ': ' + [f.Message, f.Detail].filter(Boolean).join(' - ').slice(0, 400), r.status === 401 ? 401 : (r.status >= 400 && r.status < 500 ? 422 : 502), r.status === 401 ? 'qbo_reconnect' : 'qbo_api', tid);
    }
    j._tid = tid; return j;
  }
}
function qboQ(s) { return String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"); }
async function qboQuery(env, q) { const j = await qboCall(env, 'GET', '/query?query=' + encodeURIComponent(q)); return (j.QueryResponse) || {}; }
function qboHtml(title, msg, ok) {
  const body = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + '</title>'
    + '<body style="margin:0;font:16px/1.5 Helvetica,Arial,sans-serif;background:#fff;color:#000"><div style="background:#000;color:#fff;padding:14px 16px;font-weight:800">Pine Apps · QuickBooks</div>'
    + '<main style="max-width:640px;margin:0 auto;padding:32px 16px"><h1 style="font-size:28px;margin:0 0 8px">' + title + '</h1><p>' + msg + '</p>'
    + '<p><a href="' + QBO_CONNECT_PAGE + '" style="display:inline-block;background:' + (ok ? '#FBE122' : '#000') + ';color:' + (ok ? '#000' : '#fff') + ';padding:12px 18px;border-radius:10px;font-weight:700;text-decoration:none">Back to Pine</a></p></main></body>';
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
function qboEsc(s) { return String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }

// Browser pages Intuit sends people to (registered in the Intuit app): /qbo/connect (launch, connect/reconnect), /qbo/callback, /qbo/disconnected
async function handleQboPages(request, env, sub, params) {
  if (sub === 'connect') return qboHtml('Connect QuickBooks', 'Connecting starts from Pine\'s Invoice check page, so only Pine staff can do it.', true);
  if (sub === 'disconnected') return qboHtml('QuickBooks disconnected', 'Pine Apps is no longer connected to QuickBooks. Bills can\'t be sent until someone reconnects from the Invoice check page.', false);
  if (sub !== 'callback') return qboHtml('Not found', 'Unknown QuickBooks page.', false);
  if (!env.PINE_KV || !env.QBO_CLIENT_ID || !env.QBO_CLIENT_SECRET) return qboHtml('Not set up', 'The worker is missing PINE_KV or the QBO_CLIENT_ID / QBO_CLIENT_SECRET secrets.', false);
  if (params.get('error')) return qboHtml('Not connected', 'QuickBooks said: ' + qboEsc(params.get('error')) + '. Nothing was changed.', false);
  const state = String(params.get('state') || ''), code = String(params.get('code') || ''), realm = String(params.get('realmId') || '');
  // CSRF: the state must be one this worker handed out in the last 10 minutes, and it works once
  const saved = /^[A-Za-z0-9_-]{20,80}$/.test(state) ? await env.PINE_KV.get('qbo:state:' + state) : null;
  if (!saved) return qboHtml('Please start again', 'This connect link is old or wasn\'t started from Pine (security check). Start again from the Invoice check page.', false);
  await env.PINE_KV.delete('qbo:state:' + state);
  if (!code || !/^\d+$/.test(realm)) return qboHtml('Not connected', 'QuickBooks didn\'t send a company. Start again from the Invoice check page.', false);
  const old = await qboGetTok(env);
  if (old && old.realm && old.realm !== realm && !old.disconnected && qboProd(env)) return qboHtml('Different company', 'Pine is connected to another QuickBooks company. Disconnect it on the Invoice check page first.', false);
  try {
    const j = await qboTokenCall(env, 'grant_type=authorization_code&code=' + encodeURIComponent(code) + '&redirect_uri=' + encodeURIComponent(QBO_REDIRECT));
    await qboPutTok(env, qboSave({ realm, env: qboProd(env) ? 'production' : 'sandbox', connectedAt: new Date().toISOString() }, j));
    let name = ''; try { const c = await qboCall(env, 'GET', '/companyinfo/' + realm); name = (c.CompanyInfo && c.CompanyInfo.CompanyName) || ''; } catch (e) {}
    return qboHtml('QuickBooks connected', 'Pine Apps is connected to <b>' + qboEsc(name || ('company ' + realm)) + '</b>' + (qboProd(env) ? '' : ' (Intuit test company)') + '. Vendor bills only go into QuickBooks when someone clicks Send to QuickBooks.', true);
  } catch (e) { await qboLog(env, 'callback', e); return qboHtml('Not connected', qboEsc(e.message) + (e.tid ? ' (intuit_tid ' + qboEsc(e.tid) + ')' : ''), false); }
}

// /proxy/qbo/<what>: Airtable token + Pine's site only
async function handleQbo(request, env, rest, params) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== RC_ORIGIN && !/^http:\/\/localhost(:\d+)?$/.test(origin)) return driveErr('QuickBooks routes answer Pine\'s apps only', 403, 'bad_origin');
  if (!(await pdCallerOk(request))) return jsonError('Send your Airtable token as "Authorization: Bearer ..."', 401);
  if (!env.PINE_KV) return driveErr('The worker has no PINE_KV storage binding yet', 503, 'no_kv');
  if (!env.QBO_CLIENT_ID || !env.QBO_CLIENT_SECRET) return driveErr('QBO_CLIENT_ID / QBO_CLIENT_SECRET are not set on the worker', 503, 'qbo_not_set_up');
  const what = rest[0] || 'status', m = request.method.toUpperCase();
  try {
    if (what === 'start' && m === 'GET') {   // -> {url}: the page sends the person to Intuit with a one-time state
      const st = b64url(crypto.getRandomValues(new Uint8Array(24)));
      await env.PINE_KV.put('qbo:state:' + st, '1', { expirationTtl: 600 });
      const d = await qboDiscovery(env);
      return jsonOk({ ok: true, url: d.authorization_endpoint + '?client_id=' + encodeURIComponent(env.QBO_CLIENT_ID) + '&response_type=code&scope=' + encodeURIComponent(QBO_SCOPE)
        + '&redirect_uri=' + encodeURIComponent(QBO_REDIRECT) + '&state=' + st });
    }
    if (what === 'status' && m === 'GET') {
      const t = await qboGetTok(env); const errors = JSON.parse((await env.PINE_KV.get('qbo:errors')) || '[]').slice(0, 10);
      const base = { ok: true, env: qboProd(env) ? 'production' : 'sandbox', errors };
      if (!t || !t.refresh) return jsonOk(Object.assign(base, { connected: false }));
      if (t.disconnected) return jsonOk(Object.assign(base, { connected: false, reason: t.reason || 'Disconnected', realm: t.realm }));
      let company = '';
      try { const c = await qboCall(env, 'GET', '/companyinfo/' + t.realm); company = (c.CompanyInfo && c.CompanyInfo.CompanyName) || ''; }
      catch (e) { await qboLog(env, 'status', e); if (e.code === 'qbo_reconnect') return jsonOk(Object.assign(base, { connected: false, reason: e.message, realm: t.realm })); throw e; }
      const n = await qboGetTok(env);
      return jsonOk(Object.assign(base, { connected: true, realm: t.realm, company, tokenEnv: t.env, connectedAt: t.connectedAt, refreshExpires: new Date(n.refreshExp).toISOString() }));
    }
    if (what === 'disconnect' && m === 'POST') {
      const t = await qboGetTok(env);
      if (t && t.refresh) { try { const d = await qboDiscovery(env);
        await fetch(d.revocation_endpoint, { method: 'POST', headers: { Authorization: qboBasic(env), Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t.refresh }) }); } catch (e) {} }
      await env.PINE_KV.delete('qbo:tok');
      return jsonOk({ ok: true, connected: false });
    }
    if (what === 'vendors' && m === 'GET') {
      const q = String(params.get('q') || '').trim();
      const r = await qboQuery(env, "select Id, DisplayName from Vendor where Active = true" + (q ? " and DisplayName like '%" + qboQ(q) + "%'" : '') + ' maxresults 50');
      return jsonOk({ ok: true, vendors: (r.Vendor || []).map(v => ({ id: v.Id, name: v.DisplayName })) });
    }
    if (what === 'accounts' && m === 'GET') {
      const r = await qboQuery(env, "select Id, FullyQualifiedName, AccountType from Account where Active = true maxresults 300");
      return jsonOk({ ok: true, accounts: (r.Account || []).filter(a => /Cost of Goods Sold|Expense/.test(a.AccountType)).map(a => ({ id: a.Id, name: a.FullyQualifiedName, type: a.AccountType })) });
    }
    if (what === 'bill' && m === 'POST') return await qboSendBill(request, vbEnv(request, env));   // v45 caller's token
    return jsonError('Unknown QuickBooks route. Try GET /proxy/qbo/status, /start, /vendors, /accounts; POST /proxy/qbo/bill, /disconnect', 404);
  } catch (e) {
    await qboLog(env, what, e);
    return driveErr(e.message || 'QuickBooks error', e.status || 502, e.code || 'qbo_error', { intuit_tid: e.tid || '' });
  }
}

// Vendor Bills record (Airtable) -> one QuickBooks Bill, with the vendor's PDF attached. POST {rec:"recXXXXXXXXXXXXXX"}
// v45: the caller's Airtable token first (the apps' sign-in, checked by pdCallerOk), then the worker's own
function vbTok(env) { return env._callerAt || env.AIRTABLE_WRITE_TOKEN || env.AIRTABLE_TOKEN; }
function vbEnv(request, env) { const t = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim(); return t ? Object.assign({}, env, { _callerAt: t }) : env; }
async function vbGet(env, rec) {
  const tok = vbTok(env);
  const r = await fetch('https://api.airtable.com/v0/' + VB.base + '/' + VB.table + '/' + rec + '?returnFieldsByFieldId=true', { headers: { Authorization: 'Bearer ' + tok } });
  if (!r.ok) throw qboErr('Vendor Bills record not found', 404, 'no_bill_record');
  return r.json();
}
async function vbPatch(env, rec, fields) {
  const tok = vbTok(env);
  const r = await fetch('https://api.airtable.com/v0/' + VB.base + '/' + VB.table + '/' + rec, { method: 'PATCH',
    headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields, typecast: true }) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw qboErr('Airtable ' + r.status + ': ' + ((j.error && j.error.message) || ''), 502, 'airtable_write'); }
}
async function qboSendBill(request, env) {
  const b = await request.json().catch(() => ({}));
  const rec = String(b.rec || '');
  if (!/^rec[A-Za-z0-9]{14}$/.test(rec)) return driveErr('Pass {"rec":"recXXXXXXXXXXXXXX"} (a Vendor Bills record)', 400, 'bad_params');
  const F = VB.f, x = (await vbGet(env, rec)).fields || {};
  if (x[F.qboId]) return driveErr('Already in QuickBooks (bill ' + x[F.qboId] + ')', 409, 'already_sent');
  if (x[F.status] !== 'Checked') return driveErr('Mark the bill Checked first', 409, 'not_checked');
  const po = String(x[F.pinePo] || '').trim(), total = +x[F.total];
  if (!po) return driveErr('The bill has no Pine PO', 422, 'no_po');
  if (!(total > 0)) return driveErr('The bill has no total', 422, 'no_total');
  if (!x[F.billDate]) return driveErr('The bill has no bill date', 422, 'no_date');
  try {
    // vendor: the mapped QuickBooks name, exact; in the test company a missing vendor is created so the flow can be tried
    const label = String(x[F.vendor] || '').trim(), vname = QBO_VENDORS[label.toLowerCase()] || label;
    let v = (await qboQuery(env, "select Id, DisplayName from Vendor where DisplayName = '" + qboQ(vname) + "'")).Vendor;
    v = v && v[0];
    if (!v && !qboProd(env)) v = (await qboCall(env, 'POST', '/vendor', { DisplayName: vname })).Vendor;
    if (!v) throw qboErr('No QuickBooks vendor named "' + vname + '"', 422, 'qbo_no_vendor');
    // account: Pine MFG COGS (or :Samples); the test company falls back to its own Cost of Goods Sold
    const acctName = x[F.samples] ? QBO_SAMPLES_ACCOUNT : QBO_ACCOUNT;
    let a = (await qboQuery(env, "select Id, FullyQualifiedName from Account where FullyQualifiedName = '" + qboQ(acctName) + "'")).Account;
    a = a && a[0];
    if (!a && !qboProd(env)) { const c = (await qboQuery(env, "select Id, FullyQualifiedName from Account where AccountType = 'Cost of Goods Sold' maxresults 1")).Account; a = c && c[0]; }
    if (!a) throw qboErr('No QuickBooks account "' + acctName + '"', 422, 'qbo_no_account');
    // duplicate guard (v46): this vendor's bills around the invoice date; the same total and the same PO (with or without -n),
    // or the same total within 3 days of the invoice date, is already in QuickBooks -> stop
    const day = s => Date.parse(String(s || '').slice(0, 10) + 'T00:00:00Z'), d0 = day(x[F.billDate]), iso = ms => new Date(ms).toISOString().slice(0, 10);
    const near = (await qboQuery(env, "select Id, DocNumber, TotalAmt, TxnDate from Bill where VendorRef = '" + v.Id + "' and TxnDate >= '" + iso(d0 - 45 * 864e5) + "' and TxnDate <= '" + iso(d0 + 15 * 864e5) + "' maxresults 500")).Bill || [];
    const base = s => String(s || '').trim().toUpperCase().replace(/-\d+$/, ''), P = po.toUpperCase().replace(/-\d+$/, '');
    const dup = near.filter(d => base(d.DocNumber) === P);
    const same = near.find(d => Math.abs(+d.TotalAmt - total) < 0.005 && (base(d.DocNumber) === P || Math.abs(day(d.TxnDate) - d0) <= 3 * 864e5));
    if (same) { let airtableSaved = true; try { await vbPatch(env, rec, { [F.qboId]: same.Id, [F.status]: 'Sent to QuickBooks', [F.notes]: ((x[F.notes] || '') + '\nAlready in QuickBooks as bill ' + same.Id + ' (not sent again).').trim() }); } catch (e) { airtableSaved = false; }
      return jsonOk({ ok: true, already: true, billId: same.Id, airtableSaved }); }
    // bill no.: the PO; a second bill on the same PO for this vendor (S&S warehouses) gets -2, -3 ...
    const used = new Set(dup.map(d => String(d.DocNumber || '').trim().toUpperCase())); let docNo = po;
    if (used.has(po.toUpperCase()) || dup.length) { let n = used.has(P) && ![...used].some(u => /-\d+$/.test(u)) ? 2 : 1; while (used.has((P + '-' + n).toUpperCase())) n++; docNo = (used.has(P) || dup.length) ? P + '-' + n : po; }   // v46: the next free -n
    const desc = [x[F.kind] === 'Order confirmation' ? 'Order' : 'Invoice', x[F.docNo], invShortWh(x[F.warehouse])].filter(Boolean).join(' ');   // v47: a short place
    const bill = { VendorRef: { value: v.Id }, TxnDate: x[F.billDate], DocNumber: docNo.slice(0, 21),
      Line: [{ DetailType: 'AccountBasedExpenseLineDetail', Amount: Math.round(total * 100) / 100, Description: desc.slice(0, 4000),
        AccountBasedExpenseLineDetail: { AccountRef: { value: a.Id } } }],
      PrivateNote: ('Pine Apps · Vendor Bills ' + rec + (x[F.freight] ? ' · freight ' + x[F.freight] : '')).slice(0, 4000) };
    if (x[F.dueDate]) bill.DueDate = x[F.dueDate];
    // v47: Terms ("Net 30" -> QuickBooks' term with 30 due days), and the due date from it when the invoice has none
    const tm = String(x[F.terms] || '').match(/net\s*(\d{1,3})/i);
    if (tm) { try { const terms = (await qboQuery(env, 'select Id, Name, DueDays from Term')).Term || [];
      const t = terms.find(q => +q.DueDays === +tm[1] && /net/i.test(q.Name || '')) || terms.find(q => +q.DueDays === +tm[1]);
      if (t) bill.SalesTermRef = { value: t.Id };
      if (!bill.DueDate && d0) bill.DueDate = iso(d0 + +tm[1] * 864e5); } catch (e) {} }
    const made = await qboCall(env, 'POST', '/bill', bill), id = made.Bill && made.Bill.Id;
    let airtableSaved = true;
    try { await vbPatch(env, rec, { [F.qboId]: id, [F.status]: 'Sent to QuickBooks' }); } catch (e) { airtableSaved = false; await qboLog(env, 'airtable', e); }   // v45
    // the vendor's PDF, attached to the bill (a failed attachment doesn't undo the bill)
    // v55: no PDF (the email is the confirmation) -> the email as "<Vendor> <doc #> confirmation.txt"
    let attached = false, attachedAs = null;
    if (x[F.gmailId] && env.GOOGLE_SA_KEY) { try { attachedAs = await qboAttachPdf(env, String(x[F.gmailId]), id, x[F.docNo] || po, label); attached = !!attachedAs; }
      catch (e) { await qboLog(env, 'attach', e); await vbPatch(env, rec, { [F.notes]: ((x[F.notes] || '') + '\n' + (e.what || 'PDF') + ' not attached: ' + e.message + (e.tid ? ' (intuit_tid ' + e.tid + ')' : '')).trim() }); } }
    return jsonOk({ ok: true, billId: id, docNumber: docNo, vendor: v.DisplayName, account: a.FullyQualifiedName, attached, attachedAs, airtableSaved, intuit_tid: made._tid });
  } catch (e) {
    await qboLog(env, 'bill', e);
    try { await vbPatch(env, rec, { [F.status]: 'Error', [F.notes]: ((x[F.notes] || '') + '\n' + new Date().toISOString().slice(0, 16) + ' QuickBooks: ' + e.message + (e.tid ? ' (intuit_tid ' + e.tid + ')' : '')).trim() }); } catch (z) {}
    throw e;
  }
}
async function qboAttachPdf(env, gmailId, billId, name, vendor) {
  const g = await gmailGet(env, '/messages/' + encodeURIComponent(gmailId) + '?format=full');
  const pdf = invParts(g.payload, []).find(a => /pdf/i.test(a.mimeType || '') || /\.pdf$/i.test(a.filename || ''));
  if (!pdf) {   // v55: the email is the confirmation -> attach it as text
    try {
      const txt = await invConfirmationText(env, g, vendor, name);
      const fname = (String((vendor ? vendor + ' ' : '') + (name || 'order') + ' confirmation.txt').replace(/[^\w.\- ]/g, '_')).slice(0, 100);
      await qboUpload(env, billId, fname, 'text/plain', new TextEncoder().encode(txt));
    } catch (e) { e.what = 'Confirmation'; throw e; }
    return 'txt';
  }
  const a = await gmailGet(env, '/messages/' + encodeURIComponent(gmailId) + '/attachments/' + encodeURIComponent(pdf.att));
  const bin = Uint8Array.from(atob(String(a.data || '').replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const fname = (String(pdf.filename || name + '.pdf').replace(/[^\w.\- ]/g, '_')).slice(0, 100);
  await qboUpload(env, billId, fname, 'application/pdf', bin);
  return 'pdf';
}
// one file -> a QuickBooks Attachable on the bill (v44's upload, shared by the PDF and, v55, the confirmation text)
async function qboUpload(env, billId, fname, ctype, bin) {
  const meta = { AttachableRef: [{ EntityRef: { type: 'Bill', value: billId } }], FileName: fname, ContentType: ctype };
  const bnd = 'pine' + Date.now();
  const enc = new TextEncoder();
  const pre = enc.encode('--' + bnd + '\r\nContent-Disposition: form-data; name="file_metadata_01"\r\nContent-Type: application/json\r\n\r\n' + JSON.stringify(meta)
    + '\r\n--' + bnd + '\r\nContent-Disposition: form-data; name="file_content_01"; filename="' + fname + '"\r\nContent-Type: ' + ctype + '\r\n\r\n');
  const post = enc.encode('\r\n--' + bnd + '--\r\n');
  const body = new Uint8Array(pre.length + bin.length + post.length); body.set(pre, 0); body.set(bin, pre.length); body.set(post, pre.length + bin.length);
  await qboCall(env, 'POST', '/upload', body, 'multipart/form-data; boundary=' + bnd);
  return true;
}
// daily: keep the 100-day refresh token alive (each refresh renews it)
async function qboKeepAlive(env) {
  if (!env.PINE_KV || !env.QBO_CLIENT_ID) return 'skip';
  const t = await qboGetTok(env); if (!t || t.disconnected || !t.refresh) return 'not connected';
  if (Date.now() - (t.refreshedAt || 0) < 20 * 3600e3) return 'fresh';
  try { await qboAccess(env, true); return 'refreshed'; } catch (e) { await qboLog(env, 'keepalive', e); return 'failed: ' + e.message; }
}

// v47: "Lockport, IL" out of "1234 Main St, Lockport, IL 60441"
function invShortWh(s) { s = String(s || '').replace(/\s+/g, ' ').trim(); if (!s) return '';
  const m = s.match(/([A-Za-z][A-Za-z .'-]*?),\s*([A-Z]{2})\b(?!.*,\s*[A-Z]{2}\b)/);
  if (/\d/.test(s) && m) return (m[1].replace(/^.*\b(st|street|ave|avenue|rd|road|blvd|dr|drive|way|pkwy|hwy|suite|ste)\.?\s+/i, '').trim() + ', ' + m[2]).slice(0, 40);
  return s.slice(0, 40); }
// v47: the invoice sweep (cron, or POST /proxy/invoices/sweep): new emails under the vendor labels -> Vendor Bills, then matched
const INV_SHIP_RE = /\b(ship(ped|ment|ping)\s+(notice|notification|confirmation)|has shipped|have shipped|is on (its|the) way|tracking (number|info)|out for delivery|delivered)\b/i;
const INV_OC_VENDORS = /^(as colou?r|la apparel|los angeles apparel)$/i;
function invSkipRule(d, vendor) {
  if (d.kind === 'shipment_notice') return 'shipment notice';
  if (d.kind === 'other') return 'not an invoice';
  if (d.kind === 'order_confirmation' && !INV_OC_VENDORS.test(String(vendor || '').trim())) return 'order confirmation (this vendor invoices separately)';
  return '';
}
async function invSweep(env, opts) {
  opts = opts || {};
  const out = { ok: true, saved: [], already: [], skipped: [], errors: [], later: 0 };
  if (!env.PINE_KV) return Object.assign(out, { ok: false, error: 'PINE_KV is not bound' });
  if (!env.ANTHROPIC_API_KEY) return Object.assign(out, { ok: false, error: 'ANTHROPIC_API_KEY is not set' });
  const budget = Math.max(20, Math.min(900, +env.INVOICE_SWEEP_BUDGET || 45));
  let n = 1;   // Google sign-in
  const labels = opts.labels || (n++, await invLabels(env));
  const after = new Date(Date.now() - (opts.days || 3) * 864e5).toISOString().slice(0, 10).replace(/-/g, '/');
  const todo = [];
  for (const l of labels.filter(x => x.vendor)) {
    if (n + 1 > budget) { out.later++; continue; }
    n++; const j = await gmailGet(env, '/messages?labelIds=' + encodeURIComponent(l.id) + '&maxResults=15&q=' + encodeURIComponent('after:' + after));
    (j.messages || []).forEach(m => todo.push({ id: m.id, vendor: l.vendor }));
  }
  // v49: one KV entry for the done list (and failure counts), read once, written once
  let DS = null; try { DS = JSON.parse(await env.PINE_KV.get('inv:doneset') || 'null'); } catch (e) { DS = null; }
  if (!DS) { DS = { d: {}, f: {} }; try { const old = await env.PINE_KV.list({ prefix: 'inv:done:' }); (old.keys || []).forEach(k => { DS.d[k.name.slice(9)] = Date.now(); }); } catch (e) {} }
  DS.d = DS.d || {}; DS.f = DS.f || {}; const cut = Date.now() - 30 * 864e5; Object.keys(DS.d).forEach(k => { if (DS.d[k] < cut) delete DS.d[k]; });
  let dirty = true;
  const seen = new Set(), done = async (id) => { DS.d[id] = Date.now(); delete DS.f[id]; dirty = true; };
  for (const m of todo) {
    if (seen.has(m.id)) continue; seen.add(m.id);
    if (DS.d[m.id]) continue;
    if (n + 15 > budget) { out.later++; continue; }
    try {
      n++; const g = await gmailGet(env, '/messages/' + encodeURIComponent(m.id) + '?format=full'), subj = invHeader(g.payload, 'subject');
      const tag = m.vendor + ' "' + String(subj).slice(0, 60) + '"';
      if (INV_SHIP_RE.test(subj)) { await done(m.id, 'shipment'); out.skipped.push(tag + ' (shipment notice)'); continue; }
      if (/order\s+(confirmation|acknowledg)/i.test(subj) && !INV_OC_VENDORS.test(m.vendor)) { await done(m.id, 'order confirmation'); out.skipped.push(tag + ' (order confirmation)'); continue; }
      const pdfs = invParts(g.payload, []).filter(a => /pdf/i.test(a.mimeType || '') || /\.pdf$/i.test(a.filename || ''));
      const atts = pdfs.length > 1 ? pdfs.slice(0, 3).map(a => a.att) : [''];   // one bill per PDF; one PDF (or none) = the email, as "Save as a bill"
      let failed = '';
      for (const att of atts) {
        if (n + 14 > budget) { failed = 'later'; break; }
        const p = new URLSearchParams({ id: m.id }); if (att) p.set('att', att);
        n += 7; const resp = await invSave(env, labels, p, { skip: invSkipRule });   // v50: +1 (same-invoice check)
        const r = await resp.json().catch(() => ({}));
        if (!resp.ok || !r.ok) { failed = r.error || ('HTTP ' + resp.status); break; }
        if (r.skipped) { out.skipped.push(tag + ' (' + r.skipped + ')'); continue; }
        if (r.already) { out.already.push(tag); continue; }
        let match = '';
        try { n += 7; const mr = await vbMatch(env, r.rec); match = mr.match || ''; } catch (e) { match = 'match failed: ' + String(e.message).slice(0, 80); }
        out.saved.push(tag + ' -> ' + r.rec + (match ? ' (' + match + ')' : ''));
      }
      if (failed === 'later') { out.later++; continue; }
      if (failed) {
        const f = (+DS.f[m.id] || 0) + 1; dirty = true;
        if (f >= 3) await done(m.id); else DS.f[m.id] = f;
        out.errors.push(tag + ' ' + failed.slice(0, 160) + ' (try ' + f + ' of 3)'); continue;
      }
      await done(m.id, 'done');
    } catch (e) { out.errors.push(m.vendor + ' ' + m.id + ' ' + String(e && e.message).slice(0, 160)); if (e && e.signin) break; }
  }
  if (n + 25 <= budget) { DS.r = DS.r || {}; const rc = Date.now() - 2 * 864e5; Object.keys(DS.r).forEach(k => { if (DS.r[k] < rc) delete DS.r[k]; });
    try { out.rematched = await vbRematch(env, 2, DS.r); n += 22; dirty = true; } catch (e) { out.rematched = ['failed: ' + String(e.message).slice(0, 80)]; } }   // v48 · v49: 2 a run · v50: taking turns
  if (dirty) { try { await env.PINE_KV.put('inv:doneset', JSON.stringify(DS)); } catch (e) { out.errors.push('done list not saved: ' + String(e.message).slice(0, 80)); } }   // v49: once
  out.subrequests = n;
  try { await env.PINE_KV.put('health:inv', JSON.stringify({ at: new Date().toISOString(), ok: out.ok, saved: out.saved.length, already: out.already.length, skipped: out.skipped.length, errors: out.errors.length,
    rematched: (out.rematched || []).length, rematchFailed: (out.rematched || []).some(x => /failed|error/i.test(x)), later: out.later, calls: n, firstError: out.errors[0] ? String(out.errors[0]).replace(/"[^"]*"/g, '""').slice(0, 120) : '' })); } catch (e) {}   // v49: counts only
  return out;
}
// v47: which Purchasing lines a bill pays. Suppliers whose Name fits the vendor label; Ordered Line Items by PO, then a PO one
// typo away, then the order number in the printed PO. Writes Match, Supplier, Line item IDs, Cart total.
const VB_MATCH = { lineIds: 'fld1VRcnhMsokK4lq', cart: 'fld36EXtr9p4UhtVD', supplier: 'fldNaWBkuLRzXZT69' };
const VB_SUP = { 's&s': /^s\s*&\s*s/i, 'slc': /^slc/i, 'sanmar': /^san\s*mar/i, 'as colour': /^as colou?r/i, 'la apparel': /los angeles|^la apparel/i, 'bandana': /carolina creative/i };
const VB_LI = { table: 'tblJx5UlwO7oMSk5H', po: 'fldIUAnkNscvEVDjU', sup: 'fldoboa9QhrHbEe8A', ord: 'fldRNXpvna5jpa1v5', cost: 'fldC9tGPAuJuyYtTL' };
async function vbAt(env, path, opt) {
  const r = await fetch('https://api.airtable.com/v0/' + VB.base + '/' + path, Object.assign({}, opt || {}, { headers: { Authorization: 'Bearer ' + vbTok(env), 'Content-Type': 'application/json' } }));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw qboErr('Airtable ' + r.status + ': ' + ((j.error && j.error.message) || ''), 502, 'airtable');
  return j;
}
function vbPoVariants(p) {   // one digit off, or two neighbours swapped; only real MMDDYY dates
  const out = new Set(), ok = v => { const mm = +v.slice(0, 2), dd = +v.slice(2, 4); return mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31; };
  for (let i = 0; i < p.length; i++) { for (let d = 0; d <= 9; d++) { const v = p.slice(0, i) + d + p.slice(i + 1); if (v !== p && ok(v)) out.add(v); }
    if (i < p.length - 1 && p[i] !== p[i + 1]) { const v = p.slice(0, i) + p[i + 1] + p[i] + p.slice(i + 2); if (ok(v)) out.add(v); } }
  return [...out];
}
// v48: the lines whose costs add up to the bill's total (within $0.50); null unless exactly one such set
function vbSubset(lines, total) {
  const n = lines.length; if (!(total > 0) || n < 2 || n > 14) return null;
  const c = lines.map(r => +r.fields[VB_LI.cost] || 0); let hit = null, hits = 0;
  for (let m = 1; m < (1 << n); m++) { let t = 0; for (let i = 0; i < n; i++) if (m & (1 << i)) t += c[i];
    if (Math.abs(t - total) <= 0.5) { hits++; if (hits > 1) return null; hit = m; } }
  return hit ? lines.filter((r, i) => hit & (1 << i)) : null;
}
let VB_SUPC = null;   // v49: the supplier list, kept for a run
async function vbMatch(env, rec, opts) {
  opts = opts || {};
  const F = VB.f, x = (await vbGet(env, rec)).fields || {};
  if (x[F.match] === 'Picked by hand') return { ok: true, rec, match: 'Picked by hand', kept: true };
  const vend = String(x[F.vendor] || '').trim().toLowerCase(), supRe = VB_SUP[vend] || new RegExp('^' + vend.replace(/[^a-z0-9]+/g, '.*'), 'i');
  let sup = VB_SUPC && Date.now() - VB_SUPC.at < 600e3 ? VB_SUPC.list : null;   // v49: once per run (10 minutes)
  if (!sup) { sup = []; let off = '';
    for (let i = 0; i < 3; i++) { const j = await vbAt(env, 'tbldewW9XDeW7Yruf?returnFieldsByFieldId=true&pageSize=100&fields%5B%5D=fldsLqqLgIySfvNNg' + (off ? '&offset=' + off : '')); sup.push(...(j.records || [])); off = j.offset || ''; if (!off) break; }
    VB_SUPC = { at: Date.now(), list: sup }; }
  const supIds = new Set(sup.filter(r => supRe.test(String(r.fields.fldsLqqLgIySfvNNg || ''))).map(r => r.id));
  const q = f => vbAt(env, VB_LI.table + '?returnFieldsByFieldId=true&pageSize=100&filterByFormula=' + encodeURIComponent(f) + [VB_LI.po, VB_LI.sup, VB_LI.ord, VB_LI.cost].map(k => '&fields%5B%5D=' + k).join('')).then(j => (j.records || []).filter(r => (r.fields[VB_LI.sup] || []).some(id => supIds.has(id))));
  const esc = v => String(v).replace(/'/g, '');
  const P = String(x[F.pinePo] || '').trim().toUpperCase(), base = P.replace(/-\d+$/, '');
  let lines = [], how = '';
  if (/^\d{6}$/.test(base)) {
    lines = await q(`AND({Ordered}, FIND('${esc(base)}', UPPER({PO #}&'')))`);
    if (P !== base) { const exact = lines.filter(r => String(r.fields[VB_LI.po] || '').toUpperCase().includes(P)); if (exact.length) lines = exact; }
    if (lines.length) how = 'Exact PO';
    if (!lines.length) { const vs = vbPoVariants(base); if (vs.length) { lines = await q(`AND({Ordered}, OR(${vs.map(v => `FIND('${v}', {PO #}&'')`).join(',')}))`); if (lines.length) how = 'PO fixed'; } }
  } else if (P === 'SAMPLES') {
    lines = await q(`AND({Ordered}, FIND('SAMPLE', UPPER({PO #}&'')), IS_AFTER({Ordered Timestamp}, DATEADD(TODAY(), -30, 'days')))`); if (lines.length) how = 'Exact PO';
  }
  if (!lines.length) { const on = (String(x[F.poPrinted] || '') + ' ' + String(x[F.notes] || '')).match(/\b(1\d{4})\b/);
    if (on) { lines = await q(`AND({Ordered}, FIND('${on[1]}', ARRAYJOIN({Invoice / Order Number Lookup})&''))`); if (lines.length) how = 'By order #'; } }
  if (!how) how = 'Needs a look';
  { const on = (String(x[F.poPrinted] || '') + ' ' + String(x[F.notes] || '')).match(/\bFOR\s*#?\s*(1\d{4})\b/i);   // v52: "FOR 11022" -> that order's lines only
    if (on && how !== 'By order #' && lines.length > 1) { const mine = lines.filter(r => String([].concat(r.fields[VB_LI.ord] || []).join(' ')).includes(on[1])); if (mine.length && mine.length < lines.length) lines = mine; } }
  // v48: a split order (one bill per shipment / warehouse): keep this bill's own lines
  const total = +x[F.total] || 0; let narrowed = false, others = [];
  if (lines.length > 1) {
    others = ((await vbAt(env, VB.table + '?returnFieldsByFieldId=true&pageSize=50&filterByFormula=' + encodeURIComponent('AND(RECORD_ID()!=\'' + rec + '\', OR(' + lines.map(r => `FIND('${r.id}', {Line item IDs}&'')`).join(',') + '))')
      + ['fld1VRcnhMsokK4lq', 'fld36EXtr9p4UhtVD', F.total, F.status, F.match].map(k => '&fields%5B%5D=' + k).join(''))).records || []);   // v52: + Match
    const claimed = new Set();
    others.forEach(b => { const ids = String(b.fields.fld1VRcnhMsokK4lq || '').split(/\s+/).filter(Boolean), cart = +b.fields.fld36EXtr9p4UhtVD, t = +b.fields[F.total];
      if (ids.length && (b.fields[F.match] === 'Picked by hand' || (ids.length < lines.length && Math.abs(cart - t) <= 0.5))) ids.forEach(id => claimed.add(id)); });   // v52: + picked by hand
    const free = lines.filter(r => !claimed.has(r.id));
    const sub = vbSubset(free, total) || (free.length === 1 && free.length < lines.length ? free : null);
    if (sub && sub.length < lines.length) { lines = sub; narrowed = true; }
    else if (free.length && free.length < lines.length) { lines = free; narrowed = true; how = 'Needs a look'; }   // v52: never another bill's lines
  }
  const cart = Math.round(lines.reduce((t, r) => t + (+r.fields[VB_LI.cost] || 0), 0) * 100) / 100;
  const sups = [...new Set(lines.flatMap(r => (r.fields[VB_LI.sup] || []).filter(id => supIds.has(id))))];
  const fields = { [F.match]: how, [VB_MATCH.lineIds]: lines.map(r => r.id).join('\n') };
  if (lines.length) { fields[VB_MATCH.cart] = cart; fields[VB_MATCH.supplier] = sups; }
  // v48: no Pine PO on the invoice ("FOR 11022") -> the matched lines' PO, when they share one
  let poSet = '';
  if (!P && lines.length) { const pos = [...new Set(lines.map(r => String(r.fields[VB_LI.po] || '').trim().toUpperCase().replace(/-\d+$/, '')).filter(v => /^\d{6}$/.test(v)))];
    if (pos.length === 1) { poSet = pos[0]; fields[F.pinePo] = poSet; } }
  await vbPatch(env, rec, fields);
  // v48: narrowed -> the other bills on these lines get one more look (they may now get the rest)
  const sibs = []; if (narrowed && !opts.sib) for (const b of others) { if (b.fields[F.status] === 'Sent to QuickBooks') continue; try { await vbMatch(env, b.id, { sib: true }); sibs.push(b.id); } catch (e) {} }
  return { ok: true, rec, match: how, lines: lines.length, cartTotal: lines.length ? cart : null, billTotal: total || null, narrowed, pinePo: poSet || undefined, sibs };
}
// v48: recent New bills that matched badly (no Pine PO, or Cart total off by more than $0.50) get matched again, a few a run
async function vbRematch(env, max, tried) {   // v50: tried = {bill record id: when}; one tried in the last 20 h waits its turn
  const F = VB.f, j = await vbAt(env, VB.table + '?returnFieldsByFieldId=true&pageSize=20&filterByFormula=' + encodeURIComponent("AND({Status}='New', IS_AFTER(CREATED_TIME(), DATEADD(NOW(), -7, 'days')), {Match}!='Picked by hand', OR({Pine PO}='', AND({Line item IDs}!='', ABS({Cart total}-{Total})>0.5)))")
    + [F.total, F.pinePo].map(k => '&fields%5B%5D=' + k).join(''));
  const out = [];
  const doneIds = new Set(); let k = 0;
  const recent = Date.now() - 20 * 36e5;
  for (const r of (j.records || [])) { if (doneIds.has(r.id)) continue; if (tried && tried[r.id] > recent) continue; if (k++ >= (max || 2)) break; if (tried) tried[r.id] = Date.now(); try { const m = await vbMatch(env, r.id); doneIds.add(r.id); (m.sibs || []).forEach(id => { doneIds.add(id); if (tried) tried[id] = Date.now(); }); out.push(r.id + ' ' + m.match + (m.narrowed ? ' narrowed' : '') + (m.pinePo ? ' PO ' + m.pinePo : '')); } catch (e) { out.push(r.id + ' ' + String(e.message).slice(0, 60)); } }
  return out;
}

// v44: save a read invoice as a Vendor Bills record (Status New). Same rules as /read; one record per email + attachment.
async function invSave(env, labels, params, opts) {
  const resp = await invRead(env, labels, params);
  if (resp.status !== 200) return resp;
  const j = await resp.json(), d = j.doc || {}, F = VB.f, tok = vbTok(env);
  const skip = opts && opts.skip && opts.skip(d, j.vendor); if (skip) return jsonOk({ ok: true, skipped: skip, doc: d });   // v47: the sweep's rules
  const gid = j.id + (params.get('att') ? ':' + params.get('att') : '');
  const ex = await fetch('https://api.airtable.com/v0/' + VB.base + '/' + VB.table + '?maxRecords=1&returnFieldsByFieldId=true&filterByFormula=' + encodeURIComponent("{Gmail message ID}='" + gid.replace(/'/g, '') + "'"), { headers: { Authorization: 'Bearer ' + tok } });
  const exj = await ex.json().catch(() => ({}));
  if (exj.records && exj.records[0]) return jsonOk({ ok: true, already: true, rec: exj.records[0].id, doc: d });
  const billName = (j.vendor + ' ' + (d.document_number || '')).trim();   // v50: the same invoice from a second email
  if (d.document_number) { const ex2 = await fetch('https://api.airtable.com/v0/' + VB.base + '/' + VB.table + '?maxRecords=1&returnFieldsByFieldId=true&filterByFormula=' + encodeURIComponent("{Bill}='" + billName.replace(/'/g, "\\'") + "'"), { headers: { Authorization: 'Bearer ' + tok } });
    const e2 = await ex2.json().catch(() => ({})); if (e2.records && e2.records[0]) return jsonOk({ ok: true, already: true, sameInvoice: true, rec: e2.records[0].id, doc: d }); }
  const kind = { invoice: 'Invoice', order_confirmation: 'Order confirmation', credit_memo: 'Credit memo' }[d.kind] || 'Other';
  const dt = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s : null, num = v => (typeof v === 'number' ? v : null);
  const po = String(d.pine_po || '').toUpperCase();
  const fields = { [F.bill]: (j.vendor + ' ' + (d.document_number || '')).trim(), [F.vendor]: j.vendor, [F.kind]: kind, [F.docNo]: d.document_number || '',
    [F.billDate]: dt(d.document_date), [F.dueDate]: dt(d.due_date), [F.terms]: d.terms || '', [F.poPrinted]: d.po_as_printed || '', [F.pinePo]: po,
    [F.warehouse]: invShortWh(d.ship_from_warehouse), [F.subtotal]: num(d.subtotal), [F.freight]: num(d.freight), [F.tax]: num(d.tax), [F.other]: num(d.other_charges),
    [F.total]: num(d.total), [F.lines]: d.line_count || (d.lines || []).length, [F.samples]: po === 'SAMPLES', [F.status]: 'New',
    [F.gmailId]: gid, [F.notes]: d.notes || '', [F.linesJson]: JSON.stringify(d.lines || []).slice(0, 90000) };
  Object.keys(fields).forEach(k => { if (fields[k] === null) delete fields[k]; });
  const r = await fetch('https://api.airtable.com/v0/' + VB.base + '/' + VB.table, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
    body: JSON.stringify({ records: [{ fields }], typecast: true }) });
  const rj = await r.json().catch(() => ({}));
  if (!r.ok) return jsonError('Airtable ' + r.status + ': ' + ((rj.error && rj.error.message) || 'save failed') + ' (this Airtable sign-in can\'t add Vendor Bills)', 502);
  return jsonOk({ ok: true, rec: rj.records[0].id, doc: d });
}

// =============================================================================
// v54: BACKORDER STOCK WATCH + ETA CHECK (notes/backorders.md)
// Writes only Backorders' Status, Stock Found, Stock Checked At and Status Changed At, and Status only Waiting -> Back in stock
// (stock vendors) or Waiting -> ETA reached (vendors with no stock feed). Any other status is never touched.
// =============================================================================
const BO = { base: 'appJkaLk8DykjsgHR', table: 'tblYvkScMwZ8HwdDP', garments: 'tblukWGm0CIelookM', gSsColor: 'fldUnCYQgAx8AhsMZ' };
const BO_F = { name: 'fldHjsyZNGtE9XiNo', vendor: 'fldZJ6FyIWHIi3F5n', style: 'fldewwkrrVTjHr8eF', colour: 'fldrJLSJFesde0bP7', gid: 'fldzDVRa5Nv36J3Cx',
  sizes: 'fldnPRCNV3gxiGWJ3', qty: 'fldOlt5JWDAswq0rZ', status: 'fldRkAyDlbvq6zVKi', stock: 'fldlPey8fqF3xejlT', stockAt: 'fldes3VogG6vI8tOH',
  eta: 'flda5Q2gleN1jYqea', changedAt: 'fldQaOlNgozDi4hMV' };
const BO_FEED = ['S&S', 'SanMar', 'AS Colour'];            // vendors with a stock feed; the rest get the ETA check
const BO_DEFAULTS = { budget: 10, max: 4, everyH: 3, cushion: 0, etaMax: 10 };
const BO_UNMATCHED_H = 24;                                  // "couldn't match" is tried again only after a day
const BO_UNMATCHED = "couldn't match";
const BO_SIZES = ['OS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', '6XL'];
const BO_SIZE_NORM = { XXL: '2XL', XXXL: '3XL', XXXXL: '4XL', '2X': '2XL', '3X': '3XL', '4X': '4XL', '5X': '5XL', '6X': '6XL', 'ONE SIZE': 'OS', OSFA: 'OS', OSFM: 'OS', 'O/S': 'OS' };
const BO_REC_RE = /^rec[A-Za-z0-9]{14}$/;
const BO_SM_WHSE = { 1: 'Seattle', 2: 'Cincinnati', 3: 'Dallas', 4: 'Reno', 5: 'Robbinsville', 6: 'Jacksonville', 7: 'Minneapolis', 12: 'Phoenix', 31: 'Richmond' };
const boSsStyles = new Map();   // "brand|STYLE" -> {id, name}: S&S style ids, kept for the isolate's life (saves a call per check)

function boOpts(env) {
  const n = (v, d, lo, hi) => { const x = parseFloat(v); return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d; };
  return { budget: Math.round(n(env.BACKORDER_BUDGET, BO_DEFAULTS.budget, 4, 900)), max: Math.round(n(env.BACKORDER_MAX, BO_DEFAULTS.max, 1, 20)),
    everyH: n(env.STOCK_EVERY_H, BO_DEFAULTS.everyH, 0.25, 168), cushion: Math.round(n(env.BACKORDER_CUSHION, BO_DEFAULTS.cushion, 0, 1000)), etaMax: BO_DEFAULTS.etaMax };
}
function boStr(v) { if (Array.isArray(v)) v = v[0]; if (v && typeof v === 'object') v = v.name || ''; return String(v == null ? '' : v).trim(); }
function boNormSize(s) { s = String(s || '').toUpperCase().trim(); return BO_SIZE_NORM[s] || s; }
// "M:2, L:4" (also "L×4") -> {M:2, L:4}
function boParseSizes(t) {
  const q = {};
  String(t || '').split(/[,;]/).forEach(p => { const m = /^\s*([0-9A-Za-z/ ]+?)\s*[:×x]\s*(\d+)\s*$/.exec(p); if (!m) return; const k = boNormSize(m[1]); if (+m[2] > 0) q[k] = (q[k] || 0) + (+m[2]); });
  return q;
}
// "Gildan 5000" / "Independent IND4000" / "Comfort Colors 1717 - Ivory" -> {brand, style}
function boParseStyle(s) {
  const toks = String(s || '').split(' - ')[0].trim().split(/\s+/).filter(Boolean);
  if (toks.length < 2) return { brand: '', style: (toks[0] || '').toUpperCase() };
  return { brand: toks.slice(0, -1).join(' '), style: toks[toks.length - 1].toUpperCase() };
}
function boNormBrand(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim(); }
// "Independent" (Airtable) = "Independent Trading Co." (S&S); "Bella Canvas" = "BELLA + CANVAS"
function boBrandMatch(a, b) { a = boNormBrand(a); b = boNormBrand(b); if (!a || !b) return false; return a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0 || a.split(' ')[0] === b.split(' ')[0]; }
// "11/18 2:15p" in Fort Collins time
function boWhen(d) {
  const p = {}; new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })
    .formatToParts(d).forEach(x => { p[x.type] = x.value; });
  return `${p.month}/${p.day} ${p.hour}:${p.minute}${String(p.dayPeriod || '').charAt(0).toLowerCase()}`;
}
function boDenverDay(d) {
  const p = {}; new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).forEach(x => { p[x.type] = x.value; });
  return `${p.year}-${p.month}-${p.day}`;
}
function boMiss(why) { const e = new Error(why); e.unmatched = true; return e; }
function boOut() { const e = new Error('out of calls'); e.budget = true; return e; }

// ---- colour matching: Purchasing v109's rules (colorMatch), first hit wins:
//   1 exact (spaces / punctuation ignored) · 2 same words once abbreviations are spelled out ("Dk Gry Hthr") · 3 another word order
//   · 4 cut short mid-word · 5 one word 1-2 letters off · 6 every word of ours inside one vendor name. Steps 2-6 need exactly one
//   vendor colour to fit, and the finish words (Heather, Triblend, ...) must agree, so "Black" is never "Black Heather".
const BO_CABBR = { DK: 'DARK', DRK: 'DARK', LT: 'LIGHT', LGT: 'LIGHT', HTHR: 'HEATHER', HTHER: 'HEATHER', HTR: 'HEATHER', HTH: 'HEATHER', HTHRD: 'HEATHER', HEATHERED: 'HEATHER',
  GRY: 'GREY', GRAY: 'GREY', ATH: 'ATHLETIC', ATHL: 'ATHLETIC', CHAR: 'CHARCOAL', CHRCL: 'CHARCOAL', NVY: 'NAVY', BLK: 'BLACK', WHT: 'WHITE', RYL: 'ROYAL',
  TRBLND: 'TRIBLEND', TRIBLND: 'TRIBLEND', MRBL: 'MARBLE', VNTG: 'VINTAGE', SLD: 'SOLID' };
const BO_CMODS = { HEATHER: 1, TRIBLEND: 1, MARBLE: 1, MELANGE: 1, SLUB: 1, ACID: 1, MINERAL: 1, VINTAGE: 1, NEON: 1, FLECK: 1, SPECKLE: 1, SPECKLED: 1, CAMO: 1, SOLID: 1, FROST: 1, WASH: 1, WASHED: 1, PIGMENT: 1, DYED: 1, DYE: 1 };
function boCKey(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function boCWords(s) { return String(s || '').toUpperCase().replace(/TRI[\s-]*BLEND/g, 'TRIBLEND').split(/[^A-Z0-9]+/).filter(Boolean).map(w => BO_CABBR[w] || w); }
function boCMods(ws) { return ws.filter(w => BO_CMODS[w]).sort().join(' '); }
function boEditDist(a, b) { if (Math.abs(a.length - b.length) > 2) return 9; const d = []; for (let i = 0; i <= a.length; i++) d[i] = [i]; for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; }
function boCutShort(a, b, raw) { const n = a.length; if (!n || n > b.length || (n < b.length && String(raw || '').trim().length < 13)) return false;
  for (let i = 0; i < n - 1; i++) if (a[i] !== b[i]) return false; const x = a[n - 1], y = b[n - 1]; return x.length >= 2 && x.length < y.length && y.indexOf(x) === 0; }
function boOneTypo(a, b) { if (a.length !== b.length) return false; let diff = -1; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { if (diff >= 0) return false; diff = i; }
  if (diff < 0) return false; const x = a[diff], y = b[diff], n = Math.min(x.length, y.length); if (n < 5 || /^\d+$/.test(x + y)) return false; return boEditDist(x, y) <= (n >= 7 ? 2 : 1); }
function boColorMatch(rows, color) {
  const ck = boCKey(color); if (!ck) return { rows: [], how: '' };
  const ex = rows.filter(r => boCKey(r.color) === ck); if (ex.length) return { rows: ex, how: 'exact' };
  const mw = boCWords(color), mods = boCMods(mw), mn = mw.join(' '), ms = mw.slice().sort().join(' '), seen = {}, names = [];
  rows.forEach(r => { const k = boCKey(r.color); if (!k || seen[k]) return; seen[k] = 1; const w = boCWords(r.color); names.push({ k, w, raw: r.color, mods: boCMods(w) }); });
  const one = (test, how) => { const hit = names.filter(x => (how === 'cut' || x.mods === mods) && test(x.w, x.raw)); if (hit.length !== 1) return null;
    return { rows: rows.filter(r => boCKey(r.color) === hit[0].k), how }; };
  return one(w => w.join(' ') === mn, 'abbr')
    || one(w => w.slice().sort().join(' ') === ms, 'order')
    || one((w, raw) => boCutShort(w, mw, raw) || boCutShort(mw, w, color), 'cut')
    || one(w => boOneTypo(mw, w), 'typo')
    || one(w => { const big = mw.filter(x => x.length >= 3); return big.length > 0 && big.every(x => w.indexOf(x) >= 0); }, 'word')
    || { rows: [], how: '' };
}

// ---- calls, counted against the run's budget (ctx.n / ctx.budget)
async function boFetch(ctx, url, init) {
  if (ctx.n + 1 > ctx.budget) throw boOut();
  ctx.n++;
  return fetch(url, init);
}
async function boAt(ctx, tok, path, init) {
  const r = await boFetch(ctx, `https://api.airtable.com/v0/${BO.base}/${path}`, Object.assign({}, init, { headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' } }));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error('Airtable ' + r.status + ' ' + JSON.stringify(j.error || j).slice(0, 160)); e.status = r.status; throw e; }
  return j;
}
function boFieldsQ(ids) { return ids.map(x => '&fields%5B%5D=' + x).join(''); }
const BO_READ = Object.keys(BO_F).map(k => BO_F[k]);
function boRec(r) {
  const f = r.fields || {};
  return { id: r.id, name: boStr(f[BO_F.name]), vendor: boStr(f[BO_F.vendor]), style: boStr(f[BO_F.style]), colour: boStr(f[BO_F.colour]), gid: boStr(f[BO_F.gid]),
    sizes: boParseSizes(f[BO_F.sizes]), qty: +f[BO_F.qty] || 0, status: boStr(f[BO_F.status]), stock: String(f[BO_F.stock] || ''), stockAt: boStr(f[BO_F.stockAt]),
    eta: boStr(f[BO_F.eta]).slice(0, 10) };
}
// due for a stock check: Waiting, a stock vendor, never checked or checked over everyH hours ago ("couldn't match": a day)
function boDue(b, now, o) {
  if (b.status !== 'Waiting' || BO_FEED.indexOf(b.vendor) < 0) return false;
  if (!b.stockAt) return true;
  const age = (now - Date.parse(b.stockAt)) / 3600e3; if (!Number.isFinite(age)) return true;
  return age >= (b.stock.indexOf(BO_UNMATCHED) === 0 ? BO_UNMATCHED_H : o.everyH);
}
function boEtaDue(b, today) { return b.status === 'Waiting' && BO_FEED.indexOf(b.vendor) < 0 && /^\d{4}-\d{2}-\d{2}$/.test(b.eta) && b.eta <= today; }
// calls one check usually takes (S&S: 1 once its style id is known)
function boCost(b) {
  if (b.vendor === 'S&S') { const p = boParseStyle(b.style); return boSsStyles.has(boNormBrand(p.brand) + '|' + p.style) ? 1 : 2; }
  if (b.vendor === 'AS Colour') return asTokenCache ? 2 : 3;
  return 1;   // SanMar: inventory (+ productinfo only when the colour needs the full names)
}

// ---- vendors: each returns {label, rows:[{color, size, wh:[{name, qty}]}]} or throws (boMiss = couldn't match; else a vendor error)
async function boSsRows(ctx, env, brand, style) {
  if (!env.SS_ACCOUNT || !env.SS_API_KEY) throw new Error('S&S keys not set on the worker');
  const headers = { Authorization: 'Basic ' + btoa(`${env.SS_ACCOUNT}:${env.SS_API_KEY}`), Accept: 'application/json' };
  const key = boNormBrand(brand) + '|' + style;
  let hit = boSsStyles.get(key);
  if (!hit) {
    // S&S wants its own brand + style ("Independent Trading Co. IND4000"): find the style id by the style number, brand checked
    const r = await boFetch(ctx, `${SS_BASE}/styles/?search=${encodeURIComponent(style)}&fields=styleID,brandName,styleName`, { headers });
    const j = await r.json().catch(() => null);
    if (!r.ok && r.status !== 404) throw new Error('S&S ' + r.status);
    const hits = (Array.isArray(j) ? j : []).filter(s => String(s.styleName || '').toUpperCase() === style);
    const pick = brand ? hits.filter(s => boBrandMatch(s.brandName, brand))[0] : (hits.length === 1 ? hits[0] : null);
    if (!pick) throw boMiss(hits.length ? `${style} is ${hits.map(s => s.brandName).slice(0, 3).join(' / ')} at S&S, not ${brand || 'one brand'}` : `style "${(brand + ' ' + style).trim()}" not found`);
    hit = { id: pick.styleID, name: (pick.brandName + ' ' + pick.styleName).trim() };
    boSsStyles.set(key, hit);
  }
  const r = await boFetch(ctx, `${SS_BASE}/products/?styleid=${encodeURIComponent(hit.id)}&fields=styleID,colorName,sizeName,qty,warehouses`, { headers });
  const j = await r.json().catch(() => null);
  if (r.status === 404) { boSsStyles.delete(key); throw boMiss(`style "${hit.name}" has no products`); }
  if (!r.ok || !Array.isArray(j)) throw new Error('S&S ' + r.status);
  return { label: hit.name, rows: j.map(p => ({ color: p.colorName, size: p.sizeName,
    wh: (Array.isArray(p.warehouses) ? p.warehouses : []).map(w => ({ name: String(w.warehouseAbbr || w.abbr || w.warehouse || '').toUpperCase(), qty: +(w.qty != null ? w.qty : w.quantity) || 0, ds: !!w.dropship }))
      .filter(w => !w.ds && w.name !== 'DS') })) };   // DS = dropship, never stock
}
const BO_SM_HOUSE = /^(port (and |& )?co(mpany)?|port authority|district|sport ?tek)$/;
// SanMar style codes, best first (Purchasing's sanmarCodes): house brands as typed, Bella Canvas BC…, Next Level NL… then the mill number
function boSanmarCodes(brand, style) {
  const b = boNormBrand(brand), s = style;
  if (BO_SM_HOUSE.test(b)) return [s];
  if (b === 'bella canvas' || b === 'bella') return [s.indexOf('BC') === 0 ? s : 'BC' + s];
  const out = []; if (/^next level/.test(b) && s.indexOf('NL') !== 0) out.push('NL' + s);
  out.push(s); return out;
}
function boXmlAll(xml, tag) { const re = new RegExp('<(?:[\\w-]+:)?' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?' + tag + '>', 'g'); const out = []; let m; while ((m = re.exec(xml))) out.push(m[1]); return out; }
async function boSanmarPost(ctx, env, service, q) {
  const svc = SANMAR_STREAM[service], envName = env.SANMAR_ENV === 'edev' ? 'edev' : 'prod';
  const r = await boFetch(ctx, SANMAR_HOSTS[envName] + svc.path, { method: 'POST', headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '""', Accept: 'text/xml, application/xml' }, body: svc.build(env, q) });
  const xml = await r.text();
  if (!r.ok && !/<(?:[\w-]+:)?(Fault|errorOccurred)[\s>]/.test(xml)) throw new Error('SanMar ' + r.status);
  return xml;
}
async function boSanmarRows(ctx, env, brand, style, colour) {
  if (!env.SANMAR_CUSTOMER || !env.SANMAR_USER || !env.SANMAR_PASS) throw new Error('SanMar keys not set on the worker');
  const codes = boSanmarCodes(brand, style);
  let lastWhy = `style "${(brand + ' ' + style).trim()}" not found`;
  for (const code of codes) {
    const xml = await boSanmarPost(ctx, env, 'inventory', { style: code });
    if (/<(?:[\w-]+:)?Fault[\s>]/.test(xml) || sanmarTag(xml, 'errorOccurred') === 'true') { lastWhy = `${code}: ${(sanmarTag(xml, 'message') || sanmarTag(xml, 'faultstring') || 'not found').slice(0, 80)}`; continue; }
    let rows = boXmlAll(xml, 'sku').map(s => ({ color: sanmarTag(s, 'color') || '', size: sanmarTag(s, 'size') || '',
      wh: boXmlAll(s, 'whse').map(w => ({ name: sanmarTag(w, 'whseName') || BO_SM_WHSE[+sanmarTag(w, 'whseID')] || ('#' + (sanmarTag(w, 'whseID') || '?')), qty: +sanmarTag(w, 'qty') || 0 })) }));
    if (!rows.length) { lastWhy = `${code}: no stock answer`; continue; }
    // inventory names colours by SanMar's short catalog colour ("Dk Gry Hthr"); productinfo gives the full names, only when needed
    if (!boColorMatch(rows, colour).rows.length && ctx.n + 1 <= ctx.budget) {
      try {
        const info = await boSanmarPost(ctx, env, 'productinfo', { style: code }), names = {};
        boXmlAll(info, 'listResponse').forEach(x => { const full = sanmarTag(x, 'color'), cat = sanmarTag(x, 'catalogColor'); if (full && cat) names[cat.toUpperCase()] = full; });
        const full = c => { const u = String(c || '').trim().toUpperCase(); if (names[u]) return names[u]; const h = Object.keys(names).filter(k => k.indexOf(u) === 0); return h.length === 1 ? names[h[0]] : c; };
        if (Object.keys(names).length) rows = rows.map(r => Object.assign({}, r, { color: full(r.color) }));
      } catch (e) { if (e.budget) throw e; }
    }
    if (!boColorMatch(rows, colour).rows.length && code !== codes[codes.length - 1]) { lastWhy = `${code} has no ${colour}`; continue; }   // a guessed code must have the colour
    return { label: code, rows };
  }
  throw boMiss(lastWhy);
}
async function boAsLogin(ctx, env) {
  if (ctx.n + 1 > ctx.budget) throw boOut();
  ctx.n++; asTokenCache = await ascolourLogin(env);
  if (!asTokenCache) throw new Error('AS Colour sign-in failed');
}
async function boAsGet(ctx, env, url) {
  if (!asTokenCache) await boAsLogin(ctx, env);
  if (ctx.n + 1 > ctx.budget) throw boOut();
  ctx.n++;
  let r = await ascolourFetch(env, 'GET', url, null, asTokenCache);
  if (r.status === 401) {   // token expired: sign in again, once
    asTokenCache = null; await boAsLogin(ctx, env);
    if (ctx.n + 1 > ctx.budget) throw boOut();
    ctx.n++; r = await ascolourFetch(env, 'GET', url, null, asTokenCache);
  }
  return r;
}
function boAsWh(r) { const v = String(r.warehouse || r.warehouseCode || r.location || r.locationCode || r.site || r.state || '').toLowerCase(); if (!v) return '';
  if (/\bca\b|calif|carson|los angeles|^la$/.test(v)) return 'CA'; if (/\bnc\b|carolina|charlotte/.test(v)) return 'NC'; return v.toUpperCase().slice(0, 12); }
async function boAsRows(ctx, env, style) {
  if (!env.AS_SUBSCRIPTION_KEY) throw new Error('AS Colour keys not set on the worker');
  const vr = await boAsGet(ctx, env, `${AS_BASE}/catalog/products/${encodeURIComponent(style)}/variants?pageSize=250&pageNumber=1`);
  if (vr.status === 404) throw boMiss(`style ${style} not found`);
  if (!vr.ok) throw new Error('AS Colour ' + vr.status);
  const vars = (((await vr.json().catch(() => null)) || {}).data || []).filter(v => !v.discontinued);
  if (!vars.length) throw boMiss(`style ${style} not found`);
  const inv = [], pre = style + '-';
  for (let page = 1; page <= 3; page++) {
    const ir = await boAsGet(ctx, env, `${AS_BASE}/inventory/items?skuFilter=${encodeURIComponent(style)}&pageSize=250&pageNumber=${page}`);
    if (!ir.ok) { if (page === 1) throw new Error('AS Colour inventory ' + ir.status); break; }
    const rows = (((await ir.json().catch(() => null)) || {}).data || []);
    rows.forEach(x => { const sku = String(x.sku || '').toUpperCase(); if (sku.indexOf(pre) === 0) inv.push({ sku, name: boAsWh(x), qty: +(x.quantity != null ? x.quantity : x.qty) || 0 }); });
    if (rows.length < 250 || ctx.n + 1 > ctx.budget) break;
  }
  const bySku = {}; inv.forEach(x => { (bySku[x.sku] = bySku[x.sku] || []).push({ name: x.name, qty: x.qty }); });
  return { label: style, rows: vars.map(v => ({ color: v.colour, size: v.sizeCode, wh: bySku[String(v.sku || '').toUpperCase()] || [] })) };
}

// ---- one backorder -> {kind:'stock'|'unmatched'|'eta'|'none'|'error'|'later', found, inStock, newStatus, fields, why}
async function boCheckOne(ctx, env, b, o, now, extra) {
  const today = boDenverDay(now), nowIso = now.toISOString();
  if (BO_FEED.indexOf(b.vendor) < 0) {   // no stock feed: the ETA check only
    if (boEtaDue(b, today)) return { kind: 'eta', newStatus: 'ETA reached', fields: { [BO_F.status]: 'ETA reached', [BO_F.changedAt]: nowIso } };
    return { kind: 'none', why: (b.vendor || 'no vendor') + ': no stock feed' + (b.eta ? ', ETA ' + b.eta : '') };
  }
  const tag = b.vendor, when = ' · checked ' + boWhen(now);
  const p = boParseStyle(b.style), need = b.sizes;
  const ks = BO_SIZES.filter(k => need[k] > 0).concat(Object.keys(need).filter(k => BO_SIZES.indexOf(k) < 0 && need[k] > 0));
  const colour = (b.vendor === 'S&S' && extra && extra.ssColor) || b.colour;
  const miss = why => { const t = `${BO_UNMATCHED} at ${tag}: ${why}${when}`.slice(0, 2000); return { kind: 'unmatched', why, found: t, fields: { [BO_F.stock]: t, [BO_F.stockAt]: nowIso } }; };
  if (!p.style) return miss('no style number in "' + (b.style || '') + '"');
  if (!colour) return miss('no colour on the backorder');
  if (!ks.length) return miss('no sizes on the backorder');
  let got;
  try {
    got = b.vendor === 'S&S' ? await boSsRows(ctx, env, p.brand, p.style) : b.vendor === 'SanMar' ? await boSanmarRows(ctx, env, p.brand, p.style, colour) : await boAsRows(ctx, env, p.style);
  } catch (e) {
    if (e.unmatched) return miss(e.message);
    if (e.budget) return { kind: 'later', why: 'out of calls' };
    return { kind: 'error', why: String(e && e.message || e).slice(0, 160) };
  }
  const m = boColorMatch(got.rows, colour);
  if (!m.rows.length) {
    const cs = []; got.rows.forEach(r => { if (r.color && cs.indexOf(r.color) < 0) cs.push(r.color); });
    return miss(`no colour "${colour}" for ${got.label}` + (cs.length ? ' (has ' + cs.slice(0, 5).join(', ') + (cs.length > 5 ? '…' : '') + ')' : ''));
  }
  const vColour = m.rows[0].color, per = {}, sizes = [];
  for (const k of ks) {
    const rs = m.rows.filter(r => boNormSize(r.size) === k);
    if (!rs.length) return miss(`no ${k} in ${got.label} ${vColour}`);
    const wh = {}; rs.forEach(r => (r.wh || []).forEach(w => { if (w.qty > 0) { const n = w.name || '?'; wh[n] = (wh[n] || 0) + w.qty; } }));
    const have = Object.keys(wh).reduce((a, x) => a + wh[x], 0);
    const list = Object.keys(wh).map(n => ({ n, q: wh[n] })).sort((a, c) => c.q - a.q || a.n.localeCompare(c.n));
    per[k] = wh; sizes.push({ size: k, need: need[k], have, ok: have >= need[k] + o.cushion, wh: list });
  }
  const inStock = sizes.every(s => s.ok);
  const whTxt = s => { const named = s.wh.filter(w => w.n !== '?'); return named.length ? ' (' + named.slice(0, 3).map(w => `${w.n} ${w.q}`).join(', ') + (named.length > 3 ? ', …' : '') + ')' : ''; };
  const parts = sizes.map(s => s.have === 0 ? `${s.size} 0` : s.ok ? `${s.size} ${s.have}${whTxt(s)}` : `${s.size} ${s.have} of ${s.need + o.cushion}${whTxt(s)}`);
  // the best warehouse: one that has every missing size on its own (most pieces first)
  const tot = n => ks.reduce((t, k) => t + (per[k][n] || 0), 0);
  const allAt = inStock && sizes.some(s => s.wh.length > 1)
    ? Object.keys(per[ks[0]]).filter(n => n !== '?' && ks.every(k => (per[k][n] || 0) >= need[k] + o.cushion)).sort((a, c) => tot(c) - tot(a))[0] || '' : '';
  const as = /^(order|typo|word)$/.test(m.how) ? ` (as ${vColour})` : '';   // a real other spelling; abbreviations / cut names are the same name
  const found = `${tag}${as}: ${parts.join(', ')}${allAt ? ' · all at ' + allAt : ''}${when}`.slice(0, 2000);
  const fields = { [BO_F.stock]: found, [BO_F.stockAt]: nowIso };
  const flip = inStock && b.status === 'Waiting';
  if (flip) { fields[BO_F.status] = 'Back in stock'; fields[BO_F.changedAt] = nowIso; }
  return { kind: 'stock', inStock, newStatus: flip ? 'Back in stock' : null, found, sizes, matched: { label: got.label, colour: vColour, how: m.how }, fields };
}

// Garments' S&S colour name (what Purchasing prices S&S by), for S&S backorders that carry a Garment ID. One call for all.
async function boSsColours(ctx, tok, picks) {
  const ids = picks.filter(b => b.vendor === 'S&S' && BO_REC_RE.test(b.gid)).map(b => b.gid).filter((x, i, a) => a.indexOf(x) === i);
  if (!ids.length) return {};
  const j = await boAt(ctx, tok, `${BO.garments}?returnFieldsByFieldId=true&pageSize=100&filterByFormula=${encodeURIComponent('OR(' + ids.map(i => `RECORD_ID()='${i}'`).join(',') + ')')}` + boFieldsQ([BO.gSsColor]));
  const out = {}; (j.records || []).forEach(r => { const c = boStr((r.fields || {})[BO.gSsColor]); if (c) out[r.id] = c; }); return out;
}
// Right before writing: a status change only for records still Waiting (Purchasing may have changed one meanwhile)
async function boStillWaiting(ctx, tok, ids) {
  const j = await boAt(ctx, tok, `${BO.table}?returnFieldsByFieldId=true&pageSize=100&filterByFormula=${encodeURIComponent('OR(' + ids.map(i => `RECORD_ID()='${i}'`).join(',') + ')')}` + boFieldsQ([BO_F.status]));
  const w = new Set(); (j.records || []).forEach(r => { if (boStr((r.fields || {})[BO_F.status]) === 'Waiting') w.add(r.id); }); return w;
}
// writes [{id, fields}]: status fields kept only where the record is still Waiting; a record with nothing left isn't sent
async function boWrite(ctx, tok, writes, out) {
  if (!writes.length) return [];
  const flips = writes.filter(w => w.fields[BO_F.status]).map(w => w.id);
  if (flips.length) {
    let still;
    try { still = await boStillWaiting(ctx, tok, flips); } catch (e) { out.errors.push('status re-check: ' + String(e.message).slice(0, 80)); still = new Set(); }
    writes.forEach(w => { if (w.fields[BO_F.status] && !still.has(w.id)) { delete w.fields[BO_F.status]; delete w.fields[BO_F.changedAt]; w.dropped = true; } });
  }
  const send = writes.filter(w => Object.keys(w.fields).length), done = [];
  for (let i = 0; i < send.length; i += 10) {
    const part = send.slice(i, i + 10);
    try { await boAt(ctx, tok, BO.table, { method: 'PATCH', body: JSON.stringify({ records: part.map(w => ({ id: w.id, fields: w.fields })) }) }); done.push(...part); }
    catch (e) { out.ok = false; out.errors.push('Airtable write: ' + String(e.message).slice(0, 120)); }
  }
  return done;
}

// The 15-minute cron: the ETA check (all due, up to 10 a run), then stock checks (up to BACKORDER_MAX), within BACKORDER_BUDGET calls.
async function backorderSweep(env, tok, opts) {
  opts = opts || {};
  const o = boOpts(env), now = opts.now ? new Date(opts.now) : new Date(), today = boDenverDay(now), ctx = { n: 0, budget: o.budget };
  const out = { ok: true, eta: 0, due: 0, checked: 0, backInStock: [], etaReached: [], waiting: 0, unmatched: 0, later: 0, errors: [], calls: 0 };
  const feedOr = 'OR(' + BO_FEED.map(v => `{Vendor}='${v}'`).join(',') + ')';
  const writes = [];
  // 1. ETA reached: vendors with no stock feed, Estimated Restock today or earlier (Fort Collins day; the formula is a wide first cut)
  try {
    const fm = `AND({Status}='Waiting',NOT(${feedOr}),{Estimated Restock},IS_BEFORE({Estimated Restock},DATEADD(TODAY(),1,'days')))`;
    const j = await boAt(ctx, tok, `${BO.table}?returnFieldsByFieldId=true&pageSize=50&filterByFormula=${encodeURIComponent(fm)}` + boFieldsQ(BO_READ));
    const due = (j.records || []).map(boRec).filter(b => boEtaDue(b, today)).sort((a, c) => a.eta.localeCompare(c.eta));
    out.eta = due.length;
    due.slice(0, o.etaMax).forEach(b => writes.push({ id: b.id, name: b.name, kind: 'eta', fields: { [BO_F.status]: 'ETA reached', [BO_F.changedAt]: now.toISOString() } }));
    out.later += Math.max(0, due.length - o.etaMax);
  } catch (e) { out.errors.push('ETA read: ' + String(e.message).slice(0, 100)); }
  // 2. stock: Waiting, stock vendor, due (never checked / older than everyH / "couldn't match" older than a day), oldest first
  let picks = [];
  try {
    const c1 = new Date(now - o.everyH * 3600e3).toISOString(), c24 = new Date(now - BO_UNMATCHED_H * 3600e3).toISOString();
    const fm = `AND({Status}='Waiting',${feedOr},OR({Stock Checked At}=BLANK(),AND(IS_BEFORE({Stock Checked At},DATETIME_PARSE('${c1}')),FIND("${BO_UNMATCHED}",{Stock Found}&'')!=1),IS_BEFORE({Stock Checked At},DATETIME_PARSE('${c24}'))))`;
    const j = await boAt(ctx, tok, `${BO.table}?returnFieldsByFieldId=true&pageSize=50&sort%5B0%5D%5Bfield%5D=${BO_F.stockAt}&sort%5B0%5D%5Bdirection%5D=asc&filterByFormula=${encodeURIComponent(fm)}` + boFieldsQ(BO_READ));
    const due = (j.records || []).map(boRec).filter(b => boDue(b, now, o)).sort((a, c) => (a.stockAt ? Date.parse(a.stockAt) : 0) - (c.stockAt ? Date.parse(c.stockAt) : 0));
    out.due = due.length; picks = due.slice(0, o.max); out.later += Math.max(0, due.length - o.max);
  } catch (e) { out.errors.push(e.budget ? 'stock read: out of calls' : 'stock read: ' + String(e.message).slice(0, 100)); }
  const reserve = () => 1 /* KV */ + 1 /* status re-check */ + Math.ceil((writes.length + 1) / 10);
  let ssCol = {};
  if (picks.some(b => b.vendor === 'S&S' && BO_REC_RE.test(b.gid)) && ctx.n + 1 + reserve() + 1 <= ctx.budget) { try { ssCol = await boSsColours(ctx, tok, picks); } catch (e) { /* the Colour field is used */ } }
  for (const b of picks) {
    if (ctx.n + boCost(b) + reserve() > ctx.budget) { out.later++; continue; }
    const full = ctx.budget; ctx.budget = full - reserve();   // a check never eats the calls the write needs
    let r; try { r = await boCheckOne(ctx, env, b, o, now, { ssColor: ssCol[b.gid] }); } catch (e) { r = { kind: 'error', why: String(e && e.message).slice(0, 160) }; }
    ctx.budget = full;
    if (r.kind === 'later') { out.later++; continue; }
    if (r.kind === 'error') { out.errors.push(b.vendor + ': ' + r.why); continue; }
    out.checked++;
    if (r.kind === 'unmatched') out.unmatched++;
    writes.push({ id: b.id, name: b.name, kind: r.newStatus ? 'bis' : r.kind, fields: r.fields });
  }
  // 3. one write (Status re-read first for any status change)
  const done = await boWrite(ctx, tok, writes, out);
  done.forEach(w => { if (w.kind === 'eta' && !w.dropped) out.etaReached.push(w.name || w.id); else if (w.kind === 'bis' && !w.dropped) out.backInStock.push(w.name || w.id); else if (w.kind === 'stock' || w.kind === 'bis') out.waiting++; });
  out.calls = ctx.n;
  if (env.PINE_KV) {
    ctx.n++; out.calls = ctx.n;
    try { await env.PINE_KV.put('bo:last', JSON.stringify({ at: now.toISOString(), checked: out.checked, backInStock: out.backInStock.length, etaReached: out.etaReached.length,
      stillWaiting: out.waiting, unmatched: out.unmatched, due: out.due, later: out.later, errors: out.errors.length, calls: ctx.n })); } catch (e) {}
  }
  return out;
}
function boSweepLine(r) {
  return `[pine-backorders] sweep due=${r.due} checked=${r.checked} backInStock=${r.backInStock.length} etaDue=${r.eta} etaReached=${r.etaReached.length} stillWaiting=${r.waiting} unmatched=${r.unmatched} later=${r.later} errors=${r.errors.length}${r.errors.length ? ' (' + r.errors.join('; ') + ')' : ''} calls=${r.calls}`.slice(0, 700);
}

// GET /proxy/backorders/check?id=rec...[&write=1] (Airtable token): one check now, no 3 h / 24 h wait. Writes only with write=1,
// with the same rules (Status only Waiting -> Back in stock / ETA reached), using the caller's sign-in, else the worker's token.
async function handleBackorders(request, env, rest, params) {
  if (!(await pdCallerOk(request))) return jsonError('Send your Airtable token as "Authorization: Bearer ..."', 401);
  if ((rest[0] || '') !== 'check') return jsonError('Try /proxy/backorders/check?id=rec…', 404);
  const id = String(params.get('id') || '').trim();
  if (!BO_REC_RE.test(id)) return jsonError('Pass ?id=<Backorders record id, rec…>', 400);
  const caller = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim(), write = params.get('write') === '1';
  const o = boOpts(env), now = new Date(), ctx = { n: 0, budget: Math.max(14, o.budget) };
  let rec;
  try { rec = boRec(await boAt(ctx, caller, `${BO.table}/${id}?returnFieldsByFieldId=true` + boFieldsQ(BO_READ))); }
  catch (e) { return jsonError(e.status === 404 ? 'No such backorder' : 'Airtable: ' + e.message, e.status === 404 ? 404 : 502); }
  let ssCol = {}; try { ssCol = await boSsColours(ctx, caller, [rec]); } catch (e) {}
  ctx.budget -= 4;   // keep the re-check + write (+ a fallback write)
  const r = await boCheckOne(ctx, env, rec, o, now, { ssColor: ssCol[rec.gid] });
  ctx.budget += 4;
  const result = { kind: r.kind, found: r.found || null, inStock: r.kind === 'stock' ? r.inStock : null, newStatus: r.newStatus || null, why: r.why || null, sizes: r.sizes || null, matched: r.matched || null };
  const body = { ok: r.kind !== 'error' && r.kind !== 'later', id, name: rec.name, vendor: rec.vendor, status: rec.status, result, write, wrote: false, calls: 0 };
  if (write && r.fields) {
    const out = { ok: true, errors: [] };
    let done = await boWrite(ctx, caller, [{ id, fields: Object.assign({}, r.fields) }], out);
    const wtok = env.AIRTABLE_WRITE_TOKEN || env.AIRTABLE_TOKEN;
    if (!done.length && wtok && out.errors.some(e => /Airtable (401|403)/.test(e))) {   // the caller's sign-in can't write Backorders: the worker's token
      out.errors = []; done = await boWrite(ctx, wtok, [{ id, fields: Object.assign({}, r.fields) }], out);
    }
    body.wrote = done.length > 0;
    if (done[0] && done[0].dropped) { body.statusKept = true; body.result.newStatus = null; }
    if (out.errors.length) { body.ok = false; body.errors = out.errors; }
  }
  body.calls = ctx.n;
  return new Response(JSON.stringify(body), { status: 200, headers: Object.assign({}, CORS_HEADERS, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }) });
}

// -----------------------------------------------------------------------------
// v59: refund requests go to the bookkeeper wherever the refund was approved.
// The Damage Log sends one request per order when it approves a refund (v17), but refunds approved straight in Airtable
// (the grid, an interface) never sent one. Every 15 minutes this finds approved REFUND issues with a refund amount that
// aren't In Refund Request, last changed 10+ minutes ago (so a Damage Log approval, which sends its own request within
// seconds, is never sent twice), groups them by order and writes the order's Refund Request fields once -> the existing
// "Refund Request (one per order)" automation emails finance (an "additional" request when the order already had one).
// The first run only remembers what is already approved and unsent (KV rr:skip) and sends nothing: that backlog is
// handled by hand. Order of writes per order: issues get In Refund Request, the order is re-read, then ONE order write.
// -----------------------------------------------------------------------------
const RR = { base: 'appJkaLk8DykjsgHR', iss: 'tblEplYB3mtIBBcpi', ord: 'tbl8Tf0AeS9gnHOOS', li: 'tblJx5UlwO7oMSk5H' };
const RR_I = { approved: 'fldpiZYluCb72W1vs', res: 'fldAT3sfeVSAqTRvk', refund: 'fldvlOAwvSLBHEaVu', inReq: 'fldArIjniDdbCvI4R',
  order: 'fldMuogkCNFxYc4vk', line: 'fldZXHOSnXHsMfO7k', desc: 'fldgpnNu2zyw43BFb' };
const RR_O = { num: 'fld4S3B5yJANKlE7l', amt: 'fldMHMOtegaQYn78p', details: 'fldga8BAM7XzmgDI9', at: 'fldvbbN1Mg9DevXHP', count: 'fld8XsrUQUxzcwkFq', issued: 'fldiyIhGbw9gYk4zS' };
const RR_LI_NAME = 'fldU6oLyZnxhhm2kX';
const RR_SKIP_KEY = 'rr:skip', RR_MAX_ORDERS = 8, RR_WAIT_MIN = 10;
async function rrAt(tok, path, init) {
  const r = await fetch(`https://api.airtable.com/v0/${RR.base}/${path}`, Object.assign({}, init, { headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' } }));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Airtable ' + r.status + ' ' + JSON.stringify(j.error || j).slice(0, 160));
  return j;
}
const rrQ = ids => ids.map(x => '&fields%5B%5D=' + x).join('');
const rrMoney = n => '$' + (Math.round(n * 100) / 100).toFixed(2);
const rrFirst = v => Array.isArray(v) && v.length ? (typeof v[0] === 'string' ? v[0] : v[0].id) : '';
// approved, unsent refunds (issues created in the last ~6 months; last changed RR_WAIT_MIN+ minutes ago)
async function rrCandidates(tok) {
  const fm = `AND(IS_AFTER(CREATED_TIME(),DATEADD(NOW(),-180,'days')),IS_BEFORE(LAST_MODIFIED_TIME(),DATEADD(NOW(),-${RR_WAIT_MIN},'minutes')))`;
  const out = []; let offset = '', pages = 0;
  do {
    const j = await rrAt(tok, `${RR.iss}?returnFieldsByFieldId=true&pageSize=100&filterByFormula=${encodeURIComponent(fm)}` + rrQ(Object.values(RR_I)) + (offset ? '&offset=' + encodeURIComponent(offset) : ''));
    (j.records || []).forEach(r => {
      const f = r.fields || {}, amt = +f[RR_I.refund] || 0;
      if (f[RR_I.approved] && String(f[RR_I.res] || '') === 'REFUND' && amt > 0 && !f[RR_I.inReq] && rrFirst(f[RR_I.order]))
        out.push({ id: r.id, amt, order: rrFirst(f[RR_I.order]), line: rrFirst(f[RR_I.line]), desc: String(f[RR_I.desc] || '').split('\n')[0].trim() });
    });
    offset = j.offset || ''; pages++;
  } while (offset && pages < 8);
  return out;
}
function rrDetails(list, names, prevCount, prevAmt) {
  const lines = [];
  const byLine = {};
  list.forEach(x => { const k = x.line || '-'; (byLine[k] = byLine[k] || []).push(x); });
  Object.keys(byLine).forEach(k => {
    const xs = byLine[k], amt = xs.reduce((s, x) => s + x.amt, 0);
    lines.push('* ' + (names[k] || 'Other') + ': ' + rrMoney(amt) + (xs.length ? ' (' + xs.map(x => x.desc).filter(Boolean).join('; ').slice(0, 300) + ')' : ''));
  });
  if (prevCount > 0 && prevAmt > 0.005) lines.push('', 'Additional request (the last one was ' + rrMoney(prevAmt) + ').');
  lines.push('', 'Approved in Airtable; sent by the worker.');
  return lines.join('\n');
}
async function refundSweep(env, tok, opts) {
  opts = opts || {};
  const out = { ok: true, found: 0, skipped: 0, sent: [], later: 0, errors: [], first: false };
  if (!env.PINE_KV) return Object.assign(out, { ok: false, errors: ['no KV'] });
  let skip = null;
  try { skip = JSON.parse((await env.PINE_KV.get(RR_SKIP_KEY)) || 'null'); } catch (e) { skip = null; }
  const cand = await rrCandidates(tok);
  out.found = cand.length;
  if (!Array.isArray(skip)) {   // first run: remember the backlog, send nothing
    await env.PINE_KV.put(RR_SKIP_KEY, JSON.stringify(cand.map(x => x.id)));
    out.first = true; out.skipped = cand.length; return out;
  }
  const skipSet = new Set(skip), todo = cand.filter(x => !skipSet.has(x.id));
  out.skipped = cand.length - todo.length;
  const byOrder = {};
  todo.forEach(x => { (byOrder[x.order] = byOrder[x.order] || []).push(x); });
  const oids = Object.keys(byOrder);
  out.later = Math.max(0, oids.length - RR_MAX_ORDERS);
  if (!oids.length) return out;
  // line item names, one read
  const lineIds = [...new Set(todo.map(x => x.line).filter(Boolean))], names = {};
  if (lineIds.length) {
    try {
      const fm = 'OR(' + lineIds.slice(0, 80).map(id => `RECORD_ID()='${id}'`).join(',') + ')';
      const j = await rrAt(tok, `${RR.li}?returnFieldsByFieldId=true&pageSize=100&filterByFormula=${encodeURIComponent(fm)}` + rrQ([RR_LI_NAME]));
      (j.records || []).forEach(r => { names[r.id] = String((r.fields || {})[RR_LI_NAME] || ''); });
    } catch (e) { out.errors.push('line names: ' + String(e.message).slice(0, 100)); }
  }
  for (const oid of oids.slice(0, RR_MAX_ORDERS)) {
    const list = byOrder[oid], amt = Math.round(list.reduce((s, x) => s + x.amt, 0) * 100) / 100;
    try {
      const j = await rrAt(tok, `${RR.ord}?returnFieldsByFieldId=true&pageSize=1&filterByFormula=${encodeURIComponent(`RECORD_ID()='${oid}'`)}` + rrQ([RR_O.num, RR_O.amt, RR_O.count, RR_O.issued]));
      const of = ((j.records || [])[0] || {}).fields || {};
      const prevCount = +of[RR_O.count] || 0, prevAmt = +of[RR_O.amt] || 0;
      // 1. the issues: In Refund Request (no automation watches it)
      for (let i = 0; i < list.length; i += 10)
        await rrAt(tok, RR.iss, { method: 'PATCH', body: JSON.stringify({ records: list.slice(i, i + 10).map(x => ({ id: x.id, fields: { [RR_I.inReq]: true } })) }) });
      // 2. ONE order write -> one email
      const f = { [RR_O.amt]: amt, [RR_O.details]: rrDetails(list, names, prevCount, prevAmt), [RR_O.count]: prevCount + 1, [RR_O.at]: new Date(opts.now || Date.now()).toISOString() };
      try { await rrAt(tok, RR.ord, { method: 'PATCH', body: JSON.stringify({ records: [{ id: oid, fields: f }] }) }); }
      catch (e) {   // undo step 1 so the next run tries again (no email went)
        try { for (let i = 0; i < list.length; i += 10) await rrAt(tok, RR.iss, { method: 'PATCH', body: JSON.stringify({ records: list.slice(i, i + 10).map(x => ({ id: x.id, fields: { [RR_I.inReq]: false } })) }) }); } catch (e2) {}
        throw e;
      }
      out.sent.push({ order: of[RR_O.num] || oid, amt, issues: list.length, additional: prevCount > 0 });
    } catch (e) { out.errors.push(oid + ': ' + String(e.message).slice(0, 120)); }
  }
  return out;
}
