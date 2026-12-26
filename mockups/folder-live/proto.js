// Prototype only (D83): the folder page three ways, on sample photos or a folder of yours. Saves nothing, uploads nothing.
import { IMAGE_RE, dateLabel } from '../../src/folder.js';
const $ = (q) => document.querySelector(q);
const MAX_OWN = 300, THUMB = 640; // shortcut: the first 300 photos of a folder, the real app has no limit
const HINT = {
  a: 'Thumbnails grow with the window. Try + and − (0 = automatic), the arrows, Enter to open, Esc to come back.',
  b: 'Point at a photo, or use the arrows: the large preview follows. Drag the line to resize it. Enter opens.',
  c: 'The scrollbar is a date rail: click or drag it to jump. + and − change the size. Enter opens.',
};
let v = 'a', items = [], sel = 0, factor = 1, gen = 0, bigUrl = null;

// ---------- sample photos: drawn scenes, sharp at any size ----------
function samples() {
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const R = [[3, 2], [3, 2], [3, 2], [4, 3], [2, 3], [2, 3], [16, 9], [1, 1], [3, 4]], out = [];
  let t = Date.now() - 36e5;
  for (let i = 0; i < 180; i++) {
    const [a, b] = R[(rnd() * R.length) | 0], W = 300 * Math.sqrt(a / b), H = 300 / Math.sqrt(a / b), h = (rnd() * 360) | 0;
    const ridge = (y, amp, col) => { let d = `M0 ${H}`; for (let x = 0; x <= W + 20; x += 20) d += `L${x} ${(H * y - rnd() * H * amp).toFixed(1)}`; return `<path d="${d}V${H}Z" fill="${col}"/>`; };
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}" width="${a * 1000}" height="${b * 1000}"><linearGradient id="g" x2="0" y2="1"><stop stop-color="hsl(${h} 45% 28%)"/><stop offset=".7" stop-color="hsl(${h + 40} 70% 70%)"/></linearGradient><rect width="100%" height="100%" fill="url(#g)"/><circle cx="${(W * (0.2 + rnd() * 0.6)).toFixed(1)}" cy="${(H * (0.2 + rnd() * 0.25)).toFixed(1)}" r="${(14 + rnd() * 12).toFixed(1)}" fill="#FFE9C4"/>${ridge(0.68, 0.24, `hsl(${h + 200} 25% 42%)`)}${ridge(0.82, 0.16, `hsl(${h + 200} 28% 28%)`)}${ridge(0.96, 0.12, `hsl(${h + 200} 32% 15%)`)}</svg>`;
    const src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    out.push({ name: `IMG_${3180 - i}.jpg`, time: t, w: a * 1000, h: b * 1000, thumb: src, full: src });
    t -= i % 9 === 8 ? (3 + rnd() * 45) * 864e5 : rnd() * 4 * 36e5; // outings, weeks apart
  }
  return out;
}

// ---------- the grid: rows that fill the width, each photo at its own proportions, as the app ----------
function build() {
  const secs = new Map();
  items.forEach((it, i) => { const l = dateLabel(it.time); if (!secs.has(l)) secs.set(l, []); secs.get(l).push(i); });
  $('#grid').replaceChildren(...[...secs].map(([label, ids]) => {
    const s = document.createElement('section'), h = document.createElement('h3'), n = document.createElement('span'), box = document.createElement('div');
    n.textContent = `${ids.length} image${ids.length > 1 ? 's' : ''}`; h.append(label, n); box.className = 'tiles'; s.dataset.time = items[ids[0]].time; s.dataset.label = label;
    for (const i of ids) {
      const it = items[i], b = document.createElement('button'), img = document.createElement('img'), c = document.createElement('span');
      b.className = 'tile'; b.dataset.i = i; b.style.setProperty('--ar', it.w / it.h); img.alt = ''; img.decoding = 'async'; if (it.thumb) img.src = it.thumb; c.textContent = it.name;
      b.append(img, c); box.append(b); it.tile = b;
    }
    s.append(h, box); return s;
  }));
  select(Math.min(sel, items.length - 1), false); rail();
}
function select(i, scroll = true) {
  if (!items[i]) return;
  items[sel]?.tile?.classList.remove('sel'); sel = i;
  const it = items[i]; it.tile.classList.add('sel'); it.tile.focus({ preventScroll: true });
  if (scroll) it.tile.scrollIntoView({ block: 'nearest' });
  $('#name').textContent = it.name; $('#facts').replaceChildren(...[['Size', `${it.w} × ${it.h}`], ['Date', new Date(it.time).toLocaleDateString()], ['Position', `${i + 1} of ${items.length}`]].flatMap(([k, x]) => { const a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = x; return [a, b]; }));
  $('#big').src = full(it);
  if ($('#view').open) { $('#full').src = $('#big').src; $('#cap').textContent = `${it.name} · ${i + 1} / ${items.length} · ${it.w} × ${it.h}`; }
}
function full(it) { // one original at a time: only the selected photo is decoded at full size
  if (it.full) return it.full;
  if (bigUrl) URL.revokeObjectURL(bigUrl);
  return (bigUrl = URL.createObjectURL(it.file));
}
function vertical(d) { // the photo above or below, nearest in x
  const r = items[sel].tile.getBoundingClientRect(), x = r.left + r.width / 2; let best = -1, row = null, dx = Infinity;
  for (let i = sel + d; items[i]; i += d) {
    const q = items[i].tile.getBoundingClientRect();
    if (Math.abs(q.top - r.top) < 2) continue;
    if (row === null) row = q.top; else if (Math.abs(q.top - row) > 2) break;
    const e = Math.abs(q.left + q.width / 2 - x); if (e < dx) { dx = e; best = i; }
  }
  if (best >= 0) select(best);
}

// ---------- thumbnail size: automatic from the window, times the user's factor ----------
function size() {
  const auto = v === 'b' ? 160 : Math.min(300, Math.max(160, innerWidth * 0.08));
  const px = Math.round(Math.min(480, Math.max(72, auto * factor)));
  document.documentElement.style.setProperty('--tile', `${px}px`); $('#px').textContent = `${px} px`;
}
function keep(change) { // the selected photo, if in view, stays where it is while the rows change
  const h = $('#home').getBoundingClientRect(), t = items[sel]?.tile, r = t?.getBoundingClientRect(), seen = r && r.bottom > h.top && r.top < h.bottom;
  change(); if (seen) $('#home').scrollTop += t.getBoundingClientRect().top - r.top;
  rail();
}
const zoom = (f) => keep(() => { factor = f ? Math.min(3, Math.max(0.45, factor * f)) : 1; size(); });
function mode(x) {
  v = x; document.body.classList.remove('va', 'vb', 'vc'); document.body.classList.add(`v${x}`);
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.v === x));
  $('#hint').textContent = HINT[x]; history.replaceState(null, '', `#${x}`); keep(size);
}

// ---------- C: the date rail; a date sits where its photos are in the scroll ----------
const home = $('#home'), spot = (y) => y / Math.max(1, home.scrollHeight) * $('#rail').clientHeight;
function rail() {
  if (v !== 'c') return;
  const out = []; let last = -99, year = null;
  for (const s of document.querySelectorAll('#grid section')) {
    const y = Math.max(10, spot(s.offsetTop)), i = document.createElement('i'), d = new Date(+s.dataset.time); i.style.top = `${y}px`; out.push(i);
    if (y - last < 17) continue; // no room: the tick alone
    const t = document.createElement('span'), ny = d.getFullYear() !== year; year = d.getFullYear();
    t.textContent = /\d/.test(s.dataset.label) ? d.toLocaleDateString(undefined, ny ? { month: 'short', year: 'numeric' } : { month: 'short' }) : s.dataset.label;
    t.className = ny ? 'y' : ''; t.style.top = `${y}px`; out.push(t); last = y;
  }
  $('#rail').replaceChildren(...out, $('#now')); mark();
}
function mark() {
  if (v !== 'c') return;
  const p = home.scrollTop / Math.max(1, home.scrollHeight - home.clientHeight), H = $('#rail').clientHeight;
  // the marker names the photos at its own height in the window, so it always agrees with the dates beside it
  let cur = null; for (const s of document.querySelectorAll('#grid section')) if (!cur || s.offsetTop <= home.scrollTop + p * home.clientHeight) cur = s;
  if (!cur) return;
  $('#now').hidden = false; $('#now').style.top = `${Math.min(H - 11, Math.max(11, p * H))}px`;
  $('#now').textContent = /\d/.test(cur.dataset.label) ? new Date(+cur.dataset.time).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : cur.dataset.label;
}
const jump = (e) => { const r = $('#rail').getBoundingClientRect(); home.scrollTop = (e.clientY - r.top) / r.height * (home.scrollHeight - home.clientHeight); };
$('#rail').onpointerdown = (e) => { $('#rail').setPointerCapture(e.pointerId); jump(e); };
$('#rail').onpointermove = (e) => { if ($('#rail').hasPointerCapture(e.pointerId)) jump(e); };
home.onscroll = mark;

// ---------- B: the divider ----------
$('#split').onpointerdown = (e) => $('#split').setPointerCapture(e.pointerId);
$('#split').onpointermove = (e) => { if ($('#split').hasPointerCapture(e.pointerId)) keep(() => document.body.style.setProperty('--split', `${Math.min(innerWidth * 0.75, Math.max(260, innerWidth - e.clientX))}px`)); };

// ---------- a folder of the user's own ----------
$('#own').onclick = () => $('#dir').click();
$('#dir').onchange = async (e) => {
  const all = [...e.target.files].filter((f) => IMAGE_RE.test(f.name)).sort((a, b) => b.lastModified - a.lastModified), files = all.slice(0, MAX_OWN), g = ++gen; e.target.value = '';
  if (!files.length) { $('#hint').textContent = 'No images in that folder.'; return; }
  const got = []; let next = 0, done = 0;
  await Promise.all([0, 1, 2].map(async () => {
    while (next < files.length && g === gen) {
      const f = files[next++];
      try {
        const b = await createImageBitmap(f), s = Math.min(1, THUMB / Math.max(b.width, b.height)), c = new OffscreenCanvas(Math.max(1, Math.round(b.width * s)), Math.max(1, Math.round(b.height * s)));
        c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); const it = { name: f.name, time: f.lastModified, w: b.width, h: b.height, file: f }; b.close();
        it.thumb = URL.createObjectURL(await c.convertToBlob({ type: 'image/webp', quality: 0.8 })); got.push(it);
      } catch { /* not a format this browser opens */ }
      if (g === gen) $('#hint').textContent = `Reading ${++done} of ${files.length}…`;
    }
  }));
  if (g !== gen) { for (const it of got) URL.revokeObjectURL(it.thumb); return; }
  if (!got.length) { $('#hint').textContent = 'This browser cannot open the images in that folder.'; return; }
  for (const it of items) if (it.file) URL.revokeObjectURL(it.thumb);
  items = got.sort((a, b) => b.time - a.time); sel = 0; home.scrollTop = 0; build();
  $('#hint').textContent = `${HINT[v]}${all.length > MAX_OWN ? ` (The newest ${MAX_OWN} of ${all.length} photos.)` : ''}`;
};

// ---------- input ----------
const open = () => { $('#view').showModal(); select(sel); };
$('#grid').onclick = (e) => { const t = e.target.closest('.tile'); if (t) { select(+t.dataset.i, false); open(); } };
$('#grid').onpointermove = (e) => { const t = e.pointerType === 'mouse' && e.target.closest('.tile'); if (t && +t.dataset.i !== sel) select(+t.dataset.i, false); };
$('#view').onclick = () => $('#view').close();
$('#view').onclose = () => select(sel);
for (const b of document.querySelectorAll('.tabs button')) b.onclick = () => mode(b.dataset.v);
$('#less').onclick = () => zoom(1 / 1.2); $('#more').onclick = () => zoom(1.2); $('#px').onclick = () => zoom(0);
addEventListener('resize', () => keep(size));
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const inView = $('#view').open, k = e.key;
  const f = { ArrowRight: () => select(sel + 1), ArrowLeft: () => select(sel - 1), Home: () => select(0), End: () => select(items.length - 1),
    ...(inView ? { Enter: () => $('#view').close() } : { ArrowDown: () => vertical(1), ArrowUp: () => vertical(-1), '+': () => zoom(1.2), '=': () => zoom(1.2), '-': () => zoom(1 / 1.2), 0: () => zoom(0),
      a: () => mode('a'), b: () => mode('b'), c: () => mode('c'), ...(e.target.closest?.('header') ? {} : { Enter: open }) }) }[k];
  if (f) { e.preventDefault(); f(); }
});

items = samples(); build(); mode(/^#[abc]$/.test(location.hash) ? location.hash[1] : 'a');
document.fonts.ready.then(() => rail());
