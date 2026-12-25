# Features: nomacs and the web version (nonomacs)

## Tiers

- **v1**: in the first build.
- **v2**: next.
- **later**: possible, but costly.
- **no**: a browser cannot do it, or there is no point.

★ marks what nomacs is best at and what the user said they love.

v1 was built on 2026-12-25. What it covers and what was measured are in ROADMAP.md, phase 1.

## Viewing and zoom

| Feature | nomacs | Web | Tier |
|---|---|---|---|
| ★ Keep zoom **and pan** when the next image has the same size | default mode | port of `updateImageMatrix` | v1 |
| Keep-zoom modes: always / same size / never / always fit | prefs | setting | v1 |
| Fit to window (Ctrl+0), 100 % (Ctrl+1) | yes | yes | v1 |
| Zoom at the cursor (wheel, +/-), pan by dragging and with Ctrl+arrows | yes | yes | v1 |
| Pixels shown sharp when zoomed in (no smoothing past 100 %) | anti-aliasing toggle (A) | `image-rendering: pixelated` toggle | v1 |
| Transparency checkerboard (B) | yes | CSS | v1 |
| Zoom overview minimap, draggable (O) | yes | small canvas | v1 |
| Zoom level shown, zoom slider | yes | toolbar (the status bar was folded into it, D25) | v1 |
| Pixel position and RGB/HEX under the cursor; copy the colour (Ctrl+Alt+C) | yes | canvas `getImageData` | v1 |
| EXIF orientation applied | yes | `createImageBitmap` with `imageOrientation: 'from-image'` | v1 |
| Animated GIF / WebP playback | yes | `<img>` plays them | v2 |
| Fade / swipe transitions | yes | CSS | later |

## Browsing

| Feature | nomacs | Web | Tier |
|---|---|---|---|
| Open a folder (Ctrl+Shift+O), open files, drag and drop | yes | `showDirectoryPicker` (Chromium), `<input webkitdirectory>` and drag and drop elsewhere | v1 |
| Next / prev, first / last, skip 10 | yes | yes | v1 |
| Loop at the end of the folder | yes | setting | v1 |
| Thumbnail preview strip (Shift+T) | yes | yes | v1 |
| Thumbnail grid (T) | yes | yes | v1 |
| Sort by name (natural), date, size, random; ascending or descending | yes | `File.lastModified`, `File.size` (no "date created" in browsers) | v1 |
| Find & filter by name (Ctrl+F) | yes | yes | v1 |
| Go to image (Ctrl+G) | yes | jump to index or name | v2 |
| File explorer tree (E) | yes | tree of the opened folder | v2 |
| Scan subfolders | yes | the directory handle walks them | v2 |
| Recent folders | yes | handles kept in IndexedDB (Chromium) | v2 |
| Tabs | yes | browser tabs do this | no |
| Archives (ZIP/CBZ) | yes | needs an unzip library | later |

## Panels

| Feature | nomacs | Web | Tier |
|---|---|---|---|
| Metadata / EXIF panel (M) | yes | our own small JPEG EXIF reader | v1 |
| File info: name, size, dimensions, date, index (I) | yes | yes | v1 |
| Histogram RGB + luminance (H) | yes | canvas, on a smaller copy of the image | v1 |
| Full screen (F, Enter; bars still come from the edges, D31); double-click zooms (D29) | yes | Fullscreen API | v1 |
| Settings panel (Ctrl+Shift+P), kept in `localStorage` | yes | yes | v1 |
| Shortcut help overlay | shortcut editor (Ctrl+K) | read-only list | v1 |
| Notes / comments (N) | stored in metadata | — | later |
| Star rating 0-5, stored in metadata | yes | writing XMP into files is costly | later |
| Edit history dock | yes | with the edit features | v2 |
| Log window | yes | — | no |

## Compare and sync (nomacs' other ★)

| Feature | nomacs | Web | Tier |
|---|---|---|---|
| Sync view between instances (Ctrl+D), absolute and relative | IPC / LAN | `BroadcastChannel` between tabs; same maths: zoom + centre point relative to the image | v1 |
| Sync file navigation (Alt+arrows move all instances) | yes | same channel | v2 |
| Offline, installable app | — | manifest + service worker + `file_handlers` | v1 (asked by the user) |
| Side-by-side compare in one window (2 panes, linked) | via instances | split view | v2 (or v1 if mockup B wins) |
| Swipe / overlay compare (window overlay, Alt+O) | yes | slider over 2 images | v2 |
| LAN sync | yes | needs a server | no |
| Arrange instances (Alt+A) | yes | a page can't place browser windows | no |

## Editing

| Feature | nomacs | Web | Tier |
|---|---|---|---|
| Rotate 90° cw/ccw (R / Shift+R), flip H/V | yes | display transform, then canvas on export | v1 |
| Crop (C) | yes | drag a rectangle, then canvas | v2 |
| Resize (Ctrl+R) | yes | canvas | v2 |
| Adjustments: brightness, contrast, saturation, hue, exposure / gamma, grayscale, invert | yes | canvas pixel ops; CSS filter for the live preview | v2 |
| Auto adjust, normalize, threshold, blur, unsharp mask | yes | canvas pixel ops | v2 |
| Tiny planet | yes | polar-transform maths | later |
| Undo / redo | yes | stack of operations | v2 |
| Save (download), save as format + quality ("save for web") | yes | `canvas.toBlob`; write in place through the FS handle (Chromium) | v2 |
| Copy image to the clipboard (Ctrl+Shift+C), paste an image (Ctrl+V) | yes | Clipboard API | v1 paste, v2 copy |
| Pseudocolor / transfer function | yes | lookup table on the canvas | later |
| Batch processing, mosaic, batch print | yes | heavy UI | later |
| Plugins | yes | — | no |

## File operations

| Feature | nomacs | Web | Tier |
|---|---|---|---|
| Delete (Del) | yes | `FileSystemDirectoryHandle.removeEntry`, Chromium only, after a confirm | v2 |
| Rename (F2) | yes | `FileSystemFileHandle.move`, Chromium only | v2 |
| Copy file path (Ctrl+C) | yes | a page only sees names inside the opened folder | v2 |
| Open with another app, print | yes | `window.print()` is possible, little use | no |

## Formats

- **v1**: whatever the browser decodes (JPEG, PNG, GIF, WebP, AVIF, BMP, ICO, SVG; HEIC in Safari; JXL where supported).
- Files the browser cannot decode get a clear "can't decode this format in this browser" card, not a blank screen.
- **later**: TIFF, PSD, RAW through WASM decoders (UTIF / libraw-wasm), loaded only when such a file is opened.

## Browser shortcut conflicts (decided in DECISIONS.md D7)

- Can't take: Ctrl+T, Ctrl+W, Ctrl+N (the browser owns them).
- Shouldn't take: F5, F11, Alt+Left, Ctrl+R.
- Kept as in nomacs: every single-key shortcut, plus Ctrl+0, Ctrl+1, Ctrl+Shift+O, Ctrl+F, Ctrl+G, Ctrl+D.
