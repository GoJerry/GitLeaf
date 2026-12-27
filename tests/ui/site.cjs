// Exercise the exact static files under the GitHub Pages subpath. No network, Git or application server.
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { readFileSync } = require('node:fs');
const { chromium, webkit } = require('playwright-core');

const root = 'https://gojerry.github.io/GitLeaf/';
const tag = 'v' + require('../../package.json').version;
const release = 'https://github.com/GoJerry/GitLeaf/releases/download/' + tag + '/';
const docs = join(__dirname, '../../docs');
const engine = process.argv[2] || 'chrome';

async function check() {
  assert.ok(['chrome', 'webkit'].includes(engine));
  const png = readFileSync(join(docs, 'images/social.png'));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1280, 640]);
  assert.ok(png.length < 1000000);
  const browser = await (engine === 'chrome' ? chromium : webkit).launch(
    engine === 'chrome' ? { channel: 'chrome' } : {}
  );
  try {
    const page = await browser.newPage({
      reducedMotion: 'reduce',
      locale: 'en-US',
      viewport: { width: 1280, height: 855 },
    });
    const errors = [];
    page.setDefaultTimeout(7000);
    page.on('pageerror', (err) => errors.push(err.message));
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      // WebKit on macOS resolves native player resources through local blob URLs.
      if (engine === 'webkit' && url.protocol === 'blob:' && url.origin === new URL(root).origin)
        return route.continue();
      const name = url.pathname.slice('/GitLeaf/'.length) || 'index.html';
      if (
        url.href.startsWith(root) &&
        /^(index\.html|(?:site|playground)\.(?:js|css)|images\/[\w-]+\.(?:webp|png|svg)|media\/GitLeaf-(?:zh|en)\.mp4)$/.test(
          name
        )
      )
        return route.fulfill({ path: join(docs, name) });
      errors.push('Unexpected request for ' + url.href);
      return route.abort();
    });
    const el = (selector) => page.locator(selector);
    const text = (selector) => el(selector).textContent();
    const attr = (selector, name) => el(selector).getAttribute(name);
    const click = (selector) => el(selector).click();
    await page.goto(root + '?lang=zh&source=private');
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (value) => {
            window.copiedDemo = value;
          },
        },
      });
    });
    await el('[data-jump="useStats"]').waitFor();
    assert.equal(await attr('html', 'lang'), 'zh-CN');
    assert.equal(await attr('[property="og:image"]', 'content'), root + 'images/social.png');
    const repository = 'https://github.com/GoJerry/GitLeaf';
    assert.equal(await attr('#player', 'src'), null);
    assert.equal(await attr('#services .button', 'href'), repository + '/issues/new?template=services.yml');
    assert.equal(await el('#services article').count(), 3);
    assert.equal(await attr('.gh', 'href'), repository);
    assert.equal(await el('#starPrompt').isVisible(), false);
    await click('#watch');
    assert.ok(await el('#video').isVisible());
    assert.equal(await attr('#player', 'src'), 'media/GitLeaf-zh.mp4');
    await click('[data-film="en"]');
    assert.equal(await attr('[data-film="en"]', 'aria-pressed'), 'true');
    assert.equal(await attr('#player', 'src'), 'media/GitLeaf-en.mp4');
    assert.equal(await attr('#saveFilm', 'href'), 'media/GitLeaf-en.mp4');
    await click('#closeFilm');
    await page.waitForFunction(() => !document.querySelector('#player').hasAttribute('src'));
    const practice = repository + '/issues/new?template=practice.yml';
    assert.equal(await attr('.demo-links a', 'href'), practice);
    assert.deepEqual(await el('.community-links a').evaluateAll((links) => links.map((a) => a.href)), [
      practice,
      repository + '/issues/new?template=feature.yml',
      repository + '/blob/main/CONTRIBUTING.md',
    ]);
    await click('#shareDemo');
    assert.equal(await text('#shareDemo span'), '链接已复制');
    assert.equal(await page.evaluate(() => window.copiedDemo), root + '?lang=zh#demo');
    assert.equal(await attr('.hero-meta .badge', 'href'), repository + '/releases/tag/' + tag);
    assert.ok((await text('.hero-meta .badge')).includes(tag));
    assert.match(await text('#download .req'), /不监听本地 HTTP 端口/);
    const assets = await el('#download a').evaluateAll((nodes) => nodes.map((a) => a.href));
    for (const file of [
      'GitLeaf-Windows-x64.zip',
      'GitLeaf-macOS-arm64.zip',
      'GitLeaf-macOS-x64.zip',
      'GitLeaf.exe',
      'GitLeaf-macOS-universal.zip',
      'SHA256SUMS.txt',
    ])
      assert.ok(assets.includes(release + file), file);
    const platforms = await el('#quick,#intelLink,#appleLink').evaluateAll((nodes) =>
      nodes.map((a) => a.href).sort()
    );
    assert.deepEqual(
      platforms,
      ['GitLeaf-Windows-x64.zip', 'GitLeaf-macOS-arm64.zip', 'GitLeaf-macOS-x64.zip']
        .map((name) => release + name)
        .sort()
    );
    await click('.hero-actions a[href="#demo"]');
    await click('[data-jump="useStats"]');
    await click('[data-jump="stats"]');
    assert.equal(await text('.path b'), 'stats.ts');
    await click('#back');
    assert.equal(await text('.path b'), 'useStats.ts');
    await click('#back');
    assert.equal(await text('.path b'), 'Dashboard.tsx');
    await click('#forward');
    assert.equal(await text('.path b'), 'useStats.ts');
    await click('[data-file="TrendCard"]');
    assert.equal(await el('.del').count(), 0);
    await click('[data-stage="useStats"]');
    const message = 'Week <b>42</b> & charts';
    await el('#message').fill(message);
    await click('#lang');
    assert.equal(await attr('html', 'lang'), 'en');
    assert.equal(new URL(page.url()).searchParams.get('lang'), 'en');
    assert.match(await text('#download .req'), /without opening a local HTTP port/);
    assert.deepEqual(
      await el('#quick,#intelLink,#appleLink').evaluateAll((links) => links.map((a) => a.href).sort()),
      platforms
    );
    assert.equal(new URL(page.url()).hash, '#demo');
    assert.equal(await text('#shareDemo span'), 'Copy demo link');
    assert.equal(await el('#message').inputValue(), message);
    assert.equal(await el('[data-stage]:checked').count(), 2);
    await click('#commit');
    assert.equal(await text('#changedCount'), '2');
    assert.ok(await el('#starPrompt').isVisible());
    await click('#shareDemo');
    assert.equal(await page.evaluate(() => window.copiedDemo), root + '?lang=en#demo');
    assert.equal(await text('#shareDemo span'), 'Link copied');
    assert.equal(await attr('#starPrompt a', 'href'), repository);
    await click('#history');
    assert.equal(await text('.entries button span'), message);
    assert.equal(await el('[data-file]').count(), 2);
    await click('#changes');
    await click('#selectAll');
    await click('#commit');
    assert.equal(await text('#changedCount'), '0');
    assert.equal(await text('#commitCount'), '2');
    await click('#history');
    await click('[data-entry="1"]');
    assert.equal(await text('.path b'), 'Dashboard.tsx');
    await click('#undo');
    assert.equal(await el('[data-stage]:checked').count(), 2);
    assert.equal(await text('#commitCount'), '1');
    await click('#undo');
    assert.equal(await el('[data-stage]:checked').count(), 4);
    assert.ok(await el('#starPrompt').isHidden());
    await click('#reset');
    assert.equal(await el('[data-stage]:checked').count(), 1);
    await click('[data-shot="code"]');
    await click('#enlarge');
    assert.equal(await attr('dialog[open] img', 'src'), root + 'images/code.png');
    await click('#lightbox button');
    await click('[data-shot="lesson"]');
    assert.equal(await attr('#shot', 'src'), 'images/lesson.png');
    await click('#lang');
    await page.goto(root);
    assert.equal(await attr('html', 'lang'), 'zh-CN');
    await page.goto(root + '?lang=en#video');
    assert.ok(await el('#video').isVisible());
    assert.equal(await attr('#player', 'src'), 'media/GitLeaf-en.mp4');
    assert.equal(await el('#player').evaluate((player) => player.paused), true);
    await click('#practice');
    await page.waitForURL(root + '?lang=en#demo');
    assert.ok(await el('#video').isHidden());
    assert.equal(await text('#serviceTitle'), 'Support for your team');
    assert.equal(await attr('html', 'lang'), 'en');
    for (const width of [1440, 1024, 768, 400, 360, 320]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'overflow at ' + width
      );
    }
    await click('#mobileMenu');
    await click('nav a[href="#community"]');
    assert.equal(await text('#communityTitle'), 'Help someone learn Git');
    assert.equal(new URL(page.url()).hash, '#community');
    await click('#mobileMenu');
    await el('nav a[href="#demo"]').click();
    await click('[data-stage="Dashboard"]');
    assert.ok(await el('#commit').isDisabled());
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async () => {
            throw new Error('Clipboard denied');
          },
        },
      });
    });
    await click('#shareDemo');
    assert.ok(await el('#manualShare').isVisible());
    assert.equal(await el('#manualShare input').inputValue(), root + '?lang=en#demo');
    await click('[data-stage="TrendCard"]');
    await click('#commit');
    await click('#undo');
    await click('#lang');
    assert.equal(await attr('html', 'lang'), 'zh-CN');
    assert.equal(await el('[data-stage="TrendCard"]').isChecked(), true);
    assert.ok(await el('#manualShare').isHidden());
    assert.equal(await text('#communityTitle'), '一起把 Git 讲明白');
    assert.deepEqual(errors, []);
    console.log(
      engine +
        ' passed bilingual site, videos, services, community, safe demo sharing, Star prompts, assets, navigation, staging, undo and responsive checks'
    );
  } finally {
    await browser.close();
  }
}
check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
