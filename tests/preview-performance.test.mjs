import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { temporary } from './environment.mjs';
import { createDispatcher } from '../server/dispatcher.mjs';
import { git } from '../server/git.mjs';

async function profile(t) {
  const dir = await temporary(t, 'local-preview');
  await writeFile(join(dir, 'projects.json'), JSON.stringify({
    initialized: true, active: '', projects: [], settings: {}, progress: [],
  }));
  return { dir, dispatch: createDispatcher({ dir }) };
}

test('appearance persists per profile and rejects unsupported values without changing the other preferences', async (t) => {
  const { dir, dispatch } = await profile(t);
  const first = await dispatch('prefs', { theme: 'dark', layout: 'split', fontSize: 13 });
  const restarted = createDispatcher({ dir });
  assert.deepEqual((await restarted('boot')).settings, first.settings);
  assert.deepEqual((await restarted('prefs', { theme: 'custom' })).settings, first.settings);
  for (const theme of ['light', 'system']) {
    const result = await restarted('prefs', { theme });
    assert.deepEqual(result.settings, { theme, layout: 'split', fontSize: 13 });
  }
});

async function upstream(t) {
  const { dir, dispatch } = await profile(t);
  const root = join(dir, 'local tree');
  const url = join(dir, 'example.git');
  const run = (...args) => git(root, args);
  await git(dir, ['init', '--bare', '-b', 'main', url]);
  await git(dir, ['init', '-b', 'main', root]);
  await run('config', 'user.name', 'GitLeaf QA');
  await run('config', 'user.email', 'preview@example.test');
  await run('config', 'core.autocrlf', 'false');
  await run('remote', 'add', 'origin', url);
  await writeFile(join(root, 'guide.txt'), 'one\n');
  await run('add', '--all');
  await run('commit', '-m', 'initial state');
  await run('push', '-u', 'origin', 'main');
  const tip = (await run('rev-parse', 'HEAD')).trim();
  await writeFile(join(root, 'guide.txt'), 'two\n');
  await run('commit', '-a', '-m', 'update guide');
  await writeFile(join(root, '待提交.txt'), 'only staged\n');
  await run('add', '--all');
  await writeFile(join(root, 'ignored-by-push.txt'), 'only local\n');
  const { active: id } = await dispatch('open', { type: 'open', path: root });
  const status = () => dispatch('status', { id });
  const state = await status();
  const preview = (data = {}) => dispatch('inspect', {
    id, kind: 'push-preview', data: { remote: 'origin', stamp: state.stamp, background: true, ...data },
  });
  return { id, state, preview, status, dispatch, run, tip, url };
}

test('local preloading and a full preview agree, staging is separate, and confirmation rechecks the repository', async (t) => {
  const { id, state, preview, dispatch, run, tip, url } = await upstream(t);
  const view = await preview();
  assert.equal(view.live, false);
  assert.equal(view.ahead, 1);
  assert.equal(view.tip, tip);
  assert.deepEqual(view.files, [{ status: 'M', path: 'guide.txt', oldPath: '' }]);
  const { remotes } = await dispatch('inspect', { id, kind: 'branches', data: { background: true } });
  assert.equal(view.address, remotes[0].url);
  assert.deepEqual(view, await preview({ background: false, stamp: undefined, expectedPushUrl: view.address }));
  assert.equal(await preview({ stamp: 'not-current' }), null);
  assert.equal(await preview({ staged: true }), null);
  assert.equal(await preview({ live: true }), null);
  const staged = await preview({ staged: true, background: false });
  assert.deepEqual(staged.files.map((f) => f.path).sort(), ['guide.txt', '待提交.txt']);
  await run('commit', '-m', 'changed after preview');
  assert.equal(await preview(), null, 'changed HEAD cannot use the old snapshot');
  await assert.rejects(dispatch('action', {
    id, stamp: state.stamp, action: 'push', data: { remote: 'origin', proof: view.proof },
  }), /仓库状态已变化/);
  assert.equal((await git(url, ['rev-parse', 'HEAD'])).trim(), tip);
});

test('preloading skips missing tracking refs and separate destinations, and honors effective URL checks', async (t) => {
  const { preview, run, tip } = await upstream(t);
  await assert.rejects(preview({ expectedPushUrl: '/not-the-selected-address' }), /推送地址已变化/);
  await run('config', 'remote.origin.pushurl', 'https://example.invalid/never-query.git');
  assert.equal(await preview(), null, 'a separate push URL needs an explicit foreground request');
  await run('config', '--unset', 'remote.origin.pushurl');
  await run('update-ref', '-d', 'refs/remotes/origin/main', tip);
  assert.equal(await preview(), null, 'a missing tracking ref must not trigger ls-remote in the background');
  const result = await preview({ background: false });
  assert.ok(result.live);
  assert.equal(result.tip, tip);
});
