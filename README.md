# nonomacs

A web image viewer inspired by [nomacs](https://nomacs.org). It runs in the browser only, with no install and no server.

**Try it: https://nkarasiak.github.io/nonomacs/** (best in Chrome or Edge). Your images are opened locally and never uploaded.

Status: v1 is built (see `docs/ROADMAP.md`). Open a folder, then step through images. The next image is already decoded, so it appears in the very next frame. If it has the same size, zoom and pan stay where they were, as in nomacs.

It installs as an app from Chrome or Edge (the install icon in the address bar, or the Install button in the top bar) and then works offline. The installed app can be the OS's "Open with" for images.

- `docs/FINDINGS.md`: what nomacs does, read from its source
- `docs/FEATURES.md`: every feature, with what is planned for the web and when
- `docs/DECISIONS.md`: decision log
- `docs/ROADMAP.md`: phases and open questions

Tests: `npm test` (unit). Browser tests, with Playwright: `node tests/e2e.mjs` and `node tests/update.mjs`. Every push to `main` is tested, stamped with its version (`v0.<commits>-<hash>`) and deployed to GitHub Pages by `.github/workflows/pages.yml`.
- `index.html`, `style.css`, `src/app.js`: the app; `sw.js`, `manifest.webmanifest`, `icons/`: the installable part
- `src/meta.js`: image size and Exif from file headers; `src/folder.js`: folders, sort, filter, size groups; `src/histogram.js`
- `src/view.js`: viewport maths (zoom, pan, nomacs' keep-zoom modes, sync between tabs), tested in `tests/`
- `prototype/keepzoom.html`: working keep-zoom demo
- `mockups/canvas/project/`: sources of the three layout mockups

```sh
npm start       # python3 -m http.server 8000, then open http://localhost:8000/
npm test        # unit tests with node --test, no install needed
PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs node tests/e2e.mjs   # browser test
```

Hosting: any static host, for example GitHub Pages from this repo. Every path is relative.
