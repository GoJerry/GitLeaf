// Exercise the packaged renderer and both native channel shapes with an isolated practice profile.
const assert = require('node:assert/strict');
const { mkdtemp, realpath, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium, webkit } = require('playwright-core');

async function check() {
  const engine = process.argv[2] || 'webkit';
  assert.ok(['chrome', 'webkit'].includes(engine), 'Choose chrome or webkit');
  const { appVersion, createDispatcher, requestError } = await import('../../server/dispatcher.mjs');
  const dir = await mkdtemp(join(await realpath(tmpdir()), 'gitleaf-browser-'));
  const dispatch = createDispatcher({ dir, pickFolder: async () => ({ path: dir }) });
  const origin = 'https://gitleaf.invalid';
  const index = origin + '/index.html';
  const assets = join(__dirname, '../../public');
  let browser;
  try {
    const launch = engine === 'chrome' ? { channel: 'chrome' } : {};
    browser = await (engine === 'chrome' ? chromium : webkit).launch(launch);
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.setDefaultTimeout(30000);
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const asset = url.pathname.slice(1);
      if (
        request.method() === 'GET' &&
        url.origin === origin &&
        /^(index\.html|[\w-]+\.(js|css|svg))$/.test(asset)
      )
        return route.fulfill({ path: join(assets, asset) });
      errors.push('Unexpected request ' + request.method() + ' ' + url.href);
      return route.abort();
    });
    const calls = [];
    await page.exposeBinding('callDesktop', async ({ frame }, { id, name, data }) => {
      assert.equal(frame, page.mainFrame());
      assert.equal(frame.url(), index);
      assert.ok(Number.isSafeInteger(id) && id > 0);
      calls.push(name);
      try {
        return { id, ok: true, data: await dispatch(name, data) };
      } catch (e) {
        return { id, ok: false, error: requestError(e) };
      }
    });
    await page.addInitScript((engine) => {
      if (engine === 'chrome') {
        const channel = new EventTarget();
        channel.postMessage = async (request) => {
          const data = await window.callDesktop(request);
          channel.dispatchEvent(new MessageEvent('message', { data }));
        };
        window.chrome.webview = channel;
      } else {
        const gitleaf = {
          postMessage: async (request) => window.gitLeafDesktop.receive(await window.callDesktop(request)),
        };
        window.webkit = { messageHandlers: { gitleaf } };
      }
    }, engine);
    await page.goto(index);
    // First launch builds a fresh Git repository and local remote. Surface any
    // application error instead of timing out on a missing diff row.
    await page.locator('#diffbody .diff-row, #main .empty b').first().waitFor({ timeout: 95000 });
    assert.ok(await page.locator('#diffbody .diff-row').count(), await page.locator('#main').innerText());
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
    await action('projects');
    await open('import');
    await action('browse');
    await page.waitForFunction((path) => document.querySelector('#dlg-form [name=path]').value === path, dir);
    await close();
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
    assert.equal(calls[0], 'boot');
    assert.ok(calls.includes('pick'));
    assert.ok(!calls.includes('ping'));
    const aborted = await page.evaluate(async () => {
      const controller = new AbortController();
      const pending = window.gitLeafDesktop.invoke('boot', {}, controller.signal);
      controller.abort();
      return pending.catch((e) => e.name);
    });
    assert.equal(aborted, 'AbortError');
    const message = await page.evaluate(() => window.gitLeafDesktop.invoke('unknown!').catch((e) => e.message));
    assert.match(message, /无效的操作/);
    const offline = await page.evaluate(async () => {
      const desktop = window.gitLeafDesktop;
      const pending = desktop.invoke('boot');
      desktop.disconnect();
      return Promise.all([pending, desktop.invoke('boot')].map((p) => p.catch((e) => e.message)));
    });
    assert.deepEqual(offline, Array(2).fill(await page.locator('#engine-error').innerText()));
    assert.deepEqual(errors, []);
    console.log(
      'GitLeaf',
      appVersion,
      engine,
      'passed private bridge, dialogs, push target and cross-file navigation'
    );
  } finally {
    await browser?.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
