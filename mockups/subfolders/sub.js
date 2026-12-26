// Prototype only (D87): subfolders on the folder page, on sample folders or a folder of yours. Saves nothing, uploads nothing.
import { fromFileList, naturalCompare } from '../../src/folder.js';
const $ = (q) => document.querySelector(q), MAX = 500; // shortcut: 500 photos on a page, the real app has no limit
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
const HINT = {
  a: 'Each folder is a tile with its first photos and a count, before the photos. Click to go in; Esc goes back up.',
  b: 'One line lists the folders with their counts, above the photos. Click to go in; Esc goes back up.',
  c: 'The photos of all the subfolders show together, under the name of their folder. Click a name to see that folder alone.',
};
Object.assign(HINT, {
  a1: 'Small cards: one photo, the name and the count. Many folders fit in little room. Click to go in; Esc goes back up.',
  a2: 'Folders are the first tiles of the grid, as tall as the photos, with their name always shown. Click to go in; Esc goes back up.',
  a3: 'Large tiles, but one row at most; the last one shows the rest. The photos stay in view. Click to go in; Esc goes back up.',
});
const modes = [...document.querySelectorAll('.tabs button')].map((b) => b.dataset.v), variants = modes[0] === 'a1'; // a.html: the variants of A (D88)
let v = modes[0], cur, wide = false; // wide: A3, every folder shown

// ---------- sample folders ----------
function samples() {
  let seed = 23, no = 1200; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const R = [[3, 2], [3, 2], [4, 3], [2, 3], [16, 9], [1, 1]];
  const photo = (hue) => {
    const [a, b] = R[(rnd() * R.length) | 0], W = 300 * Math.sqrt(a / b), H = 300 / Math.sqrt(a / b), h = hue + rnd() * 50;
    const ridge = (y, amp, col) => { let d = `M0 ${H}`; for (let x = 0; x <= W + 20; x += 20) d += `L${x} ${(H * y - rnd() * H * amp).toFixed(1)}`; return `<path d="${d}V${H}Z" fill="${col}"/>`; };
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}" width="${a * 1000}" height="${b * 1000}"><linearGradient id="g" x2="0" y2="1"><stop stop-color="hsl(${h} 45% 28%)"/><stop offset=".7" stop-color="hsl(${h + 40} 70% 70%)"/></linearGradient><rect width="100%" height="100%" fill="url(#g)"/><circle cx="${(W * (0.2 + rnd() * 0.6)).toFixed(1)}" cy="${(H * 0.3).toFixed(1)}" r="18" fill="#FFE9C4"/>${ridge(0.68, 0.24, `hsl(${h + 200} 25% 42%)`)}${ridge(0.84, 0.16, `hsl(${h + 200} 28% 28%)`)}${ridge(0.96, 0.12, `hsl(${h + 200} 32% 15%)`)}</svg>`;
    return { name: `IMG_${no++}.jpg`, src: `data:image/svg+xml,${encodeURIComponent(svg)}`, ar: a / b };
  };
  const node = (name, n, hue, dirs = []) => { const d = { name, photos: Array.from({ length: n }, () => photo(hue)), dirs: dirs.sort((a, b) => naturalCompare(a.name, b.name)) }; for (const k of dirs) k.parent = d; return d; };
  const more = variants ? [['Birthday', 16, 330], ['Black and white', 8, 0], ['Brittany', 21, 160], ['Drone', 11, 190], ['Hikes', 34, 110], ['Phone', 58, 40], ['Rome', 26, 15], ['Wedding', 47, 300]].map((a) => node(...a)) : [];
  return node('Photos', variants ? 24 : 3, 200, [...more,
    node('2024', 0, 0, [node('Lisbon', 14, 20), node('Norway', 22, 170), node('Winter', 9, 210)]),
    node('2025', 4, 90, [node('Brittany', 18, 140), node('Rome', 26, 10)]),
    node('Family', 31, 320), node('Garden', 12, 80), node('To sort', 7, 250), node('Empty folder', 0, 0)]);
}
const all = (n) => [...n.photos, ...n.dirs.flatMap(all)];
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const about = (d) => [d.dirs.length && plural(d.dirs.length, 'folder'), (all(d).length || !d.dirs.length) && plural(all(d).length, 'image')].filter(Boolean).join(' · ');

// ---------- thumbnails of the user's own photos, made when they come into view ----------
const queue = []; let busy = 0;
const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); queue.push(e.target); pump(); } }, { rootMargin: '300px' });
function pump() {
  while (busy < 3 && queue.length) {
    const img = queue.shift(), p = img.photo; if (!img.isConnected) continue; busy++;
    (p.making ||= (async () => {
      const b = await createImageBitmap(p.file), s = Math.min(1, 640 / Math.max(b.width, b.height)), c = new OffscreenCanvas(Math.max(1, Math.round(b.width * s)), Math.max(1, Math.round(b.height * s)));
      c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); p.ar = b.width / b.height; b.close(); p.src = URL.createObjectURL(await c.convertToBlob({ type: 'image/webp', quality: 0.8 }));
    })()).then(() => { img.src = p.src; img.closest('.tile')?.style.setProperty('--ar', p.ar); }, () => {}).finally(() => { busy--; pump(); });
  }
}
function picture(p) { const i = el('img'); i.alt = ''; i.decoding = 'async'; i.photo = p; if (p.src) i.src = p.src; else io.observe(i); return i; }

// ---------- the variants of A ----------
const cover = (d, n) => el('div', 'cover', ...all(d).slice(0, n).map(picture));
const card = (d, cls, n) => Object.assign(el('button', cls, cover(d, n), el('p', '', el('b', '', `${d.name}/`), el('small', '', about(d)))), { onclick: () => open(d), title: d.name });
function folders(dirs) {
  if (v === 'a1') return el('div', 'cards', ...dirs.map((d) => card(d, 'dir card', 1)));
  const w = $('#home').clientWidth - 32, min = Math.min(w, Math.max(150, Math.min(300, Math.max(160, innerWidth * 0.08)) * 1.35)), cols = Math.max(1, Math.floor((w + 12) / (min + 12)));
  const room = cols > 1 ? cols : 2, cut = !wide && dirs.length > room; // a phone: two rows of one
  const box = el('div', 'dirs', ...(cut ? dirs.slice(0, room - 1) : dirs).map((d) => card(d, 'dir', 3)));
  if (cut) box.append(Object.assign(el('button', 'dir more', el('b', '', `+ ${dirs.length - room + 1}`), el('small', '', 'more folders')), { onclick: () => { wide = true; render(); } }));
  return box;
}
// ---------- the page ----------
function tiles(photos) {
  return el('div', 'tiles', ...photos.map((p) => { const b = el('button', 'tile', picture(p), el('span', '', p.name)); b.style.setProperty('--ar', p.ar || 1.5); b.onclick = () => { $('#full').src = p.file ? URL.createObjectURL(p.file) : p.src; $('#cap').textContent = p.name; $('#view').showModal(); }; return b; }));
}
const head = (name, n, go) => el('h3', '', go ? Object.assign(el('button', '', name), { onclick: go }) : name, ...(n ? [el('span', '', n)] : []));
function section(...kids) { return el('section', '', ...kids); }
function render() {
  const n = cur, out = [], up = []; for (let d = n.parent; d; d = d.parent) up.unshift(d);
  $('#path').replaceChildren(...up.map((d) => Object.assign(el('button', '', `${d.name} /`), { onclick: () => open(d) })), el('b', '', n.name));
  let photos = n.photos, cut = 0;
  if (v === 'c') {
    let left = MAX; const walk = (d, path) => {
      const some = d.photos.slice(0, left); left -= some.length; cut += d.photos.length - some.length;
      if (some.length) out.push(section(head(path || 'In this folder', plural(d.photos.length, 'image'), path && (() => open(d))), tiles(some)));
      for (const k of d.dirs) walk(k, `${path}${k.name}/`);
    }; walk(n, '');
  } else {
    if (n.dirs.length && v === 'a') out.push(section(head('Folders', String(n.dirs.length)), el('div', 'dirs', ...n.dirs.map((d) => Object.assign(el('button', 'dir', el('div', 'cover', ...all(d).slice(0, 3).map(picture)), el('p', '', el('b', '', `${d.name}/`), el('small', '', about(d)))), { onclick: () => open(d) })))));
    if (n.dirs.length && v === 'b') out.push(el('div', 'ls1', ...n.dirs.map((d) => el('span', '', Object.assign(el('button', '', `${d.name}/`), { onclick: () => open(d) }), el('small', '', String(all(d).length))))));
    if (n.dirs.length && (v === 'a1' || v === 'a3')) {
      const h = head('Folders', String(n.dirs.length)); if (v === 'a3' && wide) h.append(Object.assign(el('button', 'less', 'Show one row'), { onclick: () => { wide = false; render(); } }));
      out.push(section(h, folders(n.dirs)));
    }
    cut = Math.max(0, photos.length - MAX); photos = photos.slice(0, MAX);
    if (v === 'a2') { // one grid: the folders, then the photos
      const box = tiles(photos); box.prepend(...n.dirs.map((d) => card(d, 'tile fold', 3)));
      if (box.children.length) out.push(section(head([n.dirs.length && plural(n.dirs.length, 'folder'), photos.length && plural(n.photos.length, 'image')].filter(Boolean).join(' · '), ''), box));
    } else if (photos.length) out.push(section(head('Images', String(n.photos.length)), tiles(photos)));
  }
  if (!all(n).length && !n.dirs.length) out.push(el('p', 'muted', 'No images in this folder.'));
  else if (v !== 'c' && !n.photos.length) out.push(el('p', 'muted', `No images here directly; ${all(n).length} in the folders above.`));
  $('#grid').replaceChildren(...out);
  $('#hint').textContent = HINT[v] + (cut ? ` (The first ${MAX} photos; ${cut} more not shown in this prototype.)` : '');
}
function open(d) { cur = d; wide = false; $('#home').scrollTop = 0; render(); }
function mode(x) { v = x; document.body.classList.toggle('vC', x === 'c'); for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.v === x)); history.replaceState(null, '', `#${x}`); $('#home').scrollTop = 0; render(); }

$('#own').onclick = () => $('#dir').click();
$('#dir').onchange = async (e) => {
  const root = fromFileList(e.target.files); e.target.value = ''; if (!root) return;
  const node = async (dir, parent) => { const { files, dirs } = await dir.list(), n = { name: dir.name, parent, photos: files.sort((a, b) => naturalCompare(a.name, b.name)).map((file) => ({ name: file.name, file })) }; n.dirs = await Promise.all(dirs.map((d) => node(d, n))); return n; };
  open(await node(root, null));
};
for (const b of document.querySelectorAll('.tabs button')) b.onclick = () => mode(b.dataset.v);
$('#view').onclick = () => $('#view').close();
$('#view').onclose = () => { if ($('#full').src.startsWith('blob:')) URL.revokeObjectURL($('#full').src); };
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || $('#view').open) return;
  if (e.key === 'Escape' && cur.parent) { e.preventDefault(); open(cur.parent); } else { const m = modes.find((x) => x === e.key || x === `a${e.key}`); if (m) mode(m); }
});
addEventListener('resize', () => { if (v === 'a3') render(); });
cur = samples(); mode(modes.includes(location.hash.slice(1)) ? location.hash.slice(1) : modes[0]);
