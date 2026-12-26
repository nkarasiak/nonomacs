import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const exists = (p) => existsSync(new URL(p, root));

test('every file the service worker caches exists, and every app file is cached', () => {
  const assets = JSON.parse(read('sw.js').match(/const ASSETS = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
  for (const a of assets) if (a !== './') assert.ok(exists(a), `${a} is listed in sw.js but missing`);
  const appFiles = readdirSync(new URL('src/', root)).filter((f) => f.endsWith('.js')).map((f) => `src/${f}`);
  for (const f of appFiles) assert.ok(assets.includes(f), `${f} is not cached by sw.js: the app breaks offline`);
});

test('every font in style.css exists and is cached: the app looks the same offline (D54)', () => {
  const assets = read('sw.js').match(/const ASSETS = (\[[\s\S]*?\]);/)[1];
  const urls = [...read('style.css').matchAll(/url\(([^)]+)\)/g)].map((m) => m[1].replace(/['"]/g, ''));
  assert.ok(urls.some((u) => u.endsWith('.woff2')), 'a bundled font');
  for (const u of urls) { assert.ok(exists(u), `${u} is missing`); assert.ok(assets.includes(`'${u}'`), `${u} is not cached by sw.js`); }
});

test('installed, the app draws its menu bar in the window title bar (D66)', () => {
  assert.deepEqual(JSON.parse(read('manifest.webmanifest')).display_override, ['window-controls-overlay']);
  const css = read('style.css');
  for (const v of ['titlebar-area-x', 'titlebar-area-width', 'titlebar-area-height']) assert.ok(css.includes(`env(${v}`), v);
  assert.ok(/app-region:\s*drag/.test(css) && /app-region:\s*no-drag/.test(css), 'the bar drags the window, its controls do not');
});

test('no shadows: an old design has flat boxes (D67)', () => {
  assert.deepEqual(read('style.css').match(/(box|text)-shadow:[^;}]*/g) ?? [], []);
  assert.ok(!/drop-shadow\(/.test(read('style.css')));
});

test('manifest is valid and its icons exist', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  for (const k of ['name', 'short_name', 'start_url', 'display', 'icons']) assert.ok(m[k], k);
  const sizes = m.icons.map((i) => i.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'), 'installable needs 192 and 512 icons');
  for (const i of m.icons) assert.ok(exists(i.src), i.src);
});

test('the icon is the pixel picture C4 (D76): square, dark, sharp at 16 px; the maskable copy fits the round cut', () => {
  const rects = (svg) => [...svg.matchAll(/<rect x="(\d+)" y="(\d+)" width="1" height="1"\/>/g)].map((r) => [+r[1], +r[2]]);
  const svg = read('icons/icon.svg');
  assert.ok(!/\brx=/.test(svg), 'square corners, like the rest of the app');
  assert.match(svg, /viewBox="0 0 16 16"/, 'a 16 x 16 grid: one block per screen pixel in a 16 px tab');
  assert.match(svg, /<rect width="16" height="16" fill="#18181B"\/>/, 'the dark background fills the square, so any cut shows it');
  assert.ok(rects(svg).length > 40, 'the mountain and the sun');
  const mask = read('icons/icon-maskable.svg'), [, tx, ty, k] = mask.match(/transform="translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)"/).map(Number);
  assert.deepEqual(rects(mask), rects(svg), 'the maskable copy is the same drawing');
  for (const [x, y] of rects(mask)) for (const [cx, cy] of [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]]) assert.ok(Math.hypot(tx + cx * k - 8, ty + cy * k - 8) <= 0.4 * 16 + 1e-9, `block ${x},${y} leaves the maskable safe circle`);
  const icons = JSON.parse(read('manifest.webmanifest')).icons;
  assert.ok(icons.some((i) => i.purpose === 'maskable' && i.src === 'icons/icon-maskable-512.png'), 'round launchers get the maskable copy');
  assert.ok(!icons.some((i) => (i.purpose || 'any').includes('maskable') && i.src !== 'icons/icon-maskable-512.png'), 'the full-size icon is never cut round');
  for (const i of icons.filter((i) => i.type === 'image/png')) {
    const d = readFileSync(new URL(i.src, root));
    assert.equal(`${d.readUInt32BE(16)}x${d.readUInt32BE(20)}`, i.sizes, i.src);
  }
});

test('index.html only links to files that exist', () => {
  const html = read('index.html');
  for (const [, ref] of html.matchAll(/(?:href|src)="([^"#:]+)"/g)) assert.ok(exists(ref), ref);
});

test('the deploy can stamp a version: the marker is in sw.js and src/version.js, and the workflow replaces it', () => {
  for (const f of ['sw.js', 'src/version.js']) assert.ok(read(f).includes("const VERSION = 'dev'"), `${f} keeps the 'dev' marker the deploy replaces`);
  const wf = read('.github/workflows/pages.yml');
  assert.ok(wf.includes("s/const VERSION = 'dev'/const VERSION = '$V'/") && wf.includes('sw.js src/version.js'), 'pages.yml stamps both files');
});

test('the version number is set by hand in package.json (0.0.1, 0.0.2 …), the hash tells builds apart', () => {
  assert.match(JSON.parse(read('package.json')).version, /^\d+\.\d+\.\d+$/);
  const wf = read('.github/workflows/pages.yml');
  assert.ok(wf.includes(`V="v$(node -p "require('./package.json').version")-$(git rev-parse --short=7 HEAD)"`), 'pages.yml reads it, not the commit count');
});
