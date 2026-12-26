import test from 'node:test';
import assert from 'node:assert/strict';
import { dateLabel, sortItems, filterItems, groupBySize, firstImage, openAll, fromHandle, fromEntry, fromFileList, fromFiles, isImage, naturalCompare } from '../src/folder.js';
import { histogram, histogramPath } from '../src/histogram.js';

const it = (name, size, lastModified, width, height) => ({ name, size, lastModified, width, height });
const items = [
  it('IMG_10.jpg', 300, 3, 6000, 4000),
  it('img_2.JPG', 100, 2, 6000, 4000),
  it('IMG_1.jpg', 200, 1, 4000, 6000),
  it('scan.png', 200, 4),
];
const names = (xs) => xs.map((x) => x.name);

test('natural sort by name, any case', () => {
  assert.deepEqual(names(sortItems(items, 'name')), ['IMG_1.jpg', 'img_2.JPG', 'IMG_10.jpg', 'scan.png']);
  assert.deepEqual(names(sortItems(items, 'name', true)), ['scan.png', 'IMG_10.jpg', 'img_2.JPG', 'IMG_1.jpg']);
  assert.ok(naturalCompare('a9', 'a10') < 0);
});

test('sort by size and date; ties fall back to the name', () => {
  assert.deepEqual(names(sortItems(items, 'size')), ['img_2.JPG', 'IMG_1.jpg', 'scan.png', 'IMG_10.jpg']);
  assert.deepEqual(names(sortItems(items, 'date')), ['IMG_1.jpg', 'img_2.JPG', 'IMG_10.jpg', 'scan.png']);
});

test('random sort is stable for a seed and changes with it', () => {
  const many = Array.from({ length: 30 }, (_, i) => it(`f${i}.jpg`, i, i));
  assert.deepEqual(names(sortItems(many, 'random', false, 1)), names(sortItems(many, 'random', false, 1)));
  assert.notDeepEqual(names(sortItems(many, 'random', false, 1)), names(sortItems(many, 'random', false, 2)));
  assert.equal(sortItems(many, 'random', false, 1).length, 30);
});

test('filter: every word, any case', () => {
  assert.deepEqual(names(filterItems(items, 'img jpg')), ['IMG_10.jpg', 'img_2.JPG', 'IMG_1.jpg']);
  assert.deepEqual(names(filterItems(items, '  ')), names(items));
  assert.deepEqual(names(filterItems(items, 'IMG_1')), ['IMG_10.jpg', 'IMG_1.jpg']);
});

test('size groups: largest first, unknown sizes left out', () => {
  assert.deepEqual(groupBySize(items), [['6000 × 4000', 2], ['4000 × 6000', 1]]);
});

test('webkitdirectory list becomes a folder tree with images only', async () => {
  const f = (path) => ({ name: path.split('/').pop(), webkitRelativePath: path, type: '' });
  const root = fromFileList([f('trip/b.jpg'), f('trip/a10.jpg'), f('trip/notes.txt'), f('trip/raw/x.png'), f('trip/raw/deep/y.webp'), f('trip/Alps/z.jpg')]);
  assert.equal(root.name, 'trip');
  const top = await root.list();
  assert.deepEqual(top.files.map((x) => x.name), ['b.jpg', 'a10.jpg']); // the app sorts; the list keeps input order
  assert.deepEqual(top.dirs.map((d) => d.name), ['Alps', 'raw']);
  const raw = await top.dirs[1].list();
  assert.deepEqual(raw.files.map((x) => x.name), ['x.png']);
  assert.equal(top.dirs[1].parent, root);
  assert.deepEqual((await raw.dirs[0].list()).files.map((x) => x.name), ['y.webp']);
});

test('loose files: one flat folder, non-images dropped', async () => {
  const d = fromFiles([{ name: 'a.jpg' }, { name: 'b.txt', type: 'text/plain' }, { name: 'pasted', type: 'image/png' }]);
  assert.deepEqual((await d.list()).files.map((x) => x.name), ['a.jpg', 'pasted']);
  assert.ok(isImage({ name: 'X.HEIC' }));
});

test('histogram counts channels and luminance, skips transparent pixels', () => {
  const px = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 9, 9, 9, 0, 255, 255, 255, 255]);
  const h = histogram(px);
  assert.equal(h.r[255], 2);
  assert.equal(h.g[255], 2);
  assert.equal(h.b[255], 1);
  assert.equal(h.b[0], 2);
  assert.equal(h.r[9], 0, 'transparent pixel left out');
  assert.equal(h.l[255], 1);
  assert.equal(h.l[54], 1); // 0.2126 * 255
  assert.equal(h.max, 2);
  assert.equal(histogramPath(h.r, 0), '');
  assert.match(histogramPath(h.r, h.max, 80), /^M0 80 L0 40\.0 L1 80\.0 .* L255 0\.0 L255 80 Z$/);
});

test('date headers: Today, Yesterday, then month and year (D38)', () => {
  const now = new Date(2026, 11, 25, 9, 30).getTime(); // 25 Dec 2026, 09:30 local
  const at = (y, m, d, h = 12) => new Date(y, m, d, h).getTime();
  const cases = [
    [at(2026, 11, 25, 0), 'Today'], [at(2026, 11, 25, 23), 'Today'],
    [at(2026, 11, 24, 23), 'Yesterday'], [at(2026, 11, 24, 0), 'Yesterday'],
    [at(2026, 11, 23), 'December 2026'], [at(2026, 11, 1), 'December 2026'],
    [at(2026, 10, 30), 'November 2026'], [at(2025, 11, 25), 'December 2025'],
    [at(2027, 0, 2), 'January 2027'], // a clock ahead of the camera: no "in 8 days"
  ];
  for (const [ts, want] of cases) assert.equal(dateLabel(ts, now, 'en'), want, new Date(ts).toString());
});

test('filterItems: an image found in a folder below matches by its path too (D104)', () => {
  const xs = [{ name: 'IMG_1.jpg' }, { name: 'IMG_1.jpg', where: 'Trips/Rome/' }, { name: 'rome.jpg', where: 'Old/' }];
  assert.deepEqual(filterItems(xs, 'ROME').map((x) => x.where), ['Trips/Rome/', 'Old/']);
  assert.deepEqual(filterItems(xs, 'img trips').map((x) => x.where), ['Trips/Rome/']);
  assert.equal(filterItems(xs, ' ').length, 3);
});

test('firstImage: the first one reached, in the folder or below; nothing more is read, no file opened (D96)', async () => {
  let opened = 0, read = 0;
  const file = (name) => ({ kind: 'file', name, isFile: true, getFile: async () => { opened++; return new File(['x'], name); }, file: (ok) => { opened++; ok(new File(['x'], name)); } });
  const folder = (name, ...kids) => ({ kind: 'directory', name, isDirectory: true, values: async function* () { for (const k of kids) { read++; yield k; } }, createReader: () => { let left = [kids, []]; return { readEntries: (ok) => ok(left.shift()) }; } });
  const first = async (dir, o) => { const p = await firstImage(dir, undefined, o); return [p.first?.name, p.more]; };
  const tree = folder('Trip', file('notes.txt'), folder('Day 1', folder('Raw', file('r.webp'))), file('b10.jpg'), file('b2.jpg'), ...Array.from({ length: 5000 }, (_, i) => file(`z${i}.jpg`)));
  const paths = ['Trip/notes.txt', 'Trip/Day 1/Raw/r.webp', 'Trip/b10.jpg', 'Trip/b2.jpg'].map((p) => Object.assign(new File(['x'], p.split('/').at(-1)), { webkitRelativePath: p }));
  for (const dir of [fromHandle(tree), fromEntry(tree), fromFileList(paths)]) assert.deepEqual(await first(dir), ['b10.jpg', false]);
  assert.deepEqual([opened, read], [0, 3], 'of 5004 names, 3 are read');
  assert.deepEqual((await fromEntry(folder('T', file('a.jpg'), file('n.txt'), file('b.jpg'))).list()).files.map((f) => f.name), ['a.jpg', 'b.jpg'], 'a dropped folder still lists all its images');
  assert.equal((await fromHandle(tree).list()).files.length, 5002, 'so does an opened one');
  assert.deepEqual(await first(fromHandle(folder('Albums', folder('Empty'), folder('X', folder('Y', file('y.jpg')))))), ['y.jpg', false], 'only subfolders: the first image inside them');
  assert.deepEqual(await first(fromHandle(folder('None', file('n.txt'), folder('Empty')))), [undefined, false]);
  const loop = folder('Loop'); loop.values = async function* () { yield loop; };
  assert.deepEqual(await first(fromHandle(loop)), [undefined, true], 'very deep: gives up, and says so');
  const bad = folder('Bad'); bad.values = async function* () { throw new Error('no'); };
  assert.deepEqual(await first(fromHandle(folder('Mix', bad, folder('Ok', file('o.jpg'))))), ['o.jpg', false], 'an unreadable subfolder does not hide the others');
  const dots = fromHandle(folder('D', folder('.git', file('g.png'))));
  assert.deepEqual([await first(dots), await first(dots, { left: 300, dots: true })], [[undefined, false], ['g.png', false]], 'dot folders only if asked for (D92)');
});

test('openAll: in order, 16 at a time, unreadable files left out, stops when the folder is left (D95)', async () => {
  let busy = 0, most = 0;
  const files = Array.from({ length: 100 }, (_, i) => ({ open: async () => { most = Math.max(most, ++busy); await new Promise((r) => setTimeout(r, i % 3)); busy--; if (i === 5) throw new Error('gone'); return `f${i}`; } }));
  assert.deepEqual(await openAll(files), Array.from({ length: 100 }, (_, i) => `f${i}`).filter((n) => n !== 'f5'));
  assert.equal(most, 16);
  let left = 20;
  assert.ok((await openAll(files, () => left-- > 0)).length <= 20);
});
