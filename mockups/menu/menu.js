// Prototype: three right-click menus over the real app (same address, in a frame). Not part of the app.
const frame = document.querySelector('#app'), hint = document.querySelector('#hint');
const HINTS = { a: 'Right-click a photo, a folder or the empty page: only what fits what you point at.', b: 'Everything, in groups: point at ▸ to open a submenu.', c: 'Right-click, then type: “rot”, “copy”, “sort”… Arrows and Enter also work.' };
let v = ['a', 'b', 'c'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'a';
const tabs = [...document.querySelectorAll('[data-v]')];
const pick = (x) => { v = x; history.replaceState(null, '', `#${x}`); for (const t of tabs) t.setAttribute('aria-selected', String(t.dataset.v === x)); hint.textContent = HINTS[x]; close(); };
let win, doc, app, menu = null, close = () => {};
for (const t of tabs) t.onclick = () => pick(t.dataset.v);
pick(v);

const start = async () => {
  win = frame.contentWindow; doc = frame.contentDocument;
  while (!win.nonomacs) await new Promise((r) => setTimeout(r, 30));
  app = win.nonomacs;
  const st = doc.createElement('style'); st.textContent = CSS; doc.head.append(st);
  win.addEventListener('contextmenu', open, true);
  win.addEventListener('pointerdown', (e) => { if (menu && !e.target.closest?.('.ctx')) close(); }, true);
  win.addEventListener('keydown', keys, true); win.addEventListener('wheel', (e) => { if (!e.target.closest?.('.ctx')) close(); }, true); win.addEventListener('blur', () => close());
  if (!app.S.dir) sample();
};
if (frame.contentWindow?.nonomacs) start(); else frame.addEventListener('load', start, { once: true });

const CSS = `
.ctx { position: fixed; z-index: 50; width: max-content; min-width: 210px; max-width: 340px; padding: 4px 0; background: #1F1F23; border: 1px solid var(--line2); color: var(--text); font: 13px/1.5 var(--mono); }
.ctx button { display: flex; align-items: center; gap: 24px; width: 100%; padding: 5px 14px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.ctx button.on, .ctx button:focus-visible { background: #3F3F46; outline: 0; }
.ctx kbd { margin-left: auto; font: inherit; color: var(--muted); }
.ctx hr { margin: 4px 0; border: 0; border-top: 1px solid var(--line2); }
.ctx .head { padding: 4px 14px 6px; border-bottom: 1px solid var(--line2); margin-bottom: 4px; color: var(--accent-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ctx .head small { display: block; color: var(--muted); font-size: 11px; }
.ctx .ck { width: 1ch; margin-right: -14px; color: var(--accent-text); }
.ctx .find { display: flex; gap: 8px; padding: 5px 14px 8px; border-bottom: 1px solid var(--line2); margin-bottom: 4px; } .ctx .find i { color: var(--accent); font-style: normal; }
.ctx .find input { flex: 1; min-width: 0; border: 0; outline: 0; background: none; color: var(--text); font: inherit; padding: 0; }
.ctx.c { width: 330px; } .ctx .list { max-height: 296px; overflow: auto; } .ctx .none { padding: 5px 14px; color: var(--muted); }
.ctx .grp { color: var(--muted); margin-left: auto; } .ctx .grp + kbd { margin-left: 0; }`;

// ---------- a folder to try with, until another one is opened ----------
async function sample() {
  const photo = async (h, seed) => { const c = new OffscreenCanvas(1500, 1000), g = c.getContext('2d'), s = g.createLinearGradient(0, 0, 0, 700); s.addColorStop(0, `hsl(${h} 45% 28%)`); s.addColorStop(1, `hsl(${h + 40} 70% 72%)`); g.fillStyle = s; g.fillRect(0, 0, 1500, 1000); g.fillStyle = '#FFE9C4'; g.beginPath(); g.arc(900 + seed * 60 % 400, 300, 70, 0, 7); g.fill(); for (let l = 0; l < 3; l++) { g.fillStyle = `hsl(${h + 200} 25% ${40 - l * 11}%)`; g.beginPath(); g.moveTo(0, 1000); for (let x = 0; x <= 1500; x += 50) g.lineTo(x, 620 + l * 110 + Math.sin(x / (130 - l * 20) + seed + l) * 60 + Math.sin(x / 47 + seed * 3) * 18); g.lineTo(1500, 1000); g.fill(); } return c.convertToBlob({ type: 'image/jpeg', quality: 0.9 }); };
  const files = (names, h) => Promise.all(names.map(async (n, i) => new win.File([await photo(h + i * 37, i + h)], n, { type: 'image/jpeg', lastModified: Date.now() - i * 864e5 * 9 })));
  const dir = (name, parent, fs, kids = []) => { const d = { name, parent, list: async () => ({ files: fs, dirs: d.kids }) }; d.kids = kids.map((k) => dir(k[0], d, k[1], k[2])); return d; };
  const [top, rome, day, nor] = await Promise.all([files(['harbour.jpg', 'morning.jpg', 'hills.jpg', 'lake.jpg', 'evening.jpg', 'dunes.jpg'], 10), files(['forum.jpg', 'river.jpg'], 80), files(['beach.jpg', 'sunset.jpg', 'pines.jpg'], 190), files(['fjord.jpg', 'cabin.jpg'], 250)]);
  if (!app.S.dir) app.openDir(dir('Photos', null, top, [['Norway', nor], ['Rome', rome, [['Day 1', day]]]]));
}

// ---------- what can be done ----------
const press = (a) => doc.querySelector(`[data-act="${a}"]`)?.click();
const set = (id, val) => { const s = doc.querySelector(id); s.value = val; s.dispatchEvent(new win.Event('change')); };
const say = (t) => { const x = doc.querySelector('#toast'); x.textContent = t; x.classList.add('on'); setTimeout(() => x.classList.remove('on'), 1600); };
const copyText = (t, what) => win.navigator.clipboard.writeText(t).then(() => say(`${what} copied`), () => say('The browser refused the copy'));
const copyImage = async (it) => { try { await win.navigator.clipboard.write([new win.ClipboardItem({ 'image/png': (async () => { const b = await createImageBitmap(it.file), c = new OffscreenCanvas(b.width, b.height); c.getContext('2d').drawImage(b, 0, 0); return c.convertToBlob({ type: 'image/png' }); })() })]); say('Image copied'); } catch { say('The browser refused the copy'); } };
const saveCopy = (it) => { const a = doc.createElement('a'); a.href = URL.createObjectURL(it.file); a.download = it.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); say(`${it.name} saved to your downloads`); };
const pathTo = (it) => { const out = []; for (let d = it.dir || app.S.dir; d; d = d.parent) out.unshift(d.name); return `${out.join('/')}/${it.name}`; };
const slide = (d) => { const s = doc.querySelector('#tile'); s.value = d ? +s.value * d : 160; s.dispatchEvent(new win.Event('input')); };

function target(e) {
  const S = app.S, tile = e.target.closest('.tile, .thumb'), card = e.target.closest('.sub');
  if (S.viewing && !tile) return { kind: 'view', it: S.item || S.list[S.idx] };
  if (tile) return { kind: S.viewing ? 'view' : 'photo', it: tile.item, el: tile };
  if (card) return { kind: 'folder', dir: card.folder, el: card };
  return { kind: S.dir ? 'page' : 'start' };
}
// [label, action, key, group, checked]
function actions(t) {
  const S = app.S, s = app.settings, it = t.it, view = t.kind === 'view', o = {};
  const sort = doc.querySelector('#sort').value;
  o.go = !it?.dir ? [] : [['Go to its folder', () => { if (!view) t.el.dispatchEvent(new win.PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' })); press('folder'); }, 'G', 'Go']];
  o.open = it && !view ? [['Open', () => t.el.click(), 'Enter', 'Go']] : t.dir ? [['Open', () => t.el.click(), 'Enter', 'Go']] : [];
  o.copy = it ? [['Copy image', () => copyImage(it), '', 'Copy'], ['Copy name', () => copyText(it.name, 'Name'), '', 'Copy'], ['Copy path', () => copyText(pathTo(it), 'Path'), '', 'Copy']] : t.dir ? [['Copy name', () => copyText(t.dir.name, 'Name'), '', 'Copy']] : [];
  o.save = it ? [['Save a copy…', () => saveCopy(it), '', 'File']] : [];
  o.zoom = view ? [['Fit to window', () => press('fit'), 'Ctrl+0', 'Zoom'], ['Actual size', () => press('zoom100'), 'Ctrl+1', 'Zoom'], ['Zoom in', () => press('zoomIn'), '+', 'Zoom'], ['Zoom out', () => press('zoomOut'), '-', 'Zoom']] : [];
  o.turn = view ? [['Rotate right', () => press('rotCw'), 'R', 'Turn'], ['Rotate left', () => press('rotCcw'), 'Shift+R', 'Turn'], ['Flip', () => press('flip'), 'Shift+F', 'Turn']] : [];
  o.step = view ? [['Next photo', () => press('next'), '→', 'Go'], ['Previous photo', () => press('prev'), '←', 'Go'], ['Back to the grid', () => press('grid'), 'Esc', 'Go']] : [];
  o.show = [['Details', () => press('info'), 'I', 'Show', view ? s.dInfo : s.info], ['Histogram', () => press('hist'), 'Shift+H', 'Show', s.hist], ...(view ? [['Thumbnails', () => press('strip'), 'Shift+T', 'Show', s.strip], ['Image only', () => press('quiet'), 'H', 'Show']] : []), ['Full screen', () => press('fullscreen'), 'F', 'Show']];
  o.sort = view || !S.dir ? [] : [['Newest first', 'date-desc'], ['Oldest first', 'date-asc'], ['Name A–Z', 'name-asc'], ['Name Z–A', 'name-desc'], ['Largest file first', 'size-desc'], ['Random', 'random']].map(([l, x]) => [l, () => set('#sort', x), '', 'Sort', sort === x]);
  o.size = view || !S.dir ? [] : [['Larger thumbnails', () => slide(1.25), '+', 'Size'], ['Smaller thumbnails', () => slide(0.8), '-', 'Size'], ['Automatic size', () => slide(0), '0', 'Size']];
  o.list = view || !S.dir ? [] : [['Group by size', () => doc.querySelector('#group').click(), '', 'Show', s.group], ['Hidden and empty folders', () => doc.querySelector('#allDirs').click(), '', 'Show', s.allDirs]];
  o.file = [['Open a folder…', () => press('openDir'), 'Ctrl+Shift+O', 'File'], ['Open images…', () => press('openFiles'), 'Ctrl+O', 'File']];
  o.up = !view && S.dir?.parent ? [['Folder above', () => app.openDir(S.dir.parent), 'Esc', 'Go']] : [];
  o.find = !view && S.dir ? [['Search…', () => { const f = doc.querySelector('#filter'); f.focus(); }, 'Ctrl+F', 'Go']] : [];
  return o;
}
const row = ([label, run, key, , on]) => ({ label, run, key, on });
const rule = (...groups) => groups.map((g) => g.filter(Boolean)).filter((g) => g.length).flatMap((g, i) => (i ? ['-', ...g] : g));
function layout(t) { // the rows of A and B
  const o = actions(t), r = (g) => g.map(row), sub = (label, ...g) => { const kids = rule(...g.map(r)); return kids.length ? { label, kids } : null; };
  if (v === 'a') return t.kind === 'photo' ? rule(r([...o.open, ...o.go]), r([o.copy[0], ...o.save])) : t.kind === 'view' ? rule(r([o.zoom[0], o.zoom[1], o.turn[0]]), r([o.copy[0], ...o.save]), r(o.go.length ? o.go : o.step.slice(2))) : t.kind === 'folder' ? r([...o.open, ...o.copy]) : rule(r([...o.up, ...o.find]), r(o.sort.slice(0, 1).concat(o.sort.slice(2, 3))), r(o.file.slice(0, 1)));
  if (t.kind === 'folder') return rule(r(o.open), r(o.copy), [sub('Sort', o.sort), sub('Show', o.list, o.show)]);
  if (t.kind === 'photo') return rule(r([...o.open, ...o.go]), [sub('Copy', o.copy), ...r(o.save)], [sub('Sort', o.sort), sub('Thumbnails', o.size), sub('Show', o.show, o.list)]);
  if (t.kind === 'view') return rule(r([...o.step, ...o.go]), [sub('Zoom', o.zoom), sub('Turn', o.turn), sub('Show', o.show)], [sub('Copy', o.copy), ...r(o.save)]);
  return rule(r([...o.up, ...o.find]), [sub('Sort', o.sort), sub('Thumbnails', o.size), sub('Show', o.show, o.list)], r(o.file));
}

// ---------- drawing ----------
const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
function place(m, x, y, left) { doc.body.append(m); const r = m.getBoundingClientRect(); m.style.left = `${Math.max(4, x + r.width > win.innerWidth - 4 ? (left ?? x) - r.width : x)}px`; m.style.top = `${Math.max(4, Math.min(y, win.innerHeight - r.height - 4))}px`; }
function light(b) { for (const x of b.closest('.ctx').querySelectorAll('button.on')) x.classList.remove('on'); b.classList.add('on'); b.scrollIntoView({ block: 'nearest' }); }
function button(r, group) {
  const b = el('button'); b.setAttribute('role', 'menuitem'); if (r.on) b.append(el('span', 'ck', '✓'));
  b.append(el('span', '', r.label)); if (group) b.append(el('span', 'grp', group)); b.append(el('kbd', '', r.kids ? '▸' : r.key || ''));
  b.onpointermove = () => { if (!b.classList.contains('on')) { light(b); openSub(b, r); } };
  b.onclick = () => { if (r.kids) { openSub(b, r, true); return; } close(); r.run(); };
  b.row = r; return b;
}
let subMenu = null;
function openSub(b, r, focus) {
  if (b.closest('.ctx') === subMenu) return;
  subMenu?.remove(); subMenu = null; if (!r.kids) return;
  subMenu = el('div', 'ctx'); subMenu.append(...r.kids.map((k) => (k === '-' ? el('hr') : button(k))));
  const q = b.getBoundingClientRect(); place(subMenu, q.right, q.top - 5, q.left); if (focus) light(subMenu.querySelector('button'));
}
function open(e) {
  if (e.target.closest('input, .ctx') || doc.querySelector('dialog[open]')) return;
  e.preventDefault(); close();
  const t = target(e); if (t.el?.matches('.tile')) t.el.dispatchEvent(new win.PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }));
  menu = el('div', `ctx ${v}`); menu.setAttribute('role', 'menu');
  if (v !== 'a' && (t.it || t.dir)) { const h = el('div', 'head', t.it?.name || `${t.dir.name}/`); if (t.it) h.append(el('small', '', [t.it.where, t.it.width && `${t.it.width} × ${t.it.height}`, `${Math.max(1, Math.round(t.it.size / 1024))} KB`].filter(Boolean).join(' · '))); menu.append(h); }
  if (v === 'c') palette(t); else menu.append(...layout(t).map((r) => (r === '-' ? el('hr') : button(r))));
  close = () => { subMenu?.remove(); subMenu = null; menu?.remove(); menu = null; close = () => {}; };
  place(menu, e.clientX, e.clientY); menu.querySelector('input')?.focus();
}
function palette(t) {
  const o = actions(t), all = ['open', 'go', 'copy', 'save', 'zoom', 'turn', 'step', 'up', 'find', 'sort', 'size', 'show', 'list', 'file'].flatMap((k) => o[k]);
  const f = el('label', 'find'), i = el('input'), list = el('div', 'list'); i.placeholder = 'type to find an action'; i.setAttribute('aria-label', 'Find an action'); f.append(el('i', '', '>'), i); menu.append(f, list);
  const fill = () => { const ws = i.value.toLowerCase().split(/\s+/).filter(Boolean), hits = all.filter((a) => ws.every((w) => `${a[3]} ${a[0]}`.toLowerCase().includes(w))); list.replaceChildren(...hits.map((a) => button(row(a), a[3]))); if (hits.length) list.firstChild.classList.add('on'); else list.append(el('div', 'none', 'No such action')); };
  i.oninput = fill; fill();
}
function keys(e) {
  if (!menu) return;
  const m = subMenu?.querySelector('.on') ? subMenu : menu, bs = [...m.querySelectorAll('button')], at = bs.findIndex((b) => b.classList.contains('on'));
  const typing = v === 'c' && !['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Tab'].includes(e.key);
  e.stopImmediatePropagation(); if (typing) return; e.preventDefault();
  if (e.key === 'Escape') close();
  else if (e.key === 'ArrowDown' && bs.length) light(bs[(at + 1) % bs.length]);
  else if (e.key === 'ArrowUp' && bs.length) light(bs[(at - 1 + bs.length) % bs.length]);
  else if (e.key === 'ArrowRight' && bs[at]?.row.kids) openSub(bs[at], bs[at].row, true);
  else if (e.key === 'ArrowLeft' && m === subMenu) { subMenu.remove(); subMenu = null; }
  else if (e.key === 'Enter' && at >= 0) bs[at].click();
}
