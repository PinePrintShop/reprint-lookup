# Pine worker (Cloudflare) — `workers/pine-workers-vNN.js`
Address: https://pine-workers.stephen-dab.workers.dev/proxy. Stephen pastes each new version into Cloudflare (Workers → pine-workers → Edit code → paste → Deploy). Version history is in the comment at the top of each file.

## 2026-10-19 — v24 (security + "Send to client")
From the Oct 19 app scan. Stephen: "We should have time to handle all 1-4 today! let's begin".
- **ShipStation route locked.** It answered anyone who knew the address: customer names, addresses, phones and emails, and it could buy labels on Pine's account. It now needs a Pine Airtable key. No current app uses it; only the retired July Shipping app did.
- **Pipedrive, PandaDoc and AI routes:** the key check used to pass any Airtable account, including a free one. Now the key must be able to read the Pine base (the same check Reconnect has used since v23).
- **"Send to client" tick:** `/pipedrive/deal?order=` now also says whether the deal's "Send to client" task is ticked. Line Item Review v23 uses it to count a proof as sent, whatever way the rep sent it.
- Not changed: the mockups route (used by the label QR codes) still works without a key; it needs the order's private record id, which can't be guessed.
- Tested with a mocked Airtable/Pipedrive: no key or a non-Pine key → refused (401) on ShipStation, Pipedrive, PandaDoc and AI; a Pine key → works; deal lookup returns the tick.

## 2026-10-20 — v25 (Google Drive for the art department)
Stephen: sales makes the Drive folder and adds the customer's art; art grabs it, makes the mockup, attaches it to Airtable and uploads it to Drive. He approved: show the folder's files in Line Item Review and save each proof to Drive too. Shared Google Workspace drive.
- New routes, all behind the Pine Airtable key: `drive/list?folder=` (files in the order's folder, newest first), `drive/thumb?id=` (thumbnail), `drive/upload?folder=&name=` (adds the proof to the folder; never deletes or overwrites).
- Only Pine's shared drive is reachable (`GOOGLE_DRIVE_ID`); anything else gets 403.
- Needs two Cloudflare settings: `GOOGLE_SA_KEY` (secret: the service account's JSON key) and `GOOGLE_DRIVE_ID`. Without them every Drive route answers 503 "not connected" and the apps hide Drive.
- Tested with a mocked Google and a real RSA key: sign-in token is valid, list/thumb/upload work, My Drive folders and missing folders are refused, no key → 401.

## 2026-10-20 — v26 (Drive: clear errors, status check, find the order's folder)
Stephen saved an order's Drive folder in Line Item Review v36 and got "Can't read this folder (is it in the shared drive?)". v25 answered every Drive problem with `folder_not_found` (a failed Google sign-in, a folder not shared with the service account and a Google error all looked the same), so we couldn't tell what was wrong. He also asked: "can we search the google drive and assign the matching folder sales creates to line item".
- **Clear error codes** on every Drive route (`{error, code}`):
  - `drive_signin_failed` (502): the worker couldn't sign in to Google. The message gives Google's reason (e.g. `invalid_grant: Invalid JWT Signature.`, "GOOGLE_SA_KEY is not valid JSON"). It never contains the key or a token.
  - `folder_not_found` (404), `no_access` (403: "Pine's Drive connection can't open this folder — share it (or the shared drive) with the service account"), `drive_error` (502: anything else Google says). `not_in_shared_drive` is unchanged.
  - Errors also carry `account` (the service account's email, not secret) so you know who to share with.
- **New `GET /proxy/drive/status`**: signs in, then reads the shared drive `GOOGLE_DRIVE_ID` (`drives.get`, useDomainAdminAccess off). OK → `{ok:true, drive:{name}, account}`. Also `drive_id_missing` (GOOGLE_DRIVE_ID not set) and `drive_not_found` ("Check GOOGLE_DRIVE_ID is the shared drive's ID (starts 0A) and the service account is a member"). Line Item Review v37 shows it in ⚙ › Google Drive.
- **New `GET /proxy/drive/search?order=11029`**: folders in the shared drive only (`corpora=drive`) named with the order number standing alone ("11029 Deppen Brewing", "11029 - Deppen", "#11029"; not 110290 or 211029), newest first, at most 10: `{ok:true, folders:[{id,name,webViewLink,modifiedTime}]}`. The order must be 3–7 digits. Needs `GOOGLE_DRIVE_ID` (else `drive_id_missing`). Read-only.
- list / thumb / upload answer exactly as in v25; every non-Drive route is byte-for-byte the same. The cached Google token is now tied to the key, so pasting a new key signs in again straight away.
- Same auth for all Drive routes: the Pine Airtable key.
- Tested (Node, mocked Google with a real RSA key, 43/43): no / non-Pine key → 401 on status, search and list; status OK (signed JWT verified), drive 404 → drive_not_found, 403 → no_access, ID missing; sign-in failure (invalid_grant, key not JSON, broken private key) → drive_signin_failed on status, list and search; folder 404 / 403 / 500 → folder_not_found / no_access / drive_error; My Drive → not_in_shared_drive; search query and shared-drive-only parameters, one match, several (exact-number filter, newest first), at most 10, none, bad order numbers → 400, no drive ID; list, thumb, upload, bad folder and My Drive answers identical to v25 side by side; v25 answers search with 403 "Drive path not allowed"; no key or token in any of the 43 responses.

## 2026-10-20 · v27: forgiving GOOGLE_DRIVE_ID
After Stephen added the service account to the shared drive, ⚙ › Google Drive still said "Check GOOGLE_DRIVE_ID is the shared drive's ID (starts 0A) and the service account is a member". v26 used the setting exactly as typed, so a space, line break, full Drive address or `?usp=…` tail would make Google answer 404.
- **Forgiving ID:** the worker now takes just the ID out of whatever was pasted, used everywhere the drive ID is read (status, search, the shared-drive check).
- **ID hint:** the "drive not found" message ends with a safe hint of the ID in use, e.g. "ID in use: 0Ab…OpQ (19 characters)", so a folder ID (starts 1, ~33 characters) or a bad paste shows at a glance.
- **Unchanged:** everything else. The v26 suite passes 43/43 on v27.

## 2026-10-20 · v28: download a Drive file (for previews in Line Item Review)
Stephen approved previewing the customer's PDFs and images right in Line Item Review v39 ("Oh that would be great"). The browser can't read Drive files itself, so the worker hands them over.
- **New `GET /proxy/drive/file?id=<file id or Drive file link>`**: streams the file's bytes from `files/{id}?alt=media&supportsAllDrives=true` with the file's Content-Type and the usual CORS headers (`Cache-Control: private, max-age=600`). Read-only.
- **Same guard as the other Drive routes:** the Pine Airtable key, then the same shared-drive check (`driveCheck`, now also reading `size`) before anything is downloaded.
- **Refused:**
  - a folder → 400 `not_a_file`
  - outside Pine's shared drive → 403 `not_in_shared_drive`
  - Google Docs/Sheets/Slides (`application/vnd.google-apps.*`, which can't be downloaded as bytes) → 415 `not_downloadable`
  - over 25 MB (from the metadata size, before downloading) → 413 `too_big`
  - missing / no access / Google errors / sign-in failures → the v26 codes
- **Unchanged:** everything else, byte for byte. `driveCheck` takes an optional extra field list; the other routes call it exactly as before.
- **Tested** (Node, mocked Google, real RSA key), 73/73: the 43 v27 checks, plus a PDF streams byte-for-byte with Content-Type and CORS, an image from a Drive file link, metadata check before download, folder 400, My Drive 403, Google Doc and Sheet 415, 26 MB 413 (nothing downloaded), missing 404, download 404, no access 403, bad id 400, POST 403, not connected 503, sign-in failure 502, no / non-Pine token 401, v27 answers 403 "Drive path not allowed", status/search/list/thumb/upload identical to v27 side by side, and no key or token in any response.

## 2026-10-24 · v29: vendor garment photos for proofs
Sep Maker v3 draws the vendor's garment photo into the proof and saves the proof as a PDF. A browser canvas can't export pictures from sites that don't send CORS headers, so the worker hands the photo over.
- **New `GET /proxy/img?u=<image url>`:** returns the image with CORS headers and a 1-day cache.
- **Allowed:** only S&S (`ssactivewear.com`), SanMar (`sanmar.com`) and AS Colour (`ascolour.*`), https only, image types only, up to 15 MB.
- **Refused:**
  - any other host → 403 `host_not_allowed`
  - not an image → 415 `not_image`
  - POST → 403
- **No key needed:** the same photos are public on the vendors' sites. Everything else is byte-for-byte v28.
- **Tested** in Node with a mocked fetch: S&S, SanMar and AS Colour images return 200 with CORS; other hosts, http, non-images and POST are refused.
- **Stephen deploys it:** paste `workers/pine-workers-v29.js` into the Cloudflare worker and Deploy. No new settings.

## 2026-10-27 · v31: move or trash a Drive file
For Mockup Maker v54 (Stephen: "can we add a way to delete proofs in the folders or move them around").
- **New `POST /proxy/drive/trash?id=`**, **`/restore?id=`** (Undo) and **`/move?id=&to=<folder>`**. Same Airtable-token gate and shared-drive check as the other Drive routes.
- Files only (a folder → 400 `not_a_file`); outside Pine's shared drive → 403; a trashed file can't be moved. Trash is Drive's trash (30 days), never a permanent delete; there's no delete route.
- Trash needs the service account to be a **Content manager** on the shared drive. If it's only a Contributor, Google refuses and the app says so.
- `/proxy/version` now gets past the route guard (v30's was blocked) → `{"version":31}`.
- Tested in Node with a mocked Google (real RSA key): 13/13.
- **Stephen deploys it:** open worker-copy.html, Copy worker v31, paste into Cloudflare (Workers → pine-workers → Edit code) and Deploy. No new settings.

## 2026-10-27 · v32: copy a Drive file
For Sep Maker v41's "Save as 11075-A" on a reprint's old sep.
- **New `POST /proxy/drive/copy?id=<file>&to=<folder>&name=<new name>`:** Drive's `files/{id}/copy` (supportsAllDrives) into another folder of Pine's shared drive, under a new name. Any size, nothing downloaded.
- Files only. Both the file and the folder must be in the shared drive. A name is required. The original is untouched.
- `/proxy/version` → 32.
- Tested in Node with a mocked Google: 17/17 (the v31 checks plus copy / other drive / no name / folder).
- **Stephen deploys it:** worker-copy.html → Copy worker v32 → paste into Cloudflare → Deploy.

## 2026-10-28 · v33: signed PandaDoc packets back into Airtable
- **New `GET /proxy/pandadoc/sweep`** (Airtable token, `?dry=1` only reports).
  - Lists PandaDoc's completed documents from the last 45 days and matches each to its order by the number in its name. [DEV] documents are ignored.
  - For orders not finished, it writes PandaDoc ID, Signed At and Signed Packet with the caller's token. A newer completed document replaces an older one.
- **New `GET /proxy/pandadoc/signed/<id>?exp=&sig=`** serves the completed PDF, so Airtable can fetch it.
  - It needs no token. The link is HMAC-signed with a key derived from PANDADOC_KEY and expires in 2 days.
  - Only completed documents are served.
- **`scheduled()`** runs the same sweep on a Cron Trigger, but only if the `AIRTABLE_WRITE_TOKEN` secret is set.
- `/proxy/version` → 33.
- Tested in Node with a mocked PandaDoc and Airtable: 13/13.
- **Stephen deploys it:** worker-copy.html → Copy worker v33 → paste into Cloudflare → Deploy. Optional cron and write token: see pandadoc.md.

## 2026-10-28 · v34: the 15-minute sweep uses the existing token
Stephen: "We have that read and write to Pine base already in Cloudflare...so does this worker have that 15 min check".
- `scheduled()` now uses `AIRTABLE_WRITE_TOKEN` if it's set, otherwise the existing `AIRTABLE_TOKEN`. If that token can only read, Airtable refuses the write and the worker logs it; nothing else breaks.
- The check runs only once a Cron Trigger is added in Cloudflare (Workers → pine-workers → Settings → Triggers → Cron Triggers → `*/15 * * * *`). Code pasted into the editor can't set the schedule.
- Tested in Node: 14/14 (v33's checks, plus: the cron runs with only AIRTABLE_TOKEN, and does nothing with no token at all).

## 2026-10-28 · v35: a signed packet that didn't arrive is tried again
- **What happened on v34's first runs:** 84 orders got a PandaDoc ID, but some have no Signed Packet file. Airtable's fetch of the PDF probably failed: PandaDoc turns away bursts, and 84 came at once.
- **Bug:** v33/v34 counted "PandaDoc ID set" as done, so those orders were never tried again.
- **Fix:**
  - An order now counts as done only when it has both the ID and the file.
  - At most 10 packets are stored per run; the rest go in the next 15-minute run.
  - A PandaDoc 429 on the signed link now answers 503 + Retry-After.
- `/proxy/version` → 35.
- Tested in Node: 15/15 (ID without a file = stored again; ID with a file = unchanged; 14 waiting = 10 now, 4 next run).

## 2026-10-28 · v36: the signed copy, not the plain download
- v33–v35 stored PandaDoc's plain `/download`, which had a "demo purposes only" watermark and no customer initials.
- Completed documents now come from `/documents/<id>/download-protected`; the plain download is only a fallback.
- Packets stored before v36 (any file not named "… signed (completed).pdf") are stored again, 10 per run.
- Tested in Node: 15/15. The signed link serves the protected copy.
- `/proxy/version` → 36.

## 2026-10-28 · v37: a reprint's own Drive folder
- **New `POST /proxy/drive/mkorder?from=<original order folder>&order=<new #>&old=<original #>`**, for Mockup Maker v90.
- It makes the new order's folder in the same parent as the original, named like the original with the number swapped. If the original's name has no number, the new number goes in front.
- It also makes the original's folders inside, 3 levels deep, 60 folders at most, names only (numbers swapped the same way). Files are never copied.
- If a folder for the new order already exists, nothing is made and that folder comes back (`exists:true`).
- Same Airtable-token gate and shared-drive check as the other Drive routes. Creating folders needs Contributor or higher on the shared drive; Content manager is already set for trash.
- Tested in Node with a mocked Google Drive: 10/10.
- `/proxy/version` → 37. Stephen deploys it from worker-copy.html.

## 2026-11-03 · v38: the order's own folder first
- **Stephen (11131):** "should it be trying to open the main customer folder and not a specific letter … let's change the worker since that is cleaner".
- **Cause:** `drive/search?order=` sorted matches newest first. Imprint folders made inside an order ("11131-A", "11131-B" in 11131 › Embroidery, 18:59) came back ahead of "11131 - Lydia Cruz Illustration" (18:30). Mockup Maker, Sep Maker, Seps, Screens and Line Item Review all take the first result, so they opened (and could save into) the empty 11131-B.
- **Fix:** results are ranked by `orderRank`:
  - 0: the order's folder ("11131 - …", "10940 Lunar Outpost").
  - 1: other names with the number ("PO11029", "V2 11029 …").
  - 2: imprint-letter folders ("11131-B", "11131 B").
  - Newest first within each rank.
- `drive/mkorder`'s "already has a folder" check skips imprint folders the same way.
- Mockup Maker v175 also picks the order folder itself, so it's right either way.
- Tested in Node with mocked Drive results: 5/5.
- `/proxy/version` → 38. **Stephen deploys it:** worker-copy.html → Copy worker v38 → paste into Cloudflare (Workers → pine-workers → Edit code) → Deploy.

## 2026-11-03 · v39: vendor spec sheets
- **Asked for:** Stephen, "always use the actual product specs and not just a filler".
- **New `GET /proxy/doc?u=<SanMar spec sheet PDF>`:**
  - Allowed hosts: docs.companycasuals.com and sanmar.com. PDFs only, 10 MB max, read-only, cached a week.
  - Mockup Maker v189 reads SanMar's body length and width per size from it.
- **`/proxy/img`:** also allows AS Colour's second store address, `store-hsi95a83fz.mybigcommerce.com`, where some size guides live (5080).
- `/proxy/version` → 39. **Stephen deploys it:** worker-copy.html → Copy worker v39 → paste into Cloudflare → Deploy. This also brings v38's Drive folder fix.

## 2026-11-05 · The Drive service account
- The worker reads Drive as **pine-apps-drive@pine-apps.iam.gserviceaccount.com**. It's not a secret; the worker shows it in Line Item Review › ⚙ › Google Drive: "Connected · Printshop · as …".
- Share any folder outside the Printshop shared drive with this address as **Viewer**. That includes the sales Pipedrive folders with the signed PandaDocs.

## 2026-11-05 · v40: the sales reps' signed PandaDocs folders (read-only)
- **Stephen:** "get me the new worker ... so we can see about getting into Chris's folder since I did share it with that google connection". Chris's Pipedrive Drive sync is reconnected, and his "Pipedrive (Pine Printshop)" folder gets each signed PandaDoc ("11139 | <customer>.pdf").
- **Why a new worker:** v37 to v39 only open items in Pine's shared drive (`driveCheck`). The reps' folders are in their own Drive, so they were refused.
- **New, read-only, only these folders:**
  - `GET /proxy/drive/signed/status`: for each folder, whether the worker can open it, plus its 5 newest PDFs.
  - `GET /proxy/drive/signed?order=11139`: PDFs whose name starts with the order number. Not 111390, not "PO 11139".
  - `GET /proxy/drive/signed/file?id=`: the PDF. Only a PDF whose parent is one of these folders; 25 MB max.
- **Folders:** Chris (sales@) `1YxDfnUUoYDDEMkQqzJtKq9XIddndXWcD` and Patrick (hello@) `1UPMct3fRUQky2AjZZxlbyrAaPPGs4o79`.
  - Optional Cloudflare setting `SIGNED_FOLDERS` ("Chris: <id or link>, Patrick: <id or link>") replaces the list.
  - Each folder must be shared with pine-apps-drive@pine-apps.iam.gserviceaccount.com. Viewer is enough; Editor also works.
- **Nothing is written to Airtable yet.** The Signed Packet sweep stays paused (`SWEEP_PAUSED` in pine-signed.js). The next step, once both folders read fine: fill Signed Packet from these PDFs instead of PandaDoc downloads.
- **Check page:** `signed-check.html` uses the Airtable sign-in saved by the other apps. It shows each folder ✓/✕ with its newest PDFs and finds an order's signed PDF (Open).
- **Tested** in Node with mocked Google and a real RSA key, 12/12:
  - version; status with one folder shared and then both; order match (11139, not 111390 or "PO 11139"); bad order.
  - The file route serves a folder PDF and refuses a file outside the folders.
  - `SIGNED_FOLDERS` with a label and a full link; no token gives 401; drive/list still refuses non-shared-drive folders.
- The page was tested in Playwright against a mocked worker on v37, then v40 with one folder shared, then both.
- `/proxy/version` → 40. **Stephen deploys it:** worker-copy.html → Copy worker v40 → paste into Cloudflare → Deploy. It also brings v38 and v39 (the live worker was on v37).

## 2026-11-10 · v41: each new order's Drive folder, made on its own
- **Asked for:** Stephen wants every new order's Google Drive folder made automatically and its link saved in Airtable. Sales used to make it by hand. He approved each choice below.
- **What happens to a new order** (`ensureOrderFolder`):
  - The order's own folder already in the Printshop shared drive (`11185 - …` or `11185 Name`; not an imprint folder like `11185-B`, same ranking as v38)? Its link is saved and nothing is made (**linked**). Sales sometimes make it by hand.
  - Otherwise the worker makes `11185 - <Customer Name>` in **Proofs & Artwork** (`1lhVl349gMbi7PSCajptMFaO6snRVQTYf`) with these folders inside, no files:
    - Client Provided › unused previous art files, For Proof › unused
    - Proofs › unused, working files
    - Seps
    - Embroidery › unused, For Proof
    - Sales
  - Then it saves `https://drive.google.com/drive/folders/<id>` in **Artwork Folder Link**, the same format the apps save (**created**).
  - Folder name: no `/` or control characters (they become a space), at most 150 characters.
  - **No doubles:** the shared drive is searched again right before making the folder, and the same order asked twice at once makes one.
  - **Customer name still blank** (the name formula can fill a moment after the record is made): the instant step reads the order again up to 3 times, 4 s apart. Still blank → **pending**, and the cron makes it later.
  - **Never touched:** orders created before `FOLDERS_SINCE` (default 2026-11-10, midnight Fort Collins time), orders that already have a link, orders with no order number (**skipped**, with the reason).
- **Instant step — new `POST|GET /proxy/drive/neworder?rec=recXXXXXXXXXXXXXX`:**
  - Called by an Airtable automation (Orders → record created → run script). **No Airtable token**, so no key sits in the automation.
  - Safe without a token: it only acts on an order that exists, was made less than 6 hours ago and has a blank link. Anything else is a no-op that says why. The record id is checked strictly (`rec` + 14 letters/digits, else 400).
  - Answers `{ok, action: linked | created | skipped | pending, reason?, folder?: {id, name, url}}`. Takes a few seconds.
- **Backup — the 15-minute cron:**
  - The PandaDoc sweep runs exactly as before. Next to it, a folder sweep picks orders with a blank link, made in the last 3 days but over 10 minutes ago (so the instant step goes first) and on or after `FOLDERS_SINCE`.
  - At most 10 a run, oldest first. Blank customer name → skipped until it fills.
  - **Subrequest budget:** Cloudflare's free plan allows 50 calls per run, shared with the PandaDoc sweep, and one new folder takes up to 19. So the cron makes about 1 new folder per run (linking is cheaper) and leaves the rest for the next run. That's plenty for a backup. On the paid plan, the optional plain variable `FOLDER_SWEEP_BUDGET` = `300` lets it do all 10.
  - One failure never stops the other orders or the PandaDoc sweep. One log line: `[pine-folders] sweep eligible=… created=… linked=… skipped=… pending=… errors=… later=…`.
- **Settings:** none needed. It uses `AIRTABLE_WRITE_TOKEN` or `AIRTABLE_TOKEN` (already read + write), and `GOOGLE_SA_KEY` + `GOOGLE_DRIVE_ID`. Optional: `FOLDERS_SINCE`, `ORDER_FOLDER_PARENT` (a folder id or link), `FOLDER_SWEEP_BUDGET`.
- **Drive access:** making folders needs **Contributor or higher** on the shared drive. The service account is already a Content manager, which is higher.
- **Tested** in Node with a mocked Airtable, Google sign-in (real RSA key, signature verified) and Drive, 109/109:
  - A new order makes the exact tree and saves the link; asked again → skipped.
  - A hand-made folder is linked and nothing is made; it's chosen over a newer `11186-B` and never `111860`; only imprint folders → a new folder is made.
  - Skipped: link already set, over 6 hours old, before `FOLDERS_SINCE` (a timestamp, the default at Fort Collins midnight, an unreadable value falls back to the default), not found, no order number.
  - Blank name → pending after 3 re-reads 4 s apart; a name that fills on the 2nd re-read → created; a hand-made folder links without waiting.
  - Bad record ids → 400; missing token, key or drive ID → 503; a missing parent folder → 502 and no link; a Drive 500 is tried again; a folder Drive keeps refusing is listed in `missing`.
  - Three calls at once → one folder; a folder made between the search and the re-check → linked, nothing made. No token or key in any answer.
  - Cron: at most 10, oldest first; never under 10 minutes old, linked, over 3 days or before `FOLDERS_SINCE`; the next run makes the rest; the default budget keeps it at 30 calls or fewer; one failing order doesn't stop the next; a broken folder sweep doesn't stop PandaDoc; the PandaDoc sweep still runs (with or without the folder sweep).
  - `/proxy/version` → 41. 43 v40 routes answer byte-for-byte the same as v40, side by side.
- **Stephen deploys it:** worker-copy.html → Copy worker v41 → paste into Cloudflare → Deploy. Then add the Airtable automation (Orders → When a record is created → Run a script, input `recordId` = the record's ID) that calls the route.

## 2026-11-10 · v42: vendor invoices from purchasing@ (read-only)
Stephen: "Let's do the Worker route since I am an admin"; "all invoice go to purchasing@pineprintshop.com and get filtered to an invoice section". This is the first step toward vendor bills in QuickBooks. It only *reads* the invoice emails; nothing is sent, changed or deleted.
- **Routes** (Airtable token, like the Drive routes; GET only, everything else is 403):
  - `/proxy/invoices/status` returns the mailbox, the root label and the vendor labels.
  - `/proxy/invoices/list[?vendor=S%26S&max=10&after=2026-11-01]` returns the newest invoice emails: vendor, date, from, subject, snippet and attachments. With no vendor, it returns 3 per vendor label (fits the free plan's subrequest limit); with a vendor, up to 20.
  - `/proxy/invoices/attachment?id=&att=` returns the file (PDF), only for an email that carries one of the invoice labels (otherwise 403 `not_an_invoice`).
- **Google:**
  - The same service account (`GOOGLE_SA_KEY`) signs in as **one mailbox**, `INVOICE_MAILBOX` (default purchasing@pineprintshop.com), with scope `gmail.readonly`.
  - It reads only labels named `INVOICE_LABEL_ROOT` (default `2. Invoices`) or under it. The vendor is the sub-label minus " Invoices" (AS Colour, Bandana, First Tactical, LA Apparel, S&S, Sanmar, SLC, Staton, WooHoo).
- **Setup (Stephen):**
  1. Turn on 2-Step Verification for the admin account (required by Google).
  2. Enable the Gmail API in the pine-apps project.
  3. Add domain-wide delegation in admin.google.com for client ID `110397149940649014691` with `https://www.googleapis.com/auth/gmail.readonly`.
- **If delegation is missing:** 502 `gmail_signin_failed` "…domain-wide delegation for gmail.readonly is not set up…".
- **Tested** in Node with Google, Gmail and Airtable faked:
  - no token → 401;
  - status, list (3 per vendor, sorted) and the vendor filter work;
  - the JWT `sub` = purchasing@ and the scope = gmail.readonly;
  - the attachment comes back for an invoice email, and a non-invoice label → 403;
  - POST → 403, delegation missing → the 502 message;
  - `/proxy/version` → 42.
- **Check page:** `invoice-check.html` shows "✓ Worker v42 can read purchasing@ …" and lists the newest invoices per vendor, with Open buttons for the PDFs.
- **Next** (after a look at real invoices): read each PDF into fields (vendor, invoice #, dates, PO, warehouse, subtotal, freight, tax, total) with the worker's existing `ANTHROPIC_API_KEY`, then match to Purchasing carts. QuickBooks is one click per cart.
- **invoice-check.html v2** (Stephen, on the first real list, which works: "maybe we filter out order confirmations"):
  - Each email is sorted from its subject and attachment names: Invoice / Order confirmation / Shipment notice / All. Invoices show by default.
  - Picking a vendor fetches up to 20 of its emails (every vendor at once: the newest 3 each).
  - **Real emails seen:**
    - invoices: SanMar "SanMar Invoice - INV-…", SLC "SLC Activewear Invoice #… Purchase Order #…", Bandana "Original Invoice Enclosed for PO #…";
    - order confirmations only: AS Colour "Order Confirmation (#…)", LA Apparel "OrderConf_L…_110626.pdf", SLC "order confirmation";
    - shipment notices: SanMar "Shipment Acknowledgement … PO# 110526".
  - The worker isn't changed.

## 2026-11-10 · v43: read an invoice into bill fields (read-only)
Stephen:
- "ASColour has there own payment portal so the order confirmation is the invoice for those two vendors" (AS Colour, LA Apparel).
- "SAMPLES is what purchasing types for sample orders".
- "it is best to find SLC invoices that match our PO".

**The route:** `GET /proxy/invoices/read?id=<message>[&att=]`.
- It sends the email's PDF to Claude (or the email text when there's no PDF, e.g. AS Colour confirmations). It uses the existing `ANTHROPIC_API_KEY` and `AI_MODEL`, with a fixed JSON schema.
- **Fields returned:** kind (invoice / order_confirmation / shipment_notice / credit_memo / other), vendor_name, document_number, document_date, due_date, terms, po_as_printed, **pine_po**, ship_from_warehouse, subtotal, freight, tax, other_charges, total, line_count, lines, notes.
- **pine_po** is Pine's MMDDYY[-n] or SAMPLES, found inside the printed PO. SLC prints its own prefix, e.g. 6041-110526.
- **Rules:** the same as /list (Airtable token, GET only, invoice labels only). Nothing is saved. About 1–3 cents a read.

**Tested** (faked Gmail and Claude):
- The PDF goes as a document block plus a text block, with the schema and model.
- "6041-110526" → pine_po 110526, total read back.
- A non-invoice label → 403, and version → 43.

**invoice-check.html v3:** a **Read** button on each email shows the fields and lines. The decisions above go into matching:
- AS Colour and LA Apparel confirmations count as the bill.
- SAMPLES → Pine MFG COGS:Samples.
- SLC is matched on Pine's PO inside its printed PO.

## 2026-11-10: v44, QuickBooks direct
Stephen: "can we just send bills directly to quickbooks since we can connect it to our api". He set up the Intuit app (Development keys), the `QBO_CLIENT_ID` / `QBO_CLIENT_SECRET` secrets and the `PINE_KV` KV binding.

**Intuit pages** (registered in the Intuit app):
- `/qbo/connect`: the launch and connect/reconnect URL. It points people to invoice-check.
- `/qbo/callback`: the redirect URI.
- `/qbo/disconnected`: the disconnect URL.

**API** (Airtable token, and only answers Pine's site):
- `GET /proxy/qbo/start`: returns the Intuit sign-in link with a one-time state, kept in KV for 10 minutes. This is the CSRF check.
- `GET /proxy/qbo/status`
- `POST /proxy/qbo/disconnect`: revokes the token at Intuit.
- `GET /proxy/qbo/vendors`, `GET /proxy/qbo/accounts`
- `POST /proxy/qbo/bill {rec}`
- `POST /proxy/invoices/save?id=` saves a read invoice as a Vendor Bills record.

**Bills:**
- Only for a record that's Status Checked and has no QuickBooks bill ID.
- Vendor mapped to its QuickBooks name.
- Bill no. = Pine PO. A second bill for the same vendor + PO gets -2.
- Dates come from the invoice. One line to Pine MFG COGS, or COGS:Samples, for the total.
- The PDF from Gmail is attached.
- Same vendor + PO + total already in QuickBooks → not sent again; the existing bill ID is written back.
- Failures set Status Error, with the message and intuit_tid in Read notes.
- Production never creates vendors or accounts. The sandbox creates a missing vendor and uses its own COGS account.

**Tokens:**
- Endpoints come from Intuit's discovery document.
- Refreshed when under 5 minutes are left.
- A 401 gets one refresh and one retry.
- invalid_grant marks the connection disconnected, and the page asks to reconnect.
- The cron refreshes daily so the 100-day refresh token never lapses.
- The last 50 errors are kept in KV.

`QBO_ENV=production` switches to the real books. Until then it's Intuit's test company.

**Tested** (mocked Intuit, Airtable, KV):
- Connect, a fake state and a reused state.
- Status, and a wrong Origin (403).
- A not-checked bill, and a bill after a 401 retry.
- Sent twice, and the duplicate guard.
- A second bill on the same PO → -2.
- An expired grant → reconnect, and the bill marked Error.
- Disconnect, and version 44.

## 2026-11-10: v45, vendor bills saved with the clicker's Airtable sign-in
Stephen's first **Save as a bill** got an Airtable 403 from the worker's own token, and still did after he added `AIRTABLE_WRITE_TOKEN`. The same record saved fine with editor access, and the base has no permission sets, so the worker's token was the problem.
- `/invoices/save` and `/qbo/bill` now read and write Vendor Bills with the caller's Airtable token, the one the apps already write with (already checked by pdCallerOk). The worker's tokens are only a fallback.
- Once a bill is in QuickBooks, a failed Airtable write-back no longer reports the send as failed. The answer says `airtableSaved:false`, and invoice-check v5 writes the bill ID and status itself.
- The callback page says "vendor bills" (Stephen asked whether "bills" meant Intuit charging Pine).
- **Tested:** the v44 suite passes on v45. The caller's token is used rather than the worker's, and a failed write-back after the bill → 200 with airtableSaved:false.

## 2026-11-11: worker settings, for re-entering after a mistake
- **`GOOGLE_DRIVE_ID`** = `0AG2GlfwOQTFLUk9PVA`. This is the **Printshop** shared drive (Proofs & Artwork, order folders). It's an ID, not a secret.
- **`GOOGLE_SA_KEY`** = the whole service-account JSON file (`pine-apps-<12 hex>.json`, account `pine-apps-drive@pine-apps.iam.gserviceaccount.com`, client ID `110397149940649014691`). Cloudflare can't show it again. If the file is lost, make a new key in Google Cloud (Service accounts › pine-apps-drive › Keys › Add key › JSON). Domain-wide delegation stays as it is.
- **`QBO_CLIENT_ID` / `QBO_CLIENT_SECRET`:** both from Intuit › Pine Apps › Keys & credentials › **Production**.
- **`QBO_ENV`** = `production`.
- **`PINE_KV`:** the KV binding.
- **What happened (2026-11-11):** while re-pasting the QuickBooks keys, `GOOGLE_SA_KEY` and `GOOGLE_DRIVE_ID` were pasted over. Invoices showed "GOOGLE_SA_KEY is not valid JSON". The QuickBooks connect showed `invalid_client` (Client Secret not matching the Production Client ID).

## 2026-11-11: v46, the duplicate check finds -1 / -2 bills
Stephen was about to test a live SLC invoice. Real QuickBooks already had SLC **110526-1** ($667.85) and **110526-2** ($290.79), which purchasing types for same-day carts. v45 only looked for bill no. "110526" exactly, so it would have made a second bill.

**v46:**
- Reads this vendor's bills from 45 days before to 15 days after the invoice date.
- **Already in QuickBooks** (not sent; the existing bill ID is written back) when a bill has the same total and either:
  - the same PO, with or without -n; or
  - a date within 3 days (catches mistyped POs).
- **A new bill's number:** the PO, or the next free -n when that PO is already used for this vendor.

**Tested** (mocked QuickBooks and Airtable):
- 110526 for $290.79 → already bill 59304.
- Same PO, new total → 110526-3.
- PO 091126, same total, date a day later → already.
- New PO 111026 → 111026.
- Plain 110626 exists → 110626-2.

## 2026-11-12 · v47 · invoices save themselves, folder duplicates, Terms
- **Order folders.** 11198 got two folders: the new-order hook made one at 16:05 (no 11198 folder existed yet), named with
  quote marks round the customer name, and at 16:07 sales renamed an older folder to 11198.
  - Folder names lose the quote marks Airtable's Customer Name puts round a name with a comma.
  - Stephen chose "1 and 3": (1) sales stop making order folders by hand; (3) the worker remembers each folder it makes for
    3 days (PINE_KV `nf:made:<order>`). The folder sweep (every run of the existing cron) looks once for recently changed
    folders. If another folder for that order appears and the worker's is still empty (only its empty inside folders), the
    worker's goes to Drive's trash (30 days to restore). The order's Artwork Folder Link then moves to the other one, but
    only if the link was blank or pointed at the worker's. A worker folder with any file in it is never touched
    ("kept both" in the log).
- **Invoice sweep** on its own Cron Trigger (`INVOICE_CRON`, default `30 * * * *`, so it has its own subrequest budget):
  emails from the last 3 days under the vendor labels → Vendor Bills (Status New), as Save as a bill.
  - Skipped: shipment and tracking notices; order confirmations except AS Colour and LA Apparel; anything read as "other".
  - One bill per PDF when an email has several.
  - Done markers `inv:done:<id>` (30 days); a failing email is tried 3 times.
  - `INVOICE_SWEEP_BUDGET` (default 45). Manual run: `POST /proxy/invoices/sweep[?days=]` with the apps' Airtable sign-in.
- **Matching** (also `POST /proxy/invoices/match?rec=`): only Ordered Line Items whose Supplier name fits the vendor label
  (S&S / SLC / Sanmar / AS Colour / Los Angeles Apparel / Carolina Creative). Tried in order:
  1. PO # carries the Pine PO → **Exact PO**.
  2. A real MMDDYY one digit off, or two neighbouring digits swapped → **PO fixed**.
  3. An order number (1xxxx) in the printed PO → **By order #**.
  4. Otherwise **Needs a look**.
  It writes Match, Supplier, Line item IDs (new field) and Cart total (new field, sum of Total Line Cost). "Picked by hand"
  is left alone.
- **QuickBooks:** SalesTermRef from "Net N" (QuickBooks' term with N due days); due date = bill date + N when the invoice
  has none. The description's warehouse is a short place ("Lockport, IL").
- **Setup after pasting:**
  - `AIRTABLE_WRITE_TOKEN` = a key that can add Vendor Bills and edit Orders (Stephen's working key).
  - A second Cron Trigger, `30 * * * *` (keep the `*/15 * * * *` one).
- **Tested** in Node with mocked Google / Gmail / Airtable / Claude / QuickBooks / KV: 20/20.
  - Folders: empty duplicate trashed and link moved; one with files kept; link pointing elsewhere kept; single folder untouched.
  - Sweep: saved S&S + SLC, skipped a shipment notice and an S&S order confirmation; a second run saved nothing.
  - Matching: Exact PO (another supplier's line left out), By order #, PO fixed, Needs a look, Picked by hand kept.
  - QuickBooks: Net 30 → term 4, due 2026-12-10; "Invoice 1234567 Lockport, IL".
  - The quote fix checked on three names.

## 2026-11-12 · v48 · split invoices, PO from the matched lines
The first automatic run (19:30 UTC) saved SLC 1443434 ($651.30) and 1443481 ($361.53), both printed "FOR 11022". Each was
matched By order # to both of 11022's SLC lines on PO 110526 (Cart total $1,031.48), and neither had a Pine PO, so neither
could go to QuickBooks. Line 1 is $361.53; line 2 is $669.95 in Airtable ($18.65 more than its invoice).
- **Several lines found:** first, lines another bill already accounts for exactly (its Cart total within $0.50 of its total)
  are left out. Then the bill keeps the lines whose Total Line Cost adds up to its total (within $0.50, only when exactly one
  set does), or the one line left over. A bill narrowed this way has the other bills on those lines matched once more.
- **No Pine PO on the invoice:** the bill takes the PO # of its matched lines when they share one. QuickBooks then numbers a
  second bill on that PO with -2, as before.
- **The hourly sweep** re-matches up to 3 New bills from the last 7 days that have no Pine PO, or have lines with a Cart total
  more than $0.50 off. So the two v47 bills fix themselves.
- `POST /proxy/invoices/match` no longer needs the Gmail sign-in (Airtable only).
- Tested in Node with the two real totals, in both orders: 1443481 → line 1, $361.53, PO 110526; 1443434 → line 2, $669.95,
  PO 110526. The v47 suite still passes (20/20 apart from the version number).

## 2026-11-12 · v49 · the invoice run stays inside its call budget
After v48 went live (20:31 UTC), the 21:30 run didn't fix the two 11022 bills, though the same code fixed them in a simulated
run. The likely cause is Cloudflare's per-run limit on calls (50 on the free plan; KV reads count). Each run read one KV
"done" marker per invoice email of the last 3 days, then re-matched with the supplier list fetched again for every bill.
- The done list is one KV entry, `inv:doneset` (`{d:{id:time}, f:{id:failures}}`, 30 days kept), read once and written once
  per run. The old `inv:done:<id>` markers are folded in the first time (one list call).
- The supplier list is cached for the run (10 minutes).
- Re-matching: at most 2 bills a run, skipping a bill already fixed as another bill's sibling.
- **`GET /proxy/health`** (public, counts only): when each sweep last ran, saved / already / skipped / errors / re-matched /
  later / calls, and the first error's text with quoted subjects blanked. The same for the folder sweep. Lets runs be checked
  without the Cloudflare logs.
- 1443277 (SLC, $134, PO 111026) can't be narrowed: no set of its 5 lines ($357.06, $716.23, $181.38, $1,451.04, $231) adds
  up to $134. It stays for a person to look at.
- Tested in Node: a simulated run fixes both 11022 bills (PO 110526; $361.53 and $669.95) with one re-match plus its sibling;
  the v47/v48 suites pass apart from the version number and the old per-email KV markers (now one entry); /proxy/health and
  /proxy/version answer.

## 2026-11-13 · v50 · one bill per invoice, re-matching takes turns
**From v49's first night** (checked with /proxy/health and Vendor Bills at 04:30):
- The runs worked. The backlog cleared at 04:30 (nothing left for later), with no errors and 33–44 calls a run.
- **Duplicate bills.** LA Apparel L0642753-00 and L0642751-00 were each saved twice, seconds apart: the same invoice number arrived in two emails. The save only checked "is this email saved already?".
- **11022 never re-matched.** Re-matching does 2 bills a run but always took the first 2 in the list. Bills it can't fix (1443277, with a price that differs from the cart, and the LA duplicates) came first every hour, so the two 11022 SLC bills never got a turn.

**Fix**
- Saving also checks for a bill with the same vendor and document #: `{Bill}` = "<vendor> <document #>". If one exists, nothing is saved, and the run counts it as "already". One more call per save, which the call budget allows for. A bill with no document # is still checked by email only.
- A re-matched bill (and its sibling) waits 20 hours before it's tried again. That's kept in the `inv:doneset` KV entry, which is now written after the re-match: no extra KV calls.

**Tested** with Node, Gmail, Airtable and Claude mocked (scratchpad w50test.mjs, 9/9):
- Two emails for the same LA Apparel invoice give 1 saved and 1 "already".
- The two bills that can't be fixed are tried first; the next run splits 1443481 to its own line ($361.53) and moves 1443434 to the other line ($669.95, "By order #").
- The v48 tests still pass on v50, apart from the version number.

**Live data:**
- 1443434 is $651.30 against a $669.95 cart line ($18.65 apart), so it needs a look by hand after the split.
- The two existing duplicate LA Apparel bills are still in Vendor Bills. Stephen decides whether to remove them.

## 2026-11-16 · v51 · Seps › Production Files
- New order folders get **Seps › Production Files**. NF_TREE now has 14 folders; NF_PER_ORDER is 20.
- New `POST /proxy/drive/mkdir?parent=<folder id>&name=Production%20Files`:
  - It needs the Airtable token, as every drive route does.
  - "Production Files" is the only name allowed, and only inside Pine's shared drive.
  - An existing folder is handed back and nothing is made.
  - Mockup Maker v274 uses it for orders made before v51.
- **Tested** with mocked Drive (scratchpad w51test.mjs, 6/6): existing folder handed back; missing one made; other names → 400; outside the shared drive → 403; no token → 401.
- 2026-11-16: the merge of v51 hit a GitHub 502, so the site wasn't republished (worker-copy.html still showed v50). A follow-up commit republished it.

## 2026-11-16 · v52 · split bills stay apart
**On v51's 17:30 run:** SLC 1443481 ($361.53) matched its own line exactly. 1443434 ($651.30, "6813-FOR 11022") got worse. Once its Pine PO was filled in (110526), the re-match took every line on that PO: 3 lines and a $1,322.27 cart, including 1443481's line and a line from another order. Lines another bill had claimed were only left out when what was left added up to the bill.

**Fixed by hand first** (Stephen: "let's do both"): 1443434 is set to the one remaining 11022 line ($669.95 cart), "Picked by hand", with a note. The bill is $18.65 lower than the cart; check it against the SLC invoice.

**v52**
- A bill whose printed PO or notes say "FOR <order #>" keeps only that order's lines from the PO, when it has any.
- Lines another bill has claimed are always left out: a bill matched exactly (cart = total), or one marked "Picked by hand". If what's left doesn't add up, the bill keeps what's left and says "Needs a look", instead of taking the whole PO.
- **Tested** (mocked Gmail and Airtable; scratchpad w52test.mjs, 6/6):
  - Both bills on all 3 lines of PO 110526: 1443481 gets its own line, 1443434 gets only the other 11022 line ($669.95).
  - A "Picked by hand" bill is kept, and other bills don't take its line.
  - A bill naming no order with nothing claimed still gets the whole PO, as before.
  - The v48 and v50 tests pass on v52, apart from the version number.

## 2026-11-16 · v53 · signed packets from the reps' Drive folders
The flow agreed with Stephen on 2026-11-05 (pandadoc.md), and today "go". Stephen also: "make sure the QR code in invoices and box labels are the signed ones as well".

**Found first:** the 15-minute cron had been running the PandaDoc sweep since the Cron Trigger went in (v41). `SWEEP_PAUSED` only stopped Line Item Review from asking. So most open orders already have a PandaDoc download as Signed Packet ("<n> signed (completed).pdf"; the newest stored today). A read-only look on 2026-11-16 showed 176 orders with a Signed Packet or a PandaDoc ID, finished ones included.

**v53**
- **No PandaDoc sweep in the cron any more.** `/proxy/pandadoc/sweep` still answers when asked, but it never replaces a Drive packet.
- **`signedPacketSweep`**, in the 15-minute cron:
  - Reads the PDFs made in the last 30 days in the sales folders (`SIGNED_FOLDERS`, as v40).
  - Only names like "11139 | …": the leading number, then the pipe. 111390 never matches 11139, and "Proof 11143.pdf" is ignored.
  - An order with several PDFs (signed again) takes the newest by created time.
  - Skips Shipped, Completed, Cancelled and Partially Completed orders.
  - Writes **Signed Packet** = "<n> signed (drive).pdf", and **Signed At** = the file's created time, only when Signed At is empty.
  - Only empty packets, plus the old sweep's own copies ("<n> signed (completed).pdf" or "<n> signed.pdf" with the order's own number), which may be the watermarked download. Any other file (attached by hand) is never touched. `SIGNED_REPLACE_PANDADOC=0` turns the replacing off.
  - At most 3 orders a run, the most recently signed first, in one Airtable write. No PandaDoc calls.
  - **Budget:** its own `SIGNED_SWEEP_BUDGET` (default 10; usually 6 calls: Google sign-in, 1 list per folder, 1 Airtable read, 1 write, 1 KV). The folder sweep keeps its 30 and the invoice run its own Cron Trigger, so the */15 run stays under 50.
  - Settings, all optional: `SIGNED_SWEEP_BUDGET`, `SIGNED_SWEEP_MAX` (3), `SIGNED_SWEEP_DAYS` (30).
- **`GET /proxy/drive/signedlink/<file id>?exp=&sig=`**, for Airtable's attachment fetcher (no token, like v33's PandaDoc link):
  - HMAC-signed with a key derived from `SIGNED_LINK_KEY`, else `GOOGLE_SA_KEY`. No new secret is needed.
  - Expires in 2 days.
  - Serves only a PDF whose folder is a sales folder, 25 MB max. The file name is "<n> signed (drive).pdf", never the customer's name.
- **`GET /proxy/mockups`** (the box-label QR; keyless, read-only):
  - Each line's Signed Proof comes first in `mockups[]` with `signed:true`; the proofs follow.
  - Each item has `signed` (true/false) and `notInitialed` (Signed Check starts "NOT INITIALED").
  - The order's Signed Packet link comes back as `packet`.
  - The old fields are unchanged, so the old mockups.html still works.
- **`GET /proxy/drive/signed/packets`** (Airtable token, read-only): the last run and a dry run of the next. signed-check.html v2 shows it.
- **`/proxy/health`** has `signed`: when the last run was, attached / waiting / errors / calls (counts only).
- `/proxy/version` → 53.

**Tested** in Node with mocked Drive, Airtable and KV (scratchpad sg53/w53test.mjs, 52/52):
- An empty packet gets filled, and a hand-attached packet is left alone.
- The newest of two PDFs wins, and Signed At is kept when it's already set.
- 111390 is never attached to 11139, and a Shipped order is skipped.
- 3 a run; the next runs do the rest. The signed sweep stays within 10 calls (6 when the budget is 6).
- The folder sweep still runs on */15, and the invoice run still runs on its own cron (which doesn't run the signed sweep).
- No PandaDoc call in the cron.
- Signed link: it serves the file without a token. A tampered signature, a changed or far-off expiry, the same signature on another file, a file outside the folders, or another link key are all refused.
- The old sweep's copies are replaced (Signed At kept); a hand-attached file, or another order's name, is not; `SIGNED_REPLACE_PANDADOC=0` replaces nothing.
- `pandadoc/sweep` leaves a Drive packet alone.
- Mockups: the signed page comes first, the flags and the packet link are there, and the v52 response is contained in v53.
- 9 other routes answer byte-for-byte as v52.

**Stephen deploys it:** worker-copy.html → Copy worker v53 → paste into Cloudflare → Deploy. Keep both Cron Triggers. No new secret. Then signed-check.html shows the runs.

## 2026-11-18 · v54 · backorder stock watch
The worker half of Backorders (notes/backorders.md; Stephen approved the table and its Slack ping today).

**v54**
- **`backorderSweep`**, in the 15-minute cron, next to the folder and signed sweeps. The invoice cron is unchanged (it doesn't run it).
  - **Writes only 4 Backorders fields:** Status, Stock Found, Stock Checked At, Status Changed At.
  - **Status only ever goes Waiting → Back in stock or Waiting → ETA reached.** Other statuses are never touched, so a record can't flip back and forth. Right before a status write, the worker reads the Status again, so a backorder Purchasing just set to Ordered keeps Ordered.
- **Stock (S&S, SanMar, AS Colour):**
  - Up to 4 Waiting backorders a run (`BACKORDER_MAX`), never-checked ones first, then the oldest Stock Checked At.
  - Each one at most every 3 hours (`STOCK_EVERY_H`).
  - For each missing size (Sizes "M:2, L:4"), the worker gets the stock for that style + colour + size, summed over warehouses:
    - S&S: `/styles/?search=` finds the style id, checking the brand ("Independent" = "Independent Trading Co."). The id is remembered while the worker stays loaded. Then `/products/?styleid=`. Dropship (DS) never counts as stock.
    - SanMar: the inventory call, with Purchasing's style codes (BC…, NL…, house brands as typed). productinfo is called only when the colour needs SanMar's full names.
    - AS Colour: variants + `inventory/items`.
  - Colours are matched with Purchasing v109's rules. For S&S, the Garment's S&S colour is used when the backorder has a Garment ID.
  - **Every size has stock ≥ qty + `BACKORDER_CUSHION` (0):**
    - Status → Back in stock.
    - Stock Found reads "S&S: XL 14 (KS 9, NV 5) · checked 11/18 2:15p", plus "· all at KS" when one warehouse has everything.
    - Stock Checked At and Status Changed At are set to now.
  - **Otherwise:** only Stock Found ("S&S: L 3 of 4 (KS 3), XL 0 · checked …") and Stock Checked At change.
  - **Style or colour not found:** Stock Found reads "couldn't match at S&S: <why> · checked …" and that backorder isn't tried again for 24 h.
  - **The vendor doesn't answer:** nothing is written, and it's tried again next run.
- **ETA (SLC, Carolina Creative, Mill direct, Other, or no vendor):**
  - A Waiting backorder whose Estimated Restock is today or earlier (Fort Collins day) → ETA reached, with Status Changed At = now.
  - One filtered query a run, at most 10 records a run. Stock Found isn't changed.
- **Budget:** its own `BACKORDER_BUDGET` (default 10):
  - Usually 1 ETA query, 1 stock query, 1–2 vendor calls per backorder, 1 status re-read, 1 write and 1 KV.
  - Before each backorder it keeps back the calls the write needs. Backorders it can't afford wait for the next run.
  - The folder sweep keeps its 30 and the signed sweep its 10.
- **`GET /proxy/backorders/check?id=rec…`** (Airtable token, like the drive routes): runs one check now, without the 3 h / 24 h wait.
  - It returns the result (found text, sizes, new status) and writes nothing.
  - With `&write=1` it writes, with the same rules. It uses the caller's Airtable sign-in, and the worker's token if that sign-in can't write. This is for Purchasing's "Check stock now".
- **`/proxy/health`** has `backorders`: when the last run was, checked / back in stock / ETA reached / still waiting / couldn't match / due / later / errors / calls (counts only).
- `/proxy/version` → 54. Settings, all optional: `BACKORDER_BUDGET`, `BACKORDER_MAX`, `STOCK_EVERY_H`, `BACKORDER_CUSHION`.

**Tested** in Node with Airtable, S&S, SanMar, AS Colour, Google and KV mocked (scratchpad bo54/w54test.mjs, 70/70):
- S&S in stock gives Back in stock with the text (dropship not counted). Partial stock stays Waiting.
- SanMar works with its short catalog colour ("Dk Hthr Grey"), and through productinfo ("Sfty Grn" = Safety Green). AS Colour short stock stays Waiting.
- Independent IND4000 is found with the Garment's S&S colour. "Gildan 5000" never takes another brand's 5000.
- Unmatched style or colour: the message is written, it's not retried within 24 h, and it is retried after.
- Mill direct with yesterday's ETA and SLC with today's go to ETA reached. Future or blank ETAs are untouched.
- Cancelled, Ordered and ETA reached records are untouched, and Back in stock never flips back.
- A record set to Ordered between the check and the write keeps Ordered.
- 3-hour interval. The budget holds (default 10, `BACKORDER_BUDGET`=5, `BACKORDER_MAX`=2), with oldest first and the rest on later runs.
- The folder and signed sweeps still run. The invoice cron doesn't run the backorder sweep.
- Cushion. A vendor error writes nothing.
- Check route: 401 without a valid token; dry run writes nothing; write=1 writes with the caller's sign-in; an Ordered record gets Stock Found only; worker-token fallback.
- Health entry. 8 other routes answer byte-for-byte as v53, and the v53 suite passes on v54 apart from the version number (50/52).

**Stephen deploys it:** worker-copy.html → Copy worker v54 → paste into Cloudflare → Deploy. Keep both Cron Triggers. No new secret.

## 2026-11-18 · v55 · invoice email preview, confirmation attached in QuickBooks
AS Colour's order confirmation (their bill; LA Apparel and SLC sometimes too) is the email itself, with no PDF. Purchasing v122 opened it in Gmail, which only works in a browser signed in to purchasing@. Stephen wants a preview anyone can review without a Google login.

**v55**
- **`GET /proxy/invoices/email?id=<message>`**: same gate as `/invoices/attachment` (the apps' Airtable token, and only emails under the "2. Invoices" labels, else 403). Read-only, GET only. No Claude call.
  - Returns `{ok, id, from, to, subject, date, vendorLabel, html, text, attachments:[{filename, mimeType, size, isPdf}]}`.
  - **html** is the email's text/html part, cleaned on the worker (`invSanitize`, an allowlist):
    - Kept: tables, paragraphs, headings, lists, bold/italic, font/center, and layout attributes (align, width, colspan, bgcolor, border, cellpadding…).
    - Dropped with their content: script, style, iframe, object, embed, svg, head/title, noscript, textarea, select, video/audio. Dropped tags, text kept: form, input, button, link, meta, base, html/body and anything else not on the list.
    - No `on*` attributes, nothing with `javascript:` / `data:` / `url()` / `expression` (checked after decoding entities).
    - Inline styles keep only declarations that can't load anything (no `url()`, `@import`, `expression`, `behavior`, backslash escapes, `position`, `background-image`).
    - Images are removed. Their alt text stays as `[alt]`. Remote, `cid:` and `data:` images never load.
    - Links become plain underlined text, with the address in a tooltip (title).
  - **text** is the text/plain part, or the html as text.
  - Bodies are decoded from Gmail's base64url. If the part is still quoted-printable or base64 (checked strictly, so text Gmail already decoded isn't decoded twice), that is decoded too. Then the charset: utf-8, iso-8859-1 / windows-1252 / us-ascii, or any other the runtime knows. A big body that Gmail keeps as an attachment id is fetched.
  - Over 1.5 MB → 413 `too_big` ("That email is too big to preview… Open it in Gmail."). A body that's too big is never downloaded.
- **Send to QuickBooks:** when the bill's email has no PDF, the email is attached instead, as a text file "<Vendor> <doc #> confirmation.txt" (the headers, then the email text). It goes through the same Attachable upload as the PDF (`qboUpload`, shared).
  - As with the PDF, a failed attachment doesn't undo the bill. The note says "Confirmation not attached: …".
  - The answer adds `attachedAs: "pdf" | "txt"`. `attached` is still true/false.
  - The PDF upload is byte-for-byte as v54.
- `/proxy/version` → 55. `/proxy/health` is unchanged apart from the version. Every v54 route answers as before (on v54, `/invoices/email` is the "Unknown invoices route" 404, which Purchasing v123 uses to fall back to Gmail).

**Tested** in Node with Gmail, Airtable, QuickBooks and KV mocked (scratchpad inv55/w55test.mjs, 78/78):
- Gate: 401 with no token or a token that can't read Pine. 403 for an email outside the invoice labels. 400 for a bad or missing id. POST is refused. Only GET calls go out, and Claude isn't called.
- Multipart html + text, headers, vendorLabel. Text from the html when there's no text part.
- Quoted-printable (`=3D`, `=C3=A9`, soft breaks), ISO-8859-1 and windows-1252, a still-base64 body, base64url characters, and a body kept as an attachment id. Text Gmail already decoded is not decoded twice.
- Removed: script, onerror/onload/onclick, `javascript:` (also entity-encoded or mixed case), remote/cid/data images (alt kept), style/link/meta/base/iframe/object/embed/form/input/button/svg, css `url()`/expression/behavior, comments, and a split `<scr<script>ipt>`. Only allowlisted tags remain.
- Size cap: 413 from Gmail's size and from the decoded length.
- Attachments list with isPdf (no attachment ids or urls in it).
- QuickBooks: an AS Colour confirmation gets "AS Colour A10001 confirmation.txt" (text/plain, headers + text). An S&S invoice with a PDF gets the PDF, byte-for-byte as v54. The bill itself is the same as v54. A failed upload keeps the bill, with the note. An html-only confirmation becomes readable text.
- 14 routes answer byte-for-byte as v54, and so does health apart from the version. The v54 suite passes on v55 apart from the version number (68/70).

**Stephen deploys it:** worker-copy.html → Copy worker v55 → paste into Cloudflare → Deploy. Keep both Cron Triggers. No new secret or binding.

## 2026-12-01 — v56: DST stitch file search
Stephen wanted Reprints to find past embroidery that has a stitch file ("only look up folders that have DST files in them"). The DST files live in each order's Embroidery folder.
- New `GET /proxy/drive/dst` route. It's read-only and gated by the Airtable token like the other drive routes.
  - One Drive search: names containing "dst", kept only when the name ends in `.dst`.
  - For each file, it reads the folders above it, up to 3 levels, stopping as soon as an order number is found. It reads at most 700 folders per request because Cloudflare caps sub-requests. An imprint folder like "11131-A" also gives the imprint. If no folder says, it uses the file name.
  - Results are kept 10 minutes in memory; `?fresh=1` skips that.
  - Returns `{ok, at, files:[{id,name,url,modified,order,imprint,folder,folderUrl}], orders, more}`.
- Tested in Node with Drive, Google auth and Airtable mocked:
  - A .DST in 11131 › Embroidery › 11131-A was matched to order 11131 and imprint 11131-A.
  - A .dst in 10500 › Embroidery was matched to order 10500.
  - "dst notes.pdf" was left out.
  - 3 folder reads.

## 2026-12-01 — v57: DST search counts Embroidery folders only
Stephen: "Folder embroidery the customer folder is for the OG file they send." The `/proxy/drive/dst` search from v56 now counts a .DST only when it sits in an order's Embroidery folder, or in an imprint folder inside it (11131 › Embroidery › 11131-A). A .DST in Client Provided is the customer's original and is left out, and so is one loose in the order folder.
- Needs the Workers Paid plan. The search makes more Drive calls than the free plan's 50 per request.
- Tested in Node with Drive mocked: the Embroidery and imprint-folder files were kept; the Client Provided, loose and .pdf files were left out.
- KV (Cloudflare's 50% warning, from reading the code): about 350–380 writes a day, almost all from the 15-minute and hourly crons saving status keys every run (health:nf, sg:last, bo:last, inv:doneset, health:inv). Proposed next: write those only when they change.

## 2026-12-01 — v58: the DST list is saved and updated in the background
Stephen: "it is taking a long time to read the drive" (then "probably just a big back log"). Every tap on Has DST searched the whole shared drive and walked hundreds of folders.
- The list is kept in KV (`dst:index`). The folders already looked up are kept too (`dst:folders`), so an update only reads new ones.
- The 15-minute cron adds .DST files changed since its last run (one Drive search with `modifiedTime >`, with a minute of overlap). It rebuilds the whole list once a day so deleted files drop off.
- `GET /proxy/drive/dst` answers from KV right away (`cached:true`). `?fresh=1` updates it first. With no saved list yet, it builds one.
- Same rules as v57: Embroidery folders only.
- KV cost: about 1–2 reads and 1–2 writes per 15-minute run. That's fine on Workers Paid.
- Tested in Node with Drive and KV mocked:
  - The cron's full build matched 11131 and 10500 and left out a Client Provided original.
  - A tap then made 0 Drive calls.
  - A new file (11300) appeared after the next run, which searched only recent files and read 2 folders.

## 2026-12-07 · v59: refund requests from refunds approved in Airtable
The Damage Log audit found 23 orders of approved refunds (Sep 24 – Dec 7, about $2.9k) with no request to the bookkeeper. The "Refund Request (one per order)" automation last ran on Oct 13. Refunds were being approved straight in Airtable, and only the Damage Log's Approve wrote the request. Stephen: "let's make that go to them easier and not have as many steps."
- New `refundSweep` on the 15-minute cron (needs `PINE_KV` and the Airtable write token, the same token as the other sweeps). It picks Order Issues that are Approved, Resolution REFUND, have a refund amount above 0, are not In Refund Request, were created in the last 180 days, and were last changed 10+ minutes ago. The 10-minute wait is so a Damage Log approval, which sends its own request within seconds, isn't sent twice.
- It groups them by order, up to 8 orders a run. For each order: the issues get In Refund Request, then ONE write to the Order (Refund Request Amount, Details, Count + 1, At). That write fires the existing automation, so finance gets one email, or an additional one when the order already had a request.
- Details list each line item with its amount and the damage description, followed by "Approved in Airtable; sent by the worker."
- **First run:** it only saves the refunds that are already approved and unsent (KV `rr:skip`) and sends nothing for them. That backlog is being handled by hand with the bookkeeper.
- If the Order write fails, the issues are un-marked so the next run tries again, so no email is lost and none is doubled.
- Tested in Node with Airtable and KV mocked: the first run sent nothing; then two orders got one write each (the second marked as additional); unapproved, $0 and already-in-request issues were skipped; a third run wrote nothing; a failed order write was undone and retried once.
