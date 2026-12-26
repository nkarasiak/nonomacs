// Folders and lists of images (docs/DECISIONS.md D14).
// A Dir is {name, parent, list(): Promise<{files: File[], dirs: Dir[]}>}, with three back ends:
// a directory handle (Chromium picker), a webkitdirectory FileList, and dropped entries.

export const IMAGE_RE = /\.(jpe?g|jfif|pjpeg|png|apng|gif|webp|avif|bmp|ico|svg|heic|heif|jxl)$/i;
export const isImage = (f) => IMAGE_RE.test(f.name) || (f.type || '').startsWith('image/');

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const naturalCompare = (a, b) => collator.compare(a, b);

// Same seed, same order: a random sort must not reshuffle on every redraw.
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function sortItems(items, mode = 'name', desc = false, seed = 0) {
  const by = {
    name: (a, b) => naturalCompare(a.name, b.name),
    size: (a, b) => a.size - b.size || naturalCompare(a.name, b.name),
    date: (a, b) => a.lastModified - b.lastModified || naturalCompare(a.name, b.name),
    random: (a, b) => hash(seed + a.name) - hash(seed + b.name),
  }[mode] || ((a, b) => naturalCompare(a.name, b.name));
  const out = [...items].sort(by);
  return desc ? out.reverse() : out;
}

// Every word must appear in the name, any case.
export function filterItems(items, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? items.filter((it) => words.every((w) => it.name.toLowerCase().includes(w))) : items;
}

export const sizeKey = (it) => (it.width && it.height ? `${it.width} × ${it.height}` : '');

// [[key, count]], largest group first; items with an unknown size are left out.
export function groupBySize(items) {
  const m = new Map();
  for (const it of items) {
    const k = sizeKey(it);
    if (k) m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m].sort((a, b) => b[1] - a[1] || naturalCompare(a[0], b[0]));
}

const sortDirs = (dirs) => dirs.sort((a, b) => naturalCompare(a.name, b.name));

// What a subfolder's card shows (D89): how many images it holds, with those of its own subfolders, and the first one.
// Names only, no file is opened. It stops after `left` folders, then `more` is true; with `any`, at the first folder with an image,
// looking at 4 of its images at most (D93).
// Folders whose name starts with a dot are left out, unless `dots` (D92).
export async function peek(dir, alive = () => true, o = { left: 300 }) {
  o.left--;
  const { files, dirs } = await (dir.scan || dir.list)(o.any);
  let first = files.reduce((a, b) => (a && naturalCompare(a.name, b.name) <= 0 ? a : b), null), count = files.length, more = false;
  for (const d of dirs) {
    if (o.any && first) break;
    if (!o.dots && d.name[0] === '.') continue;
    if (o.left <= 0 || !alive()) { more = true; break; }
    const p = await peek(d, alive, o).catch(() => null); // an unreadable subfolder: count the others
    if (!p) continue;
    count += p.count; first ||= p.first; more ||= p.more;
  }
  return { count, first, more };
}

// Open the files of scan(), 16 at a time so that a slow disk can answer others in between (D95); unreadable ones are left out.
export async function openAll(files, alive = () => true) {
  const out = [];
  let i = 0;
  const worker = async () => { while (i < files.length && alive()) { const k = i++; try { out[k] = await files[k].open(); } catch { /* gone or not allowed */ } } };
  await Promise.all(Array.from({ length: 16 }, worker));
  return out.filter(Boolean);
}

export function fromHandle(handle, parent = null) {
  const dir = {
    name: handle.name, parent, handle,
    async scan(any) { // as list(), without opening the files; any: 4 images are enough
      const files = [], dirs = [];
      for await (const h of handle.values()) {
        if (h.kind === 'directory') dirs.push(fromHandle(h, dir));
        else if (IMAGE_RE.test(h.name)) files.push({ name: h.name, open: async () => Object.assign(await h.getFile(), { handle: h }) });
        if (any && files.length === 4) break;
      }
      return { files, dirs: sortDirs(dirs) };
    },
    async list() { const { files, dirs } = await dir.scan(); return { files: await openAll(files), dirs }; },
  };
  return dir;
}

// <input webkitdirectory> gives every file of the tree with a relative path; rebuild the folders from it.
export function fromFileList(fileList) {
  const node = (name, parent) => ({ name, parent, files: [], kids: new Map() });
  let root = null;
  for (const f of fileList) {
    const parts = (f.webkitRelativePath || f.name).split('/');
    root ||= node(parts.length > 1 ? parts[0] : 'Files', null);
    let n = root;
    for (const p of parts.slice(1, -1)) {
      if (!n.kids.has(p)) n.kids.set(p, node(p, n));
      n = n.kids.get(p);
    }
    if (isImage(f)) n.files.push(f);
  }
  const toDir = (n, parent) => {
    const dir = { name: n.name, parent };
    dir.list = async () => ({ files: n.files, dirs: sortDirs([...n.kids.values()].map((k) => toDir(k, dir))) });
    return dir;
  };
  return root && toDir(root, null);
}

// A drop of files and folders (FileSystemEntry API, in every browser).
export function fromEntry(entry, parent = null) {
  const dir = {
    name: entry.name, parent,
    async scan() {
      const reader = entry.createReader();
      const all = [];
      for (;;) {
        const batch = await new Promise((ok, ko) => reader.readEntries(ok, ko));
        if (!batch.length) break;
        all.push(...batch);
      }
      return {
        files: all.filter((e) => e.isFile && IMAGE_RE.test(e.name)).map((e) => ({ name: e.name, open: () => new Promise((ok, ko) => e.file(ok, ko)) })),
        dirs: sortDirs(all.filter((e) => e.isDirectory).map((e) => fromEntry(e, dir))),
      };
    },
    async list() { const { files, dirs } = await dir.scan(); return { files: await openAll(files), dirs }; },
  };
  return dir;
}

// Loose files (file picker, paste, OS "open with"): one flat folder.
export function fromFiles(files, name = 'Opened files') {
  const list = [...files].filter(isImage);
  return { name, parent: null, list: async () => ({ files: list, dirs: [] }) };
}

// Date header of a photo (D38): "Today", "Yesterday", else month and year, in the given locale.
export function dateLabel(ts, now = Date.now(), locale) {
  const d = new Date(ts), n = new Date(now);
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ago = Math.round((day(n) - day(d)) / 864e5); // whole local days; rounding absorbs DST
  if (ago === 0 || ago === 1) {
    const s = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-ago, 'day');
    return s[0].toLocaleUpperCase(locale) + s.slice(1);
  }
  return d.toLocaleDateString(locale, { month: 'long', year: 'numeric' }).replace(/^\p{Ll}/u, (c) => c.toLocaleUpperCase(locale));
}
