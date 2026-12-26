# Decision log

Newest at the bottom. Each entry: date, decision, why, and what would change it.

## 2026-12-25

**D1. Name: "nocry" (renamed "nonomacs", see D27), described as "a web image viewer inspired by nomacs".**

- Why: the repo was `nomacsnonomacs` (renamed `nonomacs` on 2026-12-25). Using the name "nomacs" for the app itself would read as the official nomacs project.
- The user's message "nomacs online" was read as "research nomacs online". That was done (FINDINGS.md), and the source was cloned for exact behaviour.
- Revisit if the user wants another name: done in D27.

**D2. Plain HTML, CSS and ES modules. No framework, no build step, no runtime dependencies.**

- Why: the app is one screen with a canvas viewport and a few panels. A framework adds a build and updates and buys little here.
- It runs from any static host (GitHub Pages) or `python3 -m http.server`.
- Tests use `node --test` on the pure modules, with no install.

**D3. The viewport maths is a pure module (`src/view.js`) that mirrors nomacs' two matrices.**

- The two matrices: a *fit* transform from image to screen, and a *world* transform for the user's zoom and pan.
- Keep-zoom follows `DkBaseViewPort::updateImageMatrix` exactly (FINDINGS.md), and "keep if same size" is the default.
- Why: this is the feature the user named, so it is copied from the source, not from memory, and tested over every mode × same/different size × zoomed/not zoomed.

**D4. "Same size" means the decoded pixel size after EXIF orientation.**

- Why: a portrait JPEG saved as landscape with an orientation tag must count as portrait, as in nomacs, which compares the displayed image size.

**D5. Decode the next image (`createImageBitmap`) before swapping.**

- Why: with keep-zoom, any flash of the old image or of a fit view breaks the A/B comparison.
- Neighbouring images (±1) are decoded ahead of time.

**D6. Opening a folder takes three paths.**

- The three: `showDirectoryPicker` (Chromium: lets us delete, rename and save in place later), `<input webkitdirectory>` (Firefox, Safari) and drag and drop of files or folders.
- Why: the browser support differs, and one fallback covers the gap.
- Delete, rename and save in place are offered only when a writable handle exists; elsewhere "save" is a download.

**D7. Shortcuts follow nomacs where the browser allows it.**

- The browser owns Ctrl+T, W and N, so they are dropped.
- F5, F11, Ctrl+R and Alt+Left/Right are left to the browser. Full screen is double-click or Enter (F11 still works as browser full screen). Linked navigation gets Shift+Alt+arrows.
- The full list is in FINDINGS.md / FEATURES.md.

**D8. nomacs' sync between instances becomes `BroadcastChannel` between tabs of the same origin.**

- Same message as nomacs: zoom, plus the view centre in image-relative coordinates. Absolute mode is the default.
- Why: it is the browser's own IPC and needs no server, and it keeps nomacs' "two windows side by side" workflow.
- LAN sync and "arrange instances" are dropped (a page cannot place windows).

**D9. Formats: only what the browser decodes in v1.**

- TIFF, PSD and RAW come later as WASM decoders, loaded only when such a file is opened.
- Why: they are big, and most of what people browse is JPEG, PNG, WebP or AVIF.

**D10. No EXIF library: a small JPEG APP1/TIFF IFD reader of our own (~150 lines, tested).**

- It reads IFD0, the EXIF sub-IFD and GPS, and the common tags.
- Why: no build step means no npm library, and vendoring a library is more code than the subset we show.
- Revisit for HEIC/AVIF metadata or XMP.

**D11. Three mockups that differ in how the viewer is used, not only in look. The user picks before v1 is built.**

- A: **Classic**, close to nomacs. Toolbar, docked side panels, thumbnail strip, status bar.
- B: **Compare first**. Two or more linked panes; navigation keeps the same zoom in all of them.
- C: **Browse first**. A grid of thumbnails with a filmstrip in focus mode, and panels that slide out.
- They are on a Design canvas (private): https://claude.ai/artifact/7DJqVD4LF7X2RbTCqq6tZs
- Mockup sources: `mockups/canvas/project/`.
- The keep-zoom core is a working prototype: `prototype/keepzoom.html`.

**D12. The user's pick (2026-12-25 14:3x): mockup A to view an image, mockup C when no image is open. It must be installable as an app.**

- C is the home screen: empty state, then the grid of the opened folder, grouped by size, with the inspector. Enter or double-click opens A; Esc goes back to C.
- A is the viewer: toolbar, left dock (C's sidebar: folders, filter, sort, size groups, shared by both screens), canvas with overview and pixel readout, right dock (histogram, file, Exif), thumbnail strip, status bar.
- Installable: a web app manifest, plus a service worker that caches the app shell so it works offline.
  The manifest's `file_handlers` with `launchQueue` lets the installed app (Chromium) open images from the OS ("Open with").

**D13. Image size comes from the file header (JPEG SOF + Exif orientation, PNG, GIF, WebP, BMP), not from a full decode.**

- Why: grouping by size and the "same size" outline need the size of every file at once. Decoding each one (for example 24 MP JPEGs) would take seconds and lots of memory.
- Other formats get their size at decode time.

**D14. Folders: one small interface `{name, list() -> {files, dirs}}` with three back ends.**

- The back ends: directory handle (Chromium picker), `webkitdirectory` file list (tree built from relative paths) and dropped entries (`webkitGetAsEntry`).
- Only the files at the top level of a folder are listed; subfolders show in the sidebar and open on click, as in nomacs (where `scanRecursive` is off by default).

**D15. Thumbnails: `createImageBitmap(file, {resizeWidth})`, drawn when visible (IntersectionObserver), at most 3 at a time, kept as small object URLs.**

- Why: an `<img>` of the original at 160 px holds the full-size decoded image in memory.

**D16. The pixel colour under the cursor is read from the original image, through a 1×1 canvas (`drawImage` of a single source pixel).**

- Why: exact, as in nomacs, without keeping a full-size copy of the pixels.

**D17. Filter, sort, grouping and thumbnail size sit in the sidebar, which both screens share. In mockup C they were in a bar above the grid.**

- Why: one set of controls instead of two, and the viewer (A) gets them too, as its left dock had.

**D18. Tab sync does not depend on focus.**

- Only user input (wheel, drag, keys, overview) sends the view; a received view is drawn without being sent again, so there is no echo between tabs.
- Why: the first version only accepted messages in unfocused tabs. That broke when both windows report focus (seen in headless Chromium) and when you scroll an unfocused window, which desktops allow.

**D19. Browser test with Playwright, kept outside the repo's dependencies.**

- `tests/e2e.mjs` takes the Playwright path from `PLAYWRIGHT=`.
- Why: `npm test` stays at zero installs. The browser test still runs the real app: keep-zoom, grid, keys, tab sync, service worker, offline reload.

**D20. Known limits of v1 (not bugs, by scope).**

- Rotation and flip are view-only.
- No delete, rename or save (phase 2).
- Exif only from JPEG.
- Formats are whatever the browser decodes.
- Linked navigation between tabs is phase 2.
- Only tested in Chromium so far.

**D21. One review of v1 by a fresh reviewer: 4 real findings, all fixed, each with a test that failed before the fix.**

1. Exif text tags stored with a number type crashed the info panel. They are now dropped (`formatExif`; unit test).
2. After a click on the "group by size" checkbox or the thumbnail slider, the keys stopped working. Only text fields, selects and the slider keep the keys now, and the slider gives them back after a mouse drag (browser test).
3. A big folder rebuilt the whole grid on every frame while its headers were read: 268 rebuilds for 3,000 files. List refreshes now come at most every 400 ms: 5 rebuilds (browser test).
4. When the list changed during a decode, the position could point at another image. It is now recomputed from the image once the decode finishes (browser test).

Checked and fine: no file name or Exif string reaches `innerHTML`; the service worker caches same-origin GET requests only; the displayed bitmap is never closed.

**D22. "Next image appears instantly": decode ahead, and paint in the same keystroke.**

- The user asked for the fastest viewer: the next image must appear at once.
- The image is decoded before the key press:
  - Up to 4 images are decoded at once (parallel decodes cost about the same as one).
  - They are, in order: the next image in the direction of travel, the previous one, then 3 more ahead.
  - All of them fit a memory budget of 1/8 of the device memory, between 256 MB and 1.5 GB (`src/prefetch.js`, tested).
- When the image is ready, it is painted inside the keydown handler, not on the next animation frame. Panels, histogram, overview and toast follow afterwards (`setTimeout`).
- Held key: it only steps onto images that are already decoded. Before, each repeat cancelled the decode in flight, so the screen froze (5 images painted in 2 s); now it moves at decode speed (57-60 images in 2 s).
- A selected grid tile is decoded ahead too, so Enter opens it at once.
- Thumbnails get 1 decode slot while the viewer is open (3 on the grid).
- Main-thread time per switch went from 25.6 ms to 0.2 ms.

**D23. A copy at fit size, and fast-then-sharp drawing.**

- Measured: drawing a 24 MP bitmap scaled with `imageSmoothingQuality: 'high'` adds 30-77 ms to the frame.
- Each decoded image therefore also gets a copy at its fit size on screen (`bmp.fit`, made in the background, rebuilt 200 ms after a resize). At fit, the frame copies it 1:1.
- Other zoom levels: low-quality scaling while the view moves or changes, then one sharp frame 150 ms later.
- Key press to frame on screen (24 MP), from 40 ms to:
  - at fit: 7.4 ms median, max 15.2 ms;
  - at 45 % zoom: 13.8 ms;
  - at 173 % zoom: 10.6 ms.
- That is the next frame at 60 Hz in every case, the fastest a screen allows.
- Limit: measured with software rendering only. A real GPU should do better, but that is not verified here.

**D24. Review of the speed work: 7 real findings fixed, each with a browser test that failed before the fix (`tests/e2e.mjs`, "cache and paint edge cases").**

1. A far jump (PageDown, End, strip click) during a list refresh could evict its own decode and show "can't decode" for a valid file. The requested image (`S.want`) is now kept apart from the one on screen (`S.item`). List refreshes and decode-ahead follow the requested image, and an eviction is retried, never reported as a broken file.
2. Right after a resize, the old fit copy could be drawn at the wrong size. A copy now counts for a size only once it exists, and a failed build can be retried.
3. Rotate, then Esc and open another image before the rotated one was ready, left a 96 MB bitmap to the garbage collector. One helper (`dropScreen`) now takes the image off screen and frees it.
4. The previous image's overview showed over the new one for a frame, and overlapping overview copies leaked. The copy is now dropped before the new frame, and only the latest request is kept.
5. A held key could skip the image it was waiting for. It now waits for the requested image.
6. A decode that ended after a folder change could show an error from the old folder. A folder change now ends any pending navigation.
7. With smoothing on, above 100 % the sharp frame never came. The sharp frame now follows whenever smoothing was used.

Limits, rare, so no code:
- After a quick back-and-forth, an image whose decode was dropped can be decoded twice for a moment.
- A decode that fails for lack of memory marks the file broken until the folder is opened again.
- Rotate pressed within a few ms of a key press acts on the image still on screen.

Speed after the fixes (24 MP), key press to frame:
- at fit: 4.7 ms median, 15.1 ms max;
- at 45 %: 13.0 ms;
- at 173 %: 7.9 ms.

A held key paints 61 images in 2 s.

**D25. Focus on content: in the viewer the image fills the window, and the controls appear only when asked for (user: "I like minimalism, focus on content").**

- The toolbar (top) and the filmstrip (bottom) float over the image, translucent. They show when the mouse moves, or on a tap on touch screens, and fade after 1.8 s idle. They stay while hovered or focused, and the cursor hides with them. Arrow keys do not wake them: browsing stays clean.
- The folder and details panels are drawers over the image (E, M, ⓘ button), closed by default. Opening a drawer never resizes the image area, so keep-zoom and pan stay where they were. Before, opening a docked panel changed the image area. The histogram is computed only while the drawer is open.
- The status bar is gone: name · position · size moved into the toolbar. The zoom value was already there.
- Buttons removed: rotate left (Shift+R), flip (new key Shift+F), full screen (Enter, double-click). Every action stays in the ? list.
- F hides everything, and nothing comes back on mouse move.
- The grid screen (mockup C) is unchanged.
- Test: the image area equals the window, the drawer does not change it, idle hides the controls, and F keeps them hidden. It failed on the old layout.
- Next, not built: justified grid rows at the photos' real proportions, the grid's sidebar folded into a top bar, file names on hover only.
- No backdrop blur on the floating bars: opaque enough to read, and simpler. Measured with and without: same frame time.
- A toolbar click used to keep the controls up for good: a clicked button keeps focus. Only keyboard focus (`:focus-visible`) keeps them now. A browser test covers it and failed before the fix.
- Speed after the change (24 MP, 1440×900, software rendering), key press to frame:
  - at fit: 8.0 to 9.2 ms;
  - controls showing: 14.2 ms;
  - zoomed 262 %: 9.7 to 13.4 ms;
  - zoomed 69 %: 15.6 to 17.8 ms, sometimes a frame late.
  The canvas is now the whole window, about 1.5× the pixels it had, so frames cost more.
- A held key paints 58 to 60 images in 2 s.
- Not checked: the touch tap toggle (no touch test); a real GPU.

**D26. The bars come only from the screen edges; the grid gets justified rows and loses its sidebar (user: "if M opens the menu and thumbnails? or when moving cursor to top or bottom").**

- The viewer does both:
  - Over the image, the mouse shows nothing, so panning and inspecting stay clean.
  - Cursor in the top 72 px: the toolbar. In the bottom 116 px: the strip. Each shows on its own.
  - M pins both bars, and the pixel readout with them; M again puts them away.
  - On opening the viewer, the bars show for 1.8 s so you know they exist. A tap on a touch screen toggles them.
- Details moved from M to I. The file-section toggle moved from I to Shift+I.
- The folder drawer (E) is gone: Esc to the grid is the folder browser.
- The grid:
  - Each photo is shown at its own proportions, in rows of equal height (flex-grow equal to the aspect ratio). The last row keeps its height.
  - The thumbnail slider sets the row height.
  - Up/Down choose the nearest tile in the next row, since rows have no columns now.
  - Names show only on hover or on the selected tile.
- The left sidebar is folded into one top bar: brand, folder name with a parent link, filter, sort, order, group, slider, open, install. Subfolders and sizes became chips above the photos.
- The details panel on the grid screen stays (mockup C).
- Tests, written first:
  - bars by edge;
  - M pin;
  - I drawer;
  - F hides all;
  - tile ratios within 3 %;
  - no sidebar;
  - Up/Down.
- Review of D25 and D26: 6 fixes, each with a browser test that failed first ("review of the minimal UI"):
  - The edge zone now follows the toolbar's real height. Below about 1000 px the toolbar wraps, and its lower rows were unreachable.
  - The overview sits beside the details drawer instead of under it.
  - The overview stays fixed above the strip's area instead of jumping when the strip shows.
  - The cursor no longer hides during a long drag.
  - Keyboard focus on a strip thumbnail shows the strip.
  - The ⓘ button's tooltip now says I.
- Limits, all already the case before D25 and D26:
  - On a phone, the grid's details panel and its "Open in viewer" button are hidden: open with a double tap.
  - Enter on a focused strip thumbnail toggles full screen instead of opening it.
- Not checked: real touch devices (a sticky `:hover` after a tap).

**D27. The app is renamed "nonomacs", like the repo (user's choice, 2026-12-25).**

- The rename covers every name: the title, the install name, the brand, the localStorage key, the sync channel, the service worker cache and the `window.nonomacs` test hook.
- D1's concern was that a name containing "nomacs" could read as the official project. That concern was raised, and the user chose the name. The description keeps saying "inspired by nomacs", not "nomacs".
- Settings saved under the old key are not carried over. The app has had no users yet.
- The cache version goes up, so the old `nocry-*` caches are deleted when the new worker activates.

**D28. One image opened: step through its folder (user: "When I open an image (Open images), it must automatically be able to go next/previous").**

- A web page is never given the folder of a file it opens. Chromium offers two ways around that, and both are used:
  - **First time:** the image shows at once. A prompt offers its folder, and the folder picker then starts in that folder (`showDirectoryPicker({ startIn: fileHandle })`). One click, then Select, and ← → step through the folder from that image.
  - **Next times:** allowed folders are kept in IndexedDB (20 at most, most recent first). `dir.resolve(fileHandle)` tells whether one of them holds the image.
    - Permission still granted: the folder opens with no prompt.
    - Otherwise: one "Allow" click, a permission prompt and no picker.
  - Folders opened with "Open folder" are remembered too.
- **"Open images"** uses `showOpenFilePicker`, which returns handles. Picking several images keeps the old behaviour, with no prompt.
- **"Open with nonomacs"** from the OS (installed app, `launchQueue`) follows the same path.
- **A picked folder that doesn't hold the image** opens from its first image.
- **Firefox and Safari** have no such API: a 5 s tip says to select all the images (Ctrl+A) in the picker, or to drop the folder.
- **Test:** a real folder in the origin's private storage, with the pickers replaced. It covers:
  - one image;
  - the known folder;
  - a folder without the image;
  - several images;
  - no API.

  It failed on the old code.
- **Limits:**
  - A single image dropped on the page doesn't offer its folder yet (`getAsFileSystemHandle`).
  - Real Chrome permission prompts were not tested: headless storage is always granted.

**D29. Double-click zooms instead of toggling full screen (user's choice).**

- **From fit:**
  - A large image goes to 100 % (actual pixels), with the clicked point kept under the cursor.
  - A small image fills the window.
- **From any other view:** back to fit.
- Full screen stays on Enter. F becomes real full screen in D31.
- Pure function `toggleZoom` in `view.js`. The unit test runs it over large, tall, small and window-sized images, at fit and zoomed. A browser check adds a real double-click and confirms there is no full screen.

**D30. A caption names the image for a moment (user's choice).**

- **What it shows:** after each change of image or zoom, a small caption bottom-left reads name · position · size · zoom, and fades after 1.5 s.
- **While a bar is up:** the caption is hidden, because the toolbar already shows the same text.
- **How:** it is set from `updateStatus()`, which runs on each paint, only when its text changes.
- **Test:** a browser check covers four cases:
  - shown after a change;
  - fades;
  - shown on zoom;
  - hidden under the toolbar.

  It failed on the old code.

**D31. F is real full screen; the separate "hide all" mode is gone (user's choice).**

- F (and Enter) toggle the browser's full screen. In full screen the bars still come from the edges, and M still pins them.
- That leaves two ideas instead of three: full screen or not, and bars pinned or not.
- The `bare` setting, its CSS and its key are removed.
- **Test:** F enters full screen with the image alone, the toolbar comes from the top edge, and F exits. It failed on the old code.
- **Speed after D29 to D31** (24 MP, software rendering), key press to frame:
  - at fit: 7.4 to 9.7 ms;
  - zoomed 69 %: about 17.6 ms, the same with and without the caption;
  - zoomed 262 %: about 10 ms.

  A held key paints 59 images in 2 s.

**D32. Versions and updates (user: "set a version when published… maybe use the commit hash", "check on open… install then restart (asking user)").**

- **The version:** `v0.<commit count>-<short hash>`, e.g. `v0.10 · 1a2b3c4`. It grows on its own, so there is nothing to bump by hand. It shows in the help dialog (?).
- **The deploy:** `.github/workflows/pages.yml` runs on every push to `main`:
  1. runs the unit tests;
  2. stamps the version into `sw.js` and `src/version.js`, failing if the marker is missing;
  3. publishes through GitHub Pages' Actions deploy, instead of serving the branch.
- **The service worker:** each version gets its own cache.
  - Install fetches every file with `cache: 'reload'`, which skips GitHub's 10-minute HTTP cache, and keeps them all together.
  - Answers come only from the current version's cache, so a new `app.js` never meets an old `index.html`. (Before, each file refreshed on its own, so a failed download could mix versions.)
- **Updates:**
  - The browser checks `sw.js` on every open, and the app checks again when it comes back to the front.
  - A new version installs in the background, then the prompt asks "nonomacs v0.N · hash is ready. Restart now?". Restart applies it and reloads. × (Later) keeps the running version and asks again on the next open.
- **A local copy (`dev`):** network first, with the cache only offline, so edits always show.
- **Tests:** `tests/update.mjs` (browser) serves a stamped copy, deploys a second version, and checks:
  - the old version keeps running;
  - the prompt names the new one;
  - Later changes nothing;
  - Restart reloads into it;
  - offline opens it.

  It failed on the old code. A unit test checks that the stamp marker and the workflow agree.
- **Moving off the old version:** users who installed the old cache move over once: their old worker serves the new page, which then sees the waiting worker and asks.

**D33. The thumbnail strip scrolls sideways only (user: "the thumbnail at the bottom can have a vertical scroll, not acceptable").**

- **Cause:** a horizontal scrollbar (about 15 px) took room from the 92 px strip, so the 72 px thumbnails no longer fitted and a vertical scrollbar appeared.
- **Fix:**
  - `overflow: auto hidden`;
  - a thin scrollbar;
  - the strip is 100 px tall, which leaves room for the bar under the thumbnails;
  - the mouse wheel over the strip scrolls it sideways.
- **Test:** the browser test now runs with real scrollbars, as on a desktop. Headless Chromium hides them by default, which is why the bug never showed in it. A 40-image folder checks three things:
  - sideways scrolling, and no vertical one;
  - the thumbnails fit;
  - the wheel moves the strip.

  It failed on the old code with `vertical: true`.

**D34. H hides all the info (user: "typing h must hide all the info").**

- **What H hides in the viewer:** the toolbar, strip, details drawer, caption, overview and pixel readout, so only the image is left. The bars don't come from the edges either.
- **To bring it back:** H again.
- **Not saved:** leaving the viewer ends it, so it can't hide the controls on the next visit.
- A toast says how to undo it.
- The histogram toggle moved from H to Shift+H.
- **Test:** H with a zoomed image hides the overview, the caption and the pixel readout, keeps the toolbar from the top edge, and keeps the drawer from opening with I. H brings the info back, and Shift+H toggles the histogram. It failed on the old code.

**D35. About panel (user: "an info/help button that says who develops, the version, the git and app page url etc").**

- The ? dialog now starts with an About section, followed by the keyboard shortcuts. It holds:
  - the name and the version, which links to its commit on GitHub;
  - one line on what nonomacs is, with "inspired by nomacs" and that images never leave the device;
  - "Made by Nicolas Karasiak" (the repo's git author name, no email);
  - links to the source code, the app page and "Report a problem" (GitHub issues).
- Links open in a new tab, so the installed app opens them in the browser.
- The folder page gets its own ? button; before, only the viewer had one.
- **Test:** the dialog shows the name and the version, has the four links, and opens from the folder page. It failed on the old code.

**D36. Folder page mockups (user: default newest first, group by size off, too many size buttons; "mockups please, may include other changes").**

- **What the user picked:**
  - newest first by default;
  - Group by size off;
  - one Size menu in place of the buttons;
  - one sort menu;
  - date headers;
  - a ⋯ View menu.
- **Three static variants in `mockups/folder/`**, live at https://nkarasiak.github.io/nonomacs/mockups/folder/:
  - **A · one quiet bar:** one line with folder ▾ (subfolders, parent), filter, sort, sizes, ⋯, Open ▾ and ?.
  - **B · image wall:** icons only. Size, group, names, details and thumbnail size all sit in ⋯. No details panel by default (I opens a drawer). Sticky date header, bigger photos.
  - **C · timeline:** A, plus a month rail on the right to jump through a big folder, and smaller tiles.
- Waiting for the user's choice before building.

**D37. Bars only on purpose; no thumbnails by default (user: "the thumbnail at bottom must not be shown by default", "I don't know how to deal when a user wants to put its cursor at top or bottom but not have the menu/thumbnails").**

- **Opening an image:** only the toolbar shows (name, n / total, ‹ ›, zoom, keep zoom…), then it fades after about 2 s.
- **The strip is off by default.** Shift+T turns it on, and then it comes from the bottom edge. M shows both bars either way.
- **Revealing a bar is now deliberate:** the cursor must be pushed against the edge (the last 6 px) and held there for 150 ms, as with the macOS menu bar in full screen.
  - Looking at the top or bottom of a photo shows nothing.
  - Crossing the edge on the way to the browser's tabs shows nothing.
  - A shown bar stays while the cursor is on it, plus 24 px.
- **Settings versions:** settings are saved whole, so a changed default would never reach anyone who saved before. `CHANGED = { 2: ['strip'] }` now drops values saved before the version that changed them. Other saved values are kept.
- **Tests,** written first:
  - the toolbar only on opening;
  - nothing near the top;
  - nothing when passing through the edge;
  - the toolbar when held at the edge, and it stays while the cursor is on it;
  - no strip at the bottom by default, and the strip after Shift+T;
  - an older saved `strip: true` gives way while `smooth` is kept.
- A keep-zoom toast check was flaky: it read the toast before the deferred call that sets it. It now waits.
- **Limit:** a tap on a touch screen shows the toolbar only. The strip on touch needs M, which a touch screen doesn't have.

**D38. Folder page, design A (user: "A design is way better"; default newest first, group by size off, too many size buttons).**

- **Defaults:** newest first (date modified, descending); Group by size off. Settings version 3 drops `sort`, `desc` and `group` saved earlier, so the new defaults reach the installed app.
- **One top bar,** with nothing under it:
  - the folder crumb: parent / name ▾ (a menu of the subfolders) and the count;
  - Filter;
  - one sort menu (Newest / Oldest first, Name A–Z / Z–A, Largest file first, Random), which replaces the select and the ↑ button;
  - one Size menu, every size with its count, most common first;
  - ⋯ for Group by size and thumbnail size;
  - Open ▾ for a folder or images;
  - ?.
- The row of size and subfolder buttons is gone.
- **Date headers** when sorted by date: "Today", "Yesterday", then month and year, in the browser's language (`dateLabel` in `folder.js`). Group by size replaces them.
- The menus are `<details>` elements, closed by a click outside or by one of their items. The Size menu is rebuilt only when its sizes change, so it doesn't close while headers load.
- **Tests:**
  - a unit test for `dateLabel`: today, yesterday, this month, other months, other years, and a date ahead of the clock;
  - a browser step in a first-visit browser: newest first, not grouped, date headers, the Size menu by count, no button row, the sort menu orders, grouping replaces date headers, and the menus show and hide. It failed on the old code.
- The older browser steps start from the old settings (name order, grouped), which they were written for.

**D39. Help window mockups with an ASCII wordmark (user: "too many things… I would like an ASCII Nonomacs very beautiful, like the terminal ascii art. Suggest 3 in mockups").**

- **Three static variants in `mockups/help/`**, live at https://nkarasiak.github.io/nonomacs/mockups/help/, made by a subagent:
  - **A:** an ANSI Shadow block wordmark, and two tabs: About (logo, one line, version, maker, link pills) and Shortcuts (all keys, in 4 groups).
  - **B:** a thin double-line wordmark, with version and maker under it, an 8-key "Essentials" card, and "All shortcuts · 38" folded with a search field. The links are in the footer.
  - **C:** a half-block pixel wordmark in a terminal panel (`$ nonomacs --version`, `--about`, `--keys`). It shows 4 keys per group and folds the other 18.
- The ASCII was checked in DejaVu Sans Mono only: JetBrains Mono isn't on this machine.
- **Outcome:** the user keeps today's wordmark ("today is perfect"). They meant the app icon: see D71.

**D40. With M, the image sits between the bars; the pixel readout only with M (user: "no need for the color pixel when opening the image. When M is activated (top and bottom bar), the canvas view must be between both").**

- The pixel colour readout no longer shows on opening (it used to appear with the toolbar). It shows only while M is on.
- With M on, the toolbar and strip take their own grid rows, so the image area is the space between them and no bar covers the photo. M off gives the image the whole window again. The ResizeObserver on the image area refits the canvas, and the zoom is kept as on any resize.
- The overview and pixel readout sit 16 px from the image area's bottom when pinned, since the strip is no longer over it.
- **Test:**
  - no readout on opening;
  - with M, the image area starts at the toolbar's bottom, ends at the strip's top, and the view height matches;
  - the readout shows with M;
  - M off: the whole window.

  It failed on the old code.
- The help mockup deploy (`3f6d255`) failed in GitHub's deploy step ("No artifacts named github-pages"), a GitHub-side fault; a re-run published it. Deploys are now checked after each push.

**D41. Help window mockups, round 2 (user: "the nonomacs ascii from the C, but the modal from A… a better design for About/shortcuts, maybe like a terminal design? be creative, suggest 3").**

- **Every variant:** C's pixel wordmark (the "a" now has a full top bar) in A's tabbed window. Tabs switch on click and on ← →. The shortcut list comes from `KEYS` in `src/app.js`, 30 rows. Live at https://nkarasiak.github.io/nonomacs/mockups/help2/.
- **A: fastfetch + man page.** About: `key: value` rows (version, author, source, app, issues, inspired by, files) and a swatch strip. Shortcuts: a `NONOMACS(1)` man page with a less-style `/` filter.
- **B: tmux.** The tabs are a tmux status bar (`[nonomacs] 0:about* 1:shortcuts`). About and Shortcuts are box-drawn panes, the keys in amber caps.
- **C: terminal session + keyboard map.** About: `$ nonomacs --version / --about / --links / --privacy`, typed in over about 1 s (none with reduced motion). Shortcuts: a drawn keyboard with the used keys lit; hovering or focusing a key shows its action, and a list below.
- Waiting for the user's choice.

**D43. Help window round 3: terminal-style tab switchers on C (user: "I love the C. But the button for shortcut is really not the good spirit of the terminal ui/ux, suggest 3 others. Also 'Made by Nicolas Karasiak, and Claude'").**

- **Kept from round 2 C:** the wordmark, the About session and the keyboard map. The credit now reads "Made by Nicolas Karasiak, and Claude". Live at https://nkarasiak.github.io/nonomacs/mockups/help3/.
- **A, prompt commands:** `$ nonomacs --about▮` and `$ nonomacs --keys`. The active one is bright with a block cursor. Choosing one re-types its output. Keys: 1/2, a/k, ← →.
- **B, htop/mc menu bar:** `F1 About  F2 Keys` with underlined accelerators, the active one in reverse video, and `Esc Close` in place of ×. Keys: F1/F2, a/k, ← →.
- **C, vim status line:** `-- ABOUT --  1:about  2:keys` at the bottom, plus a `:` command line (`:about`, `:keys`, `:q`). Keys: 1/2, a/k, q, ← →.
- Waiting for the user's choice.

**D42. The folder stays live (user: "the app must stay aware of the folder, if new files, it updates").**

- **What updates:** a folder opened from a handle (Open folder, a remembered folder, one image's folder) is read again when it changes on disk:
  - new files appear;
  - deleted files go away;
  - a changed file (other size or date) is read again;
  - new subfolders show in the crumb.
  - Unchanged files keep their item: thumbnail, header and decoded bitmap.
- **When it is read again:**
  - `FileSystemObserver` events, gathered for 250 ms, so copying 100 files gives one refresh;
  - without the observer, or after it reports `errored` (it then stops): on window focus, and every 5 s while the page is visible.
- **In the viewer:** if the shown image is deleted, it moves to the image now at that position. If it is changed, it shows the new version. If the folder becomes empty, it goes back to the grid.
- **Limits:**
  - a folder picked with `<input webkitdirectory>` or dropped is a snapshot and is not watched;
  - subfolders are not watched;
  - without the observer, a very large folder is listed every 5 s (async, off the key path).
- **Test:** one browser step run three times: with `FileSystemObserver`, without it, and with an observer that fails once. It covers:
  - adding a file;
  - a new subfolder;
  - deleting a file;
  - changing a file;
  - deleting the shown image;
  - on the grid, the last image shown changes, then is deleted, and the viewer must not show the old one;
  - down to an empty folder.

  It failed on the old code, and the errored mode failed before its fix.
- **Review:** the "old image after returning from the grid" finding doesn't happen. A refresh leaves `S.idx` at −1, and `openViewer(i)` drops the old picture when `i !== S.idx`. The test now guards it.

**D44. The terminal help window (user: B "is great, just remove the F1 and F2 text"; content from round 2 C).**

- **Top bar:** **About** and **Keys** with underlined letters, the active one in amber reverse video, and `Esc Close` on the right. The F1 / F2 labels are gone. The keys: a / k, ← →, click; Esc closes.
- **About:** the pixel wordmark, then a short terminal session:
  - `--version`, with the deploy version linked to its commit;
  - `--about`, ending "Made by Nicolas Karasiak, and Claude.";
  - `--links`: Source, App, Report a problem.

  It types itself in over about 1 s each time the tab is shown, and appears at once with reduced motion.
- **Keys:** a drawn keyboard with every key nonomacs uses lit, built from `KEYS`, so it can't drift from the real shortcuts.
  - Pointing at or focusing a key tells what it does (R: "Rotate right · Shift+R Rotate left").
  - Pointing at a list row lights its keys.
  - The full list sits below in two columns.
- **On a phone:** the list alone, in one column, with a smaller wordmark.
- The dialog keeps its own keys: a / k / ← → don't reach the viewer.
- **Test:**
  - the tabs are named only About / Keys;
  - a / k / → switch tabs;
  - keys in the dialog don't act in the viewer;
  - every used key is lit and unused keys are not;
  - pointing at R or at the Histogram row;
  - the credit text, version and links;
  - the Close item closes the window.

**D45. The version number is set by hand (user: "don't pump version that fast, v0.0.1 hash is ok… just do that at patch (0.0.1, 0.0.2 etc)").**

- The number is `version` in `package.json`, starting at 0.0.1. The deploy stamps `v<version>-<short hash>`, shown as `v0.0.1 · 1a2b3c4`. It replaces D32's commit-count number.
- The patch is raised (0.0.2, 0.0.3 …) only for a release, a batch of changes worth naming, not for every commit. Between releases, the hash tells builds apart.
- Each deploy is still a new service-worker cache, so the "ready, restart?" prompt still comes for every deploy.
- The jump from v0.23 down to v0.0.1 is harmless: the prompt compares versions for equality, not order.
- **Test:** `package.json` holds an x.y.z version and `pages.yml` reads it, not the commit count. It failed on the old workflow.

**D46. No same-size outline in the strip (user: "there is a blinking in the thumbnails next to my image, why?").**

- **Why it blinked:** the strip outlined in amber every thumbnail with the current image's size (D13). In a folder of mixed sizes, each step lit some outlines and dropped others, which read as blinking. The thumbnails themselves were never redrawn: a MutationObserver showed 0 node or `src` changes per step, only class changes.
- **Now:** only the current thumbnail has its white frame. Keep-zoom between same-size images is unchanged; only the hint is gone.
- **Test:** step four times through 10 images of two sizes. Only the thumbnails stepped through may change. It failed on the old code.

**D47. One click opens an image; pointing selects it (user: "A simple clic must open the image I clicked on (otherwise hover is enough)").**

- **On the folder page:**
  - one click (or tap) on a thumbnail opens it in the viewer;
  - pointing at a thumbnail with a mouse selects it, so the details panel follows the pointer;
  - the keyboard selection (arrows, Enter) is unchanged.
- A double-click out of habit opens the image without also zooming it. The viewer's double-click zoom ignores the second click for 600 ms after opening from the grid. Without that guard, a quick check showed the zoom jumping from fit to 2.34.
- This also removes the phone limit that "opening from the grid needs a double tap".
- **Test:**
  - pointing selects;
  - one click opens;
  - a double-click opens at fit.

  It failed on the old code, where pointing did not select.

**D48. No colour picker (user: "Remove the color picker (give colors from picture)").**

- Removed:
  - the readout of the pixel under the cursor (position, swatch, hex), D16;
  - Ctrl+Alt+C to copy that colour;
  - their styles.
- The pointer no longer reads a pixel on every move, so moving the mouse costs less.
- **Test:**
  - no `#pixel` element;
  - no colour row in the help list;
  - C and Alt no longer lit on the keyboard map.

**D49. No tab sync (user: "the sync tab can be removed").**

- Removed:
  - the Sync tabs pill and Ctrl+D;
  - the `sync` setting;
  - the BroadcastChannel (D8).
- Kept: `V.syncState` / `V.applySync` in `view.js`, which keep-zoom still uses.
- The viewer toolbar is shorter now: it wraps below about 700 px instead of 800 px, and the wrap test moved to 700 px.
- **Test:**
  - no Sync button;
  - no sync setting;
  - no sync row in the help list;
  - D unlit on the keyboard map.

**D50. The last folder opens again (user: "save the last opened folder to avoid having an empty landing page").**

- **Saved:** every folder opened from a handle (Open folder, a remembered folder, one image's folder, a subfolder). It is kept in IndexedDB as its top folder's handle plus the path down to it, so ↑ still works after reopening.
- **On the next visit**, unless something else was opened first (a file sent to the app, a drop):
  - **Chrome still allows the folder:** it opens at once, on the folder page.
  - **Chrome asks again,** which it often does after a restart: a page may only ask after a click, so the landing page shows **Reopen “name”** as its main button.
  - **The folder was deleted or renamed:** the plain landing page, with no error.
- Not saved: a folder dropped or picked with `<input webkitdirectory>`, which is a copy with no handle. The folder saved before it stays.
- **Test:** a fresh browser covering:
  - opening a folder, then its subfolder, and reloading: the subfolder reopens with its parent;
  - with permission set to ask: the Reopen button, nothing opened before the click, and one click opens it;
  - with the subfolder deleted: the plain landing page, no toast and no error.

**D51. The whole app in the help window's vintage style: 3 mockups (user: "make the app more like the ? about modal? I love that vintage design. Suggest in a mockup before implementing").**

- Live at https://nkarasiak.github.io/nonomacs/mockups/retro/. Each mockup has three screens: landing, folder page, viewer.
- **A, TUI chrome (mc/htop):**
  - a menu bar on every screen (Folder · Sort · Size · View · Open · Help) with underlined letters and amber reverse video;
  - the folder page in boxed panes with the path in the border, and `── Today ── 6 images ──` headers;
  - the details as `key: value` rows;
  - the viewer toolbar as a bottom status line over the strip.
- **B, terminal session:**
  - the landing is a prompt with `[r] Reopen last folder  [o] Open a folder  [i] Open images`;
  - the folder bar reads `$ ls ~/Photos/Trip` with `[sort: newest first ▾]` buttons, and the date groups are `# Today` lines;
  - the details look like exiftool output, with a block histogram;
  - the viewer has a `$ view …` bar and a prompt caption.
- **C, subtle vintage:** today's layout kept, with mono type, square corners, amber reverse video, `── Today ──` rules, the pixel wordmark as the logo, and a faint scanline and vignette.
- Waiting for the user's choice.

**D52. C, round 2: the folder page and the viewer (user: "the C is good, but what about the app when in a folder or when in a photo?").**

- C only changed the landing page; its folder page and viewer were nearly today's. Its scanline also covered the photos, so it now sits on the empty landing background only: nothing goes over images.
- **C2, medium:**
  - **Folder page:**
    - bracket buttons (`[Newest first ▾] [All sizes ▾] [⋯] [Open ▾] [?]`);
    - a `/ filter…` prompt field;
    - `── Today ──── 6 ──` rules;
    - the details in a box-drawn frame with the file name in its border, and `── File ──` / `── Exif ──` sections.
  - **Viewer:**
    - a square mono toolbar, the zoom % in amber reverse video, `[keep zoom: same size ▾]`;
    - a square amber frame on the current thumbnail;
    - with the bars hidden, only the photo and a prompt caption `$ IMG_2051.jpg · 3/412 · 3000 × 2000 · 36 %▮`.
- **C3, stronger:** C2, plus:
  - the viewer toolbar as a bottom status line (`3/412` in amber, name, size; ‹ › − 36 % + fit rotate keep zoom i ? on the right), so the top edge is all photo;
  - a status line at the bottom of the folder page.
- Waiting for the user's choice.

**D53. A real typeface, bundled (user: "B is really good. Work on font like for the path").**

- **Why:** the app asks for 'JetBrains Mono', but few machines have it, so each falls back to a different system mono. A self-hosted woff2 gives one look everywhere and works offline (the service worker will cache it).
- **Candidates,** all SIL OFL 1.1, latin subset, from `@fontsource`, each with its OFL.txt. Comparison at https://nkarasiak.github.io/nonomacs/mockups/fonts/:
  - **A, JetBrains Mono:** clean and the most legible. 56 KB with bold and the symbols ▾ ▼ █.
  - **B, IBM Plex Mono:** a softer, typewriter feel. 28 KB.
  - **C, Departure Mono:** pixel style, matching the wordmark. 5 KB, one weight, best at 11 px.
  - **D, VT323:** a CRT terminal look. 18 KB, one weight, needs about 1.35× size, and draws `~` oddly.
- **Found:** only JetBrains Mono has ▾; the others fall back to a system glyph. B's `<pre>` blocks ignored the mono variable, so the real app needs the same fix.
- Waiting for the user's choice. B (terminal session) is the chosen direction.

**D54. IBM Plex Mono, bundled, and no blinking cursor (user: "ibm plex mono! and remove the blinking rectangle").**

- **The font:** IBM Plex Mono regular and bold (latin subset, 28 KB, SIL OFL 1.1 in `fonts/ibm-plex-mono/OFL.txt`) is now the font of the whole app, as in direction B.
  - The service worker caches it, so it works offline.
  - It uses `font-display: swap`.
- **Not in Plex:**
  - The pixel wordmark: Plex has no block characters, and mixing fonts would shear the letters.
  - The arrows: the subset has ↑ ↓ but not ← →, so all four come from one fallback font and don't mix.
- **Removed:** the blinking block cursor at the end of the About session. The session still types itself in.
- **Tests:**
  - every `url()` in `style.css` exists and is cached by `sw.js` (failed before);
  - the browser uses Plex for the page and the About text, but not for the wordmark;
  - nothing on the page animates forever;
  - the font loads offline.

**D55. The landing as a terminal session (direction B, D51).**

- **The screen:** the pixel wordmark, then:
  - `$ nonomacs` with the two-line pitch;
  - `$ nonomacs --start` with the commands `[r] Reopen last folder <name>` (when D50 offers it), `[o] Open a folder…`, `[i] Open images…`, `[?] Shortcuts`;
  - `#` comment lines for drop and paste.
- The first command is in amber reverse video.
- **Keys:** the bracketed letters work on the landing only, where no folder is open (I keeps its meaning elsewhere). Clicks work too.
- **No top bar on the landing:** its commands do what the Open menu did.
- On a phone, the wordmark shrinks to 11 px.
- **Tests:**
  - the commands listed;
  - no top bar;
  - O opens the folder picker and ? the help;
  - in the reopen step, R reopens, with the command highlighted.

**D56. Square corners everywhere (user: "For an old design, we must avoid round border etc").**

- All 27 `border-radius` rules are removed. A global `*, *::before, *::after { border-radius: 0 }` also squares the browser's own controls: buttons, selects, fields, the dialog, pills, tiles, thumbnails, toasts, prompts and key caps.
- **Test:** no element in the page has a non-zero border radius, checked with the dialog open. It failed on the old code (27 radii).

**D57. The folder page as a terminal session (direction B).**

- **Top bar:** the deep background with a bottom rule, then the crumb as `$ ls <parent>/<folder>` (folder in bold) and `# N images`. The small brand logo is removed.
- **Controls:** the filter, sort, size, ⋯, Open and ? are bracket commands: `[filter: type to search]`, `[sort: Newest first ▾]`, `[All sizes · 14 ▾]`, `[⋯]`, `[Open ▾]`, `[?]`.
  - On hover, or when open, they turn amber.
  - The selects are still native, sized to their choice (`field-sizing: content`), so keyboard, phone pickers and tests keep working.
  - The fields inside the ⋯ menu have no brackets.
- **Date headers:** `# Today · 14 images`. The `#` and `·` come from CSS, so the header text is unchanged.
- **The selected tile:** a soft amber glow, with its name in amber reverse video.
- **Details panel:** `$ exiftool <name>`, then `$ histogram`, `$ file` and `$ exif`, with `Key : value` rows. The button reads `Open in viewer … Enter`.
- **Kept as they were:**
  - the RGB histogram (B's block histogram would lose the channels);
  - the parent button;
  - no invented `~/`, because the browser does not reveal the real path.
- **Phone:** rows 4 px apart, and the ⋯ menu opens to the right, so it stays on screen.
- **Test:** the browser reports these prompts and brackets, and the brand logo is gone from the bar.

**D58. The viewer bar as a terminal session (direction B).**

- **Title:** `$ view <folder>/<name> · n / total · width × height`.
  - The folder part is the old brand button (`#toHome`): clicking it goes back to the grid, so touch users still have a way back.
  - Folder and name stay on one line, ending in an ellipsis when long.
- **Commands:** the SVG icons are replaced by bracket text: `[‹] [›] [−] [38 %] [+] [fit] [rotate] [Keep zoom: same size ▾] [details] [?]`.
  - The zoom level is in amber, and so is `[details]` while it is open.
  - Titles, ARIA labels and keys are unchanged.
- **Caption:** it starts with a `$ ` prompt, with no cursor.
- **Not built:** B's permanent bottom status line. It would break "bars on purpose" (D40) and repeat the caption.
- **Phone:** three rows. The keep-zoom menu stays hidden there, as before.
- **Tests:** the bar has no SVG left, its commands read as above, the `$ view` and caption prompts are there, the zoom is amber, and the folder link names the folder.
- **Update test:** the test now also copies `fonts/`. Without them the service worker could not install in the copy; the real deploy publishes the whole repository.

**D55, follow-up (review).**

- **Install on the landing:** the landing has no top bar, so its Install button was gone. When the browser offers to install, the landing now shows an `Install as an app` command. Test: a synthetic `beforeinstallprompt` shows it.
- **Fits narrow windows:** the wordmark scales down with the window, `min(34px, (100vw − 170px) / 25)`. The command list was 2ch too wide and scrolled sideways on phones by 12 px; it is fixed. Test: no sideways scroll at 960 px and at 390 px.

**D56, follow-up:** the browser drew the checkbox and slider in the ⋯ menu itself, with round parts that `border-radius` can't reach. They are now drawn by the app (`appearance: none`): a square box with a square amber fill, and a square amber thumb on a thin track. Test: both have `appearance: none`.

**D59. Esc goes back one level (user: "on a photo, esc returns to folder, then esc will return to landing page").**

- In the viewer, Esc goes to the folder page, as before. On the folder page, Esc now closes the folder and goes to the landing.
- **Closing a folder:** it frees what the folder held (tiles, thumbnails, decoded images; the same code `openDir` uses, now `dropFolder()`) and stops watching it.
- **Coming back:** the landing then offers `[r] Reopen last folder <name>`, highlighted; R or a click opens it again. For a picked set of files there is nothing to reopen, so `[o]` is highlighted instead.
- The key list reads "Back: image → folder → start".
- **Test:** image, Esc, the folder; Esc again, the landing, with no folder, no tiles and the reopen command; a file added after that doesn't appear (no longer watched); R opens the folder again.

**D60. The folder bar: the logo as in mockup A, the controls as in mockup C (user: "remove the "$ ls", keep the nonomacs logo … like a.html (for logo size), but the toolbar like the c").**

- **Logo:** the logo is back in the top-left: a 10 px amber square with "nonomacs" in bold amber, 12.5 px, as in A.
- **Crumb:** `$ ls` is removed. It reads `Parent / Folder 14`, with the plain count, as in C.
- **Controls:** the brackets of D57 are replaced by C's boxed controls: 30 px tall, square, a 1 px border that turns amber on hover, and a `▾` caret on the sort and size menus and on Open. The filter shows "Filter…  Ctrl+F" again.
- **Kept from D57:** the `#` date headers, the `$ exiftool` details panel and the amber selected tile.
- **Phone:** the bar wraps, so the ⋯ and Open menus open full width under their button and stay on screen.
- **Test:** the logo is visible at 12.5 px; there is no `$ ls` and a plain count; Open and sort are 30 px boxes with a solid border; the selects leave room for their `▾`.

**D61. The landing wordmark as the folder bar's logo (user: "I want the same logo as the landing page (in the top toolbar)").**

- The amber square and "nonomacs" text of D60 are replaced by the landing's pixel wordmark, at 8 px. That is 3 lines, 24 px tall, about 200 px wide, and it fits on a phone.
- It uses the same font stack as the other wordmarks: not Plex (D54).
- **Test:** the bar's logo is the landing's wordmark, at most 30 px tall.

**D62. Fewer terminal marks, a softer zoom, a smaller logo (user: "no need for the "$" in the menu, h1 etc.", "the [ % ] with the background orange/yellow is really too strong", "the "nonomacs" logo is too big compared to the folder/path dropdown").**

- **Removed:** the `$` and `#` prompts from the app's chrome:
  - the viewer title (`$ view`) and the caption (`$ `);
  - the date headers (`#`);
  - the details panel (`$ exiftool`, `$ histogram`, `$ file`, `$ exif`), whose headings are back to small uppercase labels.
- **Kept:** the landing and the About tab, which are terminal sessions by design.
- **The zoom level** in the viewer bar is amber bold text, no longer an amber block.
- **The folder bar logo** is 5 px, about as tall as the folder name.
- **Tests:** none of these prompts is left; the zoom has no background and amber text; the logo is at most 16 px tall.

**D63. Thumbnails: their own key and a close button; M is the toolbar only (user: "I want to be able to close the thumbnail bar … hiding the thumbnail, then add a shortcut only for that. And keep only the top toolbar").**

- **Thumbnails:** hidden by default, as before. Shift+T now shows them, and they stay. They take their own row under the photo, which is no longer covered.
  - A × at the left end of the bar closes them. Shift+T closes them too.
- **M:** keeps only the top toolbar shown, with the photo under it (D40).
- **Bottom edge:** brings nothing up any more. Only the top edge reveals the toolbar.
- Key list: "M Keep the toolbar shown", "Shift+T Thumbnails: show / hide".
- **Tests:**
  - the bottom edge shows nothing; Shift+T shows the thumbnails, under the photo and touching the window bottom, and they don't fade;
  - × closes them;
  - M shows the toolbar alone, with the photo between it and the window bottom;
  - the thumbnail scrolling and no-blink steps use Shift+T.

**D64. Mockup: three hover styles and a menu bar in the title bar (`mockups/menubar/`).** The user found the zoom level's hover too strong (bold, amber text on an amber block), asked for three other highlights, and suggested menus in the window's title bar.

- **Hover options:** H1 underline, H2 grey key, H3 amber brackets. In all three, weight and width never change, and the zoom level stays amber text.
- **Menu bar:** File · View · Image · Help, drawn in the title bar of the installed app (Window Controls Overlay, Chrome and Edge on a computer), or as the page's top row in a browser tab. Each menu item shows its key. With it, the photo view needs no other bar.

**D65. The photo view's bar is a menu bar, as mockup 2a (user: "2a is perfect").**

- **The bar:** 32 px, holding the small pixel wordmark, then **File · View · Image · Help**, then the title `folder/name · n / total · width × height · zoom %`. The zoom % is amber, plain weight; clicking it shows 100 %. The folder part goes back to the grid.
- **Menus:**
  - File: open a folder or images, back to the folder.
  - View: keep this bar shown (M), thumbnails, details, overview, histogram, each with a check mark; then image only, full screen.
  - Image: next, previous, zoom in and out, actual size, fit, rotate right and left, flip, and Keep zoom (its four choices).
  - Help: shortcuts and about.
- **Each item shows its key**, taken from KEYS, so the menus and the shortcuts can't disagree.
- **Behaviour:**
  - opened by click or Alt+F / V / I / H;
  - once one is open, pointing at another opens it;
  - Esc closes the open menu and does nothing else (not D59's step back);
  - the bar stays while a menu is open, however far below it the pointer goes.
- **Still as before:** the bar hides and comes back from the top edge, M keeps it shown, H hides it.
- **Touch:** there is no swipe, so touch screens keep ‹ › at the right of the bar. Under 600 px the wordmark and folder name are hidden, so the file name has room; File has "Back to the folder".
- **Gone:** the old bracket buttons. That also settles the hover question; the menus use the grey highlight of 2a.
- **Not built:** hover-switching has no keyboard equivalent (← → between menus).
- **Tests:**
  - the wordmark, the four menus, no old controls, and the zoom % as amber plain text;
  - the items' keys and check marks;
  - a menu stays while the pointer moves down to an item, and the item acts;
  - a click on a second menu opens it alone;
  - Esc closes only the menu, and Alt+V opens View;
  - one row at 700 px.
  - The old toolbar steps go through the Image menu.

**D66. Installed, the menu bar is the window's title bar (mockup 2a, Chromium's Window Controls Overlay).**

- The manifest asks for `display_override: ["window-controls-overlay"]`. On a computer, Chrome and Edge then let the app draw in its title bar; the user can switch back with the chevron there. The media query `(display-mode: window-controls-overlay)` sets `body.wco`.
- **In that mode:**
  - the photo view's menu bar sits in the title bar area (`env(titlebar-area-*)`), clear of the window buttons;
  - it drags the window, while its menus and buttons don't;
  - it never fades, and the photo sits under it;
  - H hides everything else but keeps the title bar.
  - The folder bar also drags the window and leaves room for the buttons. On the landing, the page itself drags the window.
- No fake window buttons are drawn: the system draws the real ones.
- **Not testable here:** headless Chromium has no installed-app title bar.
- **Tests:**
  - the manifest asks for the mode, and the styles use the title bar area and drag regions (unit);
  - with `wco` set, the bar stays after the idle time, the photo starts right under it, and H keeps the bar (browser, failed on the old code).
- **Limit:** an app installed before this picks up the new manifest when Chrome next updates it, which can take up to a day.

**D67. No shadows (user: "remove the shadow from box").**

- Removed all three: the hard shadow under the photo view's menus, the soft shadow under the folder page's menus, and the amber glow around the selected tile.
- Boxes are now flat, with their 1 px border only; the selected tile keeps its amber outline.
- **Test:** `style.css` has no `box-shadow`, `text-shadow` or `drop-shadow()` (unit test, failed before).

**D68. The folder page gets the photo view's menu bar (mockup 2b; user: "i want the one with the menu").**

- The folder bar is the same 32 px bar as the photo view: the same small logo, then **File · View · Image · Help**, the folder path, and Filter, Sort and Size as small boxes on the right.
- The `⋯`, Open, Install and `?` buttons are gone; their items moved into the menus:
  - **File:** Open a folder…, Open images…, Close folder (Esc), Install as an app (once the browser offers it);
  - **View:** Details, Histogram (check marks), Group by size, Thumbnail size, Full screen;
  - **Image:** Open in the viewer (Enter);
  - **Help:** Shortcuts and about.
- The bars share one set of styles and behaviour: keys shown in the items, one menu open at a time, pointing moves between open menus, Alt+F / V / I / H, Esc closes a menu first.
- On a phone (600 px or narrower), a menu spans the screen under the bar, so the right-hand menus no longer run past the edge (the photo view's too).
- **Tests (browser):**
  - the folder bar has the same menus and logo as the photo view, is 32 px tall, and has no loose buttons left;
  - Alt+V opens View, and its Details check follows the panel;
  - pointing moves to the next menu, and Esc closes the menu but not the folder;
  - at 390 px, View and Help stay on the screen (failed without the phone rule).

**D69. The photo view's menu bar stays shown (user: "keep the top toolbar visible").**

- The menu bar is now pinned by default: it no longer fades out after a moment. The photo starts right under it.
- M still hides it (and shows it again), as does H for the image alone.
- People who saved settings before get the new default too (settings version 4 drops their saved `pin`).
- **Test (browser):** settings saved by an older version with the bar not pinned now come back pinned (failed on the old default). The other tests start unpinned, so the hiding bar stays covered.

**D70. Mockup: three ASCII logos (user: "update the logo with ascii design").** `mockups/logo/`

- Today's wordmark uses block characters (▄ █ ▀). The mockup shows three plain-ASCII banners (figlet fonts), in IBM Plex Mono and the same amber, on the landing and in the 32 px bar:
  - **A · Standard:** the classic round banner, four lines;
  - **B · Slant:** the same, leaning forward;
  - **C · Small:** three lines.
- **Finding:** at 32 px none of the banners stays readable in the bar, and B loses its bottom row. The page therefore also shows the bar with the name as bold amber text, plain or in brackets.
- Waiting for the user's choice.

**D71. Mockup: three app icons (user: "I meant the icon").** `mockups/icon/`

- Today's icon is an amber rounded square with a mountain and sun.
- The three proposals are square, drawn in pixels like the wordmark, amber on the app's dark background:
  - **A · Pixel n:** the wordmark's first letter;
  - **B · [n] key:** the n in the landing's key brackets;
  - **C · Pixel picture:** today's mountain and sun, in pixels.
- Each is shown at 192, 64, 32 and 16 px, cut round as on Android, and in a light browser tab.
- **Outcome:** the user chose A (D72).

**D72. The app icon is the pixel n (user chose mockup A).**

- `icons/icon.svg` is the wordmark's first letter in square amber pixels, on the app's dark background, which fills the whole square.
- `icon-192.png` and `icon-512.png` are rendered from the SVG.
- The corners are square, as in the rest of the app; launchers that round or circle icons cut only the dark background.
- The n is drawn a little smaller than in the mockup (7 units a pixel instead of 8), so it fits inside the maskable safe circle (40 % of the width). At 8 units, its corners touched the edge.
- **Test (unit, failed on the old icon):**
  - the SVG has no rounded corners and has a full dark background;
  - all 11 pixels lie inside the safe circle;
  - each PNG is the size the manifest states.
- **Limit:** an installed app shows the new icon once the browser updates it, which can take up to a day.

**D73. Mockup: C on a 16 × 16 grid (user: "C was better, but it can be too difficult to read at 16x16").** `mockups/icon/` (C2)

- The pixel picture is redrawn on a 16 × 16 grid, so that at 16 px each block is exactly one screen pixel and the tab icon is sharp.
- Larger sizes use the same drawing with bigger blocks.
- The round Android icon uses a copy scaled to 75 %, so that the sun stays inside the cut.
- **Outcome:** the user asked for one drawing in between C and C2 (D74).

**D74. Mockup: an in-between icon on a 24 × 24 grid (user chose "one in-between drawing").** `mockups/icon/` (C3)

- The mountain and sun are drawn from shapes (a disc, two slopes and the ground) by `mockups/icon/draw24.py`, so they can be redrawn.
- On a 24 × 24 grid the drawing is finer than C2 when large, and still reads at 16 px, a little soft.
- It is the same drawing at every size; the round Android icon uses a copy scaled to 75 %.
- **Outcome:** rejected ("it's not in between, it is c2 pushed bigger"). See D75.

**D75. Mockup: C4, C's own drawing at one pixel a block.** `mockups/icon/` (C4)

- C's drawing (wide, low peaks and a small sun) is placed on a 16 × 16 grid, so that each of its blocks is one screen pixel at 16 px.
- It keeps C's shape, is bigger and sharper than C, and lighter than C2.
- The page shows C, C4 and C2 side by side, at 64 and 16 px.
- **Outcome:** the user chose C4 (D76).

**D76. The app icon is C4, the pixel mountain and sun (user: "go for c4"). It replaces the pixel n (D72).**

- `icons/icon.svg` is C's drawing on a 16 × 16 grid, amber on the dark background, so the 16 px tab icon is sharp: one block per screen pixel.
- `icon-192.png` and `icon-512.png` are rendered from it, with purpose `any`.
- Round launchers get their own copy, `icon-maskable-512.png` (purpose `maskable`), made from `icon-maskable.svg`: the same drawing at 70 %, so that the sun and the ground clear the safe circle (40 % of the width).
- The full-size icon is no longer marked maskable, so it is never cut.
- **Test (unit, failed on the D72 icon):**
  - the icon is square, on a 16 × 16 grid, with a full dark background;
  - the maskable copy is the same drawing, and every one of its blocks lies inside the safe circle;
  - the manifest gives round launchers only the maskable copy;
  - each PNG is the size the manifest states.
- **Limit:** an installed app shows the new icon once the browser updates it, which can take up to a day.

**D77. Mockup: large screens (user: "the full width at landing page make the page way too at left").** `mockups/wide/`

- The mockups are screenshots of the real app at 2560 × 1440, each with its layout applied.
- Landing options:
  - **A:** a centred column;
  - **B:** a centred terminal window with a frame and a title line;
  - **C:** centred, with text and wordmark that grow with the screen (capped).
- Folder page: the thumbnails grow with the screen width (the slider still sets their size relative to that), and the details panel goes from 300 to 384 px.
- The photo view and the help window already use the whole screen or sit centred.
- **Outcome:** the user asked for a landing between A and C (D78). The folder page is unchanged for now.

**D78. The landing is a centred column that grows a little on large screens (user: "in between a and c").**

- The terminal session is a column centred on the screen, a little way down (12 % of the height, at least 56 px).
- On screens wider than about 2080 px, the text and the wordmark grow with the width, up to 17 px and 42 px (at 2560 px about 1.23 × and 1.24 ×). C went to about 1.4 ×.
- The command list grows with the text. Below 2080 px the sizes are as before, and phones keep their own rule.
- **Test (browser, failed on the old landing):** at 2560 and 1440 px, the content is centred within 2 px and the text is 16.64 px and 13.5 px; the 960 and 390 px fit checks still pass.

**D80. The shortcut list scrolls down and can be searched (user: "the shortcuts names must be in vertical scroll and searchable").**

- In the help window's Keys tab, the list is one column that scrolls down. Before, it was two newspaper columns that spilled sideways.
- A search field above the list keeps the shortcuts whose name or key contains the text, for example "zoom", "rotate" or "ctrl+o". When nothing matches, it says so.
- While typing in the search, the tab keys (a, k, ← →) type letters instead of switching tabs.
- **Test (browser, failed on the old list):**
  - one column, scrolling down, never sideways;
  - "rotate" keeps two shortcuts, and the a in it does not switch tabs;
  - "ctrl+o" finds Open images;
  - "zzz" shows the "no match" line;
  - clearing the search shows all the shortcuts again.

**D79. On the landing, Shortcuts opens the help on its Keys tab (user: "the shortcut link must open the [keys] tab").**

- On the landing, `[?] Shortcuts` (clicked or pressed) opens the help window on Keys, with the cursor in the search.
- Everywhere else, ? and Help › Shortcuts and about open it on About, as before.
- The window no longer reopens on the tab last left open.
- **Test (browser, failed on the old code):** on the landing, ? and a click on Shortcuts both show the Keys tab, with the search focused.

**D81. Mockups: the Keys tab, and the folder page on large screens, three ways each (user: "suggest mock ups", "Always 3 alternatives").** `mockups/keys/`, `mockups/wide/`

- **Keys tab:** today the list shows about five shortcuts.
  - **A:** a smaller keyboard map (about nine shortcuts);
  - **B:** a window that grows taller with the screen (about eighteen on a 900 px screen);
  - **C:** the list first, with the map shown on request (about sixteen).
- **Folder page at 2560 px:**
  - **G1:** thumbnails that grow with the screen;
  - **G2:** a grid capped at about 1840 px and centred;
  - **G3:** today's thumbnails, with a details panel that grows into a large preview.
- From now on, every mockup offers three alternatives.
- **Outcome:** C for the Keys tab (D82). Folder page: undecided, so it stays as it is.

**D82. Keys tab: the list first, the keyboard map on request (user chose mockup C).**

- The tab opens on the search and the list, which shows about sixteen shortcuts (five before).
- One line above them reads "▸ The keyboard map shows which keys do something · [m] Show it". Clicking it, or pressing m (outside the search), shows the keyboard map and its pointing line above the list. The line then reads "[m] Hide it".
- The map starts hidden each time the page loads.
- On phones, the map and its line stay hidden, as before.
- **Test (browser, failed on the old tab):**
  - with the map hidden, at least 14 shortcuts are in view and the line reads "Show it";
  - m shows the map and the line reads "Hide it";
  - a click on the line hides the map again.

**D83. Prototypes: the folder page, three ways, clickable (user: "show me prototypes").** `mockups/folder-live/`

- One page, on 180 drawn sample photos or up to 300 photos from a folder of the user's own (read in the browser, nothing uploaded or saved).
  - **A, growing grid:** thumbnails grow with the window (160 px up to 1920 px wide, 205 px at 2560 px); the panel widens a little.
  - **B, grid and preview:** a large, sharp preview follows the pointer or the arrows; its width is dragged.
  - **C, timeline:** a date rail replaces the scrollbar; the details panel is gone.
- In all three, + and − change the thumbnail size, and 0 goes back to automatic.
- G2 of D81 (a centred, capped grid) is dropped: it leaves the extra width empty. C takes its place.
- **Outcome:** A (D84, D85).

**D84. Folder page: thumbnails grow with the window (user chose prototype A).**

- The row height is 8 % of the window's width, from 160 px (up to 2000 px wide, as before) to 300 px; 205 px at 2560.
- The Thumbnail size slider works on top of that. Its default, 160, means automatic, so saved settings keep working.
- The details panel grows from 300 to at most 400 px (15 % of the width).
- Thumbnails are made at 640 px instead of 320 where the tiles need it: large screens, high-density screens, or a larger size chosen. Those in view are remade when the need grows.
  - Measured on a 24 MP JPEG: 130 to 172 ms and 9 KB each at 320, 167 to 174 ms and 27 KB at 640. An ordinary screen stays at 320.
- **Test (browser, failed on the old page):** 160 px tiles, 300 px panel and 320 px thumbnails at 1440; 205, 384 and 640 at 2560; the slider applies to both.
- The browser tests take a PORT, so two runs can go side by side.

**D85. Folder page: + and − change the thumbnail size, 0 goes back to automatic.**

- Same range as the slider, which follows; the size is saved. The selected image stays where it is on screen.
- In the viewer, + and − still zoom the image, and 0 does nothing.
- Digits typed with Shift (French keyboards) now match their shortcuts, so Ctrl+0 and Ctrl+1 should work there too.
- **Test (browser, failed on the old page):** each key, both limits, the saved value, the selected image's position, Shift+0, and + in the viewer.

**D86. Digit shortcuts work on French keyboards without Shift (user: "shortcut ctrl1 etc doesn't work").**

- On a French keyboard the 1 key types & and the 0 key types à, so Ctrl+1, Ctrl+0 and 0 matched nothing, and the browser took them (Ctrl+1 goes to its first tab). D85 only covered digits typed with Shift.
- When the typed character matches no shortcut, the digit printed on the key is tried. The character comes first, so the French - (on the 6 key) still zooms out.
- **Test (browser, failed on the old code):** Ctrl+0, Ctrl+1, 0 and - as a French keyboard sends them. Also checked with real key events: US, French with and without Shift, number pad.

**D87. Prototypes: subfolders on the folder page, three ways (user: "I don't see subfolders, so it feels like there's nothing or too few images").** `mockups/subfolders/`

- Today subfolders are only in a menu on the folder's name (D38), and a folder that holds only subfolders says "No images in this folder".
- One clickable page, on sample folders or a folder of the user's own (read in the browser, nothing uploaded or saved):
  - **A, folder tiles:** a tile per subfolder, before the photos, with its first photos and its counts;
  - **B, one line:** the names and counts in a line above the photos, like ls;
  - **C, all together:** the photos of every subfolder in one page, under the name of their folder.
- **Outcome:** closer to A; three variants of it in D88.

**D88. Prototypes: three variants of the folder tiles (user: "more like A? but suggest 3 variants of A").** `mockups/subfolders/a.html`

- With 14 sample subfolders and 24 photos, to show how far the folders push the photos down.
  - **A1, small cards:** one photo, the name and the count, about 55 px high;
  - **A2, in the grid:** folders are the first tiles of the photo grid, as tall as the photos, with a bar on top and the name always shown;
  - **A3, one row:** the large tiles of A, one row at most; the last tile, "+ 9 more folders", shows the rest.
- **Outcome:** A1 (D89, D90).
- "It's not working": the browser still had the first page's `sub.js` (GitHub Pages lets it keep a file for 10 minutes), so the new page ran with the old script and its folders disappeared. Both pages now load `sub.js?v=2` and `sub.css?v=2`; raise the number when a shared mockup file changes.

**D91. Grid: a long file name wraps inside its own tile (user: "the label passes behind the other thumbnails").**

- The label never wrapped, so on a narrow image it stuck out past the tile and the next tile covered it.
- It now takes as many lines as it needs, upwards from the bottom of the image. The whole name shows, and it can't leave the grid at the right edge.
- **Test (browser, failed on the old page):** a 45-character name on a portrait image, first and last in the row.

**D89. Folder page: subfolders are small cards above the images (user chose prototype A1).**

- A "Folders" section comes first: one card per subfolder, by name, with its first image (by name), its name and its count. The menu on the folder's name stays.
- The count includes the images of deeper folders. It is read when the card comes into view, two folders at a time, from the file names only; just the one image shown is opened. It stops after 300 folders and then reads "120+ images".
- The name filter also filters the folders; choosing an image size hides them.
- A folder that holds only subfolders says "No images directly in this folder."
- Cards can be reached with Tab and opened with Enter. When the folder changes on disk, known cards and the focus stay.
- Limits: the arrow keys move through the images only; a card's count is not updated while the page is open.
- **Tests:** unit (counts and first image in the three kinds of folder, no file opened, very deep and unreadable folders) and browser (failed on the old page).

**D90. Esc in a subfolder goes up one folder.** Before, it closed the folder and went to the start page (D59). From the top folder it still does.

- **Test (browser, failed on the old code):** two folders deep, Esc three times: parent, top folder, start page.

**D92. Hidden and empty subfolders don't show by default (user: "hide folders that start with '.', and ones without images").**

- A subfolder shows, as a card and in the menu on the folder's name, when it or a folder inside it holds an image. Names that start with a dot are left out at every level, also from the counts.
- View > Hidden and empty folders shows them all; the choice is saved, off by default.
- Every subfolder is checked when a folder opens, by names only, up to the first image found. The page waits for it at most 120 ms, so the images rarely move down. With 1,260 folders: images after 150 ms, all checked after 490 ms (browser storage, not a real disk).
- Not known, so shown: a folder that can't be read, or with no image in its first 300 folders ("Too deep to count").
- An empty subfolder that gets images appears when the window gets the focus again; if they are in a folder inside it, when the folder is opened again.
- **Tests:** unit (dot folders, stopping at the first image) and browser (failed on the old page): hidden, empty and nested empty folders, the menu entry both ways, an image copied into an empty subfolder.

**D93. Subfolder cards show their picture at once (user: "it takes time to show folder thumbnails", "maybe just select max 4 images").**

- Before, a card counted every image in the folder and below, then decoded a full photo. Now the picture comes first and the counts follow once the pictures are done.
- To choose the picture, at most 4 images of a folder are looked at; the first of them by name is shown. In a folder of more than 4, that may not be the very first by name.
- The picture is the small JPEG (about 160 x 120) that cameras store inside the photo: turned upright, black bars cut. Without one, or if its shape doesn't fit the photo, the photo is decoded as before.
- Measured, 24 folders of 151 images with 24 MP photos: all pictures after 165 ms (3,111 before), all counts after 0.8 s (2.9 s before).
- Limit: if an editor changed a photo but kept its old preview with the same shape, the card shows the old one.
- **Tests:** unit (the preview in both byte orders, bad lengths, the 4-image limit) and browser (failed on the old page): the 8 orientations against the browser's own, the bars, a preview of another shape.

**D94. The grid shows the camera's preview until the sharp thumbnail is ready (user: "an app that feels instant").**

- When a tile comes into view, the preview of D93 shows first, then the sharp thumbnail replaces it. Images without a preview (screenshots, most PNG and web images) appear as before.
- Measured with 24 MP photos: ten photos in the grid after 205 ms (1,057 before).
- Each file's first bytes are now read once, whoever asks first.
- **Test (browser, failed on the old page):** eight turned 24 MP photos: the preview, then the sharp thumbnail.

**D95. The subfolders don't wait for the images of a slow disk (user: "it takes more than 3 seconds to show the 5 subfolder").**

- Before, nothing showed until every image of the folder was opened (its date is needed to sort). Now, when that takes more than 120 ms, the page opens with the subfolder cards and "Reading 600 images…", and the images follow.
- A subfolder shows before it is known to hold images; found empty, its card goes away. Six subfolders are checked at a time (two before).
- Images are opened 16 at a time, so the pictures of the cards get their turn.
- Measured on a simulated slow disk (25 ms per file, 8 at once), 600 images and 5 subfolders: cards after 0.3 s (2.2 s before), their pictures after 0.55 s (2.5 s), the images after 2.2 s as before. On a fast disk, no difference; 5,000 images are listed in 0.5 s as before.
- Limit: where the browser has no folder access of its own (Firefox, Safari), it reads the whole tree before the app gets anything.
- **Tests:** unit (order, 16 at a time, unreadable files) and browser (failed on the old page): files held back, an empty folder found late, another folder that fails to open meanwhile, the folder closed while it is read.

**D96. A subfolder's card is its name and the first image reached, nothing else (user: "just reach the first image of a subfolder, and use it as a card, like that it will be instant").**

- The app goes through the folder, then the folders inside it, and stops at the first image. It no longer compares 4 images (D93), and no longer counts: the "90 images" text is gone (D89), as counting read every name in the tree.
- "First" is the order the disk gives, so it may not be the first by name.
- Measured, 5 subfolders with 90 images each in deeper folders: 80 ms (193 ms before, counts included).
- Limit: when that first image is itself a grid of small pictures (a contact sheet, a screenshot of a gallery), the card looks like one.
- **Tests:** unit (3 of 5,004 names read, deeper folders, very deep, unreadable and dot folders) and browser (failed on the old page): one file reached, the folder below not opened, no count.

**D97. Messages show on every page (bug, found in a review the user asked for).** They were inside the photo view, which the folder page hides, so "Can't read this folder" was never seen there. Tests for D97 to D103: one browser step each, every one failed on the old code.

**D98. An update deletes only nonomacs' own old versions (bug).** All of a user's GitHub Pages sites share one address, and each update emptied the offline storage of the others too. The caches are now named `nonomacs-<version>`; the older bare version names are still cleaned up.

**D99. The redraws while a folder loads no longer get in the way (bugs).**

- A click during a redraw was lost: a redraw waits for the button to be released (1 s at most).
- The arrow keys jumped back when the mouse rested on the grid, as the scrolling grid moved under it: only a mouse that moves selects.
- The thumbnail bar went back to the current image, and the menu of subfolders closed: both stay as they are.
- After a jump (End), the thumbnails that load pushed the current one out of view: each has its width before its picture.
- Limit: a click held at the moment a file is added to the folder on disk can still be lost.

**D100. Enter presses the button that has the focus (bug).** With the Tab key, Enter did nothing on the start page, opened the viewer instead of a menu, and opened the selected image instead of the one reached. Tab on an image now selects it. After a click with the mouse the button loses the focus, so Enter is still full screen in the viewer.

**D101. The name filter is emptied when another folder opens (bug).** Filter "rome", open Rome/: none of its images matched, so the page was empty. An image opened while a filter was on did not show either.

**D102. Opening several images shows the first at once (bug).** The viewer waited for the header of every file, then opened even over another folder opened meanwhile. Dropping files with no image in them, or several folders, used to replace the open folder with an empty one: now a message says so and the folder stays. Limit: several folders dropped together are still not opened.

**D103. Small bugs.**

- The histogram on the folder page could be the one of the image viewed before.
- One line of the transparency pattern showed beside an opaque image, depending on the window's size.
- File > Close folder went up one folder since D90: it closes, from any depth. Esc still goes up.
- A folder that failed to open stopped the reading of the sizes in the current one.
- The right button dragged the image.

**D104. The search finds the images of every folder below (user: "when I search, I want the search to find any filter in all the subfolder").**

- The filter field is now a search: this folder first, then each folder below, at any depth, under its path. No new design: the grid's own sections.
- Every word must appear in the image's name or in its path below this folder: "beach", "rome night".
- The names of the tree are read when the field gets the focus (no file opened), nearest folders first, and results show while the rest is read. Only the files that match are opened. Each new search reads the disk again.
- The viewer steps through the results and shows the path; Esc goes back to them.
- At most 500 results from the folders below, then "N more in the subfolders": each is a tile with its thumbnail.
- Hidden folders are searched only when they are shown (D92).
- Measured, 200 folders and 10,200 files: 0.5 s for the first search, 30 to 140 ms for the next words.
- Limits: the size menu lists the sizes of this folder only; a file added below during a search shows at the next one.
- **Tests:** unit (paths) and browser (failed on the old page): depth, a slow, an unreadable and a hidden folder, same names, only matching files opened, the viewer, more than 500, a browser without folder access.

**D105. Big folders: work that changes nothing is no longer done (user: "find again how to optimize performances").** Found by profiling, not by reading.

- The date headers were formatted again for every image at every redraw: each label is now made once.
- The viewer's thumbnail bar was rebuilt at every redraw of the folder page, where it is hidden: it is built when it shows, and let go with its folder.
- The page is rebuilt only when an image comes, goes or moves; while the headers load, each image only takes its shape.
- One redraw per letter typed in the search, instead of two or three.
- Measured, same script on both versions, 2,000 images over several months: loading keeps the browser busy 1.3 s (7.3 s before), first images after 0.32 s (0.63 s), a letter in the search 16 to 71 ms (616 to 1,111 ms for the first four), peak memory 311 MB (448 MB). With all the images of one day: a letter 22 to 120 ms (400 to 575 ms), loading about the same.
- No gain: hovering, scrolling and stepping in the viewer, already fast. Going back to a very big folder (5,000 images) still takes about 0.35 s, the browser's own layout.
- **Tests:** browser (failed on the old code): the page built once while 400 headers load, one date per month, one redraw a letter, no hidden thumbnails.

**D106. A photo opens with its thumbnail at once, sharp when it is decoded.** Before, the screen stayed empty while a photo that was not decoded ahead was read. The enlarged thumbnail shows exactly where the photo will be, under the photo's name. Measured on 24 MP photos: something to see after about 55 ms, the sharp photo after 0.4 to 0.65 s as before. Stepping in the viewer is unchanged (D22): the current photo stays until the next is ready.

**D107. Smaller gains.**

- The app's files load together on the first visit: 350 ms instead of 387 on a slow line (60 ms a round trip). Nothing changes on later visits.
- Thumbnails are made 300 px before they scroll into view. This was meant from the start, but the browser ignores `rootMargin` inside a page that scrolls by itself; `scrollMargin` does it (Chromium 120 and later; elsewhere as before).
- Six thumbnails at once on a computer with 8 cores and 8 GB, three elsewhere: twelve 24 MP photos in about 0.6 s instead of 0.9 s. The very first one comes about 60 ms later; peak memory is the same.

**D108. No image, no details panel (user: "in a folder without image, the info/histogram is still showing with no data").** A folder that holds only subfolders gives them the whole width. While a folder is read, or when a search matches nothing, the panel's place stays but it is empty, so the page doesn't jump. An image found below brings the panel back. Test: browser (failed on the old page).

**D109. Every folder of the path opens (user: "when I'm on a photo, I can't go to its folder"; "the path at top can be used to directly go to a folder").**

- Above a photo, each folder of its path is a button. The folder of a photo found by a search opens on its grid, with the photo selected and in view; the folder that was searched goes back to the results.
- The same with G, Image > Go to its folder, and a click on the folder's name above the results.
- The folder page shows the whole path too, not only the folder above.
- A path too long for the window keeps the nearest folders and the photo's name.
- Limit: the path starts at the folder that was opened. The browser doesn't let a page see the folders above it.
- **Tests:** browser (failed on the old page): each way in, Esc up folder by folder, back to the results, a path of 13 folders in a small window.

**D110. Right click: three prototypes (user: "we can add lot of options by using the right click").** `mockups/menu/`, over the real app, with working actions.

- **A, short:** at most six actions, those of what is pointed at (photo, folder, page).
- **B, full:** the photo's name and size, then every action in groups, with submenus (Sort, Show, Zoom, Turn, Copy).
- **C, type to find:** every action in one list, with a field to find one by a few letters.
- Rename and delete are left out: they need the right to change the files, and a browser deletes for good, without a bin.
- **Outcome:** the user picked B.

**D111. The right-click menu is B: the name and size, then every action in groups with submenus.** `src/context.js` draws the menu; the rows are in `src/app.js`.

- Four menus: a photo of the grid, the photo in the viewer (or a thumbnail of its bar), a subfolder, the empty page.
- New actions: copy the image (as shown, turned), its name or its path, and save a copy (the file as it is on disk).
- A click outside only closes the menu. Arrows, Enter and Esc work, and the photo doesn't move under the menu. The Menu key and Shift+F10 open it.
- Shift + right click, the search field and the text of the details keep the browser's own menu.
- While a photo loads, the menu acts on the photo asked for, not on the one before it.
- Left out: rename and delete (a browser deletes for good).
- **Tests:** browser (failed on the old page): each menu, submenus, copy, save, keys, the window's edges. By hand: each of the 73 rows pressed once, no error.

**D112. A README for the people who use nonomacs (user: "a beautiful README.md, just focus for end user"; "remove the 'fastest', and simplify description").**

- What it does, how to start, search, right click, the useful keys, installing. Three screenshots, with drawn landscapes.
- The notes for developers moved to `docs/DEVELOPMENT.md`.
- The description, on GitHub and in the app's page and manifest: "Your photos at lightning speed, right in your browser. Nothing is uploaded."

**D113. The main branch holds only the app (user: "clean the main repo", "mockups can stay in dev").** `mockups/` and `prototype/` are on the `dev` branch; the paths to them in this log are paths there. The site publishes `main`, so the mockup pages are no longer online.
