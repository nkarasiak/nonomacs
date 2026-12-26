// nonomacs: the UI. Pure logic lives in view.js, meta.js, folder.js and histogram.js (tested); this file wires it to the page.
import * as V from './view.js';
import { readMeta, formatExif } from './meta.js';
import { IMAGE_RE, isImage, naturalCompare, dateLabel, sortItems, filterItems, sizeKey, groupBySize, firstImage, fromHandle, fromFileList, fromEntry, fromFiles, openAll } from './folder.js';
import { histogram, histogramPath } from './histogram.js';
import { plan, bitmapBytes, budgetBytes } from './prefetch.js';
import { VERSION, pretty } from './version.js';
import { openMenu } from './context.js';

const $ = (s) => document.querySelector(s);
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'; // until the thumbnail is ready
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

// ---------- settings ----------
const DEFAULTS = {
  keepZoom: V.KEEP.SAME_SIZE, smooth: false, checker: true, loop: true,
  sort: 'date', desc: true, group: false, allDirs: false, tile: 160, // newest first, not grouped (D38)
  info: true, strip: false, overview: true, hist: true, file: true, exif: true, // strip: off, M shows it (D37)
  dInfo: false, pin: true, // viewer: details drawer closed (D25); the menu bar stays shown, M hides it (D69)
};
// A default that changes must reach people who saved settings before: values saved before version v are dropped.
const CHANGED = { 2: ['strip'], 3: ['sort', 'desc', 'group'], 4: ['pin'] }; // v2: D37, v3: D38, v4: D69
const settings = { ...DEFAULTS };
try {
  const saved = JSON.parse(localStorage.getItem('nonomacs.settings') || '{}');
  for (const [v, keys] of Object.entries(CHANGED)) if ((saved.v || 1) < +v) for (const k of keys) delete saved[k];
  Object.assign(settings, saved);
} catch { /* bad JSON: keep defaults */ }
settings.v = Math.max(...Object.keys(CHANGED).map(Number));
if (!Object.values(V.KEEP).includes(settings.keepZoom)) settings.keepZoom = DEFAULTS.keepZoom;
const save = () => { try { localStorage.setItem('nonomacs.settings', JSON.stringify(settings)); } catch { /* storage full or blocked */ } };

// ---------- state ----------
const S = {
  dir: null, dirs: [], reading: 0, all: [], found: [], more: 0, tree: null, list: [], // found: images of the folders below that match the search (D104)
  sel: -1, idx: -1, viewing: false,
  sizeFilter: '', seed: (Math.random() * 1e9) | 0,
  view: V.create(1, 1), bmp: null, item: null, ovBmp: null,
  cache: new Map(), nav: 0, load: 0, step: 1, // step: direction of travel, for decoding ahead
  t0: 0, switches: [], // key press -> image painted, in ms (read by the speed tests)
};

// ---------- opening ----------
async function openDir(dir, focus, view) { // focus: the name of the image to show first; view: in the viewer
  const token = ++S.load;
  const gone = () => token !== S.load, half = S.reading && dir !== S.dir;
  let res;
  try { res = await (dir.scan || dir.list)(); } catch (e) {
    toast(`Can't read this folder: ${e.message}`);
    if (gone()) return;
    if (half) openDir(S.dir); // the folder on screen was still being read: start it again
    else { checkDirs(S.dirs, gone); readHeaders(S.all, gone); } // or go on with its headers (D103)
    return;
  }
  if (gone()) return;
  const checked = checkDirs(res.dirs, gone), opening = dir.scan ? openAll(res.files, () => !gone()) : res.files;
  // the folder page doesn't wait for a slow disk: after 120 ms the subfolders show, and the images follow (D95)
  let files = S.viewing || focus ? await opening
    : await Promise.race([Promise.all([opening, checked]).then((r) => r[0]), new Promise((r) => setTimeout(r, 120))]);
  if (gone()) return;
  dropFolder();
  if (dir !== S.dir) $('#filter').value = ''; // it was for the other folder: here it could hide every image (D101)
  S.dir = dir; S.dirs = res.dirs; S.sizeFilter = '';
  S.reading = files ? 0 : res.files.length;
  watchDir();
  if (dir.handle) saveLast(dir);
  $('#ask').hidden = true;
  S.all = (files || []).map(toItem);
  S.sel = S.all.length ? 0 : -1; S.idx = -1; S.item = null; S.bmp = null;
  document.body.classList.add('has-folder');
  applyList(); $('#home').scrollTop = 0;
  const at = focus ? S.list.findIndex((x) => x.name === focus) : -1;
  if (at >= 0) { if (S.viewing) S.sel = at; else select(at); }
  renderSide();
  if (S.viewing && S.list.length) show(Math.max(0, at)); else if (S.viewing || view) setViewing(!S.viewing);
  if (!files) {
    files = await opening;
    if (gone()) return;
    S.reading = 0; S.all = files.map(toItem);
    applyList(); renderSide();
    if (again) { again = false; refreshDir(); } // it changed on disk meanwhile
  }
  // header sizes for every file: grouping and the "same size" outline need them all (D13)
  await readHeaders(S.all, gone);
}
async function readHeaders(items, gone) { await pool(items, 6, loadMeta, gone, () => scheduleList()); if (!gone()) scheduleList(); }

const toItem = (file) => ({ file, name: file.name, size: file.size, lastModified: file.lastModified, width: 0, height: 0, exif: {}, rot: 0, flip: false });

const HEAD = 1 << 17; // enough for the size and the Exif of nearly every file
const loadMeta = (it) => (it.meta ||= readHead(it)); // once per file, whoever asks first
async function readHead(it) {
  try {
    let m = readMeta(await it.file.slice(0, HEAD).arrayBuffer());
    if (m.needMore && it.file.size > HEAD) m = readMeta(await it.file.arrayBuffer());
    if (m.width && !it.width) Object.assign(it, { width: m.width, height: m.height });
    it.exif = m.exif || {}; it.format = m.type; if (m.thumb) it.camera = m;
  } catch { /* unreadable header: the size comes from the decode */ }
}

// Run fn over items, n at a time; stop when cancelled(); progress() after each.
async function pool(items, n, fn, cancelled, progress) {
  let i = 0;
  const worker = async () => { while (i < items.length && !cancelled()) { await fn(items[i++]); progress?.(); } };
  await Promise.all(Array.from({ length: n }, worker));
}

function drop(it) { it.dead = true; if (it.thumb) URL.revokeObjectURL(it.thumb); }
function dropFolder() { // free what the open folder holds: tiles, thumbnails, decoded images
  io.disconnect(); dirIo.disconnect(); $('#strip').replaceChildren(); // the old folder's tiles go away
  for (const it of S.all) drop(it);
  dropTree();
  for (const e of S.cache.values()) { e.dead = true; release(e.bmp); }
  S.cache.clear();
  release(S.bmp); dropSoft();
  S.nav++; S.want = null; // pending decodes of the old folder must not show
  ovGen++; S.ovBmp?.close(); S.ovBmp = null;
}
function closeFolder() { // Esc on the folder page: back to the landing, with [r] to come back (D59)
  const dir = S.dir;
  S.load++; dropFolder();
  S.reading = 0; again = false;
  S.dir = null; S.dirs = []; S.all = []; S.sel = -1; S.idx = -1; S.item = null; S.bmp = null;
  watchDir();
  document.body.classList.remove('has-folder');
  applyList(); renderSide(); updateStatus();
  const b = $('#emptyLast');
  b.hidden = !dir.handle; // a picked set of files can't be read again
  b.querySelector('.m').textContent = dir.name;
  b.classList.toggle('on', !b.hidden); $('#emptyDir').classList.toggle('on', b.hidden);
  b.onclick = () => openDir(dir);
}

// ---------- the folder stays live: files added, removed or changed on disk show up (D42) ----------
// Only a folder opened from a handle can be read again; a picked or dropped file list is a snapshot.
let watcher = null, watchTimer = 0, refreshing = false, again = false;
function watchDir() {
  watcher?.disconnect(); watcher = null;
  if (!S.dir?.handle || !window.FileSystemObserver) return;
  const w = new FileSystemObserver((recs) => {
    if (recs.some((r) => r.type === 'errored')) { w.disconnect(); if (watcher === w) watcher = null; } // it stopped: focus and the timer take over
    clearTimeout(watchTimer); watchTimer = setTimeout(refreshDir, 250); // a copy of 100 files: one refresh
  });
  watcher = w;
  w.observe(S.dir.handle).catch(() => { if (watcher === w) watcher = null; }); // not allowed here: the focus and timer fallback
}
addEventListener('focus', () => {
  if (!watcher) refreshDir();
  const token = S.load; checkDirs(S.dirs, () => token !== S.load); // images copied into an empty subfolder meanwhile (D92)
});
setInterval(() => { if (!watcher && document.visibilityState === 'visible') refreshDir(); }, 5000);

async function refreshDir() {
  if (!S.dir?.handle) return;
  if (refreshing || S.reading) { again = true; return; }
  refreshing = true;
  try {
    const dir = S.dir, token = S.load;
    let res;
    try { res = await dir.list(); } catch { return; } // the folder is gone or no longer allowed: keep what is shown
    if (token !== S.load || dir !== S.dir) return; // another folder was opened, or is opening
    const old = new Map(S.all.map((it) => [it.name, it])), added = [];
    const all = res.files.map((f) => {
      const it = old.get(f.name);
      if (it && it.size === f.size && it.lastModified === f.lastModified) { old.delete(f.name); return it; } // unchanged: keep its thumbnail and header
      const n = toItem(f); added.push(n); return n;
    });
    const subs = (ds) => ds.map((d) => d.name).join('/');
    if (!added.length && !old.size && subs(res.dirs) === subs(S.dirs)) return;
    const cur = S.item, at = S.idx;
    for (const it of old.values()) { // deleted, or changed and read again
      drop(it);
      const e = S.cache.get(it);
      if (e) { S.cache.delete(it); e.dead = true; if (e.bmp && e.bmp !== S.bmp) release(e.bmp); }
    }
    S.all = all; S.dirs = res.dirs.map((d) => S.dirs.find((o) => o.name === d.name) || d); // a known subfolder keeps its card
    checkDirs(S.dirs, () => token !== S.load);
    applyList(); renderSide();
    if (S.viewing && cur && old.get(cur.name) === cur) { // the shown image was deleted or changed
      const same = S.list.findIndex((x) => x.name === cur.name && !x.where);
      if (!S.list.length) setViewing(false);
      else show(same >= 0 ? same : Math.min(Math.max(at, 0), S.list.length - 1));
    }
    await readHeaders(added, () => token !== S.load);
  } finally {
    refreshing = false;
    if (again) { again = false; refreshDir(); }
  }
}

async function pickDir() {
  if (window.showDirectoryPicker) {
    try { const d = await showDirectoryPicker({ id: 'nonomacs', mode: 'read' }); rememberDir(d); openDir(fromHandle(d)); }
    catch (e) { if (e.name !== 'AbortError') toast(e.message); }
  } else $('#dirInput').click();
}
$('#dirInput').onchange = (e) => { const d = fromFileList(e.target.files); if (d) openDir(d); e.target.value = ''; };
$('#fileInput').onchange = (e) => {
  const files = [...e.target.files]; e.target.value = '';
  openFiles(files);
  if (files.length === 1) toast('Tip: select all the images (Ctrl+A) in the picker, or drop the folder here, to step through them', 5000);
};
async function openFiles(files, name) {
  if (!files.length) return;
  if (!files.some(isImage)) { toast('No image to open. Drop images, or one folder at a time.', 4000); return; } // the open folder stays (D102)
  await openDir(fromFiles(files, name), undefined, true); // shown at once, not once every header is read (D102)
}
$('#emptyDir').onclick = pickDir; // the folder bar's items have data-act (D68)
$('#emptyFiles').onclick = pickFiles;

// ---------- one image opened: step through its folder (D28) ----------
// A page never gets a file's folder. Chromium offers two ways: a folder picker that starts in the
// file's folder, and folder handles kept in IndexedDB, which can tell whether they hold the file.
const IMAGE_EXT = IMAGE_RE.source.match(/\((.*)\)/)[1].split('|').flatMap((e) => (e === 'jpe?g' ? ['.jpg', '.jpeg'] : [`.${e}`]));
async function pickFiles() {
  if (!window.showOpenFilePicker) { $('#fileInput').click(); return; }
  let hs;
  try { hs = await showOpenFilePicker({ id: 'nonomacs-files', multiple: true, types: [{ description: 'Images', accept: { 'image/*': IMAGE_EXT } }] }); }
  catch (e) { if (e.name !== 'AbortError') toast(e.message); return; }
  openHandles(hs);
}
async function openHandles(hs) {
  if (hs.length === 1) return openOne(hs[0]);
  openFiles(await Promise.all(hs.map(async (h) => Object.assign(await h.getFile(), { handle: h }))), 'Opened files');
}
function idb(fn) {
  return new Promise((ok, ko) => {
    const r = indexedDB.open('nonomacs', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onerror = () => ko(r.error);
    r.onsuccess = () => {
      const db = r.result, tx = db.transaction('kv', 'readwrite'), q = fn(tx.objectStore('kv'));
      tx.oncomplete = () => { db.close(); ok(q.result); };
      tx.onerror = () => { db.close(); ko(tx.error); };
    };
  });
}
const knownDirs = () => idb((s) => s.get('dirs')).then((d) => d || [], () => []);
async function rememberDir(h) { // most recent first, at most 20
  const keep = [h];
  for (const d of await knownDirs()) if (keep.length < 20 && !(await d.isSameEntry(h).catch(() => true))) keep.push(d);
  await idb((s) => s.put(keep, 'dirs')).catch(() => {});
}
// ---------- the last folder opens again on the next visit (D50) ----------
function saveLast(dir) { // its top folder's handle and the path down to it, so that ↑ still works
  const path = [];
  let d = dir;
  while (d.parent?.handle) { path.unshift(d.name); d = d.parent; }
  idb((s) => s.put({ root: d.handle, path }, 'last')).catch(() => {});
}
async function reopenLast() {
  const load = S.load;
  const last = await idb((s) => s.get('last')).catch(() => null);
  if (!last?.root || load !== S.load) return; // nothing saved, or something else opened meanwhile (a launch, a drop)
  const open = async () => {
    let dir;
    try { dir = await dirOf(last.root, [...last.path, '']); for await (const _ of dir.handle.keys()) break; } catch { return; } // gone or renamed
    if (load === S.load) openDir(dir);
  };
  const perm = await last.root.queryPermission({ mode: 'read' }).catch(() => 'denied');
  if (load !== S.load) return;
  if (perm === 'granted') return open();
  if (perm !== 'prompt') return;
  try { await dirOf(last.root, [...last.path, '']); } catch (e) { if (e.name === 'NotFoundError') return; } // may need the permission to look
  const b = $('#emptyLast');
  b.querySelector('.m').textContent = last.path.at(-1) || last.root.name;
  b.hidden = false; b.classList.add('on'); $('#emptyDir').classList.remove('on');
  b.onclick = async () => { if ((await last.root.requestPermission({ mode: 'read' })) === 'granted') open(); };
}
async function dirOf(root, path) { // the folder holding root/path, with its parents so that ↑ works
  let h = root, dir = fromHandle(root);
  for (const name of path.slice(0, -1)) { h = await h.getDirectoryHandle(name); dir = fromHandle(h, dir); }
  return dir;
}
async function openOne(fh) {
  const file = Object.assign(await fh.getFile(), { handle: fh });
  await openFiles([file]); // shown at once, before any folder question
  const load = S.load;
  for (const d of await knownDirs()) {
    const path = await d.resolve(fh).catch(() => null);
    if (!path) continue;
    if (load !== S.load) return; // something else was opened meanwhile
    if ((await d.queryPermission({ mode: 'read' })) === 'granted') return openDir(await dirOf(d, path), file.name);
    return ask(`Step through the other images of “${path.length > 1 ? path.at(-2) : d.name}”?`, 'Allow', async () => {
      if ((await d.requestPermission({ mode: 'read' })) === 'granted') openDir(await dirOf(d, path), file.name);
    });
  }
  if (load !== S.load || !window.showDirectoryPicker) return;
  ask('Step through the other images of this folder?', 'Choose the folder', async () => {
    const d = await showDirectoryPicker({ id: 'nonomacs', mode: 'read', startIn: fh });
    rememberDir(d);
    const path = await d.resolve(fh).catch(() => null);
    openDir(path ? await dirOf(d, path) : fromHandle(d), path ? file.name : undefined);
  });
}
function ask(text, label, fn, a = $('#ask')) {
  const b = a.querySelector('.primary');
  a.querySelector('span').textContent = text; b.textContent = label;
  b.onclick = () => { a.hidden = true; fn().catch((e) => { if (e.name !== 'AbortError') toast(e.message); }); };
  a.hidden = false;
}
for (const a of document.querySelectorAll('.ask')) a.querySelector('.close').onclick = () => { a.hidden = true; };

// drag and drop of a folder or of images
let dragDepth = 0;
addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { dragDepth++; $('#drop').hidden = false; } });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#drop').hidden = true; } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault(); dragDepth = 0; $('#drop').hidden = true;
  const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (entries.length === 1 && entries[0].isDirectory) openDir(fromEntry(entries[0]));
  else openFiles([...e.dataTransfer.files], 'Dropped images');
});
addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
  if (files.length) openFiles(files, 'Pasted');
});
// installed app opened from the OS ("Open with nonomacs"), Chromium
if ('launchQueue' in window) {
  launchQueue.setConsumer(async (p) => {
    if (p.files?.length) openHandles(p.files);
  });
}

// ---------- search in the folders below (D104) ----------
// The names of the whole tree are read once per search, no file opened; then only the files that match are.
const MAX_FOUND = 500; // results shown at once: each is a tile with its thumbnail
let seeking = false, seekAgain = false;
function dropTree() {
  for (const e of S.tree?.files || []) if (e.it) drop(e.it);
  S.tree = null; S.found = []; S.more = 0;
}
async function walkTree() {
  const tree = S.tree = { files: [], done: false }, gone = () => S.tree !== tree;
  let level = S.dirs.map((d) => [d, '']), last = performance.now();
  while (level.length && !gone()) { // the nearest folders first
    const next = [];
    await pool(level, 6, async ([d, above]) => {
      if (d.name[0] === '.' && !settings.allDirs) return;
      const r = await (d.scan || d.list)().catch(() => null), where = `${above}${d.name}/`;
      if (!r || gone()) return; // an unreadable folder: search the others
      for (const f of r.files) tree.files.push({ name: f.name, where, dir: d, open: f.open || (async () => f) });
      for (const k of r.dirs) next.push([k, where]);
      if (performance.now() - last > 250) { last = performance.now(); search(); }
    }, gone);
    level = next;
  }
  if (!gone()) { tree.done = true; search(); }
}
async function search(typed) { // S.found: the images of the tree that match what is typed; typed: the caller redraws
  if (seeking) { seekAgain = true; return; }
  seeking = true;
  let redraw = !typed;
  do {
    seekAgain = false;
    const q = $('#filter').value, tree = S.tree;
    if (!tree || (!q.trim() && !S.found.length)) { redraw &&= !!q.trim(); continue; }
    const hits = q.trim() ? filterItems(tree.files, q) : [], some = hits.slice(0, MAX_FOUND), fresh = some.filter((e) => !e.it && !e.lost);
    const other = () => S.tree !== tree || $('#filter').value !== q; // something else is typed, or another folder opened
    if (fresh.length) redraw = true;
    if (fresh.length) await pool(fresh, 16, async (e) => { try { const it = Object.assign(toItem(await e.open()), { where: e.where, dir: e.dir }); if (S.tree === tree) e.it = it; } catch { e.lost = true; } }, other);
    if (other()) continue;
    S.found = some.filter((e) => e.it).map((e) => e.it); S.more = hits.length - some.length;
    if (seekAgain) scheduleList();
    if (S.found.length) readHeaders(S.found, other); // each header once, whatever is typed meanwhile
  } while (seekAgain);
  seeking = false;
  if (redraw && held) scheduleList(); else if (redraw) applyList(); // now, not at the next redraw
}
$('#filter').onfocus = () => { if (S.dir && !$('#filter').value) { dropTree(); walkTree(); } }; // read before the first letter; each new search sees the disk as it is
$('#filter').oninput = () => { if (S.dir && !S.tree) walkTree(); search(true); applyList(); };

// ---------- list: filter, sort, group ----------
// At most one rebuild every 400 ms: a big folder sends a size update per file while its headers are read.
let listQueued = false, lastList = 0, held = 0; // held: when the mouse button went down
addEventListener('pointerdown', () => { held = performance.now(); }, true);
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { held = 0; }, true);
function scheduleList() {
  if (listQueued) return;
  listQueued = true;
  const redraw = () => requestAnimationFrame(() => {
    if (held && performance.now() - held < 1000) { setTimeout(redraw, 50); return; } // a redraw in the middle of a click loses the click (D99)
    listQueued = false; lastList = performance.now(); applyList(); renderSide();
  });
  setTimeout(redraw, Math.max(0, 400 - (performance.now() - lastList)));
}

function applyList() {
  S.renders = (S.renders || 0) + 1; // read by tests/e2e.mjs
  const keepSel = S.list[S.sel], keepCur = S.want || S.item; // the requested image, even while it decodes
  const q = $('#filter').value.trim();
  let xs = filterItems(q ? S.all.concat(S.found) : S.all, q);
  if (S.sizeFilter) xs = xs.filter((it) => sizeKey(it) === S.sizeFilter);
  xs = sortItems(xs, settings.sort, settings.desc, S.seed);
  if (q && S.found.length) xs.sort((a, b) => naturalCompare(a.where || '', b.where || '')); // folder by folder, this one first
  if (settings.group) {
    // the viewer steps through the grid's order, so same-size images follow each other
    const rank = new Map(groupBySize(xs).map(([k], i) => [k, i]));
    xs = xs.map((it, i) => [it, i]).sort((a, b) => (rank.get(sizeKey(a[0])) ?? 1e9) - (rank.get(sizeKey(b[0])) ?? 1e9) || a[1] - b[1]).map((p) => p[0]);
  }
  S.list = xs;
  S.sel = keepSel ? Math.max(0, xs.indexOf(keepSel)) : xs.length ? 0 : -1;
  if (keepCur) S.idx = xs.indexOf(keepCur);
  document.body.classList.toggle('no-image', !xs.length && !S.all.length && !S.reading); // only subfolders: they take the panel's place (D108)
  document.body.classList.toggle('no-match', !xs.length); // the panel stays, empty: the page must not jump while a folder is read or a word is typed
  renderGrid(); renderStrip(); renderInfo();
}

// ---------- sidebar ----------
let crumb = [];
function renderSide() { // the folder crumb (parent, subfolders) and the size menu, in the top bar (D38)
  const f = $('#folder'), dirs = S.dir ? shownDirs() : [], now = [S.dir, ...dirs];
  if (now.length !== crumb.length || now.some((d, i) => d !== crumb[i])) { // rebuilt only when it changes: an open menu must not close (D99)
    crumb = now; f.replaceChildren();
    if (S.dir) {
      const ups = el('span', 'ups'); f.append(ups);
      for (const d of above(S.dir.parent)) { const up = el('button', '', `${d.name} /`); up.title = 'Go to this folder'; up.onclick = () => openDir(d); ups.append(up); } // every folder above (D109)
      if (dirs.length) { // the folder's name is a menu of its subfolders
        const sel = el('select', 'mono'); sel.setAttribute('aria-label', 'Subfolders');
        sel.append(new Option(S.dir.name, ''), ...dirs.map((d, i) => new Option(`${d.name}/`, String(i))));
        sel.onchange = () => { const d = dirs[+sel.value]; sel.value = ''; openDir(d); }; // back to the name of the folder on screen
        f.append(sel);
      } else f.append(el('span', 'mono', S.dir.name));
      f.append(el('span', 'n'));
    }
  }
  if (S.dir) f.querySelector('.n').textContent = S.reading || S.all.length;
  const opts = [['', `All sizes · ${S.all.length}`], ...groupBySize(S.all).map(([k, n]) => [k, `${k} · ${n}`])];
  const sizes = $('#sizeSel'), sig = opts.map((o) => o[1]).join('|');
  if (sizes.dataset.sig !== sig) { // rebuilt only when it changes: an open menu must not close while headers load
    sizes.dataset.sig = sig;
    sizes.replaceChildren(...opts.map(([v, t]) => new Option(t, v)));
  }
  sizes.value = S.sizeFilter;
}

// ---------- grid (home, mockup C) ----------
const AHEAD = { rootMargin: '300px', scrollMargin: '300px' }; // scrollMargin: the page and the bar scroll by themselves, where rootMargin does nothing (D107)
const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) queueThumb(e.target.item); }, AHEAD);

function tile(it) {
  if (!it.tile) {
    const b = el('button', 'tile');
    b.item = it;
    const img = el('img'); img.alt = ''; img.decoding = 'async';
    b.append(img, el('span', '', it.name));
    b.title = `${it.where || ''}${it.name}`;
    it.tile = b;
    img.src = it.thumb || BLANK;
    io.observe(b);
  }
  return it.tile;
}

// ---------- subfolders: a small card each, above the images (D89) ----------
// its name, and the first image reached in it as soon as the card is in view; nothing else is read (D96)
const shownDirs = () => (settings.allDirs ? S.dirs : S.dirs.filter((d) => d.has !== false && d.name[0] !== '.')); // not known yet: shown (D95)
// Which subfolders hold images, themselves or deeper: the others go away (D92). One found empty is looked at again, itself only.
async function checkDirs(dirs, gone) {
  const everything = settings.allDirs, stale = () => gone() || settings.allDirs !== everything;
  const todo = dirs.filter((d) => !d.has && (settings.allDirs || d.name[0] !== '.'));
  await pool(todo, 6, async (d) => {
    const again = d.has === false, p = await firstImage(d, () => !stale(), { left: again ? 1 : 300, dots: settings.allDirs }).catch(() => null);
    if (stale()) return;
    d.first = p?.first; wantPicture(d);
    d.has = !!p?.first || (!again && (!p || p.more)); // can't be read, or too deep to know: shown
    if (d.has === again && S.dirs.includes(d)) scheduleList(); // it comes back, or goes away
  }, stale);
}
const pictures = [];
let pictureBusy = 0;
const dirIo = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { dirIo.unobserve(e.target); const d = e.target.folder; d.seen = true; wantPicture(d); } }, AHEAD);
function wantPicture(d) { if (d.seen && d.first && !d.drawn) { d.drawn = true; pictures.push(d); pumpDirs(); } }
function pumpDirs() {
  while (pictureBusy < 4 && pictures.length) {
    const d = pictures.shift();
    if (!S.dirs.includes(d)) continue; // folder changed
    pictureBusy++;
    drawCard(d).catch(() => {}).finally(() => { pictureBusy--; pumpDirs(); }); // an image that can't be decoded: no picture
  }
}
async function drawCard(d) {
  const file = d.first.open ? await d.first.open() : d.first, c = d.card.querySelector('canvas');
  const m = readMeta(await file.slice(0, HEAD).arrayBuffer());
  const img = await cameraPreview(file, m).catch(() => null) || await decode(file, { resizeWidth: 160, resizeQuality: 'medium' });
  c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0); img.close?.();
}
// The small JPEG a camera stores inside the photo (about 160 x 120): upright, without its black bars. Null if there is none,
// or if its shape doesn't fit the photo (left over from before an edit).
const TURN = [, [1, 0, 0, 1, 0, 0], [-1, 0, 0, 1, 1, 0], [-1, 0, 0, -1, 1, 1], [1, 0, 0, -1, 0, 1], [0, 1, 1, 0, 0, 0], [0, 1, -1, 0, 1, 0], [0, -1, -1, 0, 1, 1], [0, -1, 1, 0, 0, 1]]; // Exif orientation -> canvas matrix; e, f in canvas sizes
async function cameraPreview(file, m) {
  if (!m.thumb) return null;
  const bmp = await createImageBitmap(file.slice(m.thumb.at, m.thumb.at + m.thumb.length, 'image/jpeg'));
  const turned = m.orientation >= 5, r = turned ? m.height / m.width : m.width / m.height; // the shape before turning
  const w = Math.min(bmp.width, Math.round(bmp.height * r)), h = Math.min(bmp.height, Math.round(bmp.width / r));
  if (w * h < 0.7 * bmp.width * bmp.height) { bmp.close(); return null; }
  const c = new OffscreenCanvas(turned ? h : w, turned ? w : h), g = c.getContext('2d'), t = TURN[m.orientation];
  g.setTransform(t[0], t[1], t[2], t[3], t[4] * c.width, t[5] * c.height);
  g.drawImage(bmp, (bmp.width - w) / 2, (bmp.height - h) / 2, w, h, 0, 0, w, h); bmp.close();
  return c;
}
function dirCard(d) {
  if (!d.card) {
    const b = el('button', 'sub');
    b.append(el('canvas'), el('b', '', `${d.name}/`));
    b.folder = d; b.title = d.name; b.onclick = () => openDir(d);
    d.card = b;
    dirIo.observe(b);
  }
  return d.card;
}

let gridShown = [];
function renderGrid() {
  const grid = $('#grid'), focused = document.activeElement;
  const dirs = S.sizeFilter ? [] : filterItems(shownDirs(), $('#filter').value);
  const sections = new Map(), now = Date.now();
  for (const it of S.list) {
    const k = settings.group ? sizeKey(it) || 'Size not known yet' : it.where ? it.where : settings.sort === 'date' ? dateLabel(it.lastModified, now) : dirs.length ? 'Images' : '';
    if (!sections.has(k)) sections.set(k, []);
    sections.get(k).push(it);
    const ar = it.width && it.height ? (it.width / it.height).toFixed(4) : '1.5'; // justified rows
    if (it.ar !== ar) tile(it).style.setProperty('--ar', it.ar = ar);
  }
  const note = gridNote(), shown = [...dirs.map(dirCard), ...[...sections].flat(2), note];
  if (shown.length === gridShown.length && shown.every((x, i) => x === gridShown[i])) { markSel(); return; } // nothing moved: big folders are slow to rebuild (D105)
  gridShown = shown;
  grid.replaceChildren();
  if (dirs.length) {
    const sec = el('section'), h = el('h3', '', 'Folders'), cards = el('div', 'subs');
    h.append(el('span', '', String(dirs.length)));
    cards.append(...dirs.map(dirCard)); sec.append(h, cards); grid.append(sec);
  }
  for (const [k, items] of sections) {
    const sec = el('section');
    if (k) {
      const h = el('h3', '', items[0].where === k ? undefined : k), d = items[0].dir;
      if (items[0].where === k) { const b = el('button', '', k); b.title = 'Go to this folder'; b.onclick = () => openDir(d); h.append(b); } // a search result's folder (D109)
      h.append(el('span', '', `${items.length} image${items.length > 1 ? 's' : ''}`)); sec.append(h);
    }
    const tiles = el('div', 'tiles');
    tiles.append(...items.map(tile));
    sec.append(tiles);
    grid.append(sec);
  }
  if (note) grid.append(el('p', 'muted', note));
  if (focused?.folder?.card.isConnected) focused.focus({ preventScroll: true }); // a redraw must not take the focus off a card
  markSel();
}
function gridNote() { // the line under the images
  const q = $('#filter').value.trim();
  if (q && (seeking || (S.tree && !S.tree.done))) return 'Searching the subfolders…';
  if (q && S.more) return `${S.more} more in the subfolders. Type more to narrow it down.`;
  return !S.dir || S.list.length ? '' : S.reading ? `Reading ${S.reading} image${S.reading === 1 ? '' : 's'}…` : q || S.all.length ? 'No image matches the filter.' : shownDirs().length ? 'No images directly in this folder.' : 'No images in this folder.';
}

let selTile;
function markSel() {
  const t = S.list[S.sel]?.tile;
  if (t !== selTile) selTile?.classList.remove('sel');
  selTile = t; t?.classList.add('sel');
}

let selTimer = 0;
function select(i, scroll = true) {
  if (!S.list.length) return;
  S.sel = Math.max(0, Math.min(S.list.length - 1, i));
  markSel();
  if (scroll) S.list[S.sel].tile?.scrollIntoView({ block: 'nearest' });
  renderInfo();
  clearTimeout(selTimer); selTimer = setTimeout(prefetch, 150); // Enter then opens it at once
}

// one click opens; pointing with a mouse selects, so the details follow the pointer (D47)
$('#grid').addEventListener('click', (e) => { const t = e.target.closest('.tile'); if (t) { S.openedAt = performance.now(); openViewer(S.list.indexOf(t.item)); } });
// pointermove, not pointerover: a grid scrolled by the keys under a resting mouse must not take the selection (D99)
$('#grid').addEventListener('pointermove', (e) => { const t = e.pointerType === 'mouse' && e.target.closest('.tile'); if (t && t.item !== S.list[S.sel]) select(S.list.indexOf(t.item), false); });
$('#grid').addEventListener('focusin', (e) => { const t = e.target.closest('.tile'); if (t) select(S.list.indexOf(t.item), false); }); // Tab selects too
$('#openViewer').onclick = () => openViewer(S.sel);

// Up/Down in justified rows (no columns): the tile of the next row nearest in x
function vertical(d) {
  const cur = S.list[S.sel]?.tile;
  if (!cur) return S.sel;
  const r0 = cur.getBoundingClientRect(), cx = r0.left + r0.width / 2;
  let best = S.sel, rowTop = null, bestDx = Infinity;
  for (let i = S.sel + d; i >= 0 && i < S.list.length; i += d) {
    const r = S.list[i].tile?.getBoundingClientRect();
    if (!r || Math.abs(r.top - r0.top) < 2) continue; // same row as the selection
    if (rowTop === null) rowTop = r.top; else if (Math.abs(r.top - rowTop) >= 2) break; // past the next row
    const dx = Math.abs(r.left + r.width / 2 - cx);
    if (dx < bestDx) { bestDx = dx; best = i; }
  }
  return best;
}

// ---------- thumbnails (D15) ----------
// the row height: grows with the window (160 px up to 2000 px wide), times the user's setting, where 160 = automatic (D84)
const tilePx = () => Math.round(Math.min(300, Math.max(160, innerWidth * 0.08)) * settings.tile / 160);
const thumbMax = () => (tilePx() * 2 * devicePixelRatio > 320 ? 640 : 320); // larger only where it shows: three times the memory
const THUMBS = navigator.hardwareConcurrency >= 8 && navigator.deviceMemory >= 8 ? 6 : 3; // at once; each decodes a whole photo, about 100 MB (D107)
const thumbQueue = [];
let thumbBusy = 0;
function queueThumb(it) {
  if (!it || it.thumbing || it.thumbMax >= thumbMax()) return;
  if (!it.thumb) quickThumb(it);
  it.thumbing = true; thumbQueue.push(it); pumpThumbs();
}
function pumpThumbs() {
  while (thumbBusy < (S.viewing ? 1 : THUMBS) && thumbQueue.length) { // the viewer's decodes come first
    const it = thumbQueue.shift();
    if (it.dead) continue; // folder changed
    thumbBusy++;
    makeThumb(it).finally(() => { thumbBusy--; pumpThumbs(); });
  }
}
function setThumb(it, blob, max) {
  const old = it.thumb;
  it.thumb = URL.createObjectURL(blob); it.thumbMax = max; it.soft = blob;
  for (const node of [it.tile, it.thumbEl]) node?.querySelector('img')?.setAttribute('src', it.thumb);
  if (old) URL.revokeObjectURL(old);
  if (it === S.list[S.sel] && !S.viewing) renderInfo();
}
async function quickThumb(it) { // the camera's own small preview, at once, until the sharp thumbnail is ready (D94)
  await loadMeta(it);
  const c = it.camera && !it.thumb && await cameraPreview(it.file, it.camera).catch(() => null);
  if (!c) return;
  const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
  if (!it.thumb && !it.dead) setThumb(it, blob, 160);
}
async function makeThumb(it) {
  const MAX = thumbMax();
  let bmp;
  try {
    // a known size lets the browser decode straight to a small bitmap; otherwise decode once and learn the size
    const opts = it.width ? (it.width >= it.height ? { resizeWidth: Math.min(MAX, it.width) } : { resizeHeight: Math.min(MAX, it.height) }) : {};
    bmp = await decode(it.file, { ...opts, resizeQuality: 'medium' });
    if (!it.width) { it.width = bmp.width; it.height = bmp.height; scheduleList(); }
    const s = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
    const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * s)), Math.max(1, Math.round(bmp.height * s)));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    it.thumbBlob = await c.convertToBlob({ type: 'image/webp', quality: 0.8 });
    if (it.dead) return;
    setThumb(it, it.thumbBlob, MAX);
  } catch { it.broken = true; it.thumbMax = Infinity; } finally {
    bmp?.close(); it.thumbing = false;
    if (!it.dead) queueThumb(it); // the tiles grew meanwhile: once more, sharper
  }
}

// Decode with EXIF orientation applied; SVG and some formats only decode through an <img>.
async function decode(blob, opts = {}) {
  opts = { imageOrientation: 'from-image', ...opts };
  try { return await createImageBitmap(blob, opts); } catch { /* fall back to <img> */ }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (!img.naturalWidth) throw new Error('no intrinsic size');
    return await createImageBitmap(img, opts);
  } finally { URL.revokeObjectURL(url); }
}

// ---------- viewer (mockup A) ----------
function setViewing(on) {
  if (on && !S.list.length) return;
  S.viewing = on;
  document.body.classList.toggle('viewing', on);
  document.body.classList.toggle('home', !on);
  if (!on) document.body.classList.remove('quiet');
  if (on) wake(); else { clearTimeout(idleTimer); document.body.classList.remove('chrome', 'idle', 'show-top', 'show-bottom'); }
  if (on) { fitCanvas(); if (!S.bmp) show(S.idx >= 0 ? S.idx : S.sel); else draw(); setTimeout(() => renderStrip(true)); }
  else { if (S.idx >= 0) select(S.idx); if (document.fullscreenElement) document.exitFullscreen(); }
  renderInfo();
}
function openViewer(i) {
  if (i < 0 || i >= S.list.length) return;
  if (i !== S.idx) { S.idx = i; dropScreen(); } // setViewing then decodes this one
  setViewing(true);
}

// ---------- decoded images: decoded ahead, shown in the same keystroke (D22) ----------
// S.cache: item -> {p: Promise<ImageBitmap>, bmp: ImageBitmap once decoded, dead: evicted}
const MAX_DECODES = 4; // parallel decodes cost about the same as one (measured), so 4 at once
const BUDGET = budgetBytes(navigator.deviceMemory);
let decoding = 0;

// A decoded image also gets a copy at its fit size on screen (bmp.fit): at fit, the frame then
// copies it 1:1 instead of scaling 24 MP down with high quality, which costs 30-80 ms a frame (measured, D23).
const viewKey = () => `${S.view.vw}x${S.view.vh}@${devicePixelRatio || 1}`;
function makeFit(b) {
  const { vw, vh } = S.view, dpr = devicePixelRatio || 1, key = viewKey();
  const s = Math.min(vw / b.width, vh / b.height);
  if (vw <= 1 || s >= 1 || b.fitKey === key || b.fitPending === key) return; // small images are drawn at 100 %
  b.fitPending = key;
  createImageBitmap(b, { resizeWidth: Math.max(1, Math.round(b.width * s * dpr)), resizeHeight: Math.max(1, Math.round(b.height * s * dpr)), resizeQuality: 'high' })
    .then((f) => {
      if (b.released || b.fitPending !== key) { f.close(); return; }
      b.fit?.close(); b.fit = f; b.fitKey = key; b.fitPending = null;
      if (S.bmp === b) draw();
    }, () => { if (b.fitPending === key) b.fitPending = null; });
}
function release(b) {
  if (!b) return;
  b.released = true; b.fit?.close(); b.close();
}

function entry(it) {
  let e = S.cache.get(it);
  if (e) return e;
  e = { bmp: null, dead: false };
  decoding++;
  e.p = decode(it.file)
    .then((b) => (it.rot || it.flip ? transform(b, it.rot, it.flip) : b))
    .then((b) => {
      if (e.dead) { if (b !== S.bmp) release(b); throw new Error('evicted'); }
      e.bmp = b;
      makeFit(b);
      return b;
    });
  e.p.catch((err) => { if (err.message !== 'evicted') it.broken = true; if (S.cache.get(it) === e) S.cache.delete(it); })
    .finally(() => { decoding--; prefetch(); });
  S.cache.set(it, e);
  return e;
}

// Keep the planned images decoded and drop the rest. The image on screen is never closed here.
function prefetch() {
  const at = S.viewing ? S.idx : S.sel;
  const want = plan(at, S.list.length, {
    dir: S.step, loop: settings.loop, size: (i) => bitmapBytes(S.list[i]), budget: BUDGET,
    ...(S.viewing ? {} : { ahead: 1, behind: 0 }),
  }).map((i) => S.list[i]);
  const keep = new Set(want);
  for (const [it, e] of S.cache) {
    if (keep.has(it) || it === S.item || it === S.want) continue;
    S.cache.delete(it); e.dead = true;
    if (e.bmp && e.bmp !== S.bmp) release(e.bmp);
  }
  for (const it of want) {
    if (it.broken || S.cache.has(it)) continue;
    if (decoding >= MAX_DECODES && it !== want[0]) break; // the requested image never waits for a slot
    entry(it);
  }
}

async function transform(bmp, rot, flip) {
  const swap = rot % 180 !== 0;
  const c = new OffscreenCanvas(swap ? bmp.height : bmp.width, swap ? bmp.width : bmp.height);
  const g = c.getContext('2d');
  g.translate(c.width / 2, c.height / 2);
  g.rotate((rot * Math.PI) / 180);
  if (flip) g.scale(-1, 1);
  g.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
  bmp.close();
  return createImageBitmap(c);
}

// Show image i. Already decoded: painted right now, in this keystroke. Otherwise when its decode ends;
// the old image stays until then (no flicker). repeat (key held): only step onto decoded images,
// so the screen keeps moving at decode speed instead of waiting on a decode that is always cancelled.
function show(i, { repeat = false, dir = 0 } = {}) {
  const n = S.list.length;
  if (!n) return Promise.resolve();
  i = settings.loop ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i));
  const it = S.list[i];
  if (dir) S.step = dir;
  if (repeat && S.want && S.want !== S.item) return Promise.resolve(); // held key: wait for the image asked for
  if (repeat && !S.cache.get(it)?.bmp && !it.broken) { prefetch(); return Promise.resolve(); }
  const token = ++S.nav;
  S.idx = i; S.want = it;
  if (it.broken) { failed(it); prefetch(); return Promise.resolve(); }
  const e = entry(it);
  if (e.bmp) { present(it, e.bmp); prefetch(); return Promise.resolve(); }
  $('#title').textContent = `${it.name} · loading…`;
  if (!S.bmp) showSoft(it, token);
  prefetch();
  return e.p.then((b) => { if (token === S.nav) present(it, b); }, (err) => {
    if (token !== S.nav) return;
    if (err.message === 'evicted') { const j = S.list.indexOf(it); if (j >= 0) show(j); return; } // not a broken file
    failed(it);
  });
}

// Nothing on screen yet: the thumbnail, enlarged, until the photo is decoded (D106), where the photo will be. S.view is left to present().
async function showSoft(it, token) {
  if (!it.soft || !it.width || it.rot || it.flip) return;
  const b = await createImageBitmap(it.soft).catch(() => null);
  if (!b || token !== S.nav || S.bmp) { b?.close(); return; }
  dropSoft(); S.soft = b; S.softView = V.setImage(S.view, it.width, it.height, settings.keepZoom); $('#msg').hidden = true;
  paintNow();
}
function dropSoft() { S.soft?.close(); S.soft = null; }

// Take the image off screen; free it unless the cache still holds it.
function dropScreen() {
  const prev = S.bmp;
  if (prev && ![...S.cache.values()].some((e) => e.bmp === prev)) release(prev);
  S.bmp = null; dropSoft();
  ovGen++; S.ovBmp?.close(); S.ovBmp = null;
}

function failed(it) {
  dropScreen();
  S.item = it; if (S.list.indexOf(it) >= 0) S.idx = S.list.indexOf(it);
  paintNow(); renderInfo(); markStrip(it);
  $('#msg').hidden = false;
  $('#msg').textContent = `This browser can't decode ${it.name}.`;
}

function present(it, bmp) {
  const before = S.view, prev = S.bmp;
  S.item = it; S.bmp = bmp; dropSoft(); $('#msg').hidden = true;
  if (S.list.indexOf(it) >= 0) S.idx = S.list.indexOf(it); // the list may have changed during the decode
  if (!it.rot && (it.width !== bmp.width || it.height !== bmp.height)) { it.width = bmp.width; it.height = bmp.height; scheduleList(); }
  S.view = V.setImage(S.view, bmp.width, bmp.height, settings.keepZoom);
  // a bitmap that left the cache while on screen (evicted, rotated, other folder) is closed once replaced
  if (prev && prev !== bmp && ![...S.cache.values()].some((e) => e.bmp === prev)) release(prev);
  ovGen++; S.ovBmp?.close(); S.ovBmp = null; // the old overview must not show over the new image
  const gen = ovGen;
  S.fastUntil = performance.now() + 150;
  paintNow();
  // everything else waits until the new image is on screen
  setTimeout(() => {
    if (S.bmp !== bmp) return;
    markStrip(it); renderInfo(); updateHistogram(bmp);
    if (before.iw && before.k !== 1 && S.view.k === before.k && S.view.tx === before.tx && S.view.ty === before.ty && settings.keepZoom !== V.KEEP.FIT) {
      toast(before.iw === bmp.width && before.ih === bmp.height ? 'Same size: zoom and pan kept' : 'Zoom kept');
    }
    createImageBitmap(bmp, { resizeWidth: 360, resizeQuality: 'medium' }).then((o) => { if (gen === ovGen && S.bmp === bmp) { S.ovBmp = o; draw(); } else o.close(); }, () => {});
  }, 0);
}

function markStrip(cur) {
  stripCur?.thumbEl?.classList.remove('cur');
  stripCur = cur; cur.thumbEl?.classList.add('cur'); // no same-size outline: it flickered on every step (D46)
  cur.thumbEl?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

const stripX = el('button', 'strip-x', '×'); // closes the thumbnails (D63)
stripX.title = 'Hide the thumbnails (Shift+T)'; stripX.setAttribute('aria-label', stripX.title);
stripX.onclick = () => togglePanel('strip');
let stripCur = null;
function renderStrip(opened) { // opened: it has just come into view
  if (!S.viewing || !settings.strip) return; // hidden: thousands of thumbnails for nothing (D105)
  const strip = $('#strip'), x = strip.scrollLeft;
  const els = S.list.map((it) => {
    if (!it.thumbEl) {
      const b = el('button', 'thumb');
      b.title = it.name; b.setAttribute('aria-label', it.name);
      const img = el('img'); img.alt = '';
      img.src = it.thumb || BLANK;
      b.append(img);
      b.item = it;
      it.thumbEl = b;
      io.observe(b);
    }
    it.thumbEl.style.setProperty('--ar', it.width && it.height ? (it.width / it.height).toFixed(4) : 'auto'); // its width before its picture: loading must not push the current one away (D99)
    return it.thumbEl;
  });
  if (els.length !== strip.children.length - 1 || els.some((e, i) => e !== strip.children[i + 1])) strip.replaceChildren(stripX, ...els);
  strip.scrollLeft = x; // a redraw leaves it where the user scrolled it (D99)
  const cur = S.list[S.idx];
  if (cur && (opened || cur !== stripCur)) markStrip(cur);
}
$('#strip').addEventListener('wheel', (e) => { if (e.deltaY && !e.deltaX) { e.currentTarget.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false }); // the wheel scrolls it sideways
$('#strip').addEventListener('click', (e) => { const t = e.target.closest('.thumb'); if (t) show(S.list.indexOf(t.item)); });

// ---------- drawing ----------
const stage = $('#stage'), ctx = stage.getContext('2d');
const ov = $('#overview'), octx = ov.getContext('2d');
let checker = null;
let frame = 0;
let refineTimer = 0, ovGen = 0;
function draw(moving = false) {
  if (moving) S.fastUntil = performance.now() + 150; // the user is moving the view
  if (!frame) frame = requestAnimationFrame(paint);
}
function paintNow() { if (frame) { cancelAnimationFrame(frame); } paint(); }
function paint() {
  frame = 0;
  const dpr = devicePixelRatio || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, stage.width, stage.height);
  if (S.bmp) {
    const r = V.rect(S.view), f = S.view.k === 1 && S.bmp.fitKey === viewKey() && S.bmp.fit;
    const at = f ? [Math.round(r.x * dpr), Math.round(r.y * dpr), f.width, f.height] : [r.x * dpr, r.y * dpr, r.w * dpr, r.h * dpr]; // the pattern exactly under the image: no line beside it (D103)
    if (settings.checker) {
      if (!checker) {
        const c = new OffscreenCanvas(16, 16), g = c.getContext('2d');
        g.fillStyle = '#3F3F46'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#52525B'; g.fillRect(0, 0, 8, 8); g.fillRect(8, 8, 8, 8);
        checker = ctx.createPattern(c, 'repeat');
      }
      ctx.fillStyle = checker;
      ctx.fillRect(...at);
    }
    const z = V.zoomLevel(S.view);
    if (f) {
      ctx.drawImage(f, at[0], at[1]); // 1:1 copy, no scaling
    } else {
      // sharp pixels when magnified (nomacs without anti-aliasing); while moving, cheap scaling, then one sharp frame
      const now = performance.now(), fast = now < S.fastUntil;
      ctx.imageSmoothingEnabled = settings.smooth || z < 1;
      ctx.imageSmoothingQuality = fast ? 'low' : 'high';
      ctx.setTransform(z * dpr, 0, 0, z * dpr, r.x * dpr, r.y * dpr);
      ctx.drawImage(S.bmp, 0, 0);
      clearTimeout(refineTimer);
      if (fast && ctx.imageSmoothingEnabled) refineTimer = setTimeout(draw, S.fastUntil - now + 5);
    }
    if (S.t0 && S.painted !== S.bmp) { S.switches.push(performance.now() - S.t0); S.t0 = 0; }
    S.painted = S.bmp;
  }
  if (!S.bmp && S.soft) {
    const r = V.rect(S.softView);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(S.soft, r.x * dpr, r.y * dpr, r.w * dpr, r.h * dpr);
  }
  paintOverview();
  updateStatus();
}

function paintOverview() {
  const r = S.bmp && V.rect(S.view);
  const show = settings.overview && S.ovBmp && r && (r.x < -0.5 || r.y < -0.5 || r.x + r.w > S.view.vw + 0.5 || r.y + r.h > S.view.vh + 0.5);
  ov.hidden = !show;
  if (!show) return;
  const dpr = devicePixelRatio || 1, W = 180, H = 120;
  if (ov.width !== W * dpr) { ov.width = W * dpr; ov.height = H * dpr; }
  const s = Math.min((W - 12) / S.view.iw, (H - 12) / S.view.ih);
  const ox = (W - S.view.iw * s) / 2, oy = (H - S.view.ih * s) / 2;
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
  octx.clearRect(0, 0, W, H);
  octx.drawImage(S.ovBmp, ox, oy, S.view.iw * s, S.view.ih * s);
  const a = V.toImage(S.view, 0, 0), b = V.toImage(S.view, S.view.vw, S.view.vh);
  const x0 = Math.max(0, a.x), y0 = Math.max(0, a.y), x1 = Math.min(S.view.iw, b.x), y1 = Math.min(S.view.ih, b.y);
  octx.strokeStyle = '#F5A524'; octx.lineWidth = 2;
  octx.strokeRect(ox + x0 * s, oy + y0 * s, (x1 - x0) * s, (y1 - y0) * s);
  ov.map = { s, ox, oy };
}
// drag on the overview: centre the view on that image point, same zoom
function overviewTo(e) {
  const m = ov.map; if (!m) return;
  const rr = ov.getBoundingClientRect();
  const u = (e.clientX - rr.left - m.ox) / m.s / S.view.iw, v = (e.clientY - rr.top - m.oy) / m.s / S.view.ih;
  S.view = V.clampPan(V.applySync(S.view, { zoom: V.zoomLevel(S.view), u, v }));
  draw(true);
}
ov.addEventListener('pointerdown', (e) => { e.stopPropagation(); ov.setPointerCapture(e.pointerId); overviewTo(e); });
ov.addEventListener('pointermove', (e) => { if (ov.hasPointerCapture(e.pointerId)) overviewTo(e); });

function fitCanvas() {
  const r = $('#stageWrap').getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return; // hidden: keep the last size
  const dpr = devicePixelRatio || 1;
  stage.width = Math.round(r.width * dpr); stage.height = Math.round(r.height * dpr);
  S.view = V.resize(S.view, r.width, r.height);
  draw();
  clearTimeout(fitTimer);
  fitTimer = setTimeout(() => { for (const e of S.cache.values()) if (e.bmp) makeFit(e.bmp); if (S.bmp) makeFit(S.bmp); }, 200);
}
let fitTimer = 0;
new ResizeObserver(fitCanvas).observe($('#stageWrap'));

// ---------- mouse, touch ----------
const pointers = new Map();
let pinch = null;
const local = (e) => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (!S.bmp) return;
  const f = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 33 : 1) / (e.ctrlKey ? 100 : 500)); // ctrlKey: trackpad pinch
  S.view = V.zoomAt(S.view, f, ...local(e));
  draw(true);
}, { passive: false });
stage.addEventListener('pointerdown', (e) => {
  if (e.button === 2) return; // the browser's menu, not a drag (D103)
  stage.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, local(e));
  stage.classList.add('dragging');
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; }
});
stage.addEventListener('pointermove', (e) => {
  const p = local(e);
  if (!pointers.has(e.pointerId) || !S.bmp) return;
  const last = pointers.get(e.pointerId);
  pointers.set(e.pointerId, p);
  if (pointers.size === 2 && pinch) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    S.view = V.zoomAt(V.pan(S.view, m[0] - pinch.m[0], m[1] - pinch.m[1]), d / (pinch.d || d), ...m);
    pinch = { d, m };
  } else if (pointers.size === 1) S.view = V.pan(S.view, p[0] - last[0], p[1] - last[1]);
  draw(true);
});
// ---------- focus on content: the controls float over the image and fade when idle (D25) ----------
let idleTimer = 0, tap = null;
function wake() {
  if (!S.viewing) return;
  document.body.classList.add('chrome'); document.body.classList.remove('idle');
  clearTimeout(idleTimer); idleTimer = setTimeout(sleep, 1800);
}
function sleep() {
  if (document.querySelector('#bar:hover, #bar details[open], #strip:hover, #info:hover, #bar :focus-visible, #strip :focus-visible')) { idleTimer = setTimeout(sleep, 800); return; } // keyboard focus only: a clicked button keeps focus
  document.body.classList.remove('chrome'); document.body.classList.add('idle');
}
function toggleChrome() { if (document.body.classList.contains('chrome')) { clearTimeout(idleTimer); sleep(); } else wake(); }
// the mouse brings a bar only at its edge; over the image it shows nothing (D26)
// A hidden bar needs the cursor pushed against its edge and held there (D37), so looking at the top or
// bottom of a photo, or crossing to the browser's tabs, shows nothing. A shown bar stays while the cursor is on it.
const EDGE = 24, TOUCH = 6, DWELL = 150; // px beyond the bar (it wraps on narrow windows) / edge zone / ms held
let cursorTimer = 0, dwellTimer = 0;
addEventListener('pointermove', (e) => {
  if (!S.viewing || e.pointerType !== 'mouse' || pointers.size) return; // not while panning
  const b = document.body.classList, y = e.clientY;
  if (y >= $('#bar').offsetHeight + EDGE && !$('#bar details[open]')) b.remove('show-top'); // an open menu reaches far below the bar
  const edge = y <= TOUCH ? 'show-top' : ''; // only the toolbar comes from an edge; Shift+T shows the thumbnails (D63)
  clearTimeout(dwellTimer);
  if (edge && !b.contains(edge)) dwellTimer = setTimeout(() => b.add(edge), DWELL);
  b.remove('idle'); clearTimeout(cursorTimer); cursorTimer = setTimeout(() => { if (!pointers.size) b.add('idle'); }, 1800); // never during a drag
});
document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) { clearTimeout(dwellTimer); document.body.classList.remove('show-top', 'show-bottom'); } }); // left the window
$('#bar').addEventListener('focusin', wake);
stage.addEventListener('pointerdown', (e) => { tap = e.pointerType === 'mouse' ? null : { x: e.clientX, y: e.clientY, t: performance.now() }; });
stage.addEventListener('pointerup', (e) => { // touch has no hover: a tap shows or hides the controls
  if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 8 && performance.now() - tap.t < 300) toggleChrome();
  tap = null;
});

const up = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null; if (!pointers.size) stage.classList.remove('dragging'); };
stage.addEventListener('pointerup', up);
stage.addEventListener('pointercancel', up);
stage.addEventListener('dblclick', (e) => { // zoom, not full screen (Enter): D29
  if (!S.bmp) return;
  const r = stage.getBoundingClientRect();
  if (performance.now() - (S.openedAt || 0) < 600) return; // the second click of a double-click that opened it from the grid
  S.view = V.toggleZoom(S.view, e.clientX - r.left, e.clientY - r.top); draw(true);
});

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

// ---------- info panel, histogram, status ----------
const fmtBytes = (n) => (n < 1024 ? `${n} B` : n < 1 << 20 ? `${(n / 1024).toFixed(0)} KB` : `${(n / (1 << 20)).toFixed(1)} MB`);
function rows(dl, pairs) {
  dl.replaceChildren();
  for (const [k, v] of pairs) dl.append(el('dt', '', k), el('dd', '', v));
}
let infoFor = null;
function renderInfo() {
  const it = S.viewing ? S.item || S.list[S.idx] : S.list[S.sel];
  $('#infoName').textContent = it ? it.name : '';
  if (!it) { rows($('#fileRows'), []); rows($('#exifRows'), []); $('#preview').removeAttribute('src'); clearHist(); return; }
  const pos = S.list.indexOf(it);
  rows($('#fileRows'), [
    ...(it.where ? [['Folder', it.where]] : []),
    ['Dimensions', it.width ? `${it.width} × ${it.height}` : '…'],
    ['File size', fmtBytes(it.size)],
    ['Modified', it.lastModified ? new Date(it.lastModified).toLocaleString() : '—'],
    ['Type', it.format?.toUpperCase() || it.file.type || '—'],
    ['Position', `${pos + 1} of ${S.list.length}`],
  ]);
  const ex = formatExif(it.exif || {});
  rows($('#exifRows'), ex.length ? ex : [['', 'No Exif data']]);
  if (!S.viewing) {
    if (it.thumb) $('#preview').src = it.thumb; else $('#preview').removeAttribute('src');
    if (infoFor !== it && it.thumbBlob) { infoFor = it; createImageBitmap(it.thumbBlob).then((b) => { if (infoFor === it) updateHistogram(b); b.close(); }, () => {}); }
    if (!it.thumbBlob) { infoFor = null; clearHist(); }
  }
}
function clearHist() { for (const id of ['#hR', '#hG', '#hB']) $(id).setAttribute('d', ''); }
function updateHistogram(bmp) {
  if (!settings.hist || (S.viewing && !settings.dInfo)) return; // drawer closed: nothing to show
  const s = Math.min(1, 256 / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * s)), Math.max(1, Math.round(bmp.height * s)));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0, c.width, c.height);
  const h = histogram(g.getImageData(0, 0, c.width, c.height).data);
  $('#hR').setAttribute('d', histogramPath(h.r, h.max));
  $('#hG').setAttribute('d', histogramPath(h.g, h.max));
  $('#hB').setAttribute('d', histogramPath(h.b, h.max));
}

const above = (dir) => { const out = []; for (let d = dir; d; d = d.parent) out.unshift(d); return out; }; // from the folder that was opened down to this one
let pathOf = [];
function renderPath(it) { // $ view <folder>/<folder>/<name>: each folder opens (D58, D109)
  const dir = it.dir || S.dir;
  if (pathOf[0] === dir && pathOf[1] === S.dir) return; // drawn at every paint: rebuilt only when it changes
  pathOf = [dir, S.dir];
  $('#dirs').replaceChildren(...above(dir).map((d) => {
    const b = el('button', '', `${d.name}/`);
    b.title = d === S.dir ? 'Back to the grid (T or Esc)' : d === it.dir ? 'Go to this folder (G)' : 'Go to this folder';
    if (d === S.dir) b.id = 'toHome';
    b.onclick = () => { if (d === dir) act.folder(); else { setViewing(false); if (d !== S.dir) openDir(d); } };
    return b;
  }));
}
function updateStatus() {
  const it = S.soft ? S.want : S.item; // the thumbnail is of the image asked for
  const z = S.bmp ? `${Math.round(V.zoomLevel(S.view) * 100)} %` : '—';
  $('#zoomLabel').textContent = z;
  if (!S.viewing) return;
  const text = it ? [it.name, `${S.list.indexOf(it) + 1} / ${S.list.length}`, S.bmp && `${S.bmp.width} × ${S.bmp.height}`].filter(Boolean).join('  ·  ') : '';
  $('#title').textContent = text;
  if (it) renderPath(it);
  const cap = text && `${it.where || ''}${text}  ·  ${z}`;
  if (cap !== lastCap) { // a new image or zoom: name it for a moment (D30)
    lastCap = cap; $('#caption').textContent = cap;
    document.body.classList.toggle('caption', !!cap);
    clearTimeout(capTimer); capTimer = setTimeout(() => document.body.classList.remove('caption'), 1500);
  }
}
let lastCap = '', capTimer = 0;

let toastTimer = 0;
function toast(text, ms = 1400) {
  const t = $('#toast');
  t.textContent = text; t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}

// ---------- actions and keys ----------
const center = () => [S.view.vw / 2, S.view.vh / 2];
const act = {
  next: () => (S.viewing ? show(S.idx + 1, { dir: 1, repeat: S.repeat }) : select(S.sel + 1)),
  prev: () => (S.viewing ? show(S.idx - 1, { dir: -1, repeat: S.repeat }) : select(S.sel - 1)),
  first: () => (S.viewing ? show(0, { dir: 1 }) : select(0)),
  last: () => (S.viewing ? show(S.list.length - 1, { dir: -1 }) : select(S.list.length - 1)),
  skipNext: () => (S.viewing ? show(Math.min(S.list.length - 1, S.idx + 10), { dir: 1, repeat: S.repeat }) : select(S.sel + 10)),
  skipPrev: () => (S.viewing ? show(Math.max(0, S.idx - 10), { dir: -1, repeat: S.repeat }) : select(S.sel - 10)),
  up: () => (S.viewing ? act.zoomIn() : select(vertical(-1))),
  down: () => (S.viewing ? act.zoomOut() : select(vertical(1))),
  enter: () => (S.viewing ? toggleFullscreen() : openViewer(S.sel)),
  escape: () => { if ($('#help').open) return; if (S.viewing) setViewing(false); else if (S.dir?.parent) openDir(S.dir.parent); else if (S.dir) closeFolder(); }, // one level back (D59, D90)
  folder: (it = S.viewing ? S.want || S.item : S.list[S.sel]) => { // the grid of the folder that holds the image, with the image selected (D109)
    if (S.viewing) setViewing(false);
    if (it?.dir) openDir(it.dir, it.name);
  },
  closeFolder: () => { if (S.dir) closeFolder(); }, // the menu's: from any depth, unlike Esc (D103)
  grid: () => (S.viewing ? setViewing(false) : openViewer(S.sel)),
  zoomIn: () => { if (!S.viewing) tileZoom(1.2); else if (S.bmp) { S.view = V.zoomAt(S.view, 1.25, ...center()); draw(true); } },
  zoomOut: () => { if (!S.viewing) tileZoom(1 / 1.2); else if (S.bmp) { S.view = V.zoomAt(S.view, 0.8, ...center()); draw(true); } },
  tileAuto: () => tileZoom(0),
  fit: () => { S.view = V.reset(S.view); draw(true); },
  zoom100: () => { if (S.bmp) { S.view = Math.abs(V.zoomLevel(S.view) - 1) < 1e-9 ? V.reset(S.view) : V.setZoomLevel(S.view, 1, ...center()); draw(true); } },
  panLeft: () => { S.view = V.pan(S.view, 60, 0); draw(true); },
  panRight: () => { S.view = V.pan(S.view, -60, 0); draw(true); },
  panUp: () => { S.view = V.pan(S.view, 0, 60); draw(true); },
  panDown: () => { S.view = V.pan(S.view, 0, -60); draw(true); },
  rotCw: () => rotate(90),
  rotCcw: () => rotate(270),
  // shown = rotate(rot) * flip; a flip on screen turns rotate(rot) into rotate(-rot)
  flip: () => { const it = S.item; if (!it) return; it.flip = !it.flip; it.rot = (360 - it.rot) % 360; reload(it); },
  fullscreen: toggleFullscreen,
  smooth: () => { settings.smooth = !settings.smooth; save(); draw(); toast(settings.smooth ? 'Smooth when magnified' : 'Sharp pixels when magnified'); },
  checker: () => { settings.checker = !settings.checker; save(); draw(); },
  quiet: () => { const q = document.body.classList.toggle('quiet'); if (q) toast('Info hidden · H shows it again'); },
  pin: () => togglePanel('pin'), info: () => togglePanel(S.viewing ? 'dInfo' : 'info'), strip: () => togglePanel('strip'),
  hist: () => togglePanel('hist'), file: () => togglePanel('file'), overview: () => { settings.overview = !settings.overview; save(); draw(); },
  filter: () => { $('#filter').focus(); $('#filter').select(); },
  openDir: pickDir, openFiles: pickFiles,
  help: () => { $('#help').showModal(); if (S.dir || S.viewing) $('#tabAbout').click(); else { $('#tabKeys').click(); $('#keyFind').focus(); } }, // the landing's [?] Shortcuts opens the keys (D79)
};
function rotate(deg) {
  const it = S.item; if (!it) return;
  it.rot = (it.rot + deg) % 360;
  reload(it);
}
function reload(it) {
  const e = S.cache.get(it);
  if (e) { S.cache.delete(it); e.dead = true; } // its bitmap stays on screen until the turned one is ready, then present() closes it
  S.view = V.reset(S.view);
  show(S.list.indexOf(it));
}

// [keys, action, help text, which screen: v (viewer), h (home) or both]
const KEYS = [
  [['ArrowRight'], 'next', 'Next image'], [['ArrowLeft'], 'prev', 'Previous image'],
  [['Home'], 'first', 'First image'], [['End'], 'last', 'Last image'],
  [['PageDown'], 'skipNext', '10 images ahead'], [['PageUp'], 'skipPrev', '10 images back'],
  [['ArrowUp'], 'up', 'Zoom in (grid: row up)'], [['ArrowDown'], 'down', 'Zoom out (grid: row down)'],
  [['+', '='], 'zoomIn', 'Zoom in (grid: larger thumbnails)'], [['-'], 'zoomOut', 'Zoom out (grid: smaller thumbnails)'], [['0'], 'tileAuto', 'Automatic thumbnail size', 'h'],
  [['Ctrl+0'], 'fit', 'Fit to window', 'v'], [['Ctrl+1'], 'zoom100', 'Actual size (100 %)', 'v'],
  [['Ctrl+ArrowLeft', 'Ctrl+ArrowRight', 'Ctrl+ArrowUp', 'Ctrl+ArrowDown'], null, 'Pan', 'v'],
  [['Enter'], 'enter', 'Open image / full screen'], [['Escape'], 'escape', 'Back: image → folder → folder above → start'], [['T'], 'grid', 'Grid ↔ viewer'], [['G'], 'folder', 'Go to the folder of the image'],
  [['R'], 'rotCw', 'Rotate right', 'v'], [['Shift+R'], 'rotCcw', 'Rotate left', 'v'], [['Shift+F'], 'flip', 'Flip horizontally', 'v'],
  [['F'], 'fullscreen', 'Full screen'], [['M'], 'pin', 'Keep the toolbar shown', 'v'], [['I'], 'info', 'Details panel'],
  [['Shift+T'], 'strip', 'Thumbnails: show / hide', 'v'], [['H'], 'quiet', 'Hide all the info (image only)', 'v'], [['Shift+H'], 'hist', 'Histogram'], [['Shift+I'], 'file', 'File info'], [['O'], 'overview', 'Zoom overview', 'v'],
  [['A'], 'smooth', 'Smooth / sharp pixels when magnified', 'v'], [['B'], 'checker', 'Transparency pattern', 'v'],
  [['Ctrl+F'], 'filter', 'Search by name, in the subfolders too'],
  [['Ctrl+O'], 'openFiles', 'Open images'], [['Ctrl+Shift+O'], 'openDir', 'Open folder'],
  [['?', 'F1'], 'help', 'This window'],
];
const PAN = { 'Ctrl+ArrowLeft': 'panLeft', 'Ctrl+ArrowRight': 'panRight', 'Ctrl+ArrowUp': 'panUp', 'Ctrl+ArrowDown': 'panDown' };
const keymap = new Map();
for (const [keys, a, , scope] of KEYS) for (const k of keys) keymap.set(k, [a || PAN[k], scope]);

function combo(e, k = e.key) {
  const key = k.length === 1 ? k.toUpperCase() : k;
  const symbol = k.length === 1 && !/[a-z]/i.test(k); // '+', '?', and the digits of a French keyboard: Shift is part of typing them
  return (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey && !symbol ? 'Shift+' : '') + key;
}
addEventListener('keydown', (e) => {
  const t = e.target;
  if ($('#help').open) return; // the dialog handles its own keys
  const menu = document.querySelector('details.menu[open]');
  if (menu && e.key === 'Escape') { e.preventDefault(); menu.open = false; return; } // Esc closes the menu, nothing else
  const m = (S.viewing || S.dir) && e.altKey && !e.ctrlKey && !e.metaKey && { KeyF: 'File', KeyV: 'View', KeyI: 'Image', KeyH: 'Help' }[e.code];
  if (m) { e.preventDefault(); wake(); const d = $((S.viewing ? '#m' : '#h') + m); d.open = !d.open; return; } // Alt+letter opens a menu (D65, D68)
  if (!S.dir && !S.viewing && !(e.ctrlKey || e.metaKey || e.altKey || e.shiftKey)) { // the landing's [r] [o] [i] (D55)
    const b = { r: '#emptyLast', o: '#emptyDir', i: '#emptyFiles' }[e.key];
    if (b && !$(b).hidden) { e.preventDefault(); $(b).click(); return; }
  }
  if (t.matches?.('input[type=search], input[type=range], select, textarea')) { // fields that use the keys themselves
    if (e.key === 'Escape' || (e.key === 'Enter' && t.id === 'filter')) t.blur();
    return;
  }
  if (e.key === 'Enter' && t.matches?.('button:not(.tile), summary')) return; // Enter presses the button that has the focus (D100); on a tile, the selected one opens
  const digit = !e.shiftKey && /^Digit(\d)$/.exec(e.code)?.[1]; // a French keyboard: the 1 key types & and 0 types à (D86)
  const hit = keymap.get(combo(e)) || (digit && keymap.get(combo(e, digit)));
  if (!hit || (hit[1] === 'v' && !S.viewing) || (hit[1] === 'h' && S.viewing)) return;
  e.preventDefault();
  S.t0 = performance.now();
  S.repeat = e.repeat;
  act[hit[0]]();
  S.repeat = false;
});

document.addEventListener('click', (e) => { if (e.detail && !$('#help').open && !e.target.closest?.('.ctx')) e.target.closest?.('button, summary')?.blur(); }, true); // clicked with the mouse: Enter stays the viewer's. Before the button acts: closing Help gives the focus back
for (const b of document.querySelectorAll('[data-act]')) b.addEventListener('click', () => act[b.dataset.act]());

// help dialog from the same table
// ---------- help: About and Keys (D44); the keyboard and the list come from KEYS ----------
{
  const NAME = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', PageUp: 'PgUp', PageDown: 'PgDn', Escape: 'Esc', '+': '=', '?': '/' };
  const caps = (k) => { // 'Ctrl+Shift+O' -> ['Ctrl', 'Shift', 'O'] as printed on the keyboard
    const parts = k === '+' ? ['+'] : k.split('+'), base = parts.pop();
    return [...parts, ...(base === '?' ? ['Shift'] : []), NAME[base] || base];
  };
  const label = (k) => k.replace(/Arrow(Left|Right|Up|Down)/g, (m) => NAME[m]).replace('PageUp', 'PgUp').replace('PageDown', 'PgDn').replace('Escape', 'Esc');
  const print = (keys) => { // 'Ctrl+← Ctrl+→ Ctrl+↑ Ctrl+↓' -> 'Ctrl+←→↑↓'
    const ls = keys.map(label);
    return ls.length > 1 && ls.every((k) => /^Ctrl\+.$/.test(k)) ? `Ctrl+${ls.map((k) => k.slice(5)).join('')}` : ls.join(' ');
  };
  const rows = KEYS.map(([keys, , text]) => ({ keys: print(keys), text, caps: new Set(keys.flatMap(caps)) }));
  const used = new Set(rows.flatMap((r) => [...r.caps]));
  // a 15-unit main block and the navigation keys beside it; [label, width in key units], '' is a gap
  const F = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => [`F${a + i}`]);
  const MAIN = [
    [['Esc'], ['', 1], ...F(1, 4), ['', 0.5], ...F(5, 8), ['', 0.5], ...F(9, 12)],
    [...'`1234567890-='].map((c) => [c]).concat([['⌫', 2]]),
    [['Tab', 1.5], ...[...'QWERTYUIOP[]'].map((c) => [c]), ['\\', 1.5]],
    [['Caps', 1.75], ...[..."ASDFGHJKL;'"].map((c) => [c]), ['Enter', 2.25]],
    [['Shift', 2.25], ...[...'ZXCVBNM,./'].map((c) => [c]), ['Shift', 2.75]],
    [['Ctrl', 1.5], ['Alt', 1.5], [' ', 9], ['Alt', 1.5], ['Ctrl', 1.5]],
  ];
  const SIDE = [[], [], [['', 1], ['Home'], ['PgUp']], [['', 1], ['End'], ['PgDn']], [['', 1], ['', 1], ['↑']], [['', 1], ['←'], ['↓'], ['→']]];
  const status = $('#kbdStatus'), idle = () => { status.textContent = 'Point at a key to see what it does'; };
  const light = (set) => { for (const k of $('#kbd').querySelectorAll('.key')) k.classList.toggle('hl', set.has(k.textContent)); };
  const box = (tag, cls, ...kids) => { const e = el(tag, cls); e.append(...kids); return e; };
  const key = ([t, w = 1]) => {
    if (!t) { const g = el('span', 'sp'); g.style.setProperty('--w', w); return g; }
    const on = used.has(t), k = el(on ? 'button' : 'span', on ? 'key lit' : 'key', t);
    k.style.setProperty('--w', w);
    if (!on) return k;
    k.type = 'button';
    k.onmouseenter = k.onfocus = () => {
      light(new Set([t]));
      status.replaceChildren(...rows.filter((r) => r.caps.has(t)).flatMap((r, i) => [...(i ? [el('i', '', ' · ')] : []), el('b', '', r.keys), r.text]));
    };
    k.onmouseleave = k.onblur = () => { light(new Set()); idle(); };
    return k;
  };
  const block = (spec, cls) => box('div', cls, ...spec.map((row) => box('div', 'kr2', ...row.map(key))));
  $('#kbd').append(block(MAIN, 'kmain'), block(SIDE, 'kside'));
  $('#keyList').append(...rows.map((r) => {
    const li = box('li', '', el('b', '', r.keys), el('span', '', r.text));
    li.onmouseenter = () => light(r.caps); li.onmouseleave = () => light(new Set());
    return li;
  }));
  const mapUi = (on) => { // the list first; the keyboard map on request (D82)
    $('#helpKeys').classList.toggle('map', on); $('#kbdToggle').setAttribute('aria-expanded', String(on));
    $('#kbdToggle b').textContent = on ? '[m] Hide it' : '[m] Show it';
  };
  $('#kbdToggle').onclick = () => mapUi(!$('#helpKeys').classList.contains('map'));
  const items = [...$('#keyList').children]; // the same order as rows
  $('#keyFind').oninput = (e) => { // search by name or key (D80)
    const q = e.target.value.trim().toLowerCase();
    items.forEach((li, i) => { li.hidden = !!q && !`${rows[i].keys} ${rows[i].text}`.toLowerCase().includes(q); });
    $('#keyNone').hidden = items.some((li) => !li.hidden);
  };
  idle();

  const tabs = [...document.querySelectorAll('#help [role=tab]')];
  const pick = (i, focus) => tabs.forEach((t, j) => {
    t.setAttribute('aria-selected', String(i === j)); t.tabIndex = i === j ? 0 : -1;
    $(`#${t.getAttribute('aria-controls')}`).hidden = i !== j; // shown again, the About session types itself anew
    if (focus && i === j) t.focus();
  });
  tabs.forEach((t, i) => { t.onclick = () => pick(i); });
  $('#help').addEventListener('keydown', (e) => { // the dialog's own keys; Esc closes it (native)
    if (e.ctrlKey || e.altKey || e.metaKey || e.target.id === 'keyFind') return; // typing a search is not a tab key
    const cur = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
    const hot = tabs.findIndex((t) => t.dataset.key === e.key.toLowerCase());
    if (e.key.toLowerCase() === 'm' && !$('#helpKeys').hidden) { e.preventDefault(); $('#kbdToggle').click(); }
    else if (hot >= 0) { e.preventDefault(); pick(hot, true); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); pick((cur + 1) % tabs.length, true); }
  });
}

// ---------- panels and controls ----------
// ---------- installed with the menu bar in the window title bar (D66): Chromium's window controls overlay ----------
const wco = matchMedia('(display-mode: window-controls-overlay)');
const wcoUi = () => document.body.classList.toggle('wco', wco.matches);
wco.addEventListener('change', wcoUi); wcoUi();
// ---------- the menu bar (D65): each item shows its key from KEYS; View shows what is on; one menu open at a time ----------
const keyOf = (a) => KEYS.find((r) => r[1] === a)?.[0][0].replace(/Arrow(Left|Right|Up|Down)/, (_, d) => ({ Left: '←', Right: '→', Up: '↑', Down: '↓' })[d]).replace('Escape', 'Esc');
for (const b of document.querySelectorAll('.menus .pop [data-act]')) if (keyOf(b.dataset.act)) b.append(el('kbd', '', keyOf(b.dataset.act)));
function checkMenu() {
  const on = { pin: settings.pin, strip: settings.strip, info: S.viewing ? settings.dInfo : settings.info, overview: settings.overview, hist: settings.hist };
  for (const b of document.querySelectorAll('.menus [role=menuitemcheckbox]')) b.setAttribute('aria-checked', String(!!on[b.dataset.act]));
}
for (const d of document.querySelectorAll('.menus details.menu')) {
  d.addEventListener('toggle', () => { if (!d.open) return; checkMenu(); for (const o of document.querySelectorAll('.menus details.menu[open]')) if (o !== d) o.open = false; });
  const sum = d.querySelector('summary');
  sum.addEventListener('pointerenter', () => { if (!d.open && $('.menus details.menu[open]')) { d.open = true; d.pointedAt = performance.now(); } }); // a menu bar: pointing moves between open menus
  sum.addEventListener('click', (e) => { if (performance.now() - (d.pointedAt || 0) < 500) e.preventDefault(); }); // the click that came with it must not close it again
}
function togglePanel(name) { settings[name] = !settings[name]; save(); panelUi(); if (name === 'strip') renderStrip(true); }
function panelUi() {
  const b = document.body.classList;
  b.toggle('no-info', !settings.info); b.toggle('pinned', settings.pin); b.toggle('no-strip', !settings.strip);
  b.toggle('no-hist', !settings.hist); b.toggle('no-file', !settings.file);
  b.toggle('drawer-info', settings.dInfo);
  checkMenu();
  if (S.viewing && S.bmp) updateHistogram(S.bmp);
  else infoFor = null; // the grid: the selected image's again, not the last one viewed (D103)
  renderInfo();
}

$('#keepZoom').value = settings.keepZoom;
$('#keepZoom').onchange = (e) => { settings.keepZoom = e.target.value; save(); e.target.blur(); updateStatus(); };
// one sort menu: key and direction together (D38)
$('#sort').value = settings.sort === 'random' ? 'random' : `${settings.sort}-${settings.desc ? 'desc' : 'asc'}`;
$('#sort').onchange = (e) => {
  const [sort, dir] = e.target.value.split('-');
  settings.sort = sort; settings.desc = dir === 'desc';
  if (sort === 'random') S.seed = (Math.random() * 1e9) | 0;
  save(); applyList(); e.target.blur();
};
$('#sizeSel').onchange = (e) => { S.sizeFilter = e.target.value; applyList(); e.target.blur(); };
// the ⋯ and Open menus (<details>): a click outside, or on one of their buttons, closes them
document.addEventListener('click', (e) => { for (const d of document.querySelectorAll('details.menu[open]')) if (!d.contains(e.target) || e.target.closest('.pop button')) d.open = false; });
$('#group').checked = settings.group;
$('#group').onchange = (e) => { settings.group = e.target.checked; save(); applyList(); };
$('#allDirs').checked = settings.allDirs;
$('#allDirs').onchange = (e) => {
  settings.allDirs = e.target.checked; save();
  pictures.length = 0;
  for (const d of S.dirs) Object.assign(d, { card: null, has: undefined, first: null, seen: false, drawn: false }); // the first image may be another one
  const token = S.load; checkDirs(S.dirs, () => token !== S.load);
  if (S.tree) { dropTree(); walkTree(); } // hidden folders are searched only when shown
  applyList(); renderSide();
};
$('#tile').value = settings.tile;
let thumbWas = 0;
function tileUi() { // the selected image, if in view, stays where it is while the rows change
  const home = $('#home'), t = S.list[S.sel]?.tile, h = home.getBoundingClientRect(), r = t?.getBoundingClientRect();
  const seen = r?.height && r.bottom > h.top && r.top < h.bottom;
  document.documentElement.style.setProperty('--tile', `${tilePx()}px`);
  if (seen) home.scrollTop += t.getBoundingClientRect().top - r.top;
  if (thumbMax() > thumbWas && thumbWas) for (const it of S.all.concat(S.found)) if (it.tile) { io.unobserve(it.tile); io.observe(it.tile); } // those in view get sharper thumbnails
  thumbWas = thumbMax();
}
addEventListener('resize', tileUi);
function tileZoom(f) { // + and - on the grid, within the slider's range; 0: back to automatic (D85)
  if (!S.list.length) return;
  $('#tile').value = f ? settings.tile * f : DEFAULTS.tile; // the slider rounds and limits it
  settings.tile = +$('#tile').value; save(); tileUi();
}
$('#tile').oninput = (e) => { settings.tile = +e.target.value; save(); tileUi(); };
$('#tile').onpointerup = (e) => e.target.blur(); // a mouse drag should not keep the keys
tileUi(); panelUi(); updateStatus();
reopenLast();

// ---------- right click (D111): what can be done with a photo, a subfolder or the page ----------
async function copyImage(it) { // as shown: turned and flipped
  toast('Copying the image…', 20000);
  const png = async () => {
    let b = await decode(it.file); if (it.rot || it.flip) b = await transform(b, it.rot, it.flip);
    const c = new OffscreenCanvas(b.width, b.height); c.getContext('2d').drawImage(b, 0, 0); b.close();
    return c.convertToBlob({ type: 'image/png' });
  };
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]); toast('Image copied'); } catch { toast(`Can't copy ${it.name}`, 3000); }
}
const copyText = (text) => navigator.clipboard.writeText(text).then(() => toast(`Copied: ${text}`), () => toast("Can't copy", 3000));
function saveCopy(it) { // the file as it is on disk
  const a = el('a'); a.href = URL.createObjectURL(it.file); a.download = it.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function menuRows({ it, dir, shown }) { // shown: it is the photo in the viewer
  const row = (label, a, on) => ({ label, key: keyOf(a), run: () => act[a](), on }), sub = (label, ...kids) => ({ label, kids });
  const groups = (...gs) => gs.filter((g) => g.length).flatMap((g, i) => (i ? ['-', ...g] : g));
  const s = settings, sort = $('#sort'), full = row('Full screen', 'fullscreen');
  const copy = it && [sub('Copy', { label: 'Copy image', run: () => copyImage(it) }, { label: 'Copy name', run: () => copyText(it.name) }, { label: 'Copy path', run: () => copyText(`${above(it.dir || S.dir).map((d) => d.name).join('/')}/${it.name}`) }), { label: 'Save a copy', run: () => saveCopy(it) }];
  const go = it?.dir ? [{ label: 'Go to its folder', key: keyOf('folder'), run: () => act.folder(it) }] : [];
  const views = S.viewing ? sub('Show', row('Details', 'info', s.dInfo), row('Histogram', 'hist', s.hist), row('Thumbnails', 'strip', s.strip), row('Overview', 'overview', s.overview), row('Image only', 'quiet', document.body.classList.contains('quiet')), '-', full)
    : sub('Show', row('Details', 'info', s.info), row('Histogram', 'hist', s.hist), { label: 'Group by size', on: s.group, run: () => $('#group').click() }, { label: 'Hidden and empty folders', on: s.allDirs, run: () => $('#allDirs').click() }, '-', full);
  if (shown) return groups([row('Next', 'next'), row('Previous', 'prev'), row('Back to the grid', 'grid'), ...go],
    [sub('Zoom', row('Fit to window', 'fit'), row('Actual size', 'zoom100'), row('Zoom in', 'zoomIn'), row('Zoom out', 'zoomOut')), sub('Turn', row('Rotate right', 'rotCw'), row('Rotate left', 'rotCcw'), row('Flip', 'flip')), views], copy);
  if (S.viewing) return groups([{ label: 'Open', run: () => { const i = S.list.indexOf(it); if (i >= 0) show(i); } }, ...go], [views], copy); // a thumbnail of the bar
  const list = [sub('Sort', ...[...sort.options].map((o) => ({ label: o.text, on: o.value === sort.value, run: () => { sort.value = o.value; sort.dispatchEvent(new Event('change')); } }))), sub('Thumbnails', row('Larger', 'zoomIn'), row('Smaller', 'zoomOut'), row('Automatic size', 'tileAuto')), views];
  if (it) return groups([{ label: 'Open', key: 'Enter', run: () => openViewer(S.list.indexOf(it)) }, ...go], copy, list);
  if (dir) return groups([{ label: 'Open', key: 'Enter', run: () => openDir(dir) }, { label: 'Copy name', run: () => copyText(dir.name) }], list);
  return groups([...(S.dir.parent ? [{ label: 'Folder above', key: 'Esc', run: () => openDir(S.dir.parent) }] : []), row('Search', 'filter')], list, [row('Open a folder…', 'openDir'), row('Open images…', 'openFiles')]);
}
addEventListener('contextmenu', (e) => {
  const mouse = e.button === 2, t = e.target;
  if (e.defaultPrevented || !S.dir || $('#help').open || (e.shiftKey && mouse)) return; // Shift: the browser's own menu
  const el = t.closest('.tile, .thumb, .sub') || (!mouse && !S.viewing && t === document.body ? S.list[S.sel]?.tile : null); // the Menu key without focus: the selected image
  if (!el && !t.closest('#home, #stageWrap') && t !== document.body) return; // text and fields keep the browser's
  e.preventDefault();
  const shown = S.viewing && !el, it = shown ? S.want || S.item : el?.item, dir = el?.folder;
  if (it && !S.viewing) select(S.list.indexOf(it), false);
  const r = (el || (S.viewing ? stage : $('#home'))).getBoundingClientRect(), at = mouse || e.clientX || e.clientY ? [e.clientX, e.clientY] : [r.left + 20, r.top + 20];
  openMenu(...at, it ? [it.name, [it.where, sizeKey(it), fmtBytes(it.size)].filter(Boolean).join(' · ')] : dir ? [`${dir.name}/`, ''] : null, menuRows({ it, dir, shown }));
});

// ---------- installable app ----------
let installEvt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('#install').hidden = $('#emptyInstall').hidden = false; });
$('#install').onclick = $('#emptyInstall').onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#install').hidden = $('#emptyInstall').hidden = true; };
// ---------- versions (D32): checked on every open, installed whole in the background, applied when the user agrees ----------
{ // the version links to its commit; a local copy is 'dev'
  const hash = VERSION.split('-')[1];
  if (hash) { const a = el('a', 'mono', pretty(VERSION)); a.href = `https://github.com/nkarasiak/nonomacs/commit/${hash}`; a.target = '_blank'; a.rel = 'noopener'; $('#version').replaceChildren(a); }
  else $('#version').textContent = pretty(VERSION);
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  let restarting = false;
  const versionOf = (w) => new Promise((ok) => { const c = new MessageChannel(); c.port1.onmessage = (e) => ok(e.data); w.postMessage('version', [c.port2]); setTimeout(() => ok(''), 1000); });
  const offer = async (w) => {
    if (!navigator.serviceWorker.controller) return; // first install: nothing to replace
    const v = await versionOf(w);
    ask(`nonomacs ${v ? pretty(v) : 'update'} is ready. Restart now?`, 'Restart', async () => { restarting = true; w.postMessage('restart'); }, $('#update'));
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (restarting) location.reload(); });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    if (reg.waiting) offer(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); }); });
    addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); }); // back to an app left open
  }).catch(() => {});
}

renderSide();

// for the browser test (tests/e2e.mjs) and the console
window.nonomacs = { S, V, settings, openFiles, openDir, fromFiles, show, makeFit };
