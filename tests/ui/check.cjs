// Exercise the packaged renderer and both native channel shapes with an isolated practice profile.
const assert = require('node:assert/strict');
const { mkdtemp, realpath, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium, webkit } = require('playwright-core');

async function check() {
  const engine = process.argv[2] || 'webkit';
  assert.ok(['chrome', 'webkit'].includes(engine), 'Choose chrome or webkit');
  await import('../environment.mjs');
  const { appVersion, createDispatcher, requestFailure } = await import('../../server/dispatcher.mjs');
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
    const gates = Object.create(null);
    const reads = [];
    const appearances = [];
    const tools = [];
    let simulateFailure = false;
    await page.exposeBinding('callDesktop', async ({ frame }, { id, name, data }) => {
      assert.equal(frame, page.mainFrame());
      assert.equal(frame.url(), index);
      assert.ok(Number.isSafeInteger(id) && id > 0);
      calls.push(name);
      if (name === 'inspect') reads.push({ kind: data.kind, ...data.data });
      if (name === 'appearance') {
        appearances.push(data);
        return { id, ok: true, data: {} };
      }
      try {
        const result = await dispatch(name, data);
        if (gates[name]) await gates[name];
        if (name === 'tool') {
          tools.push(result);
          if (simulateFailure) throw Error('系统拒绝打开终端');
          return { id, ok: true, data: { opened: result.tool } };
        }
        return { id, ok: true, data: result };
      } catch (e) {
        return { id, ...requestFailure(e) };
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
    const nav = (name) => page.locator('#nav [data-id="' + name + '"]').click();
    const tool = async (name) => {
      await action('tools');
      await page.locator('#menu [data-act="' + name + '"]').click();
      await page.locator('#menu').waitFor({ state: 'hidden' });
    };
    const submit = () => dialog.locator('button[type="submit"]').click();
    const diff = () => page.locator('#diffbody .diff-row').first().waitFor();
    const branchSync = () => require('./branch-sync.cjs')({ dir, dispatch, page, dialog, action, submit, close, tool });
    const pushUI = () => require('./push.cjs')({ dir, dispatch, page, dialog, action, submit, close, engine, reads });
    const appearanceUI = () => require('./appearance.cjs')({
      page, dialog, action, nav, open, close, submit, diff, dispatch, reads, appearances, engine,
    });
    const navigation = () => require('./navigation.cjs')({ page, nav, action, dispatch, engine, calls, diff, errors, gates });
    if (process.argv.includes('--nav-only')) {
      await navigation();
      return;
    }
    if (process.argv.includes('--appearance-only')) {
      await appearanceUI();
      assert.deepEqual(errors, []);
      return;
    }
    if (process.argv.includes('--push-only')) {
      await pushUI();
      assert.deepEqual(errors, []);
      return;
    }
    if (process.argv.includes('--sync-only')) {
      await branchSync();
      assert.deepEqual(errors, []);
      return;
    }
    await navigation();
    await page.reload();
    await diff();
    await appearanceUI();
    const boot = await dispatch('boot');
    const project = boot.projects.find((item) => item.id === boot.active);
    assert.equal(project.demo, true);
    assert.deepEqual(tools, []);
    const who = page.locator('.commit-who');
    const accountRow = (label) => dialog.locator('.who-item').filter({ hasText: label });
    const use = async (label) => {
      await accountRow(label).locator('[data-act="account-apply"]').click();
      await dialog.locator('.who-preview').waitFor();
      assert.ok((await dialog.innerText()).includes(project.name));
    };
    await open('accounts');
    await action('account-copy');
    await dialog.locator('input[name=label]').fill('企业测试');
    await submit();
    await accountRow('企业测试').waitFor();
    await action('account-add');
    await dialog.locator('input[name=label]').fill('GitHub <personal>');
    await dialog.locator('input[name=name]').fill('Test User');
    await dialog.locator('input[name=email]').fill('123+personal@users.noreply.github.com');
    await submit();
    await accountRow('GitHub <personal>').waitFor();
    assert.equal((await dispatch('status', { id: project.id })).identity.name, 'GitLeaf');
    assert.ok(await accountRow('企业测试').locator('.who-match').isVisible());
    await use('GitHub <personal>');
    await close();
    assert.ok((await who.innerText()).includes('GitLeaf'));
    await open('accounts');
    await use('GitHub <personal>');
    await submit();
    await dialog.waitFor({ state: 'hidden' });
    await who.filter({ hasText: 'Test User' }).waitFor();
    await open('accounts');
    await accountRow('GitHub <personal>').locator('[data-act="account-edit"]').click();
    await dialog.locator('input[name=label]').fill('个人账号');
    await submit();
    await accountRow('个人账号').waitFor();
    assert.ok(await accountRow('个人账号').locator('.who-match').isVisible());
    await action('account-inherit');
    await dialog.locator('.who-preview').waitFor();
    await close();
    await page.locator('#bar [data-act=settings]').click();
    await dialog.locator('[data-act=accounts]').click();
    await accountRow('个人账号').waitFor();
    await accountRow('个人账号').locator('[data-act="account-remove"]').click();
    await submit();
    await accountRow('个人账号').waitFor({ state: 'detached' });
    await dialog.locator('.who-now').filter({ hasText: 'Test User' }).waitFor();
    await use('企业测试');
    await submit();
    await dialog.waitFor({ state: 'hidden' });
    await who.filter({ hasText: 'GitLeaf' }).waitFor();
    await diff();
    for (const name of ['folder', 'terminal']) {
      await tool(name);
      await page.locator('#toast:visible').filter({ hasText: name === 'folder' ? '项目文件夹' : '终端' }).waitFor();
      assert.deepEqual(tools.at(-1), { tool: name, root: project.root });
    }
    simulateFailure = true;
    await tool('terminal');
    await page.locator('#toast.bad:visible').filter({ hasText: '系统拒绝打开终端' }).waitFor();
    await action('hide-toast');
    simulateFailure = false;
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
    await open('pull');
    await close();
    for (const name of ['fetch', 'sync', 'branch-create', 'merge', 'rebase', 'stash-save', 'compare']) {
      await tool(name);
      await dialog.locator('form').waitFor();
      await close();
    }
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
    await tool('compare');
    await dialog.locator('[name="from"]').fill('main');
    await submit();
    await page.locator('.detail-head').filter({ hasText: 'main → HEAD' }).waitFor();
    await diff();
    await nav('history');
    await action('open-commit');
    await page.locator('.detail-head').waitFor();
    await action('back-list');
    await page.locator('.timeline').waitFor();
    await tool('reflog');
    await page.locator('h2').filter({ hasText: '操作记录与恢复' }).waitFor();
    await nav('branches');
    await page.locator('#branch-filter').waitFor();
    await action('tag-menu');
    await page.locator('#menu [data-act="tag-delete"]').waitFor();
    await page.keyboard.press('Escape');
    await nav('changes');
    await diff();
    await tool('stash-save');
    await dialog.locator('[name="message"]').fill('GitLeaf UI regression');
    await submit();
    await action('stash-detail');
    await diff();
    await action('stash-pop');
    await submit();
    await dialog.waitFor({ state: 'hidden' });
    await nav('changes');
    await diff();
    const count = page.locator('[data-act="review-staged"] strong');
    const stage = page.locator('.file-row').filter({ hasText: 'Dashboard.tsx' }).locator('[data-act="toggle-stage"]');
    const initial = Number(await count.innerText());
    assert.equal(await stage.getAttribute('aria-checked'), 'false');
    const staged = async (n) => {
      await count.filter({ hasText: new RegExp('^' + n + '$') }).waitFor().catch(async (error) => {
        console.error('Expected', n, 'staged, got', await count.innerText(), await page.locator('#toast').textContent());
        throw error;
      });
    };
    await stage.click();
    await staged(initial + 1);
    await stage.click();
    await staged(initial);
    await stage.click();
    await staged(initial + 1);
    await page.locator('#message').fill('GitLeaf UI local commit');
    await action('commit');
    await staged(0);
    await nav('history');
    await page.locator('.timeline').filter({ hasText: 'GitLeaf UI local commit' }).waitFor();
    await branchSync();
    await pushUI();
    assert.deepEqual(tools.map(({ tool }) => tool), ['folder', 'terminal', 'terminal']);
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
      'passed account management, project tools, errors, dialogs, navigation, history, branches, tags, stash, stage and commit'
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
