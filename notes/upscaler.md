# Upscaler (art department)

Permanent link: `upscaler.html`. File names: `upscaler-vN.html`. A desktop app.

## 2026-12-15 · v1: Mockup Maker's upscaler as its own app
Stephen: "can we look at making the upscaler a stand alone app for the art dept to be able to use" → art from the computer and from an order's Drive ("Both work for the upscale") → "Let's publish it to test it out".
- **Art:**
  - Drop or choose a file: PNG, JPG, WEBP, GIF, PDF, or PDF-compatible AI. A PDF's first page is read at up to 300 dpi (about 25 MP at most).
  - Or type an order # to browse its Drive folder. It opens on Client Provided when there is one; click a file to open it.
  - Drive goes through the worker's `/drive` routes with the Pine key (`pine_at_key`), the same as Mockup Maker. No worker change.
- **Print size:** a width in inches, or tap 3.5 / 4 / 10 / 11 / 12 / 14 / 20 / 22″. The starting width comes from the PNG's own dpi when it has one (100–1200), else 12″. It shows the dpi now, with a red low-res note under 150 dpi.
- **Background:** Keep / Drop from the edges / Drop everywhere (Mockup Maker's rule, including the tight drop for cream on white). It starts on "from the edges" when the corner is solid.
- **Inks:** Mockup Maker's colour scan. Edge shades and halos fold in automatically (v123/v124). Each ink can be merged into another or dropped (see-through). A photo or blended art gets a warning that gradients will come out flat.
- **Upscale to 300 dpi:** Mockup Maker v118/v119/v123. It enlarges, softens, snaps every pixel to its ink, keeps solid pixels solid, and gives a soft 2–3 px outer edge. Capped at about 50 MP.
- **Trace to vector:** Mockup Maker v124/v284. Potrace (esm-potrace-wasm 0.5.1 from jsdelivr), Fine / Normal / Clean clean-up in mm at print size, inks stacked (biggest at the bottom, dark outlines on top). The .svg is in real inches, one group per ink.
- **Thin-line check** on the result (under about 1 pt at print size), with "Show where".
- **Preview:** Before / After at the same size (B toggles), Fit / Actual size, and a see-through / white / black / cream background (remembered).
- **Output (in the bar above the preview):**
  - ↓ PNG 300 dpi, with the dpi written in the file (pHYs).
  - ↓ .svg after a trace.
  - Save to #order Drive: Seps › working files, else Seps, else Proofs › working files, else Proofs, else the order folder. Nothing is replaced. Practice mode saves nothing.
  - Names: `<order> <file name> - <width>in 300dpi.png` / `... traced 300dpi.png` / `... vector.svg`. No "·" in names: Chrome saved those as "download".
- **Not in v1:** Retype the text, texture modes (Keep all / Dots), Pantone names.
- **Tested** (Playwright, 1440, a made-up 480 × 300 logo at 12″ = 40 dpi; the tracer and pdf.js served from their npm packages because the test network blocks the CDNs):
  - The upscale gave 3600 × 2250 px with 300 dpi in the file, 3 inks.
  - The trace (Normal, then Clean) gave an .svg 12 × 7.5 in with 3 ink groups.
  - Drive: order search → Client Provided → file opened. The save went to Seps › working files (1 upload). Practice: 0 uploads.
  - No page errors (only the blocked Google Fonts in the test).

## 2026-12-15 · v2: Open works on a phone
Stephen: "Open doesn't work in mobile for the drive".
- **Cause:** with no Pine key saved on that device, Open opened the ⚙ settings, and the same tap's "click outside closes the menu" shut them again, so nothing seemed to happen. The art computers have the key, so they weren't affected.
- **Fix:** the Drive box itself says "Drive needs the Pine key on this device" with a key box and **Save & open**. It saves the key on that device and opens the order. A refused key shows the same box with the error.
- **Tested:** iPhone 13 with no key: the box shows, Save & open lists the order's files, and the key is saved. With a key it opens straight away. The desktop run (upscale, trace, Drive save) passes as in v1.
