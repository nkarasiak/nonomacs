import test from 'node:test';
import assert from 'node:assert/strict';
import * as V from '../src/view.js';

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} != ${b}`);
const VIEW = [1000, 800];
const BIG = [4000, 3000]; // scaled down to fit
const BIG2 = [3000, 4000]; // same pixel count, different size
const SMALL = [200, 100]; // shown at 100 %

// zoomed in around a point off-centre, then panned: a "user is inspecting a detail" state
const inspect = (st) => V.pan(V.zoomAt(st, 6, 300, 200), -150, 80);

test('fit: large images scale down and centre, small ones stay at 100 %', () => {
  const big = V.fit({ vw: 1000, vh: 800, iw: 4000, ih: 3000 });
  near(big.s, 0.25, 's');
  near(big.oy, 25, 'oy');
  const small = V.fit({ vw: 1000, vh: 800, iw: 200, ih: 100 });
  assert.deepEqual(small, { s: 1, ox: 400, oy: 350 });
});

test('zoomAt keeps the pixel under the cursor', () => {
  const st = V.create(...VIEW, ...BIG);
  const before = V.toImage(st, 300, 200);
  const z = V.zoomAt(st, 3, 300, 200);
  const after = V.toImage(z, 300, 200);
  near(after.x, before.x, 'x');
  near(after.y, before.y, 'y');
  near(V.zoomLevel(z), 0.75, 'zoom');
});

test('zooming out past fit snaps back to fit', () => {
  const st = V.zoomAt(V.create(...VIEW, ...BIG), 2);
  assert.deepEqual(V.zoomAt(st, 0.3), V.reset(st));
});

test('zoom is limited to MIN_ZOOM..MAX_ZOOM', () => {
  const st = V.create(...VIEW, ...SMALL);
  near(V.zoomLevel(V.zoomAt(st, 1e6)), V.MAX_ZOOM, 'max');
  near(V.zoomLevel(V.zoomAt(st, 1e-6)), V.MIN_ZOOM, 'min');
});

// Every mode x same/different size x zoomed/not zoomed.
for (const mode of Object.values(V.KEEP)) {
  for (const zoomed of [false, true]) {
    for (const same of [true, false]) {
      test(`setImage mode=${mode} zoomed=${zoomed} sameSize=${same}`, () => {
        let st = V.create(...VIEW, ...BIG);
        if (zoomed) st = inspect(st);
        const next = V.setImage(st, ...(same ? BIG : BIG2), mode);
        const fitView = V.reset(next);

        if (mode === V.KEEP.FIT) {
          near(V.zoomLevel(next), Math.min(VIEW[0] / next.iw, VIEW[1] / next.ih), 'fit zoom');
        } else if (mode === V.KEEP.ALWAYS && !same) {
          // nomacs keeps the absolute zoom level, even from a fit view
          near(V.zoomLevel(next), V.zoomLevel(st), 'absolute zoom kept');
          const c = V.syncState(next);
          near(c.u, 0.5, 'recentred u');
          near(c.v, 0.5, 'recentred v');
        } else if (!zoomed || mode === V.KEEP.NEVER) {
          assert.deepEqual(next, fitView, 'shows the fit view');
        } else if (same) {
          // keep zoom AND pan: the same pixel stays under the same screen point
          assert.deepEqual({ k: next.k, tx: next.tx, ty: next.ty }, { k: st.k, tx: st.tx, ty: st.ty });
          const a = V.toImage(st, 123, 456), b = V.toImage(next, 123, 456);
          near(a.x, b.x, 'pixel x');
          near(a.y, b.y, 'pixel y');
        } else {
          assert.deepEqual(next, fitView, 'different size resets');
        }
      });
    }
  }
}

test('always-fit upscales small images', () => {
  const next = V.setImage(V.create(...VIEW), ...SMALL, V.KEEP.FIT);
  near(V.zoomLevel(next), 5, 'zoom'); // min(1000/200, 800/100)
  const r = V.rect(next);
  near(r.x, 0, 'left edge');
  near(r.y + r.h / 2, 400, 'centred');
});

test('the first image of a session starts at fit, in every mode', () => {
  for (const mode of Object.values(V.KEEP)) {
    const next = V.setImage(V.create(...VIEW), ...BIG, mode);
    assert.deepEqual(next, V.reset(next), mode);
  }
});

test('pan is clamped: no more than half the view left empty', () => {
  const st = V.zoomAt(V.create(...VIEW, ...BIG), 4);
  const far = V.pan(st, 1e5, 1e5);
  const r = V.rect(far);
  near(r.x, VIEW[0] / 2, 'left');
  near(r.y, VIEW[1] / 2, 'top');
  // an image smaller than the view is not clamped
  const small = V.pan(V.create(...VIEW, ...SMALL), 50, 0);
  near(V.rect(small).x, 450, 'small image moved');
});

test('sync: another view of another size shows the same image point at the same zoom', () => {
  const a = inspect(V.create(...VIEW, ...BIG));
  const b = V.applySync(V.create(640, 480, ...BIG), V.syncState(a));
  const sa = V.syncState(a), sb = V.syncState(b);
  for (const key of ['zoom', 'u', 'v']) near(sb[key], sa[key], key);
});

test('resize keeps fit at fit, and keeps zoom and centre point when zoomed', () => {
  const st = V.create(...VIEW, ...BIG);
  assert.deepEqual(V.resize(st, 500, 500), { ...st, vw: 500, vh: 500 });
  const z = V.zoomAt(st, 4, 500, 400);
  const r = V.resize(z, 1200, 900);
  const a = V.syncState(z), b = V.syncState(r);
  for (const key of ['zoom', 'u', 'v']) near(b[key], a[key], key);
});

test('centerImage centres a small image and closes edge gaps of a large one', () => {
  const small = V.centerImage({ ...V.create(...VIEW, ...SMALL), tx: 300, ty: -200 });
  assert.deepEqual(V.rect(small), V.rect(V.create(...VIEW, ...SMALL)));
  const big = V.zoomAt(V.create(...VIEW, ...BIG), 4);
  const moved = V.centerImage({ ...big, tx: big.tx + 1e4 });
  near(V.rect(moved).x, 0, 'left gap closed');
});

test('double-click zoom: fit -> 100 % at the click (large), fit -> fill (small), anything else -> fit', () => {
  const cases = [
    { size: BIG, want: 1 }, // 4000x3000 in 1000x800: actual pixels
    { size: BIG2, want: 1 },
    { size: SMALL, want: Math.min(1000 / 200, 800 / 100) }, // fills the window
    { size: VIEW, want: 1 }, // already exactly the window: nothing to do
  ];
  for (const { size, want } of cases) {
    const st = V.setImage(V.create(...VIEW), ...size, V.KEEP.NEVER);
    const at = [300, 200], before = V.toImage(st, ...at);
    const z = V.toggleZoom(st, ...at);
    near(V.zoomLevel(z), want, `${size} level`);
    if (want === 1 && size !== VIEW) { const after = V.toImage(z, ...at); near(after.x, before.x, `${size} x under click`); near(after.y, before.y, `${size} y under click`); }
    const back = V.toggleZoom(z, 500, 400);
    assert.deepEqual([back.k, back.tx, back.ty], [1, 0, 0], `${size} back to fit`);
    const zoomed = inspect(st); // any user zoom: double-click returns to fit
    assert.deepEqual([V.toggleZoom(zoomed, 10, 10).k, V.toggleZoom(zoomed, 10, 10).tx], [1, 0], `${size} zoomed -> fit`);
  }
});
