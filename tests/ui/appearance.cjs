const assert = require('node:assert/strict');
const { join } = require('node:path');

module.exports = async function appearanceUI({
  page, dialog, action, nav, open, close, submit, diff, dispatch, reads, appearances, engine,
}) {
  const shot = async (name) => {
    if (process.env.GITLEAF_QA_SHOTS)
      await page.screenshot({ path: join(process.env.GITLEAF_QA_SHOTS, engine + '-' + name + '.png') });
  };
  const paint = async (theme) => {
    await page.locator('html[data-theme="' + theme + '"]').waitFor({ state: 'attached' });
    assert.equal(await page.locator('html').evaluate((el) => getComputedStyle(el).colorScheme), theme);
  };
  const choose = async (mode) => {
    await action('appearance');
    await page.locator('#menu [data-theme-mode="' + mode + '"]').click();
    await page.locator('#menu').waitFor({ state: 'hidden' });
  };
  const checkDark = async (selector) => {
    const color = await page.locator(selector).first().evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.ok(!color.startsWith('rgba(0, 0, 0, 0') && Number(color.match(/\d+/)?.[0]) < 92, selector + ' ' + color);
  };
  const refs = () => reads.filter((item) => item.kind === 'branches').length;
  await page.emulateMedia({ colorScheme: 'light' });
  await paint('light');
  await choose('dark');
  await paint('dark');
  await checkDark('#sidebar');
  await checkDark('#bar');
  await checkDark('.diff-view');
  await checkDark('.diff-row');
  await checkDark('.commit-panel');
  await shot('dark');
  await open('settings');
  await checkDark('dialog[open]');
  await shot('settings');
  await dialog.locator('input[name=theme][value=light] + span').click();
  await paint('light');
  await close();
  await paint('dark');
  await page.reload();
  await diff();
  await paint('dark');
  assert.equal((await dispatch('boot')).settings.theme, 'dark');
  await action('quick-branches');
  await page.locator('#menu:not([hidden]) [data-act=branch-create]').waitFor();
  await checkDark('#menu');
  await shot('quick');
  await page.keyboard.press('Escape');
  const count = refs();
  await nav('branches');
  await page.locator('#branch-filter').waitFor();
  await checkDark('.list-panel');
  await shot('branches');
  await nav('branches');
  await page.locator('#branch-filter input').fill('main');
  await page.locator('#branch-filter input').press('Enter');
  await page.locator('#branch-filter input').fill('');
  await page.locator('#branch-filter input').press('Enter');
  await action('quick-branches');
  await page.locator('#menu:not([hidden]) [data-act=branch-create]').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(refs(), count, 'switching, filtering and reopening branches should reuse one ref listing');
  // Expire the snapshot without a real sleep. Both views must paint
  // immediately and then show a branch created by another Git client.
  const { git } = await import('../../server/git.mjs');
  const boot = await dispatch('boot');
  const practice = boot.projects.find((item) => item.id === boot.active);
  assert.ok(practice?.demo, 'exercise external changes only on our isolated practice project');
  await git(practice.root, ['branch', 'created-elsewhere']);
  const staleQuick = await page.evaluate(async () => {
    const now = performance.now.bind(performance);
    window.expireRefs = () => {
      const offset = performance.now() - now() + 35000;
      Object.defineProperty(performance, 'now', { configurable: true, value: () => now() + offset });
    };
    window.expireRefs();
    document.querySelector('#bar .branch').click();
    await Promise.resolve();
    return document.querySelector('#menu:not([hidden])')?.textContent;
  });
  assert.match(staleQuick, /main/);
  await page.locator('#menu [data-name="created-elsewhere"]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#main .item-summary b[title="created-elsewhere"]').waitFor();
  await git(practice.root, ['branch', 'second-update']);
  await nav('changes');
  await diff();
  const stalePanel = await page.evaluate(async () => {
    window.expireRefs();
    document.querySelector('#nav [data-id=branches]').click();
    await Promise.resolve();
    return document.querySelector('#main').textContent;
  });
  assert.match(stalePanel, /created-elsewhere/);
  await page.locator('#branch-filter input').fill('draft search');
  await page.locator('#main .item-summary b[title="second-update"]').waitFor();
  assert.equal(await page.locator('#branch-filter input').inputValue(), 'draft search');
  await page.evaluate(() => { delete performance.now; delete window.expireRefs; });
  await git(practice.root, ['branch', '-d', 'created-elsewhere', 'second-update']);
  const refreshed = refs();
  await action('refresh');
  await page.locator('#main .item-summary b[title="second-update"]').waitFor({ state: 'detached' });
  await page.locator('#branch-filter').waitFor();
  await nav('changes');
  await diff();
  await action('quick-branches');
  await page.locator('#menu:not([hidden]) [data-act=branch-create]').waitFor();
  await page.keyboard.press('Escape');
  assert.ok(refs() > refreshed, 'manual refresh should update the ref listing');
  await open('push');
  await dialog.locator('#push-preview:not([aria-busy])').waitFor({ timeout: 60000 });
  await checkDark('dialog[open]');
  await shot('push');
  await close();
  await open('learn');
  await checkDark('.learn-root');
  await shot('learning');
  await close();
  await open('accounts');
  await checkDark('dialog[open]');
  await shot('accounts');
  await close();
  await action('source-open');
  await page.locator('.reader-row.current').first().waitFor();
  await shot('source');
  await action('code-back');
  await diff();
  for (const width of [760, 960, 1080]) {
    await page.setViewportSize({ width, height: 660 });
    const right = await page.locator('#bar [data-act=settings]').boundingBox();
    assert.ok(right && right.x + right.width <= width, 'settings must remain visible at ' + width);
    if (width === 760) await shot('compact-dark');
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await open('settings');
  await dialog.locator('input[name=theme][value=light] + span').click();
  await submit();
  await dialog.waitFor({ state: 'hidden' });
  await paint('light');
  assert.equal((await dispatch('boot')).settings.theme, 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await paint('light');
  await choose('system');
  await paint('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await paint('light');
  await shot('day');
  assert.ok(appearances.some((a) => a.theme === 'dark' && a.mode === 'dark'));
  assert.ok(appearances.some((a) => a.theme === 'light' && a.mode === 'system'));
  console.log('Passed appearance, cancel, persistence, OS changes, branch reuse, refresh and compact layout.');
};
