// Browser test of the real app in headless Chromium. Not part of `npm test` (needs Playwright):
//   PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs node tests/e2e.mjs [screenshot-dir]
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const root = fileURLToPath(new URL('../', import.meta.url));
const shots = process.argv[2];
const PORT = +(process.env.PORT || 8765); // another port lets two runs go side by side
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));

const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] }); // real scrollbars, as on a desktop
const errors = [];
let step = 'start';
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  // the steps below were written for name order grouped by size; the new defaults (D38) have their own step
  await context.addInitScript(() => { if (!localStorage.getItem('nonomacs.settings')) localStorage.setItem('nonomacs.settings', JSON.stringify({ v: 4, sort: 'name', desc: false, group: true, pin: false })); });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.goto(`http://127.0.0.1:${PORT}/`);
  if (shots) await page.screenshot({ path: `${shots}/1-empty.png` });

  step = 'open three generated JPEGs: two of 1600x1200, one of 900x1400';
  await page.evaluate(async () => {
    const make = async (name, w, h, hue) => {
      const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
      for (let x = 0; x < w; x += 50) for (let y = 0; y < h; y += 50) { g.fillStyle = `hsl(${(hue + x / 5 + y / 7) % 360} 70% 50%)`; g.fillRect(x, y, 50, 50); }
      return new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })], name, { type: 'image/jpeg', lastModified: Date.now() });
    };
    await window.nonomacs.openFiles([await make('a1.jpg', 1600, 1200, 0), await make('a2.jpg', 1600, 1200, 120), await make('b.jpg', 900, 1400, 240)]);
  });
  const cur = () => page.evaluate(() => window.nonomacs.S.item?.name);
  await page.waitForFunction(() => window.nonomacs.S.bmp && window.nonomacs.S.item?.name === 'a1.jpg');
  assert.equal(await page.evaluate(() => document.body.classList.contains('viewing')), true, 'opens in the viewer');
  const view = () => page.evaluate(() => { const v = window.nonomacs.S.view; return { k: v.k, tx: v.tx, ty: v.ty, iw: v.iw }; });
  assert.equal((await view()).k, 1, 'starts at fit');

  step = 'focus on content: the image fills the window, controls appear on demand';
  const area = await page.evaluate(() => ({ vw: window.nonomacs.S.view.vw, vh: window.nonomacs.S.view.vh, w: innerWidth, h: innerHeight }));
  assert.deepEqual([area.vw, area.vh], [area.w, area.h], 'image area = whole window');
  const shown = () => page.evaluate(() => { const on = (q) => { const e = document.querySelector(q); return e.checkVisibility() && getComputedStyle(e).opacity === '1'; }; return { top: on('#bar'), bottom: on('#strip') }; });
  const settleBars = () => page.waitForTimeout(400); // the fade is 180 ms
  const setKeep = (v) => page.evaluate((v) => { const k = document.querySelector('#keepZoom'); k.value = v; k.dispatchEvent(new Event('change')); }, v); // it lives in the Image menu (D65)
  await page.keyboard.press('Escape'); await page.keyboard.press('Enter'); await settleBars();
  assert.deepEqual(await shown(), { top: true, bottom: false }, 'on opening: the toolbar only, no thumbnails (D37)');
  assert.equal(await page.locator('#pixel').count(), 0, 'no colour picker (D48)');
  await page.waitForTimeout(2300); // it fades
  await page.mouse.move(700, 450); await page.mouse.move(720, 460); await settleBars();
  assert.deepEqual(await shown(), { top: false, bottom: false }, 'moving over the image shows nothing');
  await page.mouse.move(700, 30); await settleBars();
  assert.deepEqual(await shown(), { top: false, bottom: false }, 'near the top, looking at the image: still nothing');
  await page.mouse.move(700, 2); await page.waitForTimeout(60); await page.mouse.move(700, 120);
  await settleBars();
  assert.deepEqual(await shown(), { top: false, bottom: false }, 'passing through the edge (to the browser tabs): nothing');
  await page.mouse.move(700, 2); await settleBars();
  assert.deepEqual(await shown(), { top: true, bottom: false }, 'pushed against the top edge: the toolbar');
  await page.mouse.move(700, 30); await settleBars();
  assert.equal((await shown()).top, true, 'stays while the cursor is on it');
  await page.mouse.move(700, 897); await settleBars();
  assert.deepEqual(await shown(), { top: false, bottom: false }, 'bottom edge: nothing, no thumbnails by default');
  await page.mouse.move(700, 450); await page.keyboard.press('Shift+T'); await settleBars();
  assert.deepEqual(await shown(), { top: false, bottom: true }, 'Shift+T: the thumbnails show (D63)');
  const above = await page.evaluate(() => { const t = document.querySelector('#strip').getBoundingClientRect(), c = document.querySelector('#stage').getBoundingClientRect(); return [Math.round(t.top - c.bottom), window.nonomacs.S.view.vh === Math.round(t.top - c.top), Math.round(t.bottom) === innerHeight]; });
  assert.deepEqual(above, [0, true, true], 'the image sits above them, uncovered');
  await page.mouse.move(720, 460); await page.waitForTimeout(2600);
  assert.equal((await shown()).bottom, true, 'they stay: no fading');
  await page.click('#strip .strip-x'); await settleBars();
  assert.deepEqual([(await shown()).bottom, await page.evaluate(() => document.body.classList.contains('no-strip'))], [false, true], '× closes them');
  await page.mouse.move(400, 2); await settleBars(); await page.mouse.move(400, 24);
  for (const a of ['next', 'prev']) { await page.click('#mImage > summary'); await page.click(`#mImage [data-act="${a}"]`); } // from the Image menu (D65)
  await page.click('#mImage > summary'); await page.selectOption('#keepZoom', 'same-size'); await page.click('#mImage > summary');
  await page.mouse.move(700, 450); await page.mouse.move(720, 460);
  await page.waitForTimeout(2600);
  assert.deepEqual(await shown(), { top: false, bottom: false }, 'controls fade after a toolbar click');
  await page.keyboard.press('m'); await page.waitForTimeout(2300);
  assert.deepEqual(await shown(), { top: true, bottom: false }, 'M pins the toolbar only (D63)');
  const between = await page.evaluate(() => {
    const b = document.querySelector('#bar').getBoundingClientRect(), c = document.querySelector('#stage').getBoundingClientRect();
    return { top: Math.round(c.top - b.bottom), bottom: Math.round(innerHeight - c.bottom), vh: window.nonomacs.S.view.vh, want: Math.round(innerHeight - b.bottom) };
  });
  assert.deepEqual(between, { top: 0, bottom: 0, vh: between.want, want: between.want }, 'M: the image area sits under the toolbar (D40)');
  await page.keyboard.press('m'); await settleBars();
  assert.deepEqual(await shown(), { top: false, bottom: false }, 'M again puts them away');
  assert.deepEqual(await page.evaluate(() => [window.nonomacs.S.view.vw, window.nonomacs.S.view.vh]), [area.w, area.h], 'M off: the whole window again');
  await page.keyboard.press('i');
  assert.equal(await page.locator('#info').isVisible(), true, 'I opens the details drawer');
  assert.deepEqual(await page.evaluate(() => [window.nonomacs.S.view.vw, window.nonomacs.S.view.vh]), [area.w, area.h], 'the drawer does not resize the image');
  await page.keyboard.press('i');
  assert.equal(await page.locator('#info').isVisible(), false, 'I closes it');
  await page.keyboard.press('f');
  await page.waitForFunction(() => !!document.fullscreenElement);
  await page.mouse.move(600, 450); await settleBars();
  assert.deepEqual(await shown(), { top: false, bottom: false }, 'F: full screen, image only');
  await page.mouse.move(600, 2); await settleBars();
  assert.deepEqual(await shown(), { top: true, bottom: false }, 'F: the toolbar still comes from the edge (D31)');
  await page.keyboard.press('f');
  await page.waitForFunction(() => !document.fullscreenElement);
  await page.keyboard.press('Shift+T'); // the strip on, for the checks below
  const fails2 = [];
  const check2 = async (name, fn) => { try { await fn(); } catch (e) { fails2.push(`${name}: ${e.message}`); } };
  await check2('the menu bar stays one row at 700 px (D65)', async () => {
    await page.setViewportSize({ width: 700, height: 900 });
    await page.mouse.move(350, 2); await settleBars();
    const h = await page.evaluate(() => document.querySelector('#bar').offsetHeight);
    assert.ok(h <= 40, `one row (${h} px)`);
    assert.equal((await shown()).top, true, 'shown');
    await page.setViewportSize({ width: 1440, height: 900 });
  });
  for (let i = 0; i < 6; i++) await page.keyboard.press('Equal');
  await page.waitForFunction(() => !document.querySelector('#overview').hidden && window.nonomacs.S.ovBmp);
  await check2('the overview stays put when the strip shows', async () => {
    await page.mouse.move(700, 450); await settleBars();
    const a = (await page.locator('#overview').boundingBox()).y;
    await page.mouse.move(700, 897); await settleBars();
    const b = (await page.locator('#overview').boundingBox()).y;
    assert.equal(a, b);
  });
  await check2('the details drawer does not cover the overview', async () => {
    await page.keyboard.press('i');
    const hit = await page.evaluate(() => { const r = document.querySelector('#overview').getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('#overview') !== null; });
    await page.keyboard.press('i');
    assert.equal(hit, true);
  });
  await check2('the cursor stays during a long drag', async () => {
    await page.mouse.move(700, 450); await page.mouse.down();
    for (let i = 0; i < 25; i++) { await page.mouse.move(700 - i * 4, 450); await page.waitForTimeout(100); }
    const idle = await page.evaluate(() => document.body.classList.contains('idle'));
    await page.mouse.up();
    assert.equal(idle, false);
  });
  await check2('keyboard focus on a strip thumbnail shows the strip', async () => {
    await page.mouse.move(700, 450); await page.waitForTimeout(2300);
    await page.evaluate(() => document.querySelector('#strip button, #strip [tabindex]')?.focus({ focusVisible: true }));
    await settleBars();
    assert.equal((await shown()).bottom, true);
    await page.evaluate(() => document.activeElement.blur());
  });
  await check2('the details button names its key', async () => {
    assert.match(await page.locator('#infoBtn').getAttribute('title'), /\(I\)/);
  });
  await check2('in the window title bar (installed app, D66) the bar stays, the image sits under it, H keeps it', async () => {
    await page.evaluate(() => document.body.classList.add('wco')); // what the display-mode media query sets
    await page.mouse.move(700, 450); await page.mouse.move(720, 460); await page.waitForTimeout(2400);
    const geo = () => page.evaluate(() => { const b = document.querySelector('#bar'), r = b.getBoundingClientRect(), c = document.querySelector('#stage').getBoundingClientRect(); return [b.checkVisibility() && getComputedStyle(b).opacity === '1', Math.round(c.top - r.bottom), window.nonomacs.S.view.vh === Math.round(c.height)]; });
    assert.deepEqual(await geo(), [true, 0, true], 'no fading: it is the window title bar');
    await page.keyboard.press('h'); await page.waitForTimeout(300);
    assert.equal((await geo())[0], true, 'H hides the rest, not the title bar');
    await page.keyboard.press('h');
    await page.evaluate(() => document.body.classList.remove('wco'));
  });
  await check2('the viewer bar is a menu bar: File, View, Image, Help (D65)', async () => {
    assert.deepEqual(await page.evaluate(() => {
      const b = document.querySelector('#bar'), z = getComputedStyle(document.querySelector('#zoomLabel'));
      return [!!b.querySelector('.art'), [...b.querySelectorAll('details.menu > summary')].map((x) => x.textContent), b.querySelectorAll('.tools, .pills').length, z.backgroundColor, z.color, z.fontWeight];
    }), [true, ['File', 'View', 'Image', 'Help'], 0, 'rgba(0, 0, 0, 0)', 'rgb(255, 200, 97)', '400'], 'wordmark, four menus, no old toolbar; the zoom level plain amber text');
    assert.equal(await page.locator('#toHome').textContent(), await page.evaluate(() => `${window.nonomacs.S.dir?.name ?? 'images'}/`), 'the folder in the title leads back to the grid');
    await page.mouse.move(700, 450); await page.mouse.move(700, 2); await settleBars();
    await page.click('#mView > summary');
    const row = (q) => page.evaluate((q) => { const it = document.querySelector(q); return [it.querySelector('kbd')?.textContent, it.getAttribute('aria-checked')]; }, q);
    assert.deepEqual([await row('#mView [data-act="pin"]'), await row('#mView [data-act="strip"]'), await row('#mView [data-act="overview"]')],
      [['M', 'false'], ['Shift+T', String(await page.evaluate(() => window.nonomacs.settings.strip))], ['O', 'true']], 'items show their key (from KEYS) and a check mark');
    const it = await page.locator('#mView [data-act="info"]').boundingBox();
    await page.mouse.move(it.x + 20, it.y + it.height / 2, { steps: 8 }); await page.waitForTimeout(400); // down from the bar, past the edge zone
    await page.mouse.click(it.x + 20, it.y + it.height / 2);
    assert.deepEqual([await page.locator('#info').isVisible(), await page.locator('#mView').getAttribute('open')], [true, null], 'the menu stays while aiming; its item acts, and the menu closes');
    await page.keyboard.press('i');
    await page.mouse.move(700, 2); await settleBars();
    await page.click('#mView > summary'); await page.click('#mImage > summary');
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#bar details.menu')].filter((d) => d.open).map((d) => d.id)), ['mImage'], 'from one open menu, a click on another opens it alone');
    await page.keyboard.press('Escape');
    assert.deepEqual([await page.locator('#mImage').getAttribute('open'), await page.evaluate(() => document.body.classList.contains('viewing'))], [null, true], 'Esc closes the menu only');
    await page.keyboard.press('Alt+v');
    assert.equal(await page.locator('#mView').getAttribute('open'), '', 'Alt+V opens View');
    await page.keyboard.press('Escape');
  });
  await page.keyboard.press('Control+0');
  await page.keyboard.press('Shift+T'); // back to the default: no strip
  assert.deepEqual(fails2, [], 'review of the minimal UI');

  step = 'double-click zooms to 100 % and back to fit, without full screen (D29)';
  await page.keyboard.press('Control+0');
  await page.mouse.dblclick(500, 400);
  assert.ok(Math.abs(await page.evaluate(() => window.nonomacs.V.zoomLevel(window.nonomacs.S.view)) - 1) < 1e-9, '100 %');
  assert.equal(await page.evaluate(() => !!document.fullscreenElement), false, 'no full screen');
  await page.mouse.dblclick(500, 400);
  assert.equal((await view()).k, 1, 'back to fit');

  step = 'a caption names the image for a moment after each change (D30)';
  const cap = () => page.evaluate(() => { const c = document.querySelector('#caption'); return { on: c.checkVisibility() && getComputedStyle(c).opacity === '1', text: c.textContent }; });
  await page.mouse.move(700, 450); await page.waitForTimeout(2300);
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(300);
  let c = await cap();
  assert.equal(c.on, true, 'shown after the change');
  assert.match(c.text, /a2\.jpg.*2 \/ 3.*1600 × 1200.*%/);
  await page.waitForTimeout(2200);
  assert.equal((await cap()).on, false, 'fades');
  await page.keyboard.press('Equal'); await page.waitForTimeout(300);
  assert.equal((await cap()).on, true, 'a zoom change shows it too');
  await page.mouse.move(700, 2); await page.waitForTimeout(400);
  assert.equal((await cap()).on, false, 'hidden while the toolbar (which shows the same) is up');
  await page.mouse.move(700, 450);
  await page.keyboard.press('Control+0'); await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(() => window.nonomacs.S.item?.name === 'a1.jpg' && window.nonomacs.S.bmp);

  step = 'H hides all the info: image only, H again brings it back (D34)';
  const vis = (q) => page.evaluate((q) => { const e = document.querySelector(q); return !!e && e.checkVisibility() && getComputedStyle(e).opacity !== '0'; }, q);
  for (let i = 0; i < 4; i++) await page.keyboard.press('Equal');
  await page.waitForFunction(() => !document.querySelector('#overview').hidden && window.nonomacs.S.ovBmp);
  assert.equal(await vis('#overview'), true, 'overview before H');
  await page.keyboard.press('h'); await page.waitForTimeout(300);
  for (const q of ['#caption', '#overview']) assert.equal(await vis(q), false, `${q} hidden by H`);
  await page.mouse.move(700, 2); await page.waitForTimeout(400);
  assert.equal(await vis('#bar'), false, 'no toolbar, even at the edge');
  await page.keyboard.press('i');
  assert.equal(await vis('#info'), false, 'no details drawer');
  await page.keyboard.press('i');
  await page.mouse.move(700, 450);
  await page.keyboard.press('h'); await page.waitForTimeout(300);
  assert.equal(await vis('#overview'), true, 'H again: the info is back');
  const hist0 = await page.evaluate(() => window.nonomacs.settings.hist);
  await page.keyboard.press('Shift+H');
  assert.equal(await page.evaluate(() => window.nonomacs.settings.hist), !hist0, 'Shift+H toggles the histogram');
  await page.keyboard.press('Shift+H');
  await page.keyboard.press('Control+0');

  step = 'zoom in with the wheel and pan by dragging';
  const box = await page.locator('#stage').boundingBox();
  await page.mouse.move(box.x + 300, box.y + 200);
  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -200);
  await page.mouse.down(); await page.mouse.move(box.x + 250, box.y + 260, { steps: 4 }); await page.mouse.up();
  await page.waitForTimeout(100);
  const zoomed = await view();
  assert.ok(zoomed.k > 2, `zoomed in (k=${zoomed.k})`);
  assert.equal(await page.locator('#overview').isVisible(), true, 'overview shows when zoomed in');
  if (shots) await page.screenshot({ path: `${shots}/2-viewer-zoomed.png` });

  step = 'next image has the same size: zoom AND pan are kept';
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => window.nonomacs.S.item?.name === 'a2.jpg' && window.nonomacs.S.bmp);
  assert.deepEqual(await view(), zoomed, 'same view on a2.jpg');
  await page.waitForFunction(() => /zoom and pan kept/i.test(document.querySelector('#toast').textContent), null, { timeout: 3000 }); // set just after the paint
  assert.equal(await page.evaluate(() => document.querySelector('.thumb.cur')?.title), 'a2.jpg');

  step = 'next image has another size: back to fit';
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => window.nonomacs.S.item?.name === 'b.jpg' && window.nonomacs.S.bmp);
  const other = await view();
  assert.deepEqual([other.k, other.tx, other.ty], [1, 0, 0], 'different size resets to fit');

  step = 'keep zoom "always" keeps the zoom level on a different size';
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(() => window.nonomacs.S.item?.name === 'a2.jpg' && window.nonomacs.S.bmp);
  await setKeep('always');
  await page.mouse.move(box.x + 400, box.y + 300);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -200);
  await page.waitForTimeout(50);
  const before = await page.evaluate(() => window.nonomacs.V.zoomLevel(window.nonomacs.S.view));
  await page.keyboard.press('ArrowRight'); // focus left the select, so arrows navigate
  await page.waitForFunction(() => window.nonomacs.S.item?.name === 'b.jpg' && window.nonomacs.S.bmp);
  const after = await page.evaluate(() => window.nonomacs.V.zoomLevel(window.nonomacs.S.view));
  assert.ok(Math.abs(after - before) < 1e-9, `absolute zoom kept (${before} vs ${after})`);
  await setKeep('same-size');

  step = 'speed: an image decoded ahead is painted inside the keydown itself';
  await page.waitForFunction(() => { const { S } = window.nonomacs; return S.cache.get(S.list[(S.idx + 1) % S.list.length])?.bmp; });
  const sameTask = await page.evaluate(() => {
    const { S } = window.nonomacs;
    const want = S.list[(S.idx + 1) % S.list.length];
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    return { shown: S.item === want, painted: S.painted === S.bmp, ms: S.switches.at(-1) };
  });
  assert.deepEqual([sameTask.shown, sameTask.painted], [true, true], 'shown and painted before the keydown returns');
  console.log(`  decoded-ahead switch: ${sameTask.ms.toFixed(2)} ms of main thread`);

  step = 'speed: a held key never waits on a decode';
  const held = await page.evaluate(() => {
    const { S } = window.nonomacs;
    const next = S.list[(S.idx + 1) % S.list.length];
    const e = S.cache.get(next);
    if (e) { S.cache.delete(next); e.dead = true; } // as if it had not been decoded yet
    const before = S.idx;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', repeat: true, bubbles: true }));
    return { stayed: S.idx === before, decoding: S.cache.has(next) };
  });
  assert.deepEqual(held, { stayed: true, decoding: true }, 'stays on the current image and decodes the next one');
  await page.keyboard.press('ArrowLeft'); // back to b.jpg for the next steps
  await page.waitForFunction(() => window.nonomacs.S.item?.name === 'b.jpg');

  step = 'cache and paint edge cases (review of the speed work)';
  const fails = [];
  const check = async (name, fn) => { try { await fn(); } catch (e) { fails.push(`${name}: ${e.message}`); } };
  const settle = () => page.waitForFunction(() => { const { S } = window.nonomacs; return S.bmp && S.list[S.idx] === S.item; });
  const dropNext = (k = 1) => page.evaluate((k) => { // as if image idx+k had not been decoded yet
    const { S } = window.nonomacs; const it = S.list[(S.idx + k) % S.list.length]; const e = S.cache.get(it);
    if (e) { S.cache.delete(it); e.dead = true; } return it.name;
  }, k);

  await check('a pending jump target survives a list refresh', async () => {
    await settle();
    const r = await page.evaluate(() => {
      const { S, show } = window.nonomacs;
      const t = S.list[(S.idx + 1) % S.list.length]; const e = S.cache.get(t); if (e) { S.cache.delete(t); e.dead = true; }
      const p = show(S.list.indexOf(t));
      document.querySelector('#filter').dispatchEvent(new Event('input')); // list refresh while t decodes
      const idxOk = S.list[S.idx] === t; // prefetch plans around S.idx: it must stay on the target
      return p.then(() => ({ idxOk, shown: S.item === t, msg: document.querySelector('#msg').hidden }));
    });
    assert.deepEqual(r, { idxOk: true, shown: true, msg: true });
  });

  await check('a held key waits for a pending image instead of skipping it', async () => {
    await settle();
    const r = await page.evaluate(() => {
      const { S } = window.nonomacs; const n = S.list.length;
      const t = S.list[(S.idx + 1) % n]; const e = S.cache.get(t); if (e) { S.cache.delete(t); e.dead = true; }
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); // t now pending
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', repeat: true, bubbles: true }));
      return S.list[S.idx] === t;
    });
    assert.equal(r, true, 'repeat did not step past the pending image');
  });

  await check('the overview of the previous image is not drawn for the new one', async () => {
    await settle();
    for (let i = 0; i < 6; i++) await page.keyboard.press('Equal');
    await page.waitForFunction(() => window.nonomacs.S.ovBmp);
    await page.waitForFunction(() => { const { S } = window.nonomacs; return S.cache.get(S.list[(S.idx + 1) % S.list.length])?.bmp; });
    const stale = await page.evaluate(() => {
      const { S } = window.nonomacs; const old = S.ovBmp;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      return S.ovBmp === old;
    });
    assert.equal(stale, false);
    await page.keyboard.press('Control+0');
  });

  await check('with smoothing on, a sharp frame follows when magnified', async () => {
    await settle();
    await page.evaluate(() => { window.nonomacs.settings.smooth = true; });
    await page.keyboard.press('Control+1');
    await page.keyboard.press('Equal');
    await page.waitForTimeout(400);
    const q = await page.evaluate(() => document.querySelector('#stage').getContext('2d').imageSmoothingQuality);
    await page.evaluate(() => { window.nonomacs.settings.smooth = false; });
    await page.keyboard.press('Control+0');
    assert.equal(q, 'high');
  });

  await check('after a resize, an old fit copy is never drawn at the wrong size', async () => {
    await settle();
    await page.evaluate(() => {
      const { S } = window.nonomacs; window.__bad = 0;
      const loop = () => {
        const b = S.bmp, f = b?.fit, key = `${S.view.vw}x${S.view.vh}@${devicePixelRatio || 1}`;
        if (f && b.fitKey === key) {
          const s = Math.min(S.view.vw / b.width, S.view.vh / b.height) * (devicePixelRatio || 1);
          if (Math.abs(f.width - Math.round(b.width * s)) > 1) window.__bad++;
        }
        if (window.__watch) requestAnimationFrame(loop);
      };
      window.__watch = true; requestAnimationFrame(loop);
    });
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.waitForTimeout(700);
    // the moment a rebuild starts: the old copy must not count as the copy for the new size
    const startCheck = page.evaluate(() => new Promise((done) => {
      const { S, makeFit } = window.nonomacs;
      const t = setInterval(() => {
        if (S.view.vw <= 800) return; // wait in the page for the new size, before its own 200 ms rebuild
        clearInterval(t);
        const b = S.bmp, key = `${S.view.vw}x${S.view.vh}@${devicePixelRatio || 1}`;
        makeFit(b);
        const f = b.fit, s = Math.min(S.view.vw / b.width, S.view.vh / b.height) * (devicePixelRatio || 1);
        done(!(f && b.fitKey === key && Math.abs(f.width - Math.round(b.width * s)) > 1));
      }, 1);
    }));
    await page.setViewportSize({ width: 1440, height: 900 });
    const atStart = await startCheck;
    await page.waitForTimeout(700);
    const bad = await page.evaluate(() => { window.__watch = false; return window.__bad; }) + (atStart ? 0 : 1);
    assert.equal(bad, 0, `${bad} frames with a fit copy of the wrong size`);
  });

  await check('an image left on screen by a rotate is freed when another image is opened from the grid', async () => {
    await settle();
    await page.evaluate(() => {
      window.__old = window.nonomacs.S.bmp;
      const key = (k, o = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...o }));
      const other = window.nonomacs.S.idx === 0 ? 'End' : 'Home'; // open a different image from the grid
      key('r'); key('Escape'); key(other); key('Enter'); // in one task: the turned image is not decoded yet
    });
    await page.waitForFunction(() => window.nonomacs.S.bmp && window.nonomacs.S.bmp !== window.__old);
    await page.waitForTimeout(300);
    const w = await page.evaluate(() => window.__old.width); // a closed ImageBitmap reports width 0
    await page.keyboard.press('Shift+R').catch(() => {});
    assert.equal(w, 0, 'old bitmap closed');
  });

  await check('a decode that ends after a folder change does not show the old folder', async () => {
    await settle();
    const r = await page.evaluate(async () => {
      const { S, show, openDir, fromFiles } = window.nonomacs;
      const oldAll = S.all;
      const c = new OffscreenCanvas(10, 10); c.getContext('2d').fillRect(0, 0, 10, 10);
      const file = new File([await c.convertToBlob()], 'new.png', { type: 'image/png' });
      const t = S.list[(S.idx + 1) % S.list.length]; const e = S.cache.get(t); if (e) { S.cache.delete(t); e.dead = true; }
      const p = show(S.list.indexOf(t)); // pending
      document.querySelector('#toHome').click(); // to the grid, then a new folder, before t is decoded
      await openDir(fromFiles([file], 'New'));
      await p.catch(() => {}); await new Promise((r) => setTimeout(r, 300));
      return { fromOld: oldAll.includes(S.item), msg: document.querySelector('#msg').hidden };
    });
    assert.deepEqual(r, { fromOld: false, msg: true });
  });

  assert.deepEqual(fails, [], 'edge cases');
  step = 'reopen the three test images for the next steps';
  await page.evaluate(async () => {
    const make = async (name, w, h, hue) => {
      const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
      for (let x = 0; x < w; x += 50) for (let y = 0; y < h; y += 50) { g.fillStyle = `hsl(${(hue + x / 5 + y / 7) % 360} 70% 50%)`; g.fillRect(x, y, 50, 50); }
      return new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })], name, { type: 'image/jpeg' });
    };
    await window.nonomacs.openFiles([await make('a1.jpg', 1600, 1200, 0), await make('a2.jpg', 1600, 1200, 120), await make('b.jpg', 900, 1400, 240)]);
  });
  await page.waitForFunction(() => window.nonomacs.S.bmp && window.nonomacs.S.item?.name === 'a1.jpg');
  await page.keyboard.press('End');
  await page.waitForFunction(() => window.nonomacs.S.item?.name === 'b.jpg' && window.nonomacs.S.bmp);

  step = 'rotate swaps the size';
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.nonomacs.S.bmp?.width === 1400);
  await page.keyboard.press('Shift+R');
  await page.waitForFunction(() => window.nonomacs.S.bmp?.width === 900);

  step = 'Esc goes back to the grid, grouped by size';
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.body.classList.contains('home'));
  await page.waitForFunction(() => [...document.querySelectorAll('.tile img')].filter((i) => i.src.startsWith('blob:')).length === 3);
  const heads = await page.locator('#grid h3').allTextContents();
  assert.deepEqual(heads, ['1600 × 12002 images', '900 × 14001 image']); // title + count span
  assert.equal(await page.locator('.tile.sel span').textContent(), 'b.jpg', 'grid selection follows the viewer');
  assert.deepEqual(await page.locator('#sizeSel option').allTextContents(), ['All sizes · 3', '1600 × 1200 · 2', '900 × 1400 · 1']);
  await page.waitForFunction(() => document.querySelector('#hR').getAttribute('d').length > 10);
  if (shots) await page.screenshot({ path: `${shots}/3-home-grid.png` });

  step = 'grid: photos at their own proportions, no sidebar';
  const ratios = await page.evaluate(() => [...document.querySelectorAll('.tile img')].map((i) => { const r = i.getBoundingClientRect(); return [i.closest('.tile').item.name, r.width / r.height]; }));
  for (const [name, r] of ratios) assert.ok(Math.abs(r - (name === 'b.jpg' ? 900 / 1400 : 1600 / 1200)) < 0.03, `${name} tile ratio ${r.toFixed(3)}`);
  assert.equal(await page.locator('#side').count(), 0, 'no sidebar');
  assert.ok(await page.locator('#homeBar #filter').isVisible(), 'filter in the top bar');
  assert.ok((await page.locator('#home').boundingBox()).x < 1, 'the grid starts at the left edge');

  step = 'filter by name and size';
  await page.fill('#filter', 'a2');
  assert.equal(await page.locator('.tile').count(), 1);
  await page.fill('#filter', ''); await page.press('#filter', 'Enter'); // Enter leaves the filter field
  await page.selectOption('#sizeSel', '900 × 1400');
  assert.equal(await page.locator('.tile').count(), 1);
  await page.selectOption('#sizeSel', '');
  assert.equal(await page.locator('.tile').count(), 3);

  step = 'keyboard in the grid: arrows select, Enter opens';
  await page.keyboard.press('Home');
  assert.equal(await page.locator('.tile.sel span').textContent(), 'a1.jpg');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.locator('.tile.sel span').textContent(), 'b.jpg', 'Down: the next row');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.locator('.tile.sel span').textContent(), 'a1.jpg', 'Up: back, nearest in x');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.nonomacs.S.item?.name === 'a2.jpg' && document.body.classList.contains('viewing'));

  step = 'the position follows the image when the list changes during a decode';
  await page.evaluate(async () => {
    const { S, show } = window.nonomacs;
    const target = S.list.find((x) => x.name === 'b.jpg');
    const p = show(S.list.indexOf(target));
    const s = document.querySelector('#sort'); s.value = 'name-desc'; s.dispatchEvent(new Event('change')); // re-sorts the list while b.jpg decodes
    await p;
  });
  assert.equal(await page.evaluate(() => { const { S } = window.nonomacs; return S.list[S.idx] === S.item; }), true, 'S.idx points at the shown image');
  await page.evaluate(() => { const s = document.querySelector('#sort'); s.value = 'name-asc'; s.dispatchEvent(new Event('change')); }); // back (the bar is hidden in the viewer)

  step = 'shortcuts still work after clicking the checkbox and the slider';
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.body.classList.contains('home'));
  await page.click('#hView > summary'); await page.click('#group'); await page.click('#group');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('.tile.sel span').textContent(), 'a2.jpg', 'arrows move the selection after the checkbox');
  await page.locator('#tile').click(); await page.click('#hView > summary'); // closes the menu
  await page.keyboard.press('Home');
  assert.equal(await page.locator('.tile.sel span').textContent(), 'a1.jpg', 'keys work after the slider');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.nonomacs.S.item?.name === 'a2.jpg' && document.body.classList.contains('viewing'));

  step = 'a large folder is not redrawn on every frame while its headers are read';
  const renders = await page.evaluate(async () => {
    const c = new OffscreenCanvas(8, 8); c.getContext('2d').fillRect(0, 0, 8, 8);
    const blob = await c.convertToBlob({ type: 'image/png' });
    const files = Array.from({ length: 3000 }, (_, i) => new File([blob], `p${i}.png`, { type: 'image/png' }));
    const { S } = window.nonomacs;
    const start = S.renders;
    await window.nonomacs.openFiles(files);
    await new Promise((r) => { const t = setInterval(() => { if (S.all.every((x) => x.width === 8)) { clearInterval(t); r(); } }, 20); });
    await new Promise((r) => setTimeout(r, 600)); // let the last refresh run
    return { n: S.renders - start, grouped: document.querySelector('#grid h3')?.textContent };
  });
  console.log(`  large folder: ${renders.n} list refreshes`);
  assert.ok(renders.n <= 12, `${renders.n} list refreshes for 3000 files`);
  assert.equal(renders.grouped, '8 × 83000 images', 'final refresh shows every size');

  step = 'one image opened: step through its folder (D28)';
  await page.evaluate(async () => {
    // a real folder in the origin's private storage: the same handle API as a folder on disk
    const root = await navigator.storage.getDirectory();
    const trip = await root.getDirectoryHandle('trip', { create: true });
    const other = await root.getDirectoryHandle('other', { create: true });
    const c = new OffscreenCanvas(1200, 800); c.getContext('2d').fillRect(0, 0, 600, 400);
    const jpg = await c.convertToBlob({ type: 'image/jpeg' });
    for (const n of ['t1.jpg', 't2.jpg', 't3.jpg']) { const w = await (await trip.getFileHandle(n, { create: true })).createWritable(); await w.write(jpg); await w.close(); }
    const w = await (await other.getFileHandle('o1.jpg', { create: true })).createWritable(); await w.write(jpg); await w.close();
    window.__h = { trip, other, t2: await trip.getFileHandle('t2.jpg') };
    window.showOpenFilePicker = async () => [window.__h.t2];
    window.showDirectoryPicker = async (o) => { window.__startIn = o?.startIn; return window.__pick || window.__h.trip; };
  });
  const names = () => page.evaluate(() => window.nonomacs.S.list.map((x) => x.name).join(','));
  const current = () => page.evaluate(() => window.nonomacs.S.item?.name);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.body.classList.contains('home'));
  await page.click('#hFile > summary'); await page.click('#openFiles');
  await page.waitForFunction(() => window.nonomacs.S.item?.name === 't2.jpg' && window.nonomacs.S.bmp && document.body.classList.contains('viewing'));
  assert.equal(await names(), 't2.jpg', 'shown at once, alone');
  assert.ok(await page.locator('#ask').isVisible(), 'offers the folder');
  await page.click('#ask button.primary');
  await page.waitForFunction(() => window.nonomacs.S.list.length === 3 && window.nonomacs.S.bmp);
  assert.equal(await current(), 't2.jpg', 'still on the opened image');
  assert.equal(await page.evaluate(() => window.__startIn?.isSameEntry(window.__h.t2)), true, 'the picker starts in the image\'s folder');
  assert.equal(await page.locator('#ask').isVisible(), false);
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => window.nonomacs.S.item?.name === 't3.jpg');
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(() => window.nonomacs.S.item?.name === 't1.jpg');

  // the second time: the folder is known and allowed, so no prompt
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.__startIn = null; });
  await page.click('#hFile > summary'); await page.click('#openFiles');
  await page.waitForFunction(() => window.nonomacs.S.list.length === 3 && window.nonomacs.S.item?.name === 't2.jpg' && window.nonomacs.S.bmp);
  assert.equal(await page.locator('#ask').isVisible(), false, 'known folder: no prompt');
  assert.equal(await page.evaluate(() => window.__startIn), null, 'known folder: no picker');
  assert.equal(await page.evaluate(() => window.nonomacs.S.dir.name), 'trip');

  // a picked folder that does not hold the image: that folder opens, from its first image
  await page.evaluate(() => { indexedDB.deleteDatabase('nonomacs'); window.__pick = window.__h.other; });
  await page.keyboard.press('Escape');
  await page.click('#hFile > summary'); await page.click('#openFiles');
  await page.waitForFunction(() => window.nonomacs.S.item?.name === 't2.jpg' && window.nonomacs.S.bmp);
  await page.click('#ask button.primary');
  await page.waitForFunction(() => window.nonomacs.S.dir?.name === 'other' && window.nonomacs.S.item?.name === 'o1.jpg');

  // several images picked: no prompt
  await page.evaluate(async () => { window.showOpenFilePicker = async () => [window.__h.t2, await window.__h.trip.getFileHandle('t3.jpg')]; window.__pick = null; });
  await page.keyboard.press('Escape');
  await page.click('#hFile > summary'); await page.click('#openFiles');
  await page.waitForFunction(() => window.nonomacs.S.list.length === 2 && window.nonomacs.S.bmp);
  assert.equal(await page.locator('#ask').isVisible(), false, 'several images: no prompt');

  // no file system access (Firefox, Safari): the picker gives a bare file; a tip says how to get the folder
  await page.evaluate(() => { delete window.showOpenFilePicker; delete window.showDirectoryPicker; });
  await page.keyboard.press('Escape');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#hFile > summary').then(() => page.click('#openFiles'))]);
  await chooser.setFiles({ name: 'solo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await page.evaluate(async () => { const c = new OffscreenCanvas(40, 30); c.getContext('2d').fillRect(0, 0, 9, 9); return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())]; })) });
  await page.waitForFunction(() => window.nonomacs.S.item?.name === 'solo.jpg');
  assert.match(await page.locator('#toast').textContent(), /Ctrl\+A|drop/i, 'tip without the API');

  step = 'help dialog';
  await page.keyboard.press('?');
  assert.equal(await page.locator('#help').isVisible(), true);
  // terminal help (D44): a menu bar About / Keys, a terminal-session About, a keyboard map
  assert.deepEqual(await page.locator('#help [role=tab]').allTextContents(), ['About', 'Keys'], 'two tabs, named only (no F1 / F2)');
  assert.deepEqual(await page.evaluate(async () => {
    await document.fonts.ready;
    const ff = (q) => getComputedStyle(document.querySelector(q)).fontFamily;
    return [document.fonts.check('13px "IBM Plex Mono"'), /^"?IBM Plex Mono/.test(ff('body')), /^"?IBM Plex Mono/.test(ff('#helpAbout .out')), /Plex/.test(ff('#helpAbout .art')), [...document.querySelectorAll('*')].filter((e) => getComputedStyle(e).animationIterationCount === 'infinite').length];
  }), [true, true, true, false, 0], 'IBM Plex Mono everywhere but the wordmark; no blinking block (D54)');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => getComputedStyle(e).borderRadius !== '0px').map((e) => e.id || e.className || e.tagName).slice(0, 8)),
    [], 'square corners everywhere: an old design has no rounded borders (D56)');
  assert.deepEqual(await page.evaluate(() => ['#group', '#tile'].map((q) => getComputedStyle(document.querySelector(q)).appearance)), ['none', 'none'],
    'the checkbox and the slider are drawn square too, not by the browser (D56)');
  assert.equal(await page.locator('#helpAbout').isVisible(), true, 'opens on About');
  assert.equal(await page.locator('#helpKeys').isVisible(), false);
  await page.keyboard.press('k');
  assert.equal(await page.locator('#helpKeys').isVisible(), true, 'k: the Keys tab');
  assert.equal(await page.locator('#helpAbout').isVisible(), false);
  assert.equal(await page.evaluate(() => document.body.classList.contains('quiet') || document.body.classList.contains('drawer-info')), false, 'keys in the dialog do not reach the viewer');
  assert.ok((await page.locator('#keyList li').count()) > 25, 'every shortcut is listed');
  assert.deepEqual(await page.evaluate(() => [document.querySelector('#kbd').checkVisibility(), document.querySelector('#kbdToggle').textContent, [...document.querySelectorAll('#keyList li')].filter((li) => { const r = li.getBoundingClientRect(), u = document.querySelector('#keyList').getBoundingClientRect(); return r.bottom <= u.bottom + 1; }).length >= 14]),
    [false, '▸ The keyboard map shows which keys do something[m] Show it', true], 'the list first: no keyboard map, at least 14 shortcuts in view (D82)');
  await page.keyboard.press('m');
  assert.deepEqual(await page.evaluate(() => [document.querySelector('#kbd').checkVisibility(), document.querySelector('#kbdToggle b').textContent]), [true, '[m] Hide it'], 'm shows the keyboard map');
  assert.equal(await page.locator('#keyList li', { hasText: /colour|sync/i }).count(), 0, 'no colour picker, no tab sync (D48, D49)');
  const lit = await page.locator('#kbd .key.lit').evaluateAll((ks) => ks.map((k) => k.textContent));
  for (const k of ['Esc', 'F1', '1', '0', '-', '=', 'R', 'T', 'I', 'O', 'A', 'F', 'H', 'B', 'M', '/', 'Enter', 'Shift', 'Ctrl', 'Home', 'End', 'PgUp', 'PgDn', '←', '→', '↑', '↓'])
    assert.ok(lit.includes(k), `key ${k} is lit`);
  for (const k of ['Q', 'W', 'Z', 'F5', 'C', 'Alt', 'D']) assert.ok(!lit.includes(k), `key ${k} is not used, not lit`);
  await page.locator('#kbd .key.lit', { hasText: /^R$/ }).hover();
  assert.match(await page.locator('#kbdStatus').textContent(), /Rotate right.*Rotate left/, 'pointing at R tells what it does');
  await page.locator('#keyList li', { hasText: 'Histogram' }).hover();
  assert.deepEqual(await page.locator('#kbd .key.hl').allTextContents(), ['H', 'Shift', 'Shift'], 'pointing at a shortcut lights its keys');
  assert.deepEqual(await page.evaluate(() => { const u = document.querySelector('#keyList'); return [getComputedStyle(u).columnCount, u.scrollWidth <= u.clientWidth, u.scrollHeight > u.clientHeight]; }),
    ['auto', true, true], 'the shortcuts are one list that scrolls down, not sideways (D80)');
  await page.click('#keyFind'); await page.keyboard.type('rotate');
  const listed = () => page.locator('#keyList li:visible').allTextContents();
  assert.deepEqual([await page.locator('#helpKeys').isVisible(), (await listed()).length, (await listed()).every((t) => /rotate/i.test(t))], [true, 2, true], 'search keeps the matches; typing a or k does not switch tabs');
  await page.fill('#keyFind', 'ctrl+o');
  assert.deepEqual(await listed(), ['Ctrl+OOpen images'], 'search by key too');
  await page.fill('#keyFind', 'zzz');
  assert.deepEqual([(await listed()).length, await page.locator('#keyNone').isVisible()], [0, true], 'nothing matches: it says so');
  await page.fill('#keyFind', '');
  assert.deepEqual([(await listed()).length > 25, await page.locator('#keyNone').isVisible()], [true, false], 'cleared: every shortcut again');
  await page.click('#tabKeys'); // the tab keys work again once the search is left
  await page.click('#kbdToggle');
  assert.equal(await page.locator('#kbd').isVisible(), false, 'a click on the line hides the map again');
  await page.keyboard.press('a');
  assert.equal(await page.locator('#helpAbout').isVisible(), true, 'a: back to About');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('#helpKeys').isVisible(), true, '→ switches tabs');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#help').isVisible(), false);
  assert.equal(await page.evaluate(() => document.body.classList.contains('viewing')), true, 'Esc closed the dialog only');

  step = 'about: who makes it, the version, the source and the app (D35)';
  await page.keyboard.press('?');
  const about = await page.evaluate(() => ({
    text: document.querySelector('#helpAbout').textContent,
    links: [...document.querySelectorAll('#helpAbout a')].map((a) => a.href),
  }));
  assert.match(about.text, /Made by Nicolas Karasiak, and Claude/);
  assert.match(about.text, /dev/, 'the version (dev when run locally)');
  for (const u of ['https://github.com/nkarasiak/nonomacs', 'https://nkarasiak.github.io/nonomacs/', 'https://nomacs.org/', 'https://github.com/nkarasiak/nonomacs/issues'])
    assert.ok(about.links.includes(u), `link ${u}`);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape'); // to the folder page: it has its own ? button
  await page.waitForFunction(() => document.body.classList.contains('home'));
  await page.click('#hHelp > summary'); await page.click('#homeBar [data-act="help"]');
  assert.equal(await page.locator('#help').isVisible(), true, 'the folder page opens it too');
  await page.click('#help .xc');
  assert.equal(await page.locator('#help').isVisible(), false, 'the Close item closes it');
  await page.click('#hHelp > summary'); await page.click('#homeBar [data-act="help"]');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.body.classList.contains('viewing') && window.nonomacs.S.bmp);

  step = 'no tab sync (D49)';
  assert.equal(await page.locator('#syncBtn').count(), 0, 'no Sync tabs button');
  assert.equal(await page.evaluate(() => 'sync' in window.nonomacs.settings), false, 'no sync setting');

  step = 'installable: manifest and service worker';
  const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
  assert.equal(sw, true, 'service worker active');
  const cached = await page.evaluate(async () => (await caches.keys()).length);
  assert.ok(cached >= 1, 'app shell cached');
  const manifest = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
  assert.equal(manifest.display, 'standalone');

  step = 'offline reload still loads the app';
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => !!window.nonomacs);
  assert.ok(await page.evaluate(async () => (await document.fonts.load('13px "IBM Plex Mono"')).length > 0), 'the font loads offline');
  await context.setOffline(false);

  step = 'the thumbnail strip scrolls sideways only, and the thumbnails fit (D33)';
  await page.evaluate(async () => {
    const c = new OffscreenCanvas(300, 200); c.getContext('2d').fillRect(0, 0, 150, 100);
    const b = await c.convertToBlob({ type: 'image/jpeg' });
    await window.nonomacs.openFiles(Array.from({ length: 40 }, (_, i) => new File([b], `s${String(i).padStart(2, '0')}.jpg`, { type: 'image/jpeg' })));
  });
  await page.waitForFunction(() => window.nonomacs.S.list.length === 40 && document.body.classList.contains('viewing'));
  await page.keyboard.press('Shift+T'); // the thumbnails have their own key; M is the toolbar only (D63)
  await page.waitForTimeout(400);
  const strip = await page.evaluate(() => {
    const s = document.querySelector('#strip'), r = s.getBoundingClientRect();
    const t = s.querySelector('.thumb').getBoundingClientRect();
    return { sideways: s.scrollWidth > s.clientWidth, vertical: s.scrollHeight > s.clientHeight, fits: t.top >= r.top && t.bottom <= r.top + s.clientHeight };
  });
  assert.deepEqual(strip, { sideways: true, vertical: false, fits: true });
  const left0 = await page.evaluate(() => document.querySelector('#strip').scrollLeft);
  const sb = await page.locator('#strip').boundingBox();
  await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(200);
  assert.ok((await page.evaluate(() => document.querySelector('#strip').scrollLeft)) > left0, 'the wheel scrolls the strip sideways');
  await page.keyboard.press('Shift+T');

  step = 'stepping through images of mixed sizes: only the current thumbnail changes, no blinking neighbours';
  await page.evaluate(async () => {
    const mk = async (i) => { const c = new OffscreenCanvas(i % 2 ? 900 : 1600, 1200); c.getContext('2d').fillRect(0, 0, 9, 9); return new File([await c.convertToBlob({ type: 'image/jpeg' })], `m${i}.jpg`, { type: 'image/jpeg' }); };
    await window.nonomacs.openFiles(await Promise.all(Array.from({ length: 10 }, (_, i) => mk(i))));
  });
  await page.waitForFunction(() => window.nonomacs.S.list.length === 10 && window.nonomacs.S.bmp && window.nonomacs.S.all.every((x) => x.width));
  await page.keyboard.press('Shift+T'); await page.waitForTimeout(300);
  await page.evaluate(() => {
    window.__touched = new Set();
    window.__mo = new MutationObserver((ms) => { for (const m of ms) if (m.attributeName === 'class') window.__touched.add(m.target.item?.name); });
    window.__mo.observe(document.querySelector('#strip'), { subtree: true, attributes: true });
  });
  const seen = [await page.evaluate(() => window.nonomacs.S.item.name)];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction((prev) => window.nonomacs.S.item?.name !== prev && window.nonomacs.S.bmp && document.querySelector('#strip .thumb.cur')?.item === window.nonomacs.S.item, seen.at(-1)); // marked once on screen: a key before that skips it, by design
    seen.push(await page.evaluate(() => window.nonomacs.S.item.name));
  }
  assert.deepEqual(await page.evaluate(() => { window.__mo.disconnect(); return [...window.__touched].sort(); }), seen.sort(), 'only the thumbnails stepped through changed');
  await page.keyboard.press('Shift+T');

  step = 'a changed default reaches people who saved settings before (D37)';
  await page.evaluate(() => localStorage.setItem('nonomacs.settings', JSON.stringify({ strip: true, smooth: true, pin: false }))); // saved by an older version
  await page.reload();
  await page.waitForFunction(() => !!window.nonomacs);
  assert.deepEqual(await page.evaluate(() => { const s = window.nonomacs.settings; return [s.strip, s.smooth, s.pin, document.body.classList.contains('pinned')]; }), [false, true, true, true], 'strip and the shown menu bar (D69): new defaults; smooth: kept');
  await page.evaluate(() => localStorage.setItem('nonomacs.settings', JSON.stringify({ ...window.nonomacs.settings, pin: false }))); await page.reload(); await page.waitForFunction(() => !!window.nonomacs); // the steps below test the hiding bar

  step = 'folder page (design A): newest first, no grouping, one menu each for sort, size, view, open; date headers (D38)';
  {
    const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } }); // a first visit: no saved settings
    const p2 = await ctx2.newPage();
    p2.on('pageerror', (e) => errors.push(`pageerror (folder page): ${e.message}`));
    await p2.goto(`http://127.0.0.1:${PORT}/`);
    await p2.waitForFunction(() => !!window.nonomacs);
    // the landing as a terminal session (D55): its commands work by click or by their key
    assert.deepEqual(await p2.locator('#empty .cmds button:visible').allTextContents(), ['[o] Open a folder…', '[i] Open images…', '[?] Shortcuts'], 'landing commands');
    assert.equal(await p2.locator('#homeBar').isVisible(), false, 'no top bar on the landing');
    await p2.evaluate(() => { window.showDirectoryPicker = async () => { window.__picked = true; throw new DOMException('cancelled', 'AbortError'); }; });
    await p2.keyboard.press('o');
    await p2.waitForFunction(() => window.__picked);
    await p2.evaluate(() => dispatchEvent(new Event('beforeinstallprompt', { cancelable: true })));
    assert.equal(await p2.locator('#emptyInstall').isVisible(), true, 'the landing offers to install the app');
    await p2.keyboard.press('?');
    assert.equal(await p2.locator('#help').isVisible(), true, '? opens the help');
    assert.deepEqual(await p2.evaluate(() => [document.querySelector('#helpKeys').checkVisibility(), document.activeElement.id]), [true, 'keyFind'], 'on the landing, [?] Shortcuts opens the Keys tab, ready to search (D79)');
    await p2.keyboard.press('Escape');
    await p2.click('#empty [data-act=help]');
    assert.equal(await p2.locator('#helpKeys').isVisible(), true, 'clicking Shortcuts too');
    await p2.keyboard.press('Escape');
    if (shots) await p2.screenshot({ path: `${shots}/14-landing.png` });
    for (const width of [960, 390]) { // the wordmark fits: no sideways scroll on the landing
      await p2.setViewportSize({ width, height: 800 });
      assert.equal(await p2.evaluate(() => { const e = document.querySelector('#empty'); return e.scrollWidth <= e.clientWidth; }), true, `the landing fits ${width} px`);
    }
    for (const [width, size] of [[2560, 16.64], [1440, 13.5]]) { // large screens: centred, a little larger (D78)
      await p2.setViewportSize({ width, height: 1000 });
      assert.deepEqual(await p2.evaluate(() => {
        const e = document.querySelector('#empty'), kids = [...e.children].filter((c) => c.checkVisibility()).map((c) => c.getBoundingClientRect());
        const l = Math.min(...kids.map((r) => r.left)), r = Math.max(...kids.map((r) => r.right));
        return [Math.abs(l - (innerWidth - r)) <= 2, +parseFloat(getComputedStyle(e).fontSize).toFixed(2)];
      }), [true, size], `the landing is centred at ${width} px, its text ${size} px`);
    }
    await p2.setViewportSize({ width: 1280, height: 800 });
    await p2.evaluate(async () => {
      const day = 864e5, now = Date.now();
      const mk = async (name, w, h, age) => { const c = new OffscreenCanvas(w, h); c.getContext('2d').fillRect(0, 0, 9, 9); return new File([await c.convertToBlob({ type: 'image/jpeg' })], name, { type: 'image/jpeg', lastModified: now - age }); };
      const { openDir, fromFiles } = window.nonomacs;
      await openDir(fromFiles([await mk('old.jpg', 600, 400, 400 * day), await mk('new.jpg', 600, 400, 60e3), await mk('mid.jpg', 400, 600, day), await mk('new2.jpg', 600, 400, 120e3)], 'Trip'));
    });
    await p2.waitForFunction(() => window.nonomacs.S.list.length === 4 && window.nonomacs.S.all.every((x) => x.width));
    await p2.waitForTimeout(500); // the size menu follows the header reads
    const order = await p2.evaluate(() => window.nonomacs.S.list.map((x) => x.name).join(','));
    assert.deepEqual(await p2.evaluate(() => {
      const pc = (q, w = '::before') => getComputedStyle(document.querySelector(q), w).content;
      const brand = document.querySelector('#homeBar .brand'), box = (q) => { const c = getComputedStyle(document.querySelector(q)); return [c.height, c.borderTopStyle]; };
      return [pc('#folder'), document.querySelector('#folder .n').textContent, pc('#grid h3'), pc('label:has(#sort)', '::after'), pc('#infoName'), pc('#openViewer', '::after'),
        brand?.checkVisibility() ?? false, brand.querySelector('.art')?.textContent === document.querySelector('#empty .art').textContent && brand.getBoundingClientRect().height <= 16, box('#filter'), box('#sort'), getComputedStyle(document.querySelector('#sizeSel')).paddingRight];
    }), ['none', '4', 'none', '"▾"', 'none', '"Enter"', true, true, ['24px', 'solid'], ['24px', 'solid'], '26px'],
      'the folder page: the landing wordmark as the logo, boxed controls as in C, no $ ls (D57, D60, D61)');
    step = 'the folder page has the same menu bar as the photo view (D68)';
    assert.deepEqual(await p2.evaluate(() => {
      const names = (q) => [...document.querySelectorAll(`${q} .menus summary`)].map((e) => e.textContent);
      return [names('#homeBar'), names('#homeBar').join() === names('#bar').join(), document.querySelector('#homeBar').getBoundingClientRect().height <= 33,
        getComputedStyle(document.querySelector('#homeBar .brand .art')).fontSize === getComputedStyle(document.querySelector('#bar .art')).fontSize,
        [...document.querySelectorAll('#homeBar > button, #homeBar > details')].length, document.querySelector('#openDir kbd')?.textContent];
    }), [['File', 'View', 'Image', 'Help'], true, true, true, 0, 'Ctrl+Shift+O'], 'File View Image Help, 32 px, the same logo; no ⋯ / Open / ? buttons; keys shown');
    await p2.keyboard.press('Alt+v');
    assert.deepEqual(await p2.evaluate(() => [document.querySelector('#hView').open, document.querySelector('#hView [data-act=info]').getAttribute('aria-checked') === String(window.nonomacs.settings.info)]), [true, true], 'Alt+V opens View; Details shows whether the panel is on');
    await p2.locator('#hImage > summary').hover();
    assert.deepEqual(await p2.evaluate(() => [document.querySelector('#hView').open, document.querySelector('#hImage').open]), [false, true], 'pointing moves to the next open menu');
    await p2.keyboard.press('Escape');
    assert.equal(await p2.evaluate(() => !document.querySelector('details.menu[open]') && document.body.classList.contains('has-folder')), true, 'Esc closes the menu, not the folder');
    const vp = p2.viewportSize(); await p2.setViewportSize({ width: 390, height: 844 });
    const out = [];
    for (const m of ['#hView', '#hHelp']) { await p2.click(`${m} > summary`); out.push(await p2.evaluate((q) => { const r = document.querySelector(`${q} .pop`).getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.width > 0; }, m)); await p2.keyboard.press('Escape'); }
    assert.deepEqual(out, [true, true], 'on a phone the menus stay on the screen');
    await p2.setViewportSize(vp);
    assert.equal(order, 'new.jpg,new2.jpg,mid.jpg,old.jpg', 'newest first by default');
    assert.equal(await p2.locator('#sort').inputValue(), 'date-desc');
    assert.equal(await p2.locator('#group').isChecked(), false, 'not grouped by size');
    const heads = await p2.locator('#grid h3').allTextContents();
    assert.equal(heads.length, 3, `date headers: ${heads}`);
    assert.match(heads[0], /^Today/); assert.match(heads[1], /^Yesterday/); assert.match(heads[2], /\d{4}/);
    assert.deepEqual(await p2.locator('#sizeSel option').allTextContents(), ['All sizes · 4', '600 × 400 · 3', '400 × 600 · 1'], 'one size menu, most common first');
    assert.equal(await p2.locator('#chips').count(), 0, 'no row of size buttons');
    await p2.selectOption('#sort', 'name-asc');
    assert.equal(await p2.evaluate(() => window.nonomacs.S.list.map((x) => x.name).join(',')), 'mid.jpg,new.jpg,new2.jpg,old.jpg');
    assert.equal(await p2.locator('#grid h3').count(), 0, 'no date headers when sorted by name');
    await p2.selectOption('#sort', 'size-desc');
    await p2.selectOption('#sort', 'date-asc');
    assert.equal(await p2.evaluate(() => window.nonomacs.S.list[0].name), 'old.jpg', 'oldest first');
    assert.equal(await p2.locator('#group').isVisible(), false, 'group by size sits in the View menu');
    await p2.click('#hView > summary');
    await p2.click('#group');
    assert.deepEqual(await p2.locator('#grid h3').allTextContents(), ['600 × 4003 images', '400 × 6001 image'], 'grouping replaces the date headers');
    await p2.click('#grid'); // a click outside closes the menu
    assert.equal(await p2.locator('#group').isVisible(), false);
    assert.equal(await p2.locator('#openFiles').isVisible(), false, 'Open folder / images sit in the File menu');
    await p2.click('#hFile > summary');
    assert.equal(await p2.locator('#openFiles').isVisible(), true);
    if (shots) await p2.screenshot({ path: `${shots}/10-folder-a.png` });
    await p2.keyboard.press('Escape');

    step = 'grid: pointing selects (the details follow), one click opens, a double-click opens without zooming (D47)';
    await p2.locator('.tile', { hasText: 'mid.jpg' }).hover();
    assert.equal(await p2.locator('.tile.sel span').textContent(), 'mid.jpg', 'pointing at a tile selects it');
    await p2.locator('.tile', { hasText: 'old.jpg' }).click();
    await p2.waitForFunction(() => window.nonomacs.S.item?.name === 'old.jpg' && window.nonomacs.S.bmp && document.body.classList.contains('viewing'));
    await p2.keyboard.press('Escape'); await p2.waitForFunction(() => document.body.classList.contains('home'));
    await p2.locator('.tile', { hasText: 'new2.jpg' }).dblclick();
    await p2.waitForFunction(() => window.nonomacs.S.item?.name === 'new2.jpg' && window.nonomacs.S.bmp && document.body.classList.contains('viewing'));
    await p2.waitForTimeout(300);
    assert.deepEqual(await p2.evaluate(() => { const v = window.nonomacs.S.view; return [v.k, v.tx, v.ty]; }), [1, 0, 0], 'a habitual double-click does not also zoom the opened image');
    await ctx2.close();
  }

  for (const mode of ['observer', 'fallback', 'errored']) {
    step = `the folder stays live: added, removed, changed files and subfolders show up (D42, ${mode})`;
    const ctx3 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    if (mode === 'fallback') await ctx3.addInitScript(() => { delete window.FileSystemObserver; }); // browsers without it: re-read on focus
    if (mode === 'errored') await ctx3.addInitScript(() => { // an observer that fails once and then stays silent
      window.FileSystemObserver = class { constructor(cb) { this.cb = cb; } async observe() { setTimeout(() => this.cb([{ type: 'errored' }], this), 0); } disconnect() {} };
    });
    const p3 = await ctx3.newPage();
    p3.on('pageerror', (e) => errors.push(`pageerror (live folder, ${mode}): ${e.message}`));
    await p3.goto(`http://127.0.0.1:${PORT}/`);
    await p3.waitForFunction(() => !!window.nonomacs);
    await p3.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const d = await root.getDirectoryHandle('live', { create: true });
      window.__put = async (name, w, age) => { // w: image width; age: seconds ago, for the newest-first order
        const c = new OffscreenCanvas(w, 300); c.getContext('2d').fillRect(0, 0, 9, 9);
        const wr = await (await d.getFileHandle(name, { create: true })).createWritable(); await wr.write(await c.convertToBlob({ type: 'image/jpeg' })); await wr.close();
      };
      window.__rm = (name) => d.removeEntry(name, { recursive: true });
      window.__mkdir = (name) => d.getDirectoryHandle(name, { create: true });
      await window.__put('a.jpg', 800); await window.__put('b.jpg', 800);
      window.showDirectoryPicker = async () => d;
    });
    const kick = () => (mode !== 'observer' ? p3.evaluate(() => dispatchEvent(new Event('focus'))) : null);
    const until = async (fn, arg) => { await kick(); await p3.waitForFunction(fn, arg, { timeout: 8000 }); };
    const names3 = () => p3.evaluate(() => window.nonomacs.S.all.map((x) => x.name).sort().join(','));
    await p3.click('#emptyDir'); // the landing's [o] (D55)
    await p3.waitForFunction(() => window.nonomacs.S.all.length === 2 && window.nonomacs.S.all.every((x) => x.width));
    await p3.evaluate(() => { window.__a = window.nonomacs.S.all.find((x) => x.name === 'a.jpg'); });

    await p3.evaluate(() => window.__put('c.jpg', 800));
    await until(() => window.nonomacs.S.all.length === 3);
    assert.equal(await names3(), 'a.jpg,b.jpg,c.jpg', 'a new file appears');
    assert.equal(await p3.evaluate(() => window.nonomacs.S.all.includes(window.__a)), true, 'unchanged files keep their item (thumbnail, header)');
    assert.equal(await p3.locator('.tile').count(), 3, 'and in the grid');

    await p3.evaluate(() => window.__mkdir('sub'));
    await until(() => window.nonomacs.S.dirs.some((d) => d.name === 'sub'));
    await p3.waitForTimeout(700); assert.equal(await p3.locator('.sub').count(), 0, 'a new subfolder, still empty: not shown (D92)');
    await p3.evaluate(async () => { const s = await window.__mkdir('sub'), w = await (await s.getFileHandle('s.png', { create: true })).createWritable(); const c = new OffscreenCanvas(9, 9); c.getContext('2d').fillRect(0, 0, 9, 9); await w.write(await c.convertToBlob()); await w.close(); dispatchEvent(new Event('focus')); });
    await p3.waitForFunction(() => document.querySelector('.sub b')?.textContent === 'sub/', null, { timeout: 5000 });
    assert.ok((await p3.locator('#folder select option').allTextContents()).includes('sub/'), 'an image copied into it: its card, and in the crumb');

    await p3.evaluate(() => window.__rm('a.jpg'));
    await until(() => !window.nonomacs.S.all.some((x) => x.name === 'a.jpg'));
    assert.equal(await p3.locator('.tile').count(), 2, 'a deleted file goes away');

    await p3.evaluate(() => window.__put('b.jpg', 400));
    await until(() => window.nonomacs.S.all.find((x) => x.name === 'b.jpg')?.width === 400);
    assert.equal(await names3(), 'b.jpg,c.jpg', 'a changed file is read again, not doubled');

    await p3.locator('.tile', { hasText: 'c.jpg' }).click(); // one click opens it (D47)
    await p3.waitForFunction(() => window.nonomacs.S.item?.name === 'c.jpg' && window.nonomacs.S.bmp && document.body.classList.contains('viewing'));
    await p3.evaluate(() => window.__rm('c.jpg'));
    await until(() => window.nonomacs.S.item?.name === 'b.jpg' && window.nonomacs.S.bmp && window.nonomacs.S.list.length === 1);
    assert.equal(await p3.evaluate(() => document.body.classList.contains('viewing')), true, 'the shown image deleted: the viewer moves to a neighbour');

    // back on the grid, the last image shown changes, then is deleted: the viewer must not show the old one
    await p3.evaluate(() => window.__put('c.jpg', 800));
    await until(() => window.nonomacs.S.all.length === 2);
    await p3.keyboard.press('Escape'); await p3.waitForFunction(() => document.body.classList.contains('home'));
    await p3.evaluate(() => window.__put('b.jpg', 600));
    await until(() => window.nonomacs.S.all.find((x) => x.name === 'b.jpg')?.width === 600);
    await p3.locator('.tile', { hasText: 'b.jpg' }).click(); await p3.keyboard.press('Escape'); // grid selection on b, if Escape leaves the grid nothing
    await p3.keyboard.press('t');
    await p3.waitForFunction(() => document.body.classList.contains('viewing') && window.nonomacs.S.bmp);
    assert.deepEqual(await p3.evaluate(() => { const { S } = window.nonomacs; return [S.list.includes(S.item), S.bmp.width === S.item.width]; }), [true, true], 'changed on disk while on the grid: the viewer shows the new version');
    const shownName = await p3.evaluate(() => window.nonomacs.S.item.name);
    await p3.keyboard.press('Escape'); await p3.waitForFunction(() => document.body.classList.contains('home'));
    await p3.evaluate((n) => window.__rm(n), shownName);
    await until(() => window.nonomacs.S.all.length === 1);
    await p3.keyboard.press('t');
    await p3.waitForFunction(() => document.body.classList.contains('viewing') && window.nonomacs.S.bmp);
    assert.deepEqual(await p3.evaluate((n) => { const { S } = window.nonomacs; return [S.list.includes(S.item), S.item.name !== n]; }, shownName), [true, true], 'deleted while on the grid: the viewer does not show it');

    await p3.evaluate(() => Promise.all(window.nonomacs.S.all.map((x) => window.__rm(x.name))));
    await until(() => window.nonomacs.S.all.length === 0 && !document.body.classList.contains('viewing'));
    if (mode === 'observer') {
      step = 'Esc goes back one level: image, folder, landing (D59)';
      await p3.evaluate(() => window.__put('d.jpg', 800));
      await until(() => window.nonomacs.S.all.length === 1);
      await p3.locator('.tile', { hasText: 'd.jpg' }).click();
      await p3.waitForFunction(() => document.body.classList.contains('viewing') && window.nonomacs.S.bmp);
      await p3.keyboard.press('Escape'); await p3.waitForFunction(() => document.body.classList.contains('home') && !document.body.classList.contains('viewing'));
      assert.equal(await p3.evaluate(() => window.nonomacs.S.dir?.name), 'live', 'first Esc: the folder');
      await p3.keyboard.press('Escape');
      assert.deepEqual(await p3.evaluate(() => { const { S } = window.nonomacs; return [S.dir, S.all.length, document.body.classList.contains('has-folder'), document.querySelector('#empty').checkVisibility(), document.querySelectorAll('#grid .tile').length]; }),
        [null, 0, false, true, 0], 'second Esc: the landing, the folder closed');
      assert.deepEqual(await p3.evaluate(() => { const b = document.querySelector('#emptyLast'); return [b.hidden, b.querySelector('.m').textContent]; }), [false, 'live'], '[r] reopens it');
      await p3.evaluate(() => window.__put('e.jpg', 800)); await p3.waitForTimeout(600);
      assert.equal(await p3.evaluate(() => window.nonomacs.S.all.length), 0, 'a closed folder is not watched any more');
      await p3.keyboard.press('r');
      await p3.waitForFunction(() => window.nonomacs.S.dir?.name === 'live' && window.nonomacs.S.all.length === 2);
    }
    await ctx3.close();
  }

  step = 'the last folder opens again on the next visit (D50)';
  {
    const ctxR = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctxR.addInitScript(() => { // Chrome often asks again after a restart: a page may only ask after a click
      if (sessionStorage.ask) { const P = FileSystemHandle.prototype; P.queryPermission = async () => 'prompt'; P.requestPermission = async () => { window.__asked = true; return 'granted'; }; }
    });
    const pR = await ctxR.newPage();
    pR.on('pageerror', (e) => errors.push(`pageerror (last folder): ${e.message}`));
    await pR.goto(`http://127.0.0.1:${PORT}/`);
    await pR.waitForFunction(() => !!window.nonomacs);
    await pR.evaluate(async () => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('photos', { create: true });
      const trip = await root.getDirectoryHandle('trip', { create: true });
      const c = new OffscreenCanvas(400, 300); c.getContext('2d').fillRect(0, 0, 9, 9);
      const jpg = await c.convertToBlob({ type: 'image/jpeg' });
      for (const [d, n] of [[root, 'r.jpg'], [trip, 't1.jpg'], [trip, 't2.jpg']]) { const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(jpg); await w.close(); }
      window.showDirectoryPicker = async () => root;
    });
    await pR.click('#emptyDir'); // the landing's [o] (D55)
    await pR.waitForFunction(() => window.nonomacs.S.dir?.name === 'photos' && window.nonomacs.S.dirs.length === 1);
    await pR.selectOption('#folder select', { label: 'trip/' });
    await pR.waitForFunction(() => window.nonomacs.S.dir?.name === 'trip' && window.nonomacs.S.list.length === 2);
    await pR.waitForTimeout(300); // the folder is remembered in the background

    await pR.reload(); await pR.waitForFunction(() => !!window.nonomacs);
    await pR.waitForFunction(() => window.nonomacs.S.dir?.name === 'trip' && window.nonomacs.S.list.length === 2, null, { timeout: 5000 });
    assert.equal(await pR.evaluate(() => window.nonomacs.S.dir.parent?.name), 'photos', 'reopened with its parent, so ↑ works');
    assert.equal(await pR.locator('#empty').isVisible(), false, 'no empty landing page');

    await pR.evaluate(() => { sessionStorage.ask = '1'; });
    await pR.reload(); await pR.waitForFunction(() => !!window.nonomacs);
    await pR.waitForSelector('#emptyLast:not([hidden])', { timeout: 5000 });
    assert.deepEqual(await pR.evaluate(() => { const b = document.querySelector('#emptyLast'); return [b.querySelector('.m').textContent, b.classList.contains('on'), document.querySelector('#emptyDir').classList.contains('on')]; }),
      ['trip', true, false], 'asked again: [r] Reopen last folder, highlighted');
    assert.equal(await pR.evaluate(() => window.nonomacs.S.dir), null, 'nothing opened before the click');
    await pR.keyboard.press('r'); // its key, like a click
    await pR.waitForFunction(() => window.__asked && window.nonomacs.S.dir?.name === 'trip' && window.nonomacs.S.list.length === 2);

    await pR.evaluate(async () => { delete sessionStorage.ask; await (await (await navigator.storage.getDirectory()).getDirectoryHandle('photos')).removeEntry('trip', { recursive: true }); });
    await pR.reload(); await pR.waitForFunction(() => !!window.nonomacs);
    await pR.waitForTimeout(800);
    assert.deepEqual(await pR.evaluate(() => [window.nonomacs.S.dir, document.querySelector('#empty').checkVisibility(), document.querySelector('#emptyLast').hidden, document.querySelector('#toast').classList.contains('on')]),
      [null, true, true, false], 'the folder is gone: the plain landing page, no error');
    await ctxR.close();
  }

  step = 'folder page: thumbnails grow with the window, and get sharper where they are larger (D84)';
  {
    const ctxG = await browser.newContext({ viewport: { width: 1440, height: 900 } }), pG = await ctxG.newPage();
    pG.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await pG.goto(`http://127.0.0.1:${PORT}/`); await pG.waitForFunction(() => !!window.nonomacs);
    await pG.evaluate(async () => {
      const c = new OffscreenCanvas(1500, 1000); c.getContext('2d').fillRect(0, 0, 700, 700);
      const blob = await c.convertToBlob({ type: 'image/jpeg' });
      await window.nonomacs.openFiles(Array.from({ length: 60 }, (_, i) => new File([blob], `g${i}.jpg`, { type: 'image/jpeg', lastModified: Date.now() - i })));
    });
    await pG.waitForFunction(() => window.nonomacs.S.bmp); await pG.keyboard.press('Escape'); await pG.keyboard.press('Home');
    const grid = () => pG.evaluate(() => ({ tile: document.documentElement.style.getPropertyValue('--tile'), info: document.querySelector('#info').offsetWidth, thumb: document.querySelector('.tile.sel img').naturalWidth }));
    const sharp = (w) => pG.waitForFunction((w) => [...document.querySelectorAll('.tile img')].slice(0, 12).every((i) => i.naturalWidth === w), w, { timeout: 8000 });
    await sharp(320); assert.deepEqual(await grid(), { tile: '160px', info: 300, thumb: 320 }, 'an ordinary screen: as before');
    await pG.setViewportSize({ width: 2560, height: 1440 });
    await sharp(640); assert.deepEqual(await grid(), { tile: '205px', info: 384, thumb: 640 }, 'a large screen: larger and sharper');
    if (shots) await pG.screenshot({ path: `${shots}/grid-2560.png` });
    await pG.evaluate(() => { const t = document.querySelector('#tile'); t.value = 240; t.dispatchEvent(new Event('input')); });
    assert.equal((await grid()).tile, '307px', 'the slider still sets the size, on top of that');
    await pG.setViewportSize({ width: 1440, height: 900 });
    await pG.waitForFunction(() => document.documentElement.style.getPropertyValue('--tile') === '240px', null, { timeout: 5000 }); // back on an ordinary screen: the size chosen (the resize event comes a frame later)

    step = 'folder page: + and - change the thumbnail size, 0 goes back to automatic (D85)';
    const press = async (k) => { await pG.keyboard.press(k); return pG.evaluate(() => [document.documentElement.style.getPropertyValue('--tile'), document.querySelector('#tile').value, JSON.parse(localStorage.getItem('nonomacs.settings')).tile].join(' ')); };
    assert.equal(await press('0'), '160px 160 160', '0: automatic');
    for (let i = 0; i < 24; i++) await pG.keyboard.press('ArrowRight');
    const top = () => pG.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(document.querySelector('.tile.sel').getBoundingClientRect().top)))));
    const y = await top();
    assert.equal(await press('+'), '192px 192 192', '+: larger, saved, and the slider follows');
    assert.ok(Math.abs(await top() - y) < 2, 'the selected image stays where it is');
    assert.equal(await press('='), '232px 232 232', '= is + without Shift');
    assert.equal(await press('-'), '192px 192 192', '-: smaller');
    for (let i = 0; i < 8; i++) await pG.keyboard.press('-');
    assert.equal(await press('-'), '96px 96 96', 'stops at the smallest');
    for (let i = 0; i < 12; i++) await pG.keyboard.press('+');
    assert.equal(await press('+'), '320px 320 320', 'stops at the largest');
    await pG.evaluate(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '0', shiftKey: true, bubbles: true }))); // a French keyboard types digits with Shift
    assert.equal((await grid()).tile, '160px', 'Shift+0 typed as 0');
    await pG.keyboard.press('Enter'); await pG.waitForFunction(() => window.nonomacs.S.viewing && window.nonomacs.S.bmp);
    const k = () => pG.evaluate(() => window.nonomacs.S.view.k), k0 = await k();
    await pG.keyboard.press('+'); assert.ok(await k() > k0, 'in the viewer + still zooms the image');
    assert.equal(await press('0'), '160px 160 160', 'and leaves the thumbnails alone');

    step = 'digit shortcuts on a French keyboard, where the 1 key types & and the 0 key types à (D86)';
    const french = (key, code, ctrlKey) => pG.evaluate((o) => { const e = new KeyboardEvent('keydown', { ...o, bubbles: true, cancelable: true }); document.body.dispatchEvent(e); return e.defaultPrevented; }, { key, code, ctrlKey });
    assert.equal(await french('à', 'Digit0', true), true, 'Ctrl+0 is ours, not the browser\'s'); assert.equal(await k(), 1, 'Ctrl+0: fit');
    assert.equal(await french('&', 'Digit1', true), true, 'Ctrl+1 is ours, not the browser\'s');
    assert.ok(Math.abs(await pG.evaluate(async () => (await import('./src/view.js')).zoomLevel(window.nonomacs.S.view)) - 1) < 1e-9, 'Ctrl+1: actual size');
    const k1 = await k(); assert.notEqual(k1, 1);
    await french('-', 'Digit6', false); assert.ok(await k() < k1, 'its - key, on the 6, still zooms out');
    await pG.keyboard.press('Escape'); await pG.keyboard.press('+');
    await french('à', 'Digit0', false); assert.equal((await grid()).tile, '160px', '0 on the folder page: automatic size');

    step = 'a long name on a narrow image: the whole label shows, on its own tile (D91)';
    await pG.evaluate(async () => {
      const c = new OffscreenCanvas(600, 1200); c.getContext('2d').fillRect(0, 0, 300, 300); const blob = await c.convertToBlob({ type: 'image/jpeg' });
      await window.nonomacs.openFiles([1, 2, 3].map((i) => new File([blob], `IMG_20261226_181500_a_rather_long_name_${i}.jpg`, { type: 'image/jpeg', lastModified: Date.now() - i })));
    });
    if (await pG.evaluate(() => window.nonomacs.S.viewing)) await pG.keyboard.press('Escape');
    await pG.waitForFunction(() => document.querySelectorAll('.tile').length === 3 && window.nonomacs.S.all.every((x) => x.width === 600) && document.querySelector('.tile').offsetWidth < 120);
    for (const i of [0, 2]) {
      await pG.locator('.tile').nth(i).hover(); await pG.waitForTimeout(200);
      assert.deepEqual(await pG.evaluate((i) => {
        const t = document.querySelectorAll('.tile')[i], s = t.querySelector('span'), a = t.getBoundingClientRect(), b = s.getBoundingClientRect();
        return [t.classList.contains('sel'), b.left >= a.left - 1 && b.right <= a.right + 1 && b.top >= a.top, s.scrollWidth <= s.clientWidth && s.scrollHeight <= s.clientHeight];
      }, i), [true, true, true], 'selected, inside its tile, nothing cut off');
    }
    if (shots) await pG.screenshot({ path: `${shots}/label.png` });
    await ctxG.close();
  }

  step = 'subfolders: a card each, with their first image (D89, D96)';
  {
    const ctxD = await browser.newContext({ viewport: { width: 1440, height: 900 } }), pD = await ctxD.newPage();
    pD.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await pD.goto(`http://127.0.0.1:${PORT}/`); await pD.waitForFunction(() => !!window.nonomacs);
    await pD.evaluate(async () => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Photos', { create: true });
      window.__put = async (path, colour) => {
        let d = root; const parts = path.split('/'), name = parts.pop(); for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
        if (!name) return;
        const c = new OffscreenCanvas(900, 600), g = c.getContext('2d'); g.fillStyle = colour; g.fillRect(0, 0, 900, 600);
        const w = await (await d.getFileHandle(name, { create: true })).createWritable(); await w.write(await c.convertToBlob({ type: 'image/png' })); await w.close();
      };
      await window.__put('loose.png', 'blue'); await window.__put('Rome/r10.png', 'red'); await window.__put('Rome/r2.png', 'red'); await window.__put('Rome/Day 1/d.png', 'blue');
      await window.__put('Albums/X/x.png', 'red'); await window.__put('Empty/', ''); await window.__put('Text/Deeper/', ''); await window.__put('.trash/t.png', 'blue'); await window.__put('Rome/.thumbs/t.png', 'blue');
      window.showDirectoryPicker = async () => root;
    });
    await pD.evaluate(() => { window.__read = {}; const { values } = FileSystemDirectoryHandle.prototype; FileSystemDirectoryHandle.prototype.values = async function* () { for await (const h of values.call(this)) { window.__read[this.name] = (window.__read[this.name] || 0) + (h.kind === 'file' ? 1 : 0); yield h; } }; });
    await pD.click('#emptyDir');
    const cards = () => pD.evaluate(() => [...document.querySelectorAll('.sub')].map((b) => b.textContent));
    const heads = () => pD.evaluate(() => [...document.querySelectorAll('#grid h3')].map((h) => h.firstChild.textContent));
    await pD.waitForFunction(() => document.querySelectorAll('.sub').length === 2);
    assert.deepEqual(await cards(), ['Albums/', 'Rome/'], 'their names; no hidden or empty folder (D92)');
    assert.deepEqual(await pD.locator('#folder select option').allTextContents(), ['Photos', 'Albums/', 'Rome/'], 'nor in the menu');
    assert.deepEqual(await heads(), ['Folders', 'Today'], 'folders first, then the images');
    const colour = (i) => pD.evaluate((i) => { const c = document.querySelectorAll('.sub canvas')[i], o = new OffscreenCanvas(1, 1), g = o.getContext('2d'); g.drawImage(c, 0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data].join(); }, i);
    await pD.waitForFunction(() => [0, 1].every((i) => document.querySelectorAll('.sub canvas')[i].width === 160));
    assert.deepEqual([await colour(0), await colour(1)], ['255,0,0,255', '255,0,0,255'], 'a picture each: an image of the folder, or of a folder below');
    await pD.waitForTimeout(500);
    assert.deepEqual(await pD.evaluate(() => [window.__read.Rome, window.__read['Day 1'] || 0]), [1, 0], 'only the first image is reached, nothing is counted (D96)');
    if (shots) await pD.screenshot({ path: `${shots}/subfolders.png` });

    await pD.locator('.sub').nth(1).focus(); await pD.evaluate(() => { window.__card = document.querySelectorAll('.sub')[1]; return window.__put('new.png', 'blue'); });
    await pD.evaluate(() => dispatchEvent(new Event('focus'))); await pD.waitForFunction(() => window.nonomacs.S.all.length === 2);
    assert.deepEqual(await pD.evaluate(() => [document.querySelectorAll('.sub')[1] === window.__card, document.activeElement === window.__card]), [true, true], 'a new image: the cards and the focus stay');

    const toggle = async () => { await pD.click('#hView > summary'); await pD.click('#allDirs'); await pD.click('#hView > summary'); };
    await toggle(); await pD.waitForFunction(() => document.querySelectorAll('.sub').length === 5);
    assert.deepEqual(await cards(), ['.trash/', 'Albums/', 'Empty/', 'Rome/', 'Text/'], 'View > Hidden and empty folders: all of them');
    assert.equal(await pD.evaluate(() => JSON.parse(localStorage.getItem('nonomacs.settings')).allDirs), true, 'saved');
    await toggle(); await pD.waitForFunction(() => document.querySelectorAll('.sub').length === 2);
    assert.deepEqual(await cards(), ['Albums/', 'Rome/'], 'and back');
    await pD.fill('#filter', 'rom'); assert.deepEqual(await cards(), ['Rome/'], 'the filter finds folders too');
    await pD.fill('#filter', ''); await pD.locator('.sub').nth(0).focus(); await pD.keyboard.press('Enter');
    await pD.waitForFunction(() => window.nonomacs.S.dir.name === 'Albums');
    assert.equal(await pD.locator('#grid > p').textContent(), 'No images directly in this folder.', 'only subfolders: said so');
    await pD.locator('.sub').click(); await pD.waitForFunction(() => window.nonomacs.S.dir.name === 'X' && document.querySelectorAll('.tile').length === 1);
    assert.equal(await pD.locator('.sub').count(), 0);
    step = 'Esc in a subfolder goes up one folder, then to the start (D90)';
    for (const up of ['Albums', 'Photos']) { await pD.keyboard.press('Escape'); await pD.waitForFunction((n) => window.nonomacs.S.dir?.name === n, up, { timeout: 3000 }); }
    await pD.keyboard.press('Escape'); assert.equal(await pD.locator('#empty').isVisible(), true, 'from the top folder: the start page');
    await ctxD.close();
  }

  step = 'a slow disk: the subfolders show first, the images follow (D95)';
  {
    const ctxS = await browser.newContext({ viewport: { width: 1440, height: 900 } }), pS = await ctxS.newPage();
    pS.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await pS.goto(`http://127.0.0.1:${PORT}/`); await pS.waitForFunction(() => !!window.nonomacs);
    await pS.evaluate(async () => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Disk', { create: true }), c = new OffscreenCanvas(90, 60); c.getContext('2d').fillRect(0, 0, 9, 9); const blob = await c.convertToBlob();
      const put = async (d, n) => { const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(blob); await w.close(); };
      for (let i = 0; i < 40; i++) await put(root, `m${i}.png`);
      for (const n of ['one', 'two']) await put(await root.getDirectoryHandle(n, { create: true }), 'x.png');
      await root.getDirectoryHandle('void', { create: true }); const bad = await root.getDirectoryHandle('bad', { create: true }); await put(bad, 'x.png');
      window.__hold = () => { window.__files = new Promise((r) => { window.__openFiles = r; }); window.__void = new Promise((r) => { window.__openVoid = r; }); }; window.__hold();
      const { getFile } = FileSystemFileHandle.prototype, { values } = FileSystemDirectoryHandle.prototype;
      FileSystemFileHandle.prototype.getFile = async function () { if (this.name[0] === 'm') await window.__files; return getFile.call(this); };
      FileSystemDirectoryHandle.prototype.values = async function* () { if (this.name === 'void') await window.__void; if (this.name === 'bad' && window.__deny) throw new Error('denied'); yield* values.call(this); };
      window.showDirectoryPicker = async () => root;
    });
    const cardNames = () => pS.evaluate(() => [...document.querySelectorAll('.sub b')].map((b) => b.textContent).join(' '));
    await pS.click('#emptyDir');
    await pS.waitForFunction(() => document.querySelectorAll('.sub').length === 4 && [...document.querySelectorAll('.sub')].filter((s) => s.querySelector('canvas').width === 160 || s.querySelector('canvas').width === 90).length === 3, null, { timeout: 4000 });
    assert.equal(await pS.locator('#grid > p').textContent(), 'Reading 40 images…', 'the images are not read yet, and the page says so');
    await pS.evaluate(() => window.__openVoid()); await pS.waitForFunction(() => document.querySelectorAll('.sub').length === 3, null, { timeout: 4000 });
    assert.equal(await cardNames(), 'bad/ one/ two/', 'found empty: its card goes away');
    await pS.evaluate(() => { window.__deny = true; }); await pS.locator('.sub').first().click(); // another folder fails to open: this one is still read
    await pS.waitForFunction(() => /denied/.test(document.querySelector('#toast').textContent)); await pS.evaluate(() => window.__openFiles());
    await pS.waitForFunction(() => document.querySelectorAll('.tile').length === 40 && !document.querySelector('#grid > p'), null, { timeout: 4000 });
    assert.equal(await pS.locator('.tile.sel').count(), 1);
    await pS.keyboard.press('Escape'); await pS.evaluate(() => window.__hold()); await pS.keyboard.press('r'); // closed while it is read: nothing comes back
    await pS.waitForSelector('.sub'); await pS.keyboard.press('Escape'); await pS.evaluate(() => window.__openFiles()); await pS.waitForTimeout(500);
    assert.deepEqual(await pS.evaluate(() => [window.nonomacs.S.all.length, window.nonomacs.S.dir, document.querySelector('#empty').checkVisibility()]), [0, null, true]);
    await ctxS.close();
  }

  step = 'subfolder cards use the camera\'s own preview, upright and without bars (D93)';
  {
    const ctxC = await browser.newContext({ viewport: { width: 1440, height: 900 } }), pC = await ctxC.newPage();
    pC.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await pC.goto(`http://127.0.0.1:${PORT}/`); await pC.waitForFunction(() => !!window.nonomacs);
    await pC.evaluate(async () => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Camera', { create: true });
      const jpeg = async (w, h, bar) => { // four colours, one a corner; bar: black above and below
        const c = new OffscreenCanvas(w, h), g = c.getContext('2d'), y = bar, H = h - 2 * bar; g.fillRect(0, 0, w, h);
        for (const [f, i, j] of [['red', 0, 0], ['lime', 1, 0], ['blue', 0, 1], ['yellow', 1, 1]]) { g.fillStyle = f; g.fillRect(i * w / 2, y + j * H / 2, w / 2, H / 2); }
        return new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer());
      };
      window.__camera = async (orient, w = 1200, h = 800) => {
        const big = await jpeg(w, h, 0), th = await jpeg(160, 120, 7), t = new DataView(new ArrayBuffer(68)); let o = 0;
        const u16 = (v) => { t.setUint16(o, v, true); o += 2; }, u32 = (v) => { t.setUint32(o, v, true); o += 4; }, tag = (id, ty, v) => { u16(id); u16(ty); u32(1); u32(v); };
        u16(0x4949); u16(42); u32(8); u16(1); tag(0x112, 3, orient); u32(26); u16(3); tag(0x103, 3, 6); tag(0x201, 4, 68); tag(0x202, 4, th.length); u32(0);
        const len = 76 + th.length;
        return new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 255, 0x45, 0x78, 0x69, 0x66, 0, 0]), t.buffer, th, big.subarray(2)], { type: 'image/jpeg' });
      };
      window.__put = async (dir, name, blob) => { const d = dir ? await root.getDirectoryHandle(dir, { create: true }) : root, w = await (await d.getFileHandle(name, { create: true })).createWritable(); await w.write(blob); await w.close(); };
      window.__corners = (img) => { const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); return [[0.03, 0.03], [0.97, 0.03], [0.03, 0.97], [0.97, 0.97]].map(([x, y]) => [...g.getImageData(img.width * x, img.height * y, 1, 1).data].slice(0, 3).map((v) => (v > 128 ? 1 : 0)).join('')).join(' '); };
      window.__want = [];
      for (let o = 1; o <= 8; o++) { const f = await window.__camera(o); await window.__put(`o${o}`, 'x.jpg', f); window.__want.push(window.__corners(await createImageBitmap(f))); }
      const old = await window.__camera(1, 800, 1200); await window.__put('stale', 'x.jpg', old); window.__want.push(window.__corners(await createImageBitmap(old))); // cropped since: the preview has another shape
      window.showDirectoryPicker = async () => root;
    });
    await pC.click('#emptyDir');
    await pC.waitForFunction(() => { const c = [...document.querySelectorAll('.sub canvas')]; return c.length === 9 && c.every((x) => x.width !== 300); }, null, { timeout: 8000 });
    const got = await pC.evaluate(() => { const c = [...document.querySelectorAll('.sub canvas')]; return { sizes: c.map((x) => `${x.width}x${x.height}`), corners: c.map(window.__corners), want: window.__want }; });
    assert.deepEqual(got.corners, got.want, 'every orientation as the browser turns the photo');
    assert.deepEqual(got.sizes, [...Array(4).fill('160x107'), ...Array(4).fill('107x160'), '160x240'], 'from the preview, bars cut; a preview of another shape is not used');

    step = 'the grid shows the camera\'s preview until the sharp thumbnail is ready (D94)';
    await pC.evaluate(async () => {
      const f = await window.__camera(6, 6000, 4000); window.__seen = {};
      document.querySelector('#grid').addEventListener('load', (e) => { const n = e.target.closest('.tile')?.item.name; if (n && e.target.naturalWidth > 1) (window.__seen[n] ||= []).push(`${e.target.naturalWidth}x${e.target.naturalHeight}`); }, true);
      await window.nonomacs.openFiles(Array.from({ length: 8 }, (_, i) => new File([f], `c${i}.jpg`, { type: 'image/jpeg', lastModified: Date.now() - i })));
    });
    if (await pC.evaluate(() => window.nonomacs.S.viewing)) await pC.keyboard.press('Escape');
    await pC.waitForFunction(() => { const v = Object.values(window.__seen); return v.length === 8 && v.every((x) => x.at(-1).endsWith('x320')); }, null, { timeout: 20000 });
    const seen = await pC.evaluate(() => Object.values(window.__seen).map((x) => x.join(' ')));
    assert.ok(seen.filter((x) => /^107x160 21[34]x320$/.test(x)).length >= 5, `first the preview, then the sharp one: ${seen}`);
    assert.ok(await pC.evaluate(() => window.nonomacs.S.all.every((x) => x.width === 4000 && x.height === 6000)), 'sizes as before');
    await ctxC.close();
  }

  // a folder of n small images and one subfolder, in a page of its own
  const tripPage = async (n = 12) => {
    const c = await browser.newContext({ viewport: { width: 1300, height: 800 } }), p = await c.newPage();
    p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await p.goto(`http://127.0.0.1:${PORT}/`); await p.waitForFunction(() => !!window.nonomacs);
    await p.evaluate(async (n) => {
      window.__png = async (w, h, colour) => { const c = new OffscreenCanvas(w, h), g = c.getContext('2d'); g.fillStyle = colour; g.fillRect(0, 0, w, h); return c.convertToBlob(); };
      window.__slow = (blob, name, ms) => { const f = new File([blob], name, { type: 'image/png' }), cut = f.slice.bind(f); f.slice = (...a) => { const x = cut(...a), read = x.arrayBuffer.bind(x); x.arrayBuffer = async () => { await new Promise((r) => setTimeout(r, ms)); return read(); }; return x; }; return f; }; // its header takes ms to read
      window.__put = async (d, name, x) => { const w = await (await d.getFileHandle(name, { create: true })).createWritable(); await w.write(x); await w.close(); };
      const root = window.__root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Trip', { create: true });
      for (let i = 0; i < n; i++) await window.__put(root, `img${String(i).padStart(3, '0')}.png`, await window.__png(300 + i, 200, ['red', 'lime', 'blue'][i % 3]));
      await window.__put(await root.getDirectoryHandle('Rome', { create: true }), 'r1.png', await window.__png(300, 200, 'red'));
      window.showDirectoryPicker = async () => root;
    }, n);
    return p;
  };
  const openTrip = async (p) => { await p.click('#emptyDir'); await p.waitForFunction(() => window.nonomacs.S.all.length && window.nonomacs.S.all.every((x) => x.width) && document.querySelector('.sub')); await p.waitForTimeout(500); };

  step = 'messages show on the folder page too (D97)';
  {
    const p = await tripPage(); await openTrip(p);
    await p.evaluate(() => window.nonomacs.openDir({ name: 'Bad', scan: async () => { throw new Error('denied'); } }));
    await p.waitForFunction(() => { const t = document.querySelector('#toast'); return /denied/.test(t.textContent) && t.checkVisibility() && +getComputedStyle(t).opacity > 0.9; }, null, { timeout: 1200 });
    await p.context().close();
  }

  step = 'an update removes the old versions of nonomacs, never the caches of another app (D98)';
  {
    const c = await browser.newContext(), a = await c.newPage(); await a.goto(`http://127.0.0.1:${PORT}/package.json`);
    await a.evaluate(() => Promise.all(['another-app', 'v2', 'v0.0.1-b977299', 'dev', 'nonomacs-v0.0.1-aaaaaaa'].map((k) => caches.open(k))));
    const p = await c.newPage(); await p.goto(`http://127.0.0.1:${PORT}/`); await p.waitForFunction(() => navigator.serviceWorker.controller);
    assert.deepEqual((await p.evaluate(() => caches.keys())).sort(), ['another-app', 'nonomacs-dev', 'v2']);
    await c.close();
  }

  step = 'redraws while headers load: clicks, the selection, the thumbnails and the folder menu are left alone (D99)';
  {
    const p = await tripPage(120);
    await p.evaluate(async () => { const x = await window.__png(300, 200, 'red'), files = Array.from({ length: 300 }, (_, i) => window.__slow(x, `s${i}.png`, 40)); window.nonomacs.openDir({ name: 'Slow', parent: null, list: async () => ({ files, dirs: [] }) }); });
    await p.waitForFunction(() => document.querySelectorAll('.tile').length === 300);
    const r = await p.locator('.tile').nth(2).boundingBox(); await p.mouse.move(r.x + 20, r.y + 20); await p.mouse.down(); await p.waitForTimeout(600); await p.mouse.up();
    await p.waitForFunction(() => window.nonomacs.S.viewing, null, { timeout: 1000 }); // a slow click still opens
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await openTrip(p);

    const t = await p.locator('.tile').nth(1).boundingBox(); await p.mouse.move(t.x + 40, t.y + 40);
    const at = []; for (let i = 0; i < 10; i++) { await p.keyboard.press('ArrowDown'); await p.waitForTimeout(80); at.push(await p.evaluate(() => window.nonomacs.S.sel)); }
    assert.ok(at.every((v, i) => !i || v > at[i - 1]), `down is always down, the mouse resting on the grid: ${at}`);
    const u = await p.evaluate(() => { const h = innerHeight / 2, e = document.elementsFromPoint(300, h).find((x) => x.closest('.tile'))?.closest('.tile'); return e && [e.item.name, h]; });
    if (u) { await p.mouse.move(300, u[1]); assert.equal(await p.evaluate(() => window.nonomacs.S.list[window.nonomacs.S.sel].name), u[0], 'a mouse that moves selects'); }

    await p.evaluate(() => { window.__menu = document.querySelector('#folder select'); });
    const add = async (name) => { await p.evaluate(async (name) => { await window.__put(window.__root, name, await window.__png(77, 20, 'red')); dispatchEvent(new Event('focus')); }, name); await p.waitForFunction((name) => window.nonomacs.S.all.find((x) => x.name === name)?.width, name); await p.waitForTimeout(600); };
    await add('new1.png');
    assert.deepEqual(await p.evaluate(() => [window.__menu.isConnected, document.querySelector('#folder .n').textContent]), [true, '121'], 'the same menu, the new count');

    await p.locator('.tile').last().click(); await p.waitForFunction(() => window.nonomacs.S.bmp); await p.keyboard.press('Home'); await p.waitForTimeout(200);
    await p.keyboard.press('Shift+T'); await p.waitForTimeout(200); await p.evaluate(() => { document.querySelector('#strip').scrollLeft = 3000; }); await add('new2.png');
    assert.equal(await p.evaluate(() => document.querySelector('#strip').scrollLeft), 3000, 'the thumbnails stay where they were scrolled');
    await p.keyboard.press('End'); await p.waitForTimeout(300);
    assert.ok(await p.evaluate(() => { const s = document.querySelector('#strip').getBoundingClientRect(), c = document.querySelector('.thumb.cur').getBoundingClientRect(); return c.left >= s.left && c.right <= s.right + 1; }), 'and follow the image');
    await p.context().close();
  }

  step = 'Enter presses the button that has the focus (D100)';
  {
    const p = await tripPage(), S = (k) => p.evaluate((k) => window.nonomacs.S[k], k);
    await p.focus('#emptyDir'); await p.keyboard.press('Enter');
    await p.waitForFunction(() => window.nonomacs.S.all.length === 12 && window.nonomacs.S.all.every((x) => x.width), null, { timeout: 3000 }); await p.waitForTimeout(500);
    await p.focus('#hFile > summary'); await p.keyboard.press('Enter');
    assert.deepEqual([await p.evaluate(() => document.querySelector('#hFile').open), await S('viewing')], [true, false], 'a menu opens');
    await p.keyboard.press('Escape');
    await p.focus('.tile'); await p.keyboard.press('Tab'); await p.keyboard.press('Tab');
    const third = await p.evaluate(() => document.activeElement.item.name); await p.keyboard.press('Enter'); await p.waitForFunction(() => window.nonomacs.S.bmp);
    assert.equal(await p.evaluate(() => window.nonomacs.S.item.name), third, 'the tile reached with Tab');
    await p.evaluate(() => { document.documentElement.requestFullscreen = async () => { window.__full = (window.__full || 0) + 1; }; });
    await p.click('#mImage > summary'); await p.click('#mImage [data-act="next"]'); await p.waitForFunction((n) => window.nonomacs.S.item.name !== n, third);
    const next = await p.evaluate(() => window.nonomacs.S.item.name); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
    assert.deepEqual([await p.evaluate(() => window.__full), await p.evaluate(() => window.nonomacs.S.item.name)], [1, next], 'after a click with the mouse: full screen, not the same button again');
    await p.context().close();
  }

  step = 'the name filter stays with its folder (D101)';
  {
    const p = await tripPage(); await openTrip(p);
    await p.fill('#filter', 'rome'); await p.click('.sub'); await p.waitForFunction(() => window.nonomacs.S.dir.name === 'Rome');
    assert.deepEqual(await p.evaluate(() => [window.nonomacs.S.list.length, document.querySelector('#filter').value]), [1, ''], 'a folder found by its name shows its images');
    await p.fill('#filter', 'r1'); await p.evaluate(async () => window.nonomacs.openFiles([new File([await window.__png(50, 50, 'red')], 'dog.png', { type: 'image/png' })]));
    assert.equal(await p.evaluate(() => window.nonomacs.S.viewing), true, 'an image opened while filtering shows');
    await p.context().close();
  }

  step = 'opening files: the first shows at once, and files without an image change nothing (D102)';
  {
    const p = await tripPage();
    const r = await p.evaluate(async () => {
      const S = window.nonomacs.S, x = await window.__png(40, 40, 'red'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
      const done = window.nonomacs.openFiles(Array.from({ length: 300 }, (_, i) => window.__slow(x, `m${i}.png`, 40))); await wait(400); const early = S.viewing && !!S.bmp;
      document.querySelector('#toHome').click(); document.querySelector('#openDir').click(); await done; await wait(600);
      return [early, S.dir.name, S.viewing];
    });
    assert.deepEqual(r, [true, 'Trip', false], 'and the viewer does not open by itself over the next folder');
    await p.evaluate(() => window.nonomacs.openFiles([new File(['x'], 'notes.txt', { type: 'text/plain' }), new File([], 'A folder')], 'Dropped images'));
    assert.deepEqual(await p.evaluate(() => [window.nonomacs.S.dir.name, window.nonomacs.S.all.length, document.querySelector('#toast').textContent]), ['Trip', 12, 'No image to open. Drop images, or one folder at a time.']);
    await p.context().close();
  }

  step = 'small ones: histogram, pattern line, Close folder, headers after a failed folder, right button (D103)';
  {
    const p = await tripPage(); await openTrip(p);
    const lit = () => p.evaluate(() => ['red', 'lime', 'blue'].filter((_, i) => / L255 0\.0/.test(document.querySelector(['#hR', '#hG', '#hB'][i]).getAttribute('d'))).join());
    const want = () => p.evaluate(() => ['red', 'lime', 'blue'][+window.nonomacs.S.list[window.nonomacs.S.sel].name.slice(3, 6) % 3]);
    const colours = await p.evaluate(() => window.nonomacs.S.list.map((x) => +x.name.slice(3, 6) % 3)), other = (i) => colours.findIndex((c, j) => j > 0 && c !== colours[i]);
    await p.locator('.tile').nth(0).hover(); await p.waitForTimeout(400); await p.keyboard.press('Shift+H'); await p.locator('.tile').nth(other(0)).hover(); await p.waitForTimeout(400); await p.keyboard.press('Shift+H'); await p.waitForTimeout(300);
    assert.equal(await lit(), await want(), 'histogram switched on again: of the selected image');
    await p.locator('.tile').nth(0).click(); await p.waitForFunction(() => window.nonomacs.S.bmp);
    await p.mouse.move(600, 400); await p.mouse.down({ button: 'right' }); await p.mouse.move(660, 440); await p.mouse.up({ button: 'right' });
    assert.equal(await p.evaluate(() => window.nonomacs.S.view.tx), 0, 'the right button does not drag');
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.locator('.tile').nth(other(0)).hover(); await p.waitForTimeout(400); await p.keyboard.press('i'); await p.keyboard.press('i'); await p.waitForTimeout(300);
    assert.equal(await lit(), await want(), 'not of the image viewed before');

    await p.click('.sub'); await p.waitForFunction(() => window.nonomacs.S.dir.name === 'Rome'); await p.click('#hFile > summary'); await p.click('#hFile [data-act="closeFolder"]');
    assert.equal(await p.locator('#empty').isVisible(), true, 'File > Close folder closes it, from a subfolder too');

    await p.setViewportSize({ width: 1301, height: 777 });
    const line = await p.evaluate(async () => {
      await window.nonomacs.openFiles([new File([await window.__png(3000, 1000, 'red')], 'wide.png', { type: 'image/png' })]);
      while (!window.nonomacs.S.bmp?.fit) await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r, 300));
      const s = document.querySelector('#stage'), d = s.getContext('2d').getImageData(0, 0, s.width, s.height).data; let n = 0, red = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { if (d[i + 1] > 10) n++; else red++; } return [n, red > 1e5];
    });
    assert.deepEqual(line, [0, true], 'no line of the pattern beside an opaque image');

    const heads = await p.evaluate(async () => {
      const x = await window.__png(40, 40, 'red'), files = Array.from({ length: 120 }, (_, i) => window.__slow(x, `h${i}.png`, 30)), S = window.nonomacs.S;
      window.nonomacs.openDir({ name: 'Big', parent: null, list: async () => ({ files, dirs: [] }) }); while (S.dir.name !== 'Big') await new Promise((r) => setTimeout(r, 5));
      window.nonomacs.openDir({ name: 'Bad', scan: async () => { throw new Error('no'); } }); await new Promise((r) => setTimeout(r, 1800)); return S.all.filter((i) => i.width).length;
    });
    assert.equal(heads, 120, 'a folder that fails to open does not stop the sizes of this one');
    await p.context().close();
  }

  step = 'the search finds the images of every folder below (D104)';
  {
    const p = await tripPage(3);
    await p.evaluate(async () => {
      const sub = async (path) => { let d = window.__root; for (const n of path.split('/')) d = await d.getDirectoryHandle(n, { create: true }); return d; };
      const put = async (path, name) => window.__put(await sub(path), name, await window.__png(120, 80, 'red'));
      await put('Rome/Day 1/Night', 'beach.png'); await put('Rome', 'beach.png'); await put('Rome/Day 10', 'other.png'); await put('Rome/Day 2', 'Beach 2.png'); await put('.cache', 'beach.png'); await put('Locked', 'beach.png');
      await window.__put(window.__root, 'beach.png', await window.__png(120, 80, 'red'));
      window.__opened = []; const { getFile } = FileSystemFileHandle.prototype, { values } = FileSystemDirectoryHandle.prototype;
      FileSystemFileHandle.prototype.getFile = function () { window.__opened.push(this.name); return getFile.call(this); };
      FileSystemDirectoryHandle.prototype.values = async function* () { if (this.name === 'Locked') throw new Error('no'); if (this.name === 'Night') await window.__night; yield* values.call(this); };
      window.__night = new Promise((r) => { window.__openNight = r; });
    });
    await openTrip(p);
    const results = () => p.evaluate(() => [...document.querySelectorAll('#grid section')].filter((s) => s.querySelector('.tiles')).map((s) => `${s.querySelector('h3').firstChild.textContent}: ${[...s.querySelectorAll('.tile')].map((t) => t.textContent)}`));
    const note = () => p.evaluate(() => document.querySelector('#grid > p')?.textContent), shows = (n) => p.waitForFunction((n) => document.querySelectorAll('.tile').length === n, n, { timeout: 3000 });
    await p.evaluate(() => { window.__opened = []; }); await p.keyboard.press('Control+f'); await p.keyboard.type('beach'); await shows(3);
    assert.deepEqual([await results(), await note()], [['Today: beach.png', 'Rome/: beach.png', 'Rome/Day 2/: Beach 2.png'], 'Searching the subfolders…'], 'this folder first; results show while a slow folder is still read');
    await p.evaluate(() => window.__openNight()); await shows(4); await p.waitForFunction(() => !document.querySelector('#grid > p'));
    assert.deepEqual(await results(), ['Today: beach.png', 'Rome/: beach.png', 'Rome/Day 1/Night/: beach.png', 'Rome/Day 2/: Beach 2.png'], 'no hidden folder; a folder that can\'t be read hides nothing');
    assert.deepEqual((await p.evaluate(() => window.__opened)).filter((n) => !/beach/i.test(n) && n !== 'r1.png' && n !== 'x.png'), [], 'only the files that match are opened');
    await p.waitForFunction(() => window.nonomacs.S.list.every((x) => x.thumb && x.width === 120));

    await p.locator('.tile').nth(2).click(); await p.waitForFunction(() => window.nonomacs.S.bmp);
    assert.match(await p.locator('#bar .path').textContent(), /^Trip\/Rome\/Day 1\/Night\/beach\.png\s+·\s+3 \/ 4/, 'the viewer steps through the results, and says where each is');
    await p.keyboard.press('ArrowRight'); await p.waitForFunction(() => window.nonomacs.S.item.name === 'Beach 2.png');
    await p.keyboard.press('Escape'); assert.equal((await results()).length, 4, 'Esc: back to the results');

    await p.fill('#filter', 'day 10'); await p.waitForFunction(() => document.querySelector('.tile')?.textContent === 'other.png'); assert.deepEqual(await results(), ['Rome/Day 10/: other.png'], 'by the folder\'s name too');
    await p.fill('#filter', 'nowhere'); await p.waitForFunction(() => document.querySelector('#grid > p')?.textContent === 'No image matches the filter.');
    await p.fill('#filter', ''); await shows(4); assert.equal((await results()).length, 1, 'emptied: the folder as before');

    await p.evaluate(async () => { document.querySelector('#filter').blur(); await window.__put(await window.__root.getDirectoryHandle('Rome'), 'beach new.png', await window.__png(120, 80, 'blue')); });
    await p.fill('#filter', 'beach new'); await shows(1); // a new search reads the disk again
    await p.fill('#filter', 'beach'); await shows(5); await p.evaluate(async () => { const d = await window.__root.getDirectoryHandle('Rome'); await window.__root.removeEntry('beach.png'); dispatchEvent(new Event('focus')); });
    await shows(4); assert.equal((await results())[0], 'Rome/: beach new.png,beach.png', 'an image of the same name deleted in this folder: the found one stays');

    await p.evaluate(async () => { // many matches, given as a browser without folder access does: files only
      const x = await window.__png(20, 20, 'red'), files = Array.from({ length: 700 }, (_, i) => new File([x], `m${i}.png`, { type: 'image/png' })); const kid = { name: 'Many', list: async () => ({ files, dirs: [] }) };
      await window.nonomacs.openDir({ name: 'Picked', parent: null, list: async () => ({ files: [], dirs: [kid] }) });
    });
    assert.deepEqual(await p.evaluate(() => [window.nonomacs.S.found.length, document.querySelectorAll('.tile').length]), [0, 0], 'another folder: the results go away');
    await p.fill('#filter', 'm'); await shows(500); assert.equal(await note(), '200 more in the subfolders. Type more to narrow it down.');
    await p.fill('#filter', 'm69'); await shows(11); assert.equal(await note(), undefined);
    await p.waitForFunction(() => window.nonomacs.S.list.every((x) => x.width === 20), null, { timeout: 3000 });
    if (shots) { await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await openTrip(p); await p.fill('#filter', 'beach'); await shows(4); await p.waitForTimeout(500); await p.screenshot({ path: `${shots}/search.png` }); }
    await p.context().close();
  }

  step = 'a big folder: nothing is rebuilt or formatted for nothing (D105)';
  {
    const p = await tripPage(60); await p.evaluate(() => { const real = Date.prototype.toLocaleDateString; window.__dates = 0; Date.prototype.toLocaleDateString = function (...a) { window.__dates++; return real.apply(this, a); }; });
    const built = await p.evaluate(async () => {
      const x = await window.__png(300, 200, 'red'), files = Array.from({ length: 400 }, (_, i) => { const f = window.__slow(x, `s${i}.png`, 30); Object.defineProperty(f, 'lastModified', { value: new Date(2020, i % 3, 5).getTime() }); return f; }), S = window.nonomacs.S;
      window.__built = 0; new MutationObserver((l) => { window.__built += l.some((m) => m.addedNodes.length); }).observe(document.querySelector('#grid'), { childList: true });
      window.nonomacs.openDir({ name: 'Slow', parent: null, list: async () => ({ files, dirs: [] }) }); while (S.dir?.name !== 'Slow') await new Promise((r) => setTimeout(r, 5));
      const r0 = S.renders; while (!S.all.every((x) => x.width)) await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r, 600));
      return { redrawn: S.renders - r0 > 2, built: window.__built, ar: [...document.querySelectorAll('.tile')].every((t) => t.style.getPropertyValue('--ar') === '1.5000'), dates: window.__dates, strip: document.querySelectorAll('.thumb').length };
    });
    assert.deepEqual(built, { redrawn: true, built: 1, ar: true, dates: 3, strip: 0 }, 'while its headers load: the images take their shape, the page is built once, a month is written once, no hidden thumbnails');
    await p.focus('#filter'); await p.waitForTimeout(300); const r1 = await p.evaluate(() => window.nonomacs.S.renders); await p.keyboard.type('s1'); await p.waitForTimeout(600);
    assert.deepEqual([await p.evaluate(() => window.nonomacs.S.renders) - r1, await p.locator('.tile').count()], [2, 111], 'one redraw a letter');
    await p.locator('.tile').nth(100).click(); await p.waitForFunction(() => window.nonomacs.S.bmp); await p.keyboard.press('Shift+T'); await p.waitForTimeout(300);
    const cur = () => p.evaluate(() => { const c = document.querySelectorAll('.thumb.cur'), r = c[0]?.getBoundingClientRect(); return [document.querySelectorAll('.thumb').length, c.length, c[0]?.item === window.nonomacs.S.item, r?.left >= 0 && r?.right <= innerWidth]; });
    assert.deepEqual(await cur(), [111, 1, true, true], 'the thumbnails are there when they show, at the image');
    await p.keyboard.press('Escape'); await p.locator('.tile').nth(3).click(); await p.waitForTimeout(400); assert.deepEqual(await cur(), [111, 1, true, true], 'and after another image is opened');
    await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelector('#openDir').click()); await p.waitForFunction(() => window.nonomacs.S.dir.name === 'Trip'); assert.equal(await p.locator('.thumb').count(), 0, 'another folder: the old thumbnails are let go');
    await p.context().close();
  }

  step = 'a photo opens with its thumbnail at once, sharp when decoded (D106)';
  {
    const p = await tripPage(14); await openTrip(p); await p.waitForFunction(() => window.nonomacs.S.list.slice(0, 12).every((x) => x.thumb));
    await p.evaluate(() => { const real = window.createImageBitmap; window.__hold = new Promise((r) => { window.__decode = r; }); window.createImageBitmap = async (x, ...a) => { if (x instanceof File && !a[0]?.resizeWidth && !a[0]?.resizeHeight) await window.__hold; return real(x, ...a); }; });
    const look = () => p.evaluate(() => { const S = window.nonomacs.S, c = document.querySelector('#stage'), d = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data, max = d.indexOf(Math.max(d[0], d[1], d[2])); return { sharp: !!S.bmp, soft: !!S.soft, colour: d[3] ? ['red', 'lime', 'blue'][max] : 'none', at: Object.values(window.nonomacs.V.rect(S.bmp ? S.view : S.softView)).map(Math.round).join(), title: document.querySelector('#title').textContent.split(' ')[0] }; });
    const name = await p.evaluate(() => window.nonomacs.S.list[2].name), colour = ['red', 'lime', 'blue'][+name.slice(3, 6) % 3];
    await p.locator('.tile').nth(2).click(); await p.waitForFunction(() => window.nonomacs.S.soft, null, { timeout: 2000 });
    const first = await look(); assert.deepEqual([first.sharp, first.colour, first.title], [false, colour, name], 'the thumbnail, under its own name');
    await p.keyboard.press('Escape'); await p.locator('.tile').nth(3).click(); await p.waitForFunction((n) => window.nonomacs.S.soft && window.nonomacs.S.want.name !== n, name); const second = await look();
    assert.notEqual(second.colour, colour, 'another one opened before the first is decoded: its own');
    await p.evaluate(() => window.__decode()); await p.waitForFunction(() => window.nonomacs.S.bmp);
    assert.deepEqual(await look(), { ...second, sharp: true, soft: false }, 'then the photo, same place');
    await p.evaluate(() => { const k = document.querySelector('#keepZoom'); k.value = 'always'; k.dispatchEvent(new Event('change')); window.__hold = new Promise((r) => { window.__decode = r; }); });
    await p.keyboard.press('Control+1'); await p.keyboard.press('Control+1'); await p.keyboard.press('+'); await p.waitForTimeout(100); await p.keyboard.press('Escape'); await p.evaluate(() => { document.querySelector('#toast').textContent = ''; });
    await p.locator('.tile').nth(11).click(); await p.waitForFunction(() => window.nonomacs.S.soft); const zoomed = await look(); await p.evaluate(() => window.__decode()); await p.waitForFunction(() => window.nonomacs.S.bmp); await p.waitForTimeout(150);
    assert.deepEqual(await look(), { ...zoomed, sharp: true, soft: false }, 'zoom kept: the same place too');
    assert.doesNotMatch(await p.locator('#toast').textContent(), /Same size/, 'and no message about a size that is not the same');
    await p.context().close();
  }

  step = 'thumbnails are made before they scroll into view (D107)';
  {
    const p = await tripPage(80); await openTrip(p); await p.waitForTimeout(1200);
    const px = await p.evaluate(() => { const h = document.querySelector('#home').getBoundingClientRect().bottom; return Math.max(...window.nonomacs.S.all.filter((x) => x.thumb).map((x) => x.tile.getBoundingClientRect().top - h)); });
    assert.ok(px > 100 && px <= 300, `ready up to ${px} px below the page's edge, not further`);
    await p.context().close();
  }

  step = 'no image, no details panel (D108)';
  {
    const p = await tripPage(3); await openTrip(p);
    const panel = () => p.evaluate(() => { const i = document.querySelector('#info'), h = document.querySelector('#home').getBoundingClientRect(); return [i.checkVisibility(), document.querySelector('#hist').checkVisibility({ visibilityProperty: true }), Math.round(innerWidth - h.right)]; });
    assert.deepEqual(await panel(), [true, true, 300], 'an image is selected: its details');
    await p.fill('#filter', 'nowhere'); await p.waitForFunction(() => !document.querySelector('.tile')); assert.deepEqual(await panel(), [true, false, 300], 'no match: nothing in the panel, the page does not move');
    await p.fill('#filter', ''); await p.waitForSelector('.tile'); assert.deepEqual(await panel(), [true, true, 300]);
    await p.evaluate(async () => { const d = await window.__root.getDirectoryHandle('Albums', { create: true }); await window.__put(await d.getDirectoryHandle('X', { create: true }), 'x.png', await window.__png(90, 60, 'red')); document.querySelector('#openDir').click(); });
    await p.locator('.sub', { hasText: 'Albums' }).click(); await p.waitForFunction(() => window.nonomacs.S.dir.name === 'Albums'); await p.waitForSelector('.sub'); await p.waitForTimeout(300);
    assert.deepEqual(await panel(), [false, false, 0], 'only subfolders: they have the whole width');
    if (shots) await p.screenshot({ path: `${shots}/no-image.png` });
    await p.fill('#filter', 'x'); await p.waitForSelector('.tile'); assert.deepEqual(await panel(), [true, true, 300], 'an image found below: its details');
    await p.locator('.sub').click(); await p.waitForFunction(() => window.nonomacs.S.dir.name === 'X' && window.nonomacs.S.list.length === 1); assert.deepEqual(await panel(), [true, true, 300]);
    await p.context().close();
  }

  step = 'from a photo found by a search to its folder (D109)';
  {
    const p = await tripPage(3);
    await p.evaluate(async () => { const d = await (await window.__root.getDirectoryHandle('Rome')).getDirectoryHandle('Day 1', { create: true }); for (let i = 0; i < 60; i++) await window.__put(d, `n${i}.png`, await window.__png(300, 200, 'blue')); await window.__put(d, 'beach.png', await window.__png(120, 80, 'lime')); });
    await openTrip(p); const state = () => p.evaluate(() => { const S = window.nonomacs.S, r = document.querySelector('.tile.sel')?.getBoundingClientRect(); return [S.viewing, S.dir.name, S.list.length, S.list[S.sel]?.name, r?.top >= 32 && r?.bottom <= innerHeight]; });
    const found = async () => { await p.fill('#filter', 'beach'); await p.waitForFunction(() => document.querySelectorAll('.tile').length === 1); }, there = () => p.waitForFunction(() => window.nonomacs.S.dir.name === 'Day 1' && window.nonomacs.S.all.every((x) => x.width)).then(() => p.waitForTimeout(500));
    const ways = { 'the path in the title': () => p.locator('#dirs button').last().click(), 'the key': () => p.keyboard.press('g'), 'the menu': async () => { await p.click('#mImage > summary'); await p.click('#mImage [data-act="folder"]'); } };
    for (const [how, go] of Object.entries(ways)) {
      await found(); await p.locator('.tile').click(); await p.waitForFunction(() => window.nonomacs.S.bmp);
      assert.deepEqual(await p.locator('#dirs button').allTextContents(), ['Trip/', 'Rome/', 'Day 1/']);
      await go(); await there(); assert.deepEqual(await state(), [false, 'Day 1', 61, 'beach.png', true], `${how}: its folder, the photo selected and in view`);
      for (const up of ['Rome', 'Trip']) { await p.keyboard.press('Escape'); await p.waitForFunction((n) => window.nonomacs.S.dir.name === n, up); } // up, folder by folder
    }
    await found(); if (shots) await p.screenshot({ path: `${shots}/found.png` }); await p.click('#grid h3 button'); await there(); assert.equal((await state())[1], 'Day 1', 'a click on the folder above the results');
    await p.locator('.tile').first().click(); await p.waitForFunction(() => window.nonomacs.S.bmp); assert.deepEqual(await p.locator('#dirs button').allTextContents(), ['Trip/', 'Rome/', 'Day 1/'], 'the whole path, not only its folder'); await p.keyboard.press('g');
    assert.deepEqual((await state()).slice(0, 2), [false, 'Day 1'], 'already in its folder: back to the grid');
    // each folder of the path opens, from the photo and from the folder page
    await p.locator('.tile').first().click(); await p.waitForFunction(() => window.nonomacs.S.bmp); await p.locator('#dirs button').nth(1).click(); await p.waitForFunction(() => window.nonomacs.S.dir.name === 'Rome'); assert.equal((await state())[0], false, 'Rome/, its grid');
    await p.locator('.sub').click(); await p.waitForFunction(() => window.nonomacs.S.dir.name === 'Day 1'); assert.deepEqual(await p.locator('#folder button').allTextContents(), ['Trip /', 'Rome /']);
    await p.locator('#folder button').first().click(); await p.waitForFunction(() => window.nonomacs.S.dir.name === 'Trip'); assert.equal(await p.locator('#folder button').count(), 0);
    await found(); await p.locator('.tile').click(); await p.waitForFunction(() => window.nonomacs.S.bmp); await p.click('#toHome'); assert.deepEqual([(await state()).slice(0, 3), await p.inputValue('#filter')], [[false, 'Trip', 1], 'beach'], 'the folder searched in: back to the results');
    // a deep path in a small window: the name of the photo stays readable
    await p.evaluate(async () => { let parent = null; for (let i = 0; i < 12; i++) parent = { name: `a long folder name ${i}`, parent }; const files = [new File([await window.__png(90, 60, 'red')], 'photo.png', { type: 'image/png' })]; await window.nonomacs.openDir({ name: 'last', parent, list: async () => ({ files, dirs: [] }) }); });
    await p.setViewportSize({ width: 900, height: 600 }); const bar = await p.evaluate(() => document.querySelector('#homeBar').scrollWidth <= innerWidth); await p.locator('.tile').click(); await p.waitForFunction(() => window.nonomacs.S.bmp); if (shots) { await p.screenshot({ path: `${shots}/deep-path.png` }); await p.keyboard.press('Escape'); await p.screenshot({ path: `${shots}/deep-home.png` }); await p.keyboard.press('Enter'); }
    assert.deepEqual([bar, await p.evaluate(() => { const t = document.querySelector('#title'), z = document.querySelector('#zoomLabel').getBoundingClientRect(); const last = [...document.querySelectorAll('#dirs button')].at(-1).getBoundingClientRect(), box = document.querySelector('#dirs').getBoundingClientRect(); return [t.scrollWidth <= t.clientWidth + 1, z.right <= innerWidth, last.left >= box.left && last.right <= box.right + 1]; })], [true, [true, true, true]]);
    await p.context().close();
  }

  step = 'right click: a menu for what is pointed at (D111)';
  {
    const p = await tripPage(8); await p.context().grantPermissions(['clipboard-read', 'clipboard-write']); await openTrip(p);
    const S = (f) => p.evaluate(`(() => { const S = window.nonomacs.S; return ${f}; })()`), menus = () => p.evaluate(() => [...document.querySelectorAll('.ctx')].map((m) => [...m.querySelectorAll('button')].map((b) => b.firstChild.textContent).join(', ')));
    const right = (l, o) => p.locator(l).first().click({ button: 'right', ...o }), pick = async (...path) => { for (const n of path.slice(0, -1)) { await p.locator('.ctx button', { hasText: n }).first().hover(); await p.waitForFunction(() => document.querySelectorAll('.ctx').length === 2); } await p.locator('.ctx').last().getByText(path.at(-1), { exact: true }).click(); };
    const closed = () => p.locator('.ctx').count().then((n) => n === 0);

    await right('.tile:nth-child(3)'); assert.deepEqual(await menus(), ['Open, Copy, Save a copy, Sort, Thumbnails, Show'], 'a photo');
    const name = await S('S.list[S.sel].name'); assert.match(await p.locator('.ctx .head').textContent(), new RegExp(`^${name}30\\d × 200 · \\d+ K?B$`), 'the photo it was opened on is selected, and named');
    await p.mouse.click(700, 600); assert.deepEqual([await closed(), await S('S.viewing')], [true, false], 'a click outside closes it, and nothing else');
    await right('.tile:nth-child(3)'); await right('.ctx-back', { position: { x: 60, y: 90 } }); assert.deepEqual(await menus(), ['Open, Copy name, Sort, Thumbnails, Show'], 'a right click elsewhere: the menu of what is there, a subfolder');
    await p.keyboard.press('Escape'); assert.deepEqual([await closed(), await S('S.dir.name')], [true, 'Trip'], 'Esc closes the menu only');
    await right('#grid h3'); assert.deepEqual(await menus(), ['Search, Sort, Thumbnails, Show, Open a folder…, Open images…'], 'the page');
    await pick('Sort', 'Name A–Z'); assert.deepEqual([await closed(), await p.inputValue('#sort'), await S('S.list[0].name')], [true, 'name-asc', 'img000.png']);
    await right('#grid h3'); await p.locator('.ctx button', { hasText: 'Sort' }).hover(); await p.locator('.ctx [aria-checked="true"]').waitFor(); assert.equal(await p.locator('.ctx [aria-checked="true"]').first().evaluate((b) => b.firstChild.textContent), 'Name A–Z', 'what is on is ticked'); await p.keyboard.press('Escape');

    await right('.tile:nth-child(2)'); await pick('Copy', 'Copy path'); await p.waitForFunction(() => /Copied/.test(document.querySelector('#toast').textContent)); assert.equal(await p.evaluate(() => navigator.clipboard.readText()), 'Trip/img001.png');
    await right('.tile:nth-child(2)'); const [file] = await Promise.all([p.waitForEvent('download'), pick('Save a copy')]); assert.equal(file.suggestedFilename(), 'img001.png');

    await right('.tile:nth-child(2)'); await p.locator('.ctx').getByText('Open', { exact: true }).click(); await p.waitForFunction(() => window.nonomacs.S.bmp);
    const view = () => right('#stage', { position: { x: 640, y: 380 } });
    await view(); assert.deepEqual(await menus(), ['Next, Previous, Back to the grid, Zoom, Turn, Show, Copy, Save a copy'], 'the photo in the viewer');
    if (shots) { await p.locator('.ctx button', { hasText: 'Turn' }).hover(); await p.waitForTimeout(250); await p.screenshot({ path: `${shots}/right-click.png` }); }
    await p.keyboard.press('Escape'); assert.equal(await S('S.viewing'), true);
    await view(); await pick('Turn', 'Rotate right'); await p.waitForFunction(() => window.nonomacs.S.bmp?.width === 200);
    await view(); await pick('Copy', 'Copy image'); await p.waitForFunction(() => document.querySelector('#toast').textContent === 'Image copied', null, { timeout: 5000 });
    assert.deepEqual(await p.evaluate(async () => { const b = await createImageBitmap(await (await navigator.clipboard.read())[0].getType('image/png')); return [b.width, b.height]; }), [200, 301], 'the image as shown, turned');
    // keys: the photo doesn't move under the menu
    await view(); for (const k of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowDown']) await p.keyboard.press(k); assert.equal(await p.evaluate(() => document.activeElement.firstChild.textContent), 'Actual size');
    await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowUp'); assert.deepEqual([(await menus()).length, await p.evaluate(() => document.activeElement.firstChild.textContent), await S('S.item.name')], [1, 'Back to the grid', 'img001.png']);
    await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowUp'); await p.keyboard.press('Enter'); await p.waitForFunction(() => window.nonomacs.S.item.name === 'img002.png'); assert.equal(await closed(), true, 'Enter does it');
    assert.match(await p.evaluate(() => { window.nonomacs.show(7); document.querySelector('#stage').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 600, clientY: 300 })); return document.querySelector('.ctx .head').textContent; }), /^img007\.png/, 'the photo asked for, even while it loads'); await p.keyboard.press('Escape'); await p.waitForFunction(() => window.nonomacs.S.item.name === 'img007.png'); await p.evaluate(() => window.nonomacs.show(2)); await p.waitForFunction(() => window.nonomacs.S.item.name === 'img002.png');
    await p.keyboard.press('Shift+T'); await p.waitForSelector('.thumb'); await right('.thumb:nth-child(6)'); assert.deepEqual(await menus(), ['Open, Show, Copy, Save a copy'], 'a thumbnail of the bar'); await p.locator('.ctx').getByText('Open', { exact: true }).click(); await p.waitForFunction(() => window.nonomacs.S.item.name === 'img004.png');

    // always inside the window, submenus too
    await right('#stage', { position: { x: 1295, y: 640 } }); await p.locator('.ctx button', { hasText: 'Show' }).hover(); await p.waitForFunction(() => document.querySelectorAll('.ctx').length === 2);
    assert.ok(await p.evaluate(() => [...document.querySelectorAll('.ctx')].every((m) => { const r = m.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }) && (([a, b]) => b.right <= a.left + 2)([...document.querySelectorAll('.ctx')].map((m) => m.getBoundingClientRect())))); await p.keyboard.press('Escape');

    await p.keyboard.press('Escape'); const own = (sel, o = {}) => p.evaluate(([sel, o]) => document.querySelector(sel).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 50, clientY: 90, ...o })), [sel, o]);
    assert.deepEqual([await own('.tile', { shiftKey: true }), await own('#infoName'), await own('#filter'), await closed()], [true, true, true, true], 'Shift, the details and the search field: the browser\'s own menu');
    await p.evaluate(() => document.activeElement.blur()); await own('body', { button: 0, clientX: 0, clientY: 0, shiftKey: true }); assert.match(await p.locator('.ctx .head').textContent(), /^img004\.png/, 'the Menu key: the selected image'); await p.keyboard.press('Escape');
    await p.fill('#filter', 'r1'); await p.waitForFunction(() => document.querySelectorAll('.tile').length === 1); await right('.tile'); await p.locator('.ctx').getByText('Go to its folder').click(); await p.waitForFunction(() => window.nonomacs.S.dir.name === 'Rome');
    await p.keyboard.press('Escape'); await p.waitForFunction(() => window.nonomacs.S.dir.name === 'Trip'); await p.keyboard.press('Escape'); assert.equal(await own('#home'), true, 'the start page: the browser\'s');
    await p.context().close();
  }

  step = 'phone width';
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.waitForFunction(() => !!window.nonomacs);
  if (shots) await page.screenshot({ path: `${shots}/4-phone-empty.png` });

  assert.deepEqual(errors, [], 'no page errors');
  console.log('e2e: all steps passed');
} catch (e) {
  console.error(`e2e FAILED at step: ${step}\n${e.stack}\n${errors.join('\n')}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.kill();
}
