import test from 'node:test';
import assert from 'node:assert/strict';
import { dateLabel, sortItems, filterItems, groupBySize, peek, openAll, fromHandle, fromEntry, fromFileList, fromFiles, isImage, naturalCompare } from '../src/folder.js';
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

test('peek: images of a folder and its subfolders, the first one by name, no file opened (D89)', async () => {
  let opened = 0;
  const file = (name) => ({ kind: 'file', name, isFile: true, getFile: async () => { opened++; return new File(['x'], name); }, file: (ok) => { opened++; ok(new File(['x'], name)); } });
  const folder = (name, ...kids) => ({ kind: 'directory', name, isDirectory: true, values: async function* () { yield* kids; }, createReader: () => { let left = [kids, []]; return { readEntries: (ok) => ok(left.shift()) }; } });
  const tree = folder('Trip', file('b10.jpg'), file('b2.jpg'), file('notes.txt'), folder('Day 1', file('a.png'), folder('Raw', file('r.webp'))), folder('Empty'));
  const paths = [['Trip/b10.jpg'], ['Trip/b2.jpg'], ['Trip/notes.txt'], ['Trip/Day 1/a.png'], ['Trip/Day 1/Raw/r.webp']].map(([p]) => Object.assign(new File(['x'], p.split('/').at(-1)), { webkitRelativePath: p }));
  for (const dir of [fromHandle(tree), fromEntry(tree), fromFileList(paths)]) {
    const p = await peek(dir);
    assert.deepEqual([p.count, p.first.name, p.more], [4, 'b2.jpg', false]);
  }
  assert.equal(opened, 0);
  assert.deepEqual((await fromEntry(tree).list()).files.map((f) => f.name), ['b10.jpg', 'b2.jpg'], 'a dropped folder still lists its files');
  const only = await peek(fromHandle(folder('Albums', folder('Empty'), folder('X', file('x.jpg')))));
  assert.deepEqual([only.count, only.first.name], [1, 'x.jpg'], 'only subfolders: the first image inside them');
  assert.deepEqual(await peek(fromHandle(folder('None'))), { count: 0, first: null, more: false });
  const loop = folder('Loop', file('l.jpg')); const { values } = loop; loop.values = async function* () { yield* values(); yield loop; };
  assert.deepEqual([(await peek(fromHandle(loop))).count, (await peek(fromHandle(loop))).more], [300, true], 'very deep: stops, and says so');
  const bad = folder('Bad'); bad.values = async function* () { throw new Error('no'); };
  assert.equal((await peek(fromHandle(folder('Mix', bad, folder('Ok', file('o.jpg')))))).count, 1, 'an unreadable subfolder does not hide the others');
});

test('peek: dot folders are left out unless asked for; `any` stops at the first image (D92)', async () => {
  const seen = [], file = (name) => ({ kind: 'file', name });
  const folder = (name, ...kids) => ({ kind: 'directory', name, values: async function* () { seen.push(name); yield* kids; } });
  const tree = fromHandle(folder('T', folder('.cache', file('t.jpg')), folder('A', file('a.jpg')), folder('B', file('b.jpg'))));
  assert.equal((await peek(tree)).count, 2);
  assert.equal((await peek(tree, undefined, { left: 300, dots: true })).count, 3);
  seen.length = 0;
  assert.equal((await peek(tree, undefined, { left: 300, any: true })).first.name, 'a.jpg');
  assert.deepEqual(seen, ['T', 'A'], 'B is not read');
  assert.equal((await peek(fromHandle(folder('Only', folder('.git', file('x.png')))))).count, 0);
});

test('peek with `any` looks at 4 images of a folder at most (D93)', async () => {
  let seen = 0;
  const big = { kind: 'directory', name: 'Big', values: async function* () { for (let i = 5000; i > 0; i--) { seen++; yield { kind: 'file', name: `${i}.jpg` }; } } };
  assert.equal((await peek(fromHandle(big), undefined, { left: 300, any: true })).first.name, '4997.jpg', 'the first by name of those 4');
  assert.equal(seen, 4);
  assert.equal((await peek(fromHandle(big))).count, 5000, 'the count still sees them all');
});

test('openAll: in order, 16 at a time, unreadable files left out, stops when the folder is left (D95)', async () => {
  let busy = 0, most = 0;
  const files = Array.from({ length: 100 }, (_, i) => ({ open: async () => { most = Math.max(most, ++busy); await new Promise((r) => setTimeout(r, i % 3)); busy--; if (i === 5) throw new Error('gone'); return `f${i}`; } }));
  assert.deepEqual(await openAll(files), Array.from({ length: 100 }, (_, i) => `f${i}`).filter((n) => n !== 'f5'));
  assert.equal(most, 16);
  let left = 20;
  assert.ok((await openAll(files, () => left-- > 0)).length <= 20);
});
