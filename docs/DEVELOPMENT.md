# How nonomacs is built

Plain JavaScript modules, no build step and no dependency. Every path is relative, so any static host works.

```sh
npm start       # then open http://localhost:8000/
npm test        # unit tests, no install needed
PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs node tests/e2e.mjs            # browser tests
PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs node tests/update.mjs <dir>   # update of the installed app
```

- `index.html`, `style.css`, `src/app.js`: the app
- `src/context.js`: the right-click menu
- `src/folder.js`: folders, sort, search, size groups
- `src/view.js`: zoom and pan, with nomacs' keep-zoom modes
- `src/prefetch.js`: which images are decoded ahead
- `src/meta.js`, `src/histogram.js`: image size, Exif, histogram
- `sw.js`, `manifest.webmanifest`, `icons/`: the installable part

Every push to `main` is tested, stamped with its version and published to GitHub Pages by `.github/workflows/pages.yml`.

Notes: [decisions](DECISIONS.md), [features](FEATURES.md), [roadmap](ROADMAP.md), [what nomacs does](FINDINGS.md). The mockups and prototypes are on the [`dev` branch](https://github.com/nkarasiak/nonomacs/tree/dev).
