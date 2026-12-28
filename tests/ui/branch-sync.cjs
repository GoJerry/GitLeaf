// Local bare remote, two independent histories, and a new file never added to Git.
const assert = require('node:assert/strict');
const { readFile, writeFile } = require('node:fs/promises');
const { join } = require('node:path');

module.exports = async function branchSync({ dir, dispatch, page, dialog, action, submit, close, tool }) {
  const { git } = await import('../../server/git.mjs');
  const origin = join(dir, 'develop.git');
  const other = join(dir, 'colleague');
  const local = join(dir, 'working copy');
  const run = async (root, ...args) => (await git(root, args)).trim();
  const head = (root) => run(root, 'rev-parse', 'HEAD');
  const add = async (root, file) => {
    await writeFile(join(root, file), file);
    await run(root, 'add', '--', file);
    await run(root, 'commit', '-m', file);
    return head(root);
  };
  const clone = (path) => run(dir, 'clone', '--no-hardlinks', '-c', 'user.name=Tester',
    '-c', 'user.email=qa@example.test', origin, path);
  await run(dir, 'init', '--bare', '-b', 'develop', origin);
  await clone(other);
  await add(other, 'base.txt');
  await run(other, 'push', '-u', 'origin', 'develop');
  await clone(local);
  const theirs = await add(other, 'remote.txt');
  await run(other, 'push');
  const ours = await add(local, 'local.txt');
  const scratch = join(local, '新建 未暂存.txt');
  await writeFile(scratch, 'never add me');
  const checkScratch = async () => {
    assert.equal(await readFile(scratch, 'utf8'), 'never add me');
    assert.equal(await run(local, 'ls-files', '--', '新建 未暂存.txt'), '');
    assert.equal(await run(local, 'ls-files', '--others', '--exclude-standard'), '新建 未暂存.txt');
  };
  await dispatch('open', { type: 'open', path: local });
  await page.reload();
  await page.locator('#bar .branch').filter({ hasText: 'develop' }).waitFor();
  await page.locator('.file-row').filter({ hasText: '新建 未暂存.txt' }).waitFor();
  const submitDialog = async (name) => {
    await action(name);
    await dialog.locator('select[name=remote]').waitFor();
    await submit();
  };
  const divergent = dialog.locator('[data-relation=diverged]');
  await action('push');
  await dialog.locator('.push-file').waitFor();
  assert.equal(await dialog.locator('.push-path').innerText(), 'local.txt');
  await submit();
  await dialog.locator('#push-rejected').waitFor();
  await submit();
  await divergent.waitFor();
  await close();
  assert.equal(await head(origin), theirs);
  await submitDialog('pull');
  await divergent.waitFor();
  assert.match(await divergent.innerText(), /origin\/develop/);
  assert.equal((await divergent.innerText()).match(/独有\s*1\s*个提交/g)?.length, 2);
  await close();
  assert.equal(await head(local), ours);
  await checkScratch();

  await action('push');
  await dialog.locator('.push-file').waitFor();
  assert.equal(await dialog.locator('.push-path').innerText(), 'local.txt');
  assert.equal(await dialog.locator('button[type=submit]').innerText(), '获取并检查');
  await submit();
  await divergent.waitFor();
  await dialog.locator('[data-act=pull-merge]').click();
  await dialog.locator('[data-act=pull-back]').waitFor();
  assert.equal(await head(local), ours);
  await submit();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await run(local, 'log', '-1', '--format=%P'), ours + ' ' + theirs);
  assert.equal(await head(origin), theirs, 'integrating must not auto-push');
  await checkScratch();
  await submitDialog('push');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await head(origin), await head(local));

  await run(local, 'switch', '-c', 'topic');
  const next = await add(local, 'topic.txt');
  await run(local, 'switch', 'develop');
  await action('refresh');
  await page.locator('#main .file-row').filter({ hasText: '新建 未暂存.txt' }).waitFor();
  await tool('merge');
  await dialog.locator('[name=ref]').selectOption('topic');
  assert.doesNotMatch(await dialog.innerText(), /要求干净的工作区/);
  await submit();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await head(local), next);
  await checkScratch();
  console.log('Passed divergent pull, rejected push, confirmed merge, ordinary push and local merge with untracked file.');
};
