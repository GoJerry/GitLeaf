const assert = require('node:assert/strict');
const { join } = require('node:path');
const { writeFile, unlink } = require('node:fs/promises');

module.exports = async function navigation({
  page,
  nav,
  action,
  dispatch,
  engine,
  calls,
  diff,
  errors,
  gates,
}) {
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
  const press = (keys) => page.keyboard.press(keys.replace('Mod', mod));
  const visible = (selector) =>
    page
      .locator(selector + ':visible')
      .first()
      .waitFor();
  const byTab = (file) => page.locator('.tab-label').filter({ hasText: file }).first();
  const reader = page.locator('.reader-scroll');
  const count = (name) => calls.filter((act) => act === name).length;
  const file = async (path, line) => {
    await page.locator('.code-crumb > .ell').filter({ hasText: path }).waitFor();
    await visible('.reader-row.current' + (line ? '[data-line="' + line + '"]' : ''));
    assert.equal(await reader.count(), 1);
    assert.equal(await page.locator('.tab-label[aria-selected=true]').count(), 1);
  };
  const shot = async (name) => {
    if (process.env.GITLEAF_QA_SHOTS)
      await page.screenshot({
        animations: 'disabled',
        path: join(process.env.GITLEAF_QA_SHOTS, engine + '-' + name + '.png'),
      });
  };
  const { projects, active } = await dispatch('boot');
  const practice = projects.find((p) => p.id === active);
  assert.ok(practice?.demo);
  const unique = 'gitleaf-reader-' + process.pid + '.py';
  const resource = join(practice.root, unique);
  const filename = 'src/pages/Dashboard.tsx',
    hook = 'src/hooks/useStats.ts',
    api = 'src/api/stats.ts';
  const token = (name) =>
    page
      .locator('#reader .diff-id')
      .filter({ hasText: new RegExp('^' + name + '$') })
      .last();
  const hits = page.locator('.query-row');
  const query = page.locator('#project-query');
  const find = page.locator('#reader-query');
  const openFile = async (query) => {
    await press('Mod+p');
    await page.locator('#tree-input').fill(query);
    await page.locator('#tree-input').press('Enter');
  };
  const chooseTheme = async (mode) => {
    await action('appearance');
    await page.locator('#menu [data-theme-mode="' + mode + '"]').click();
    await page.locator('#menu').waitFor({ state: 'hidden' });
    await page.locator('html[data-theme="' + mode + '"]').waitFor({ state: 'attached' });
  };
  const text =
    Array.from({ length: 1500 }, (_, i) =>
      i === 1110
        ? 'def compute_total(value): return value'
        : i === 1130
          ? 'compute_total(amount)'
          : '# 行 ' + (i + 1) + ' ' + 'long code '.repeat(14)
    ).join('\n') +
    '\nclass First:\n    def resolve(self): pass\nclass Second:\n    def resolve(self): pass\ntarget.resolve()';
  await writeFile(resource, text, { flag: 'wx' });
  try {
    await action('source-open');
    await file(filename);
    const reads = count('source');
    const jump = performance.now();
    await token('useStats').click({ modifiers: [mod] });
    await file(hook, 4);
    assert.equal(await page.locator('#reader mark.reader-match').innerText(), 'useStats');
    console.log('Click to visible declaration (ms)', Math.round(performance.now() - jump));
    await token('getStats').click();
    await press('Mod+b');
    await file(api, 1);
    assert.equal(count('source'), reads, 'a resolved target is part of the definition reply');
    assert.equal(await page.locator('.source-tab').count(), 3);
    await press('Alt+ArrowLeft');
    await file(hook);
    await press('Alt+ArrowRight');
    await file(api, 1);
    const switchStart = performance.now();
    await byTab('Dashboard.tsx').click();
    await file(filename);
    console.log('Click to restored tab (ms)', Math.round(performance.now() - switchStart));
    assert.equal(count('source'), reads, 'recent tab switches should avoid IPC');
    await page
      .locator('#reader .diff-module')
      .filter({ hasText: '@/hooks/useStats' })
      .click({ modifiers: [mod] });
    await file(hook, 1);
    await press('Alt+ArrowLeft');
    await file(filename);
    await press('Mod+f');
    await find.fill('export function Dashboard');
    assert.equal(
      (await page.locator('#reader .reader-match').allTextContents()).join(''),
      'export function Dashboard'
    );
    await find.fill('period');
    await find.press('Enter');
    const label = await page.locator('#hit-label').innerText();
    assert.match(label, /^2 \/ /);
    await byTab('useStats.ts').click();
    await file(hook);
    assert.equal(await find.count(), 0);
    await byTab('Dashboard.tsx').click();
    await file(filename);
    assert.equal(await find.inputValue(), 'period');
    assert.equal(await page.locator('#hit-label').innerText(), label);
    await press('F3');
    assert.match(await page.locator('#hit-label').innerText(), /^3 \/ /);
    await press('Shift+F3');
    assert.equal(await page.locator('#hit-label').innerText(), label);
    await action('find-case');
    await find.fill('Period');
    await action('find-word');
    assert.match(await page.locator('#hit-label').innerText(), /^1 \/ /);
    await press('Escape');
    // Exercise WebKit's automatic word selection even on platforms that do not select it.
    await token('useStats').evaluate((el) => window.getSelection().selectAllChildren(el));
    await token('useStats').click({ button: 'right' });
    await page.locator('#menu [data-act=jump-usages]').click();
    await visible('.query-row');
    assert.equal(await query.inputValue(), 'useStats');
    assert.equal(await page.locator('[data-act=query-word]').getAttribute('aria-pressed'), 'true');
    assert.ok((await hits.count()) >= 3);
    await hits.first().click();
    await file(hook, 4);
    await press('F4');
    await file(filename, 2);
    await press('Shift+F4');
    await file(hook, 4);
    await press('Mod+Shift+f');
    await query.fill('getStats');
    await page.locator('.query-row mark').filter({ hasText: 'getStats' }).first().waitFor();
    assert.equal(await hits.count(), 3);
    await action('query-path');
    await page.locator('#project-path').fill('src/api/');
    await page.locator('#project-summary').filter({ hasText: '1 处' }).waitFor();
    assert.equal(await hits.count(), 1);
    await hits.first().click();
    await file(api, 1);
    assert.equal(await page.locator('#reader mark.reader-match').innerText(), 'getStats');
    await action('query-path');
    await page.locator('#project-summary').filter({ hasText: '3 处' }).waitFor();
    await shot('search');
    await chooseTheme('dark');
    await file(api);
    await page.locator('#project-summary').filter({ hasText: '3 处' }).waitFor();
    await shot('search-dark');
    await press('Mod+t');
    await query.fill('formatNum');
    await query.press('Enter');
    await file('src/utils/format.ts', 1);
    assert.equal(await hits.count(), 1);
    await openFile('dshbrdtsx:12');
    await file(filename, 12);
    assert.equal(await page.locator('.source-tab').count(), 4);
    await openFile(unique + ':1131');
    await file(unique, 1131);
    await token('compute_total').click();
    await press('F12');
    await file(unique, 1111);
    await press('Alt+ArrowLeft');
    await file(unique, 1131);
    const position = await reader.evaluate((el) => {
      el.scrollLeft = 115;
      return [el.scrollTop, el.scrollLeft];
    });
    assert.ok(position[0] > 20000 && position[1] > 0);
    await press('Control+Tab');
    await file(filename, 12);
    await press('Control+Shift+Tab');
    await file(unique, 1131);
    await press('Control+PageUp');
    await file('src/utils/format.ts');
    await press('Control+PageDown');
    await file(unique, 1131);
    assert.deepEqual(await reader.evaluate((el) => [el.scrollTop, el.scrollLeft]), position);
    assert.ok((await page.locator('.reader-row').count()) < 230);
    await press('Mod+w');
    await file('src/utils/format.ts');
    assert.equal(await page.locator('.source-tab').count(), 4);
    await press('Mod+Shift+t');
    await file(unique, 1131);
    await openFile(unique + ':1505');
    await file(unique, 1505);
    await token('resolve').click({ modifiers: [mod] });
    const choices = page.locator('.definition-list button');
    await choices.first().waitFor();
    assert.equal(await choices.count(), 2);
    await press('ArrowDown');
    assert.equal(await choices.nth(1).evaluate((b) => document.activeElement === b), true);
    await press('Enter');
    await file(unique, 1502);
    await byTab('Dashboard.tsx').click();
    await file(filename);
    await action('code-rev');
    await page.locator('[data-act=code-revision][data-rev=index]').click();
    await file(filename);
    await page.locator('.reader-row').filter({ hasText: 'getStats(period)' }).waitFor();
    assert.equal(await page.locator('.tab-label').filter({ hasText: 'Dashboard.tsx' }).count(), 2);
    await byTab('Dashboard.tsx').click();
    await file(filename);
    await page.locator('.reader-row').filter({ hasText: 'useStats(period)' }).waitFor();
    await action('code-reveal');
    await chooseTheme('light');
    await file(filename);
    await shot('tabs');
    for (const width of [1024, 760]) {
      await page.setViewportSize({ width, height: 700 });
      await byTab('useStats.ts').click();
      await file(hook);
      await byTab('Dashboard.tsx').click();
      await file(filename);
      assert.ok(await page.locator('#file-tabs').evaluate((el) => el.scrollWidth > el.clientWidth));
      const outside = await page.locator('.source-tab.active').evaluate((el) => {
        const a = el.getBoundingClientRect(),
          p = el.parentNode.getBoundingClientRect();
        return a.left < p.left - 1 || a.right > p.right + 1;
      });
      assert.equal(outside, false);
      if (width === 760) await shot('tabs-compact');
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await action('tab-list');
    await action('tab-others');
    assert.equal(await page.locator('.source-tab').count(), 1);
    await nav('changes');
    await diff();
    await nav('browse');
    await file(filename);
    await action('tab-close');
    await page.locator('#viewer .empty').filter({ hasText: '选择文件' }).waitFor();
    await action('project-search');
    await query.fill('loading');
    await query.fill('不存在的内容abc');
    await query.fill('正在加载数据');
    await page.locator('.query-row mark').filter({ hasText: '正在加载数据' }).waitFor();
    await hits.first().click();
    await file(filename, 15);
    await press('Alt+ArrowLeft');
    await nav('changes');
    await diff();
    // Delay just the file tree to prove the search field accepts input immediately.
    let release;
    gates.tree = new Promise((resolve) => {
      release = resolve;
    });
    try {
      await press('Mod+Shift+f');
      await query.fill('formatNumber');
      await query.press('Enter');
      await visible('.query-row');
      assert.equal(await page.locator('#source-count').innerText(), '…');
    } finally {
      release();
      delete gates.tree;
    }
    await file('src/utils/format.ts', 1);
    await nav('changes');
    await diff();
    gates.tree = new Promise((resolve) => {
      release = resolve;
    });
    try {
      await openFile('dshbrdtsx:12');
      assert.equal(await page.locator('#source-count').innerText(), '…');
    } finally {
      release();
      delete gates.tree;
    }
    await file(filename, 12);
    await nav('changes');
    await diff();
    assert.deepEqual(errors, []);
    console.log(
      'Passed multi-tab navigation, jump history, scope, search, keyboard, virtual reader and narrow layout.'
    );
  } catch (error) {
    await shot('nav-error');
    console.error(
      'Navigation failure',
      errors,
      await page.locator('#toast').textContent(),
      (await page.locator('#main').innerText()).slice(0, 500)
    );
    throw error;
  } finally {
    await unlink(resource);
  }
};
