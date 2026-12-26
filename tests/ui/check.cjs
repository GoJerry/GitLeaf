// Optional browser smoke test. Use the isolated practice profile only.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdtemp, realpath, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium, webkit } = require('playwright-core');

async function check() {
  const engine = process.argv[2] || 'webkit';
  assert.ok(['chrome', 'webkit'].includes(engine), 'Choose chrome or webkit');
  const { appVersion, createApp } = await import('../../server/app.mjs');
  const dir = await mkdtemp(join(await realpath(tmpdir()), 'gitleaf-browser-'));
  const server = createApp({ dir });
  let browser;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const launch = engine === 'chrome' ? { channel: 'chrome' } : {};
    browser = await (engine === 'chrome' ? chromium : webkit).launch(launch);
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.setDefaultTimeout(30000);
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.locator('#diffbody .diff-row').first().waitFor();
    const action = (name) =>
      page
        .locator('[data-act="' + name + '"]:visible')
        .first()
        .click();
    const dialog = page.locator('dialog[open]');
    const close = async () => {
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
    };
    const open = async (name) => {
      await action(name);
      const form = dialog.locator('form');
      await form.waitFor();
      // WebKit can display a dialog title while collapsing its flex form to 0px.
      const box = await form.boundingBox();
      assert.ok(box && box.height > 80 && box.width > 200, name + ' dialog must have a usable body');
      assert.ok(box.y >= 0 && box.y + box.height <= page.viewportSize().height + 1);
    };
    await open('settings');
    assert.ok((await dialog.innerText()).includes('GitLeaf ' + appVersion));
    await close();
    await open('learn');
    await dialog.locator('[data-lesson="1"]').click();
    await dialog.locator('[data-choice="1"]').waitFor();
    await close();
    await open('push');
    assert.match(await dialog.locator('.push-address').innerText(), /origin\.git/);
    await dialog.locator('button[type="submit"]').waitFor();
    await close();
    await action('source-open');
    const file = async (name) => {
      // Substring matching would mistake useStats.ts for stats.ts while navigation is pending.
      const exactName = new RegExp('^' + name.replaceAll('.', '\\.') + '$');
      await page.locator('.code-head b').filter({ hasText: exactName }).waitFor();
      await page.locator('.reader-row.current').first().waitFor();
    };
    await file('Dashboard.tsx');
    for (const [symbol, target] of [
      ['useStats', 'useStats.ts'],
      ['getStats', 'stats.ts'],
    ]) {
      await page
        .locator('#reader .diff-id')
        .filter({ hasText: new RegExp('^' + symbol + '$') })
        .last()
        .click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] });
      await file(target);
    }
    await action('code-back');
    await file('useStats.ts');
    await action('code-back');
    await file('Dashboard.tsx');
    await action('code-back');
    await page.locator('#diffbody .diff-row').first().waitFor();
    assert.deepEqual(errors, []);
    console.log('GitLeaf', appVersion, engine, 'passed dialogs, push target and cross-file navigation');
  } finally {
    await browser?.close();
    server.close();
    server.closeAllConnections();
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
