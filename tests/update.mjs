// Browser test of the update flow (D32): a stamped copy of the app is served, "deployed" again with a
// new version, and must ask before it restarts into it.
// Run: PLAYWRIGHT=/path/to/playwright/index.mjs node tests/update.mjs <scratch dir>
import { spawn } from 'node:child_process';
import { cpSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const repo = new URL('../', import.meta.url).pathname;
const site = `${process.argv[2] || '.update-site'}/site`;
const stamp = (v) => { // what .github/workflows/pages.yml does
  for (const f of ['sw.js', 'src/version.js']) {
    const p = `${site}/${f}`, s = readFileSync(`${repo}/${f}`, 'utf8');
    assert.ok(s.includes("const VERSION = 'dev'"), `${f} has the stamp marker`);
    writeFileSync(p, s.replace("const VERSION = 'dev'", `const VERSION = '${v}'`));
  }
};
rmSync(site, { recursive: true, force: true });
for (const f of ['index.html', 'style.css', 'manifest.webmanifest', 'sw.js', 'src', 'icons', 'fonts']) cpSync(`${repo}/${f}`, `${site}/${f}`, { recursive: true });
stamp('v0.1-aaaaaaa');

const server = spawn('python3', ['-m', 'http.server', '8771', '--bind', '127.0.0.1'], { cwd: site, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch();
let step = 'start';
try {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const version = () => page.evaluate(() => document.querySelector('#version').textContent);
  const prompt = () => page.locator('#update').isVisible();

  step = 'first visit: installs, no prompt';
  await page.goto('http://127.0.0.1:8771/');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  assert.match(await version(), /v0\.1 · aaaaaaa/);
  assert.equal(await prompt(), false);

  step = 'a new deploy: the next open still runs the old version, and asks';
  stamp('v0.2-bbbbbbb');
  await page.reload();
  await page.waitForSelector('#update:not([hidden])', { timeout: 15000 });
  assert.match(await page.locator('#update').textContent(), /v0\.2 · bbbbbbb/);
  assert.match(await version(), /v0\.1/, 'the old version keeps running until the user says so');

  step = 'Later: nothing changes, asked again on the next open';
  await page.click('#update .close');
  assert.equal(await prompt(), false);
  assert.match(await version(), /v0\.1/);
  await page.reload();
  await page.waitForSelector('#update:not([hidden])', { timeout: 15000 });
  assert.match(await version(), /v0\.1/);

  step = 'Restart: the page reloads into the new version, whole';
  await Promise.all([page.waitForEvent('load'), page.click('#update .primary')]);
  await page.waitForFunction(() => /v0\.2/.test(document.querySelector('#version').textContent));
  assert.equal(await prompt(), false);

  step = 'offline: the new version opens';
  await ctx.setOffline(true);
  await page.reload();
  assert.match(await version(), /v0\.2 · bbbbbbb/);
  await ctx.setOffline(false);

  assert.deepEqual(errors, []);
  console.log('update: all steps passed');
} catch (e) {
  console.error(`update FAILED at step: ${step}\n${e.stack}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.kill();
}
