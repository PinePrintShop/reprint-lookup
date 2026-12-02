# Pine apps: how we work

Single-file HTML apps on GitHub Pages (`https://pineprintshop.github.io/reprint-lookup/<file>`), backed by Airtable (base `appJkaLk8DykjsgHR`). Per-app history is in `notes/`.

## Every app update
- **New version file for each change** (`pine-catching-v151.html` → `v152`). Old versions stay untouched; links on the shop floor point at specific versions.
- **Always-latest links:** every main app has a permanent link that redirects to the current version (`pine-operator.html`, `pine-catching.html`, `damage-log.html`, `receiving.html`, `price-o-matic.html` (+ `pricing.html`), `pine-line-item-review.html`, … full list in `notes/ipad-links.md`). The iPads use these as their home-screen icons. **When you ship a new version, update the one `location.replace` line in that app's permanent link**, or the iPads keep the old one.
- **Self-update + version on screen** (every app, starting with its next version): add `<script src="pine-update.js" data-link="<permanent link>.html"></script>`, define `window.pineBusy` (true while someone is mid-task), call `PineUpdate.check()` from the app's Refresh button, and show the version (`'v'+PineUpdate.ver`) somewhere small. iPads then move to new versions on their own. Catching has its own copy of this since v154.
- **Fix the bugs AND review the flow and UI.** Every cleanup also looks at how the screen is used:
  - finger and mouse travel
  - what's on screen at each step
  - repeated or wordy text (say it once, plainly)
  - iPad and phone layouts
- Suggest better flows proactively.
- **Pine style v2** (every app, starting with its next version): load Poppins (Google Fonts, weights 800/900) and `pine-style-v2.css`, and build with its `p-` classes. Reference: `pine-style.html`. From the Pine Brand Standards: only black, white, cream `#EFE2CD` and Pantone 107 yellow `#FBE122` (red only for real problems); Poppins Black for titles and one big number, Helvetica for everything else, no Courier; nothing under 12px; one yellow main button per screen; the same black top bar (Pine logo, app name, version, practice pill) in every app. Notes: `notes/pine-style.md`.
- **Practice mode** (`?practice=1`) on apps that write to Airtable: writes are faked, nothing is saved.
- **Test with mocked Airtable** (Playwright, Chromium preinstalled) before shipping, and screenshot the key screens. Then commit → PR → merge, and give normal `https://` links (live and practice).
- Add a dated entry to the app's file in `notes/` describing what changed and why.
- **Design for the app's device first:** iPad apps are Operator and Catching. Desktop apps are Purchasing, Receiving, Seps, Screens, Ink, the Damage Log, Schedule and the office apps (Price-O-Matic, Line Item Review, Create order, KPIs, Reprints). The Production Board is a wall TV. On desktop, use the full screen width (two-pane on wide screens). The full list is in `notes/ipad-links.md`.

## Floor apps: include the team (Stephen, 2026-11-19)
- **Before changing Catching or Operator** (anything beyond a pure bug fix): remind Stephen to run it by the people who use it first — the catchers for Catching, the press operators for Operator. Say what will change on their screen in one or two plain lines he can show them, and build it to practice mode so they can try it (`?practice=1`) before it goes live.
- **When it ships:** give Stephen a short "what's new for the floor" note (2–4 lines, what to tap differently) to share at the next check-in.
- **Check-ins:** follow the schedule in `notes/team-checkins.md`. Log what the team asked for there, and check that file before planning floor-app work.

## Airtable
- Talk to Stephen before large Airtable changes (new fields, changed options, bulk edits). Small additive changes are OK once agreed.
- Watch automations before writing test records. Creating an Order Issue sends an email, for example.

## Shop context
- One iPad per press. Catching has 2 iPads.
- The production manager works in the Damage Log.
- Quotes use the vendor's **regular case price** for the garment colour being quoted (the rep picks the colour first; cheapest vendor that carries it). A sale price only when the rep switches it on (Stephen, 2026-10-19 — was the cheapest sale price across colours). Vendor price grids are copied from vendor sheets; don't "fix" them without asking.
