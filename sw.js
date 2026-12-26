// Offline app shell, one whole version at a time (D32). The deploy stamps VERSION (v0.<commits>-<hash>).
// A new version installs in the background, all files at once, then waits until the user restarts.
const VERSION = 'dev';
const CACHE = `nonomacs-${VERSION}`; // other apps on this address have caches too (D98)
const DEV = VERSION === 'dev'; // a local copy: always the files on disk; the cache only offline
const ASSETS = [
  './', 'index.html', 'style.css', 'manifest.webmanifest',
  'src/app.js', 'src/view.js', 'src/meta.js', 'src/folder.js', 'src/histogram.js', 'src/prefetch.js', 'src/version.js', 'src/context.js',
  'fonts/ibm-plex-mono/ibm-plex-mono-latin-400-normal.woff2', 'fonts/ibm-plex-mono/ibm-plex-mono-latin-700-normal.woff2',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => e.waitUntil(
  // cache: 'reload' skips the HTTP cache (GitHub Pages: 10 min), so the files are those of this deploy
  caches.open(CACHE).then((c) => c.addAll(ASSETS.map((a) => new Request(a, { cache: 'reload' })))).then(() => DEV && self.skipWaiting()),
));
self.addEventListener('activate', (e) => e.waitUntil(
  // ours: nonomacs-*, and up to D98 the bare version
  caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && /^(nonomacs-.*|v[\d.]+-[0-9a-f]{7}|dev)$/.test(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (DEV) { e.respondWith(fetch(e.request).catch(() => caches.match(e.request, { ignoreSearch: true }))); return; }
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit || fetch(e.request)));
});
self.addEventListener('message', (e) => {
  if (e.data === 'version') e.ports[0]?.postMessage(VERSION);
  if (e.data === 'restart') self.skipWaiting();
});
