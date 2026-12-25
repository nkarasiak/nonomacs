# Roadmap

Status keys: ✅ done · 🔨 in progress · ⏳ waiting on the user · ☐ to do

## Phase 0: research and design (2026-12-25)

- ✅ Read the nomacs source: keep-zoom modes, sync protocol, shortcuts, manipulators (FINDINGS.md)
- ✅ Feature list with tiers (FEATURES.md)
- ✅ Decision log (DECISIONS.md)
- ✅ Pure viewport maths with keep-zoom, plus tests (`src/view.js`, `tests/view.test.js`)
- ✅ Keep-zoom prototype (`prototype/keepzoom.html`)
- ✅ Three layout mockups on the Design canvas
- ✅ The user picked A (viewer) + C (no image open), installable as an app (D12)

## Phase 1: v1 viewer (2026-12-25, 14:40 to 15:00)

- ✅ App shell: C as the home and browse screen, A as the viewer (D12); settings in `localStorage`
- ✅ Open a folder (picker, `webkitdirectory`, drop), open images, paste, OS "open with" (installed app); subfolders in the sidebar
- ✅ Natural sort, sort by date, size or random, ascending or descending; filter by name; filter and group by size
- ✅ Viewport: fit, 100 %, zoom at the cursor (wheel, pinch), pan (drag, Ctrl+arrows), the four keep-zoom modes, sharp or smooth pixels, checkerboard
- ✅ Decode ahead (±1); the old image stays until the new one is ready
- ✅ Thumbnail grid and strip, made lazily; the strip outlines images of the same size
- ✅ Panels: file info, Exif, histogram, zoom overview (drag to move), pixel position and colour under the cursor (Ctrl+Alt+C copies it)
- ✅ Rotate and flip in the view (not saved to the file)
- ✅ Sync zoom and pan between tabs (`BroadcastChannel`, Ctrl+D)
- ✅ Shortcut help (?), built from the same table as the keys
- ✅ Installable: manifest, service worker (works offline), file handler
- ✅ Unit tests (45, `npm test`) and a browser test in headless Chromium (`tests/e2e.mjs`, all steps pass)
- ✅ Load check: 120 photos of 12 MP. First image in 0.8 s, all sizes read 0.1 s later, steps of 53-192 ms with zoom kept, 3 decoded images in memory, JS heap 6 MB
- ✅ One review: 4 findings fixed (D21)
- ☐ Firefox and Safari not tried yet (only headless Chromium on the build server)

## Phase 1b: speed, "the next image appears instantly" (2026-12-25, 15:02 to 15:45)

- ✅ Measured first (FINDINGS.md, speed): decode, parallel decode, draw cost by smoothing quality
- ✅ Decode ahead in the direction of travel, 4 at once, within a memory budget (D22)
- ✅ Painted in the same keystroke; a held key never waits on a decode (D22)
- ✅ A copy at fit size and fast-then-sharp drawing (D23)
- ✅ Result (24 MP): key press to frame 40 ms → 7.4 ms (the next frame at 60 Hz); held key 5 → 60 images in 2 s
- ✅ Tests: `tests/prefetch.test.js`; browser test checks "painted inside the keydown" and "a held key never waits"
- ✅ One review: 7 findings fixed, each with a test that failed first (D24)
- ☐ Measure on a real GPU and in Firefox and Safari
- ☐ Next speed items: Exif thumbnails for an instant grid; decode in a worker if the main thread shows decode stalls

## Phase 1c: minimal viewer, focus on content (2026-12-25, 15:47 to 16:10)

- ✅ Edge-to-edge image; toolbar and strip float and fade when idle; drawers instead of docks; status bar folded into the toolbar (D25)
- ✅ Bars from the screen edges, M pins them; justified-row grid; sidebar folded into a top bar; names on hover (D26, 16:47 to 17:15)

## Hosting (2026-12-25)

- ✅ GitHub Pages from `main` (root): https://nkarasiak.github.io/nonomacs/. Every push to main deploys.

## Phase 1d: open one image, browse its folder (2026-12-25)

- ✅ Folder offered from a single opened image; allowed folders remembered (D28)

## Phase 2

- ☐ Compare panes in one window, linked navigation, swipe compare
- ☐ Crop, resize, adjustments, undo/redo, save (download, or in place on Chromium)
- ☐ Delete and rename (Chromium handles)
- ☐ Folder tree, subfolders, recent folders
- ☐ Slideshow player

## Later

- ☐ TIFF / PSD / RAW through WASM, loaded when needed
- ☐ Star rating and notes (XMP)
- ☐ Batch processing, mosaic, pseudocolor, tiny planet

## Open questions for the user

1. (answered: A + C, installable)
2. (answered: yes, a commit and push to `main` for every feature)
3. Should compare panes (phase 2) move into v1?
4. (answered: GitHub Pages, https://nkarasiak.github.io/nonomacs/)
