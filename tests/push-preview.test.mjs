import assert from 'node:assert/strict';
import test from 'node:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { temporary } from './environment.mjs';
import { git } from '../server/git.mjs';
import { inspect, operate } from '../server/operations.mjs';
import { diff } from '../server/diff.mjs';
import { status } from '../server/status.mjs';

async function fixture(t) {
  const dir = await temporary(t, 'outgoing');
  const remote = join(dir, 'shared.git');
  const root = join(dir, '本地 copy');
  await git(dir, ['init', '--bare', '-b', 'main', remote]);
  await git(dir, ['init', '-b', 'main', root]);
  const run = (...args) => git(root, args);
  const at = (...args) => git(remote, args);
  const preview = (options = {}) => inspect(root, 'push-preview', { remote: 'origin', ...options });
  const push = (view) => operate(root, 'push', { remote: view.remote, proof: view.proof });
  const write = async (name, data, stage = false) => {
    await writeFile(join(root, name), data);
    if (stage) await run('add', '--', name);
  };
  const save = async (subject = 'first') => {
    await run('commit', '-m', subject);
    return (await run('rev-parse', 'HEAD')).trim();
  };
  await run('config', 'user.name', 'Tester');
  await run('config', 'user.email', 'fixture@example.test');
  await run('config', 'core.autocrlf', 'false');
  await run('remote', 'add', 'origin', remote);
  return { dir, root, remote, run, at, write, save, preview, push };
}

test('first push with no parent uses the index and previews the branch snapshot', async (t) => {
  const { root, run, at, write, save, preview, push } = await fixture(t);
  await write('new.txt', 'staged', true);
  await write('new.txt', 'not staged');
  await write('work.txt', 'scratch');
  await assert.rejects(preview(), /首次提交/);
  const view = await preview({ staged: true });
  assert.equal(view.relation, 'new');
  assert.deepEqual(view.files, [{ status: 'A', path: 'new.txt', oldPath: '' }]);
  const result = await diff(root, { mode: 'push-staged', from: view.base, path: 'new.txt' });
  assert.equal(result.rows[0].text, 'staged');
  assert.equal(await at('branch'), '');
  await save();
  await push(view);
  assert.equal(await at('show', 'main:new.txt'), 'staged');
  assert.equal((await status(root)).upstream, 'origin/main');
  assert.equal((await preview()).relation, 'equal');
  assert.equal(await run('ls-files', '--others'), 'work.txt\n');
});

test('push compares snapshots, excludes the index and working copy, and keeps intermediate commits reviewable', async (t) => {
  const { root, run, at, write, save, preview, push } = await fixture(t);
  await write('one.txt', 'base', true);
  await write('before.txt', 'renamed', true);
  await write('delete.txt', 'delete', true);
  const base = await save();
  await run('push', '-u', 'origin', 'main');
  await write('one.txt', 'version one', true);
  await write('transient.txt', 'temporary', true);
  await run('mv', 'before.txt', '中文 新名.txt');
  const first = await save('earlier');
  await run('rm', 'delete.txt', 'transient.txt');
  await write('one.txt', 'committed result', true);
  await write('added.bin', Buffer.from([0, 1, 2]), true);
  const head = await save('later');
  await write('one.txt', 'partial', true);
  await write('one.txt', 'local only');
  await write('staged.txt', 'index', true);
  await write('scratch.txt', 'ignore me');
  const view = await preview();
  assert.equal(view.live, false);
  assert.deepEqual([view.ahead, view.behind, view.tip, view.head], [2, 0, base, head]);
  assert.deepEqual(view.files.map(({ status, path, oldPath }) => [status, path, oldPath]), [
    ['A', 'added.bin', ''], ['D', 'delete.txt', ''], ['M', 'one.txt', ''], ['R', '中文 新名.txt', 'before.txt'],
  ]);
  const history = await inspect(root, 'push-commits', { head, tip: base });
  assert.deepEqual(history.commits.map((c) => c.hash), [head, first]);
  assert.ok((await inspect(root, 'detail', { ref: first })).files.some((f) => f.path === 'transient.txt'));
  assert.equal(await at('show', 'main:one.txt'), 'base');
  const change = await diff(root, { mode: 'commit', from: view.base, to: view.head, path: 'one.txt' });
  assert.deepEqual(change.rows.map((r) => r.text), ['base', 'committed result']);
  await push(view);
  assert.equal(await at('show', 'main:one.txt'), 'committed result');
  assert.equal((await preview()).files.length, 0);
});

test('commit and push combines previous commits with only the staged part and detects a changed index', async (t) => {
  const { root, run, at, write, save, preview, push } = await fixture(t);
  await write('code', 'baseline', true);
  await save();
  await run('push', '-u', 'origin', 'main');
  await write('code', 'already committed', true);
  await write('earlier', 'retained', true);
  await save('older');
  await write('code', 'staged', true);
  await write('code', 'unstaged');
  await write('staged-only', 'yes', true);
  const view = await preview({ staged: true });
  assert.deepEqual(view.files.map((f) => f.path), ['code', 'earlier', 'staged-only']);
  const output = await diff(root, { mode: 'push-staged', from: view.base, path: 'code' });
  assert.deepEqual(output.rows.map((r) => r.text), ['baseline', 'staged']);
  await save('partially staged');
  await push(view);
  assert.equal(await at('show', 'main:code'), 'staged');
  await write('code', 'intended', true);
  const before = await preview({ staged: true });
  await write('code', 'changed by hook', true);
  await save('hook changes');
  await assert.rejects(push(before), /变化/);
  assert.equal(await at('show', 'main:code'), 'staged');
});

test('the selected destination, different upstream name, and independent push URL each use the right tip', async (t) => {
  const { dir, root, run, at, write, save, preview, push } = await fixture(t);
  const second = join(dir, 'second.git');
  await git(dir, ['init', '--bare', '-b', 'main', second]);
  await run('remote', 'add', 'second', second);
  await write('old', 'old', true);
  const base = await save();
  await run('push', '-u', 'origin', 'main:refs/heads/team/dev');
  await write('two', 'two', true);
  const other = await save('two');
  await run('push', 'second', 'main');
  await write('three', 'three', true);
  await save('three');
  const main = await preview();
  assert.deepEqual([main.target, main.tip], ['team/dev', base]);
  assert.deepEqual(main.files.map((f) => f.path), ['three', 'two']);
  const alt = await preview({ remote: 'second' });
  assert.deepEqual([alt.target, alt.tip], ['main', other]);
  assert.deepEqual(alt.files.map((f) => f.path), ['three']);
  await run('config', 'remote.second.pushurl', (await run('remote', 'get-url', 'origin')).trim());
  await assert.rejects(push(alt), /变化/);
  const split = await preview({ remote: 'second' });
  assert.equal(split.live, true);
  assert.equal(split.shared, false);
  assert.equal(split.relation, 'new');
  assert.deepEqual([split.ahead, split.behind], [3, 0]);
  assert.deepEqual(split.files.map((f) => f.status), ['A', 'A', 'A']);
  await run('config', '--add', 'remote.second.pushurl', second);
  await assert.rejects(preview({ remote: 'second' }), /多个推送地址/);
  await push(main);
  assert.equal(await at('show', 'team/dev:three'), 'three');
  assert.equal((await status(root)).upstream, 'origin/team/dev');
});

test('a concurrent remote change stops push and does not turn remote-only files into local deletions', async (t) => {
  const { remote, dir, run, at, write, save, preview, push } = await fixture(t);
  await write('base', 'base', true);
  const base = await save();
  await run('push', '-u', 'origin', 'main');
  await write('mine', 'mine', true);
  await save('ours');
  const view = await preview();
  const peer = join(dir, 'peer');
  await git(dir, ['clone', '-c', 'user.name=Peer', '-c', 'user.email=peer@example.test', remote, peer]);
  await writeFile(join(peer, 'theirs'), 'theirs');
  await git(peer, ['add', 'theirs']);
  await git(peer, ['commit', '-m', 'concurrent']);
  await git(peer, ['push']);
  await assert.rejects(push(view), { reason: 'push-needs-update' });
  assert.equal((await preview({ live: true })).relation, 'unknown');
  assert.equal((await run('rev-parse', 'origin/main')).trim(), base);
  await run('fetch', 'origin');
  const diverged = await preview();
  assert.equal(diverged.relation, 'diverged');
  assert.equal(diverged.base, base);
  assert.deepEqual(diverged.files.map((f) => f.path), ['mine']);
  assert.equal(await at('show', 'main:theirs'), 'theirs');
  await run('switch', '--detach');
  await assert.rejects(preview(), /本地分支/);
});

test('net-zero outgoing changes keep the commits visible and stale confirmation cannot publish a new HEAD', async (t) => {
  const { run, at, write, save, preview, push } = await fixture(t);
  await write('same', 'one', true);
  const base = await save();
  await run('push', '-u', 'origin', 'main');
  await write('same', 'two', true);
  await save('temporary');
  await write('same', 'one', true);
  await save('undo');
  const view = await preview();
  assert.equal(view.ahead, 2);
  assert.equal(view.relation, 'ahead');
  assert.deepEqual(view.files, []);
  await write('next', 'another', true);
  await save('later');
  await assert.rejects(push(view), /变化/);
  assert.equal((await at('rev-parse', 'main')).trim(), base);
});
