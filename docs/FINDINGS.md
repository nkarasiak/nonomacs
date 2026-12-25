# Findings

Research on nomacs, the desktop viewer this project takes after. Sources:

- nomacs source, shallow clone of `github.com/nomacs/nomacs` at commit `4df08a2` (2026-12-24), read only.
- nomacs.org home page and its features page (format table).
- Note: `nomacs.org/features/` returns 404 and the GitHub wiki is empty, so the source is the main reference.

## Keep zoom (the feature we must get right)

`ImageLounge/src/DkCore/DkSettings.h`:

```cpp
enum keepZoom {
    zoom_always_keep,     // keep prev image zoom
    zoom_keep_same_size,  // keep if prev image size is the same   <- DEFAULT (DkSettings.cpp:1105)
    zoom_never_keep,      // zoom to fit, disallow scale > 100%
    zoom_always_fit,      // zoom to fit, allow scale > 100%
};
```

`DkBaseViewPort::updateImageMatrix` (DkBaseViewPort.cpp ~730-800) works with two matrices:

- `mImgMatrix`: image to screen at "fit". A small image is drawn at 100 % and centred; a large one is scaled down to fit and centred.
- `mWorldMatrix`: the user's zoom and pan, applied on top.

When a new image loads:

| mode | same size (exact width and height) | different size |
|---|---|---|
| always keep | world kept | world reset, then zoom to the old *absolute* zoom level, around the centre |
| keep if same size | world **kept unchanged**, so zoom **and pan** carry over | world reset (fit) |
| never keep | reset | reset |
| always fit | fit to window, upscaling small images | same |

- The image is then re-centred if it ends up entirely outside the viewport.
- So in the default mode, two same-size images (bracketed shots, before/after, A/B renders) keep the exact same pixel under the cursor. That is the behaviour the user wants.

## Sync between viewers

`DkViewPort::tcpSynchronize` / `tcpSetTransforms` (DkGui/DkViewPort.cpp ~485-540):

- The sender sends its world and image matrices, plus the centre of its view in **image-relative coordinates** (0..1 of width and height).
- The receiver takes those matrices, then translates so that the same relative image point sits at its own centre. This works across windows of different sizes.
- In relative mode only a delta is sent (`moveViewInWidgetCoords`).
- Settings: `syncAbsoluteTransform`, `syncActions` (sync every action), `switchModifier`.
- Holding Alt while panning or zooming syncs a single action.
- Menu "Sync": synchronize view (Ctrl+D), connect all instances, arrange instances (Alt+A), window overlay (Alt+O).
- Transport: local IPC (`DkLocalIPC`) and LAN (`DkNetwork`).
- Linked file navigation: Alt+Home, Alt+End and Alt+Left/Right move all synced instances.

## Default shortcuts (DkActionManager.h:420-532, non-mac)

| key | action | key | action |
|---|---|---|---|
| Left / Right | prev / next file | Home / End | first / last file |
| PgUp / PgDn | skip 10 back / ahead | F2 | rename |
| Ctrl+G | go to image | F5 | reload |
| Ctrl+O / Ctrl+Shift+O | open file / folder | Ctrl+S / Ctrl+Shift+S | save / save as |
| Ctrl+0 | fit image to window | Ctrl+1 | 100 % |
| + / - , Up / Down | zoom in / out | Ctrl+arrows | pan |
| T | thumbnails (grid) | Shift+T | thumbnail preview strip |
| O | zoom overview (minimap) | E | file explorer |
| M | metadata panel | Alt+M | metadata dock |
| I | file info | H | histogram |
| N | notes (comment) | P | slideshow player |
| Space | start / pause slideshow | F | hide all panels |
| F11 | full screen | F10 | frameless |
| R / Shift+R | rotate cw / ccw | C | crop |
| D | edit / adjustments toolbox | Ctrl+R | resize |
| Ctrl+Shift+M | image manipulation | Ctrl+U | pseudocolor (transfer) |
| A | anti-aliasing | B | transparency pattern |
| 0-5 | star rating (stored in metadata) | Ctrl+C | copy file path |
| Ctrl+Shift+C | copy pixels | Ctrl+Alt+C | copy pixel colour as HEX |
| Ctrl+V / Insert | paste image | Del / Shift+Del | delete / delete silently |
| Ctrl+Z / Ctrl+Y | undo / redo | Ctrl+Shift+B | batch processing |
| Ctrl+D | sync view | Alt+A | arrange instances |
| Ctrl+J etc. | window opacity | Ctrl+K | shortcut editor |

## Image manipulations (DkManipulatorsIpl.h)

- Simple: grayscale, auto adjust, normalize, invert, flip H, flip V.
- With parameters: tiny planet, color (fill), blur, unsharp mask, rotate (any angle), resize, threshold, hue / saturation / brightness, exposure (exposure, offset, gamma).
- All of them go through an undo/redo **edit history** (history dock).

## Panels and other features (menus, DkGui class names)

- Thumbnail grid and thumbnail preview strip; folder scrollbar; file explorer; metadata ribbon and dock; histogram; info label; notes; edit history; log.
- Zoom overview: a minimap with the view rectangle, which you can drag.
- Zoom widget (a zoom slider).
- Slideshow player with a delay.
- Transparency pattern; anti-aliasing toggle.
- Find & filter (Ctrl+F): filter the folder by name.
- Sort by file name, file size, date created, date modified, random; ascending or descending (DkActionManager.h `SortAction`).
- Recent files and folders; tabs.
- Batch processing (its contents were not checked in the source), mosaic, batch print.
- Pseudocolor / transfer function toolbar.
- Frameless window, window opacity, lock window.
- "Save for web"; print; open with an external app; plugins.

## Formats nomacs reads

- Qt built-in formats, plus RAW (LibRaw), TIFF with several pages, PSD, SVG and archives (ZIP/CBZ).
- KImageFormats adds AVIF, HEIF, JXL, EXR and others.

What a browser decodes by itself:

- Every browser: JPEG, PNG, GIF (animated), WebP, AVIF, BMP, ICO, SVG.
- Safari only: HEIC.
- Recent browsers: JXL. Treat it as "if the browser decodes it".

## Speed measurements (2026-12-25, headless Chromium, software rendering, 16 cores)

What a switch to the next image costs:

| what | 12 MP (4000×3000) | 24 MP (6000×4000) |
|---|---|---|
| `createImageBitmap` full decode | 52 ms | 88 ms |
| decode with `resizeWidth: 1440` (low) | 57 ms | 105 ms |
| decode with `resizeWidth: 1440` (medium) | 103 ms | 169 ms |
| 4 full decodes in parallel (whole batch) | 74 ms | 111 ms |
| `drawImage` scaled into a 1440 px canvas | 8 ms | 7 ms |
| histogram readback (256 px copy) | 1 ms | 1 ms |

Frame cost of drawing a 24 MP bitmap scaled to fit:

| smoothing | key press to next frame |
|---|---|
| none drawn (empty frame) | 16.6 ms |
| `'low'` | 16.7 ms |
| `'medium'` | 46 ms |
| `'high'` | 46-93 ms |

What this means:

- Decoding at screen size is *slower* than a full decode: the browser decodes in full, then scales. So "low-res first" through `createImageBitmap` does not help.
- Parallel decodes are almost free, about 4× the throughput. So decode several images ahead at once.
- High-quality downscaling of a big image costs more per frame than everything else together. So keep a copy at fit size and draw it 1:1.
- On a real GPU the matching cost is uploading the 96 MB texture and building its mipmaps. A copy at fit size (5.5 MB) avoids that too. This was not measured here: no GPU on the build server.
