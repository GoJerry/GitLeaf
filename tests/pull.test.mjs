import assert from 'node:assert/strict';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { temporary } from './environment.mjs';
import { git } from '../server/git.mjs';
import { operate } from '../server/operations.mjs';
import { status } from '../server/status.mjs';
import { createDispatcher } from '../server/dispatcher.mjs';

// All three repositories, the GitLeaf profile and every ref touched by the
// tests are disposable. No network service or credentials are needed.
async function team(t) {
  const dir = await temporary(t, 'pull');
  const origin = join(dir, 'team.git');
  const colleague = join(dir, 'coworker');
  const root = join(dir, '本地 项目');
  const run = (...args) => git(root, args);
  const op = (action, data) => operate(root, action, data);
  const preview = async (remote = 'origin') => (await op('pull-preview', { remote })).preview;
  const integrate = (preview, strategy) => op('pull-integrate', { preview, strategy });
  const read = (file) => readFile(join(root, file), 'utf8');
  const oid = async (repo, ref = 'HEAD') => (await git(repo, ['rev-parse', '--verify', ref])).trim();
  async function save(repo, file, content) {
    await writeFile(join(repo, file), content);
    await git(repo, ['add', '--', file]);
    await git(repo, ['commit', '-m', content]);
    return oid(repo);
  }
  const local = (file, content) => save(root, file, content);
  const publish = async (file, content) => {
    const hash = await save(colleague, file, content);
    await git(colleague, ['push', 'origin', 'HEAD:refs/heads/develop']);
    return hash;
  };
  const clone = (dest, user) => git(dir, ['clone', '--no-hardlinks', '-c', 'user.name=' + user,
    '-c', 'user.email=' + user + '@example.test', '-c', 'core.autocrlf=false', origin, dest]);
  await git(dir, ['init', '--bare', '-b', 'develop', origin]);
  await clone(colleague, 'Colleague');
  const base = await publish('base.txt', 'base');
  await clone(root, 'Developer');
  return { dir, origin, colleague, root, base, run, op, preview, integrate, read, oid, local, publish };
}

test('develop: rejected push and ff-only pull lead to a confirmed merge and ordinary push', async (t) => {
  const { dir, origin, root, base, run, read, oid, local, publish } = await team(t);
  await run('config', 'merge.ff', 'only');
  await run('config', 'branch.develop.mergeOptions', '--no-commit');
  await run('config', 'pull.rebase', 'true');
  const before = await read('.git/config');
  const mine = await local('mine.txt', 'mine');
  await publish('team.txt', 'team 1');
  const theirs = await publish('team.txt', 'team 2');
  await writeFile(join(dir, 'projects.json'), JSON.stringify({ initialized: true, projects: [] }));
  const dispatch = createDispatcher({ dir });
  const { active: id } = await dispatch('open', { type: 'open', path: root });
  const current = () => dispatch('status', { id });
  const act = (action, state, data = { remote: 'origin' }) =>
    dispatch('action', { id, action, data, stamp: state.stamp });
  const start = await current();
  await assert.rejects(act('push', start), { reason: 'push-needs-update', message: /推送被拒绝/ });
  await assert.rejects(act('pull', start), /分叉/);
  const { preview, state } = await act('pull-preview', await current());
  assert.equal(preview.remote, 'origin');
  assert.equal(preview.branch, 'develop');
  assert.equal(preview.target, 'develop');
  assert.equal(preview.relation, 'diverged');
  assert.deepEqual([preview.ahead, preview.behind, preview.dirty], [1, 2, false]);
  assert.deepEqual([preview.head, preview.hash], [mine, theirs]);
  assert.equal(state.head, mine);
  assert.equal(await oid(origin), theirs);
  await assert.rejects(act('pull-integrate', state, { preview, strategy: 'ff-only' }), /分叉/);
  await assert.rejects(act('pull-integrate', state, { preview, strategy: 'force' }));
  // A fetch by another client can overwrite FETCH_HEAD without changing the
  // confirmed tracking ref. The exact reviewed commit must be integrated.
  await git(origin, ['branch', 'other', base]);
  await run('fetch', 'origin', 'refs/heads/other');
  assert.equal(await oid(root, 'FETCH_HEAD'), base);
  const { state: merged } = await act('pull-integrate', state, { preview, strategy: 'merge' });
  assert.equal((await run('show', '-s', '--format=%P', 'HEAD')).trim(), mine + ' ' + theirs);
  assert.deepEqual([merged.behind, merged.files.length], [0, 0]);
  assert.equal(await read('mine.txt'), 'mine');
  assert.equal(await read('team.txt'), 'team 2');
  assert.equal(await oid(origin), theirs);
  await act('push', merged);
  assert.equal(await oid(origin), merged.head);
  assert.equal(await read('.git/config'), before);
});

test('rebase preserves an original backup and respects an upstream whose name differs', async (t) => {
  const { origin, root, run, preview, integrate, read, oid, local, publish, op } = await team(t);
  await run('branch', '-m', 'review');
  const mine = await local('work.txt', 'unpublished');
  await run('branch', 'do-not-rewrite');
  await run('config', 'rebase.updateRefs', 'true');
  const theirs = await publish('peer.txt', 'published');
  await writeFile(join(root, 'new.txt'), 'unsaved');
  const plan = await preview();
  assert.deepEqual([plan.branch, plan.target, plan.relation], ['review', 'develop', 'diverged']);
  assert.deepEqual([plan.dirty, plan.trackedDirty], [true, false]);
  await integrate(plan, 'rebase');
  assert.equal(await oid(root, 'HEAD^'), theirs);
  assert.notEqual(await oid(root), mine);
  assert.equal(await oid(root, 'do-not-rewrite'), mine);
  assert.equal((await run('for-each-ref', '--format=%(objectname)', 'refs/heads/gitleaf-backup')).trim(), mine);
  assert.equal(await read('work.txt'), 'unpublished');
  assert.equal(await read('peer.txt'), 'published');
  assert.equal(await read('new.txt'), 'unsaved');
  await op('push');
  assert.equal(await oid(origin, 'refs/heads/develop'), await oid(root));
  assert.equal(await git(origin, ['branch', '--list', 'review']), '');
});

test('stale or altered pull decisions cannot change a checked-out branch', async (t) => {
  const { root, run, base, preview, integrate, oid, local, publish } = await team(t);
  const mine = await local('mine.txt', 'first');
  await publish('peer.txt', 'second');
  const first = await preview();
  const clean = await preview();
  await assert.rejects(integrate(first, 'merge'));
  await assert.rejects(integrate({ ...clean, hash: mine }, 'merge'));
  await assert.rejects(integrate({ ...clean, token: '' }, 'merge'));
  await run('switch', '-c', 'different');
  await assert.rejects(integrate(clean, 'merge'));
  await run('switch', 'develop');
  // Simulate another client fetching a different commit with identical counts.
  const changed = (await run('commit-tree', 'HEAD^{tree}', '-p', base, '-m', 'peer amended')).trim();
  await run('update-ref', 'refs/remotes/origin/develop', changed);
  await assert.rejects(integrate(clean, 'merge'));
  assert.equal(await oid(root), mine);
  const updated = await preview();
  assert.equal(updated.hash, clean.hash);
  assert.equal(await oid(root), mine);
  const head = await local('later.txt', 'later');
  await assert.rejects(integrate(updated, 'rebase'));
  assert.equal(await oid(root), head);
  const final = await preview();
  await run('remote', 'set-url', 'origin', join(root, 'different.git'));
  await assert.rejects(integrate(final, 'merge'));
  assert.equal(await oid(root), head);
  assert.equal((await status(root)).operation, '');
});

test('divergent pull merges around unrelated edits and untracked files but rebase needs clean tracked files', async (t) => {
  const { root, colleague, run, preview, integrate, read, local, publish } = await team(t);
  await local('local.txt', 'committed');
  await mkdir(join(colleague, 'notes'));
  await publish('notes/team.txt', 'incoming');
  await mkdir(join(root, 'notes'));
  await writeFile(join(root, 'base.txt'), 'unsaved');
  await writeFile(join(root, 'notes/new.txt'), 'untracked');
  const plan = await preview();
  assert.deepEqual([plan.relation, plan.dirty, plan.trackedDirty], ['diverged', true, true]);
  await assert.rejects(integrate(plan, 'rebase'), /改动|修改|提交|储藏/);
  await integrate(await preview(), 'merge');
  assert.equal(await read('base.txt'), 'unsaved');
  assert.equal(await read('notes/new.txt'), 'untracked');
  assert.equal(await read('notes/team.txt'), 'incoming');
  assert.equal(await run('show', 'HEAD:base.txt'), 'base');
  assert.equal(await run('ls-files', '--', 'notes/new.txt'), '');
});

test('plain merge only blocks local paths that would be overwritten', async (t) => {
  const { root, run, op, read, local, publish, oid } = await team(t);
  const mine = await local('local.txt', 'committed');
  await publish('peer.txt', 'team');
  await run('fetch', 'origin');
  await writeFile(join(root, 'base.txt'), 'local edit');
  await writeFile(join(root, 'peer.txt'), 'local new');
  const merge = () => op('merge', { ref: 'origin/develop' });
  await assert.rejects(merge(), /覆盖|overwrite/i);
  assert.equal(await read('peer.txt'), 'local new');
  assert.equal(await oid(root), mine);
  await rename(join(root, 'peer.txt'), join(root, 'untracked.txt'));
  await merge();
  assert.equal(await read('peer.txt'), 'team');
  assert.equal(await read('untracked.txt'), 'local new');
  assert.equal(await read('base.txt'), 'local edit');
  assert.equal(await run('show', 'HEAD:base.txt'), 'base');
});

test('merge checks exact incoming names on the actual filesystem and reports their original spelling', async (t) => {
  const { root, run, op, read, publish, oid, base } = await team(t);
  const next = await publish('TeamNotes.txt', 'incoming');
  await run('fetch', 'origin');
  await writeFile(join(root, 'teamnotes.txt'), 'private');
  const merge = () => op('merge', { ref: 'origin/develop' });
  const aliases = await read('TeamNotes.txt').then(() => true, (e) => {
    if (e.code !== 'ENOENT') throw e;
    return false;
  });
  if (aliases) {
    await assert.rejects(merge(), /TeamNotes\.txt/);
    assert.equal(await oid(root), base);
    assert.equal(await read('teamnotes.txt'), 'private');
    await rename(join(root, 'teamnotes.txt'), join(root, 'private.txt'));
  }
  await merge();
  assert.equal(await oid(root), next);
  assert.equal(await read('TeamNotes.txt'), 'incoming');
  assert.equal(await read(aliases ? 'private.txt' : 'teamnotes.txt'), 'private');
});

test('ff-only pull preserves unrelated files and refuses conflicting local edits', async (t) => {
  const { root, read, op, publish, oid } = await team(t);
  const remote = await publish('peer.txt', 'incoming');
  await writeFile(join(root, 'base.txt'), 'unsaved');
  await writeFile(join(root, 'new.txt'), 'untracked');
  await op('pull');
  assert.equal(await oid(root), remote);
  assert.equal(await read('peer.txt'), 'incoming');
  assert.equal(await read('base.txt'), 'unsaved');
  assert.equal(await read('new.txt'), 'untracked');
  await publish('base.txt', 'conflicting team edit');
  await assert.rejects(op('pull'), /覆盖|overwrite/i);
  assert.equal(await oid(root), remote);
  assert.equal(await read('base.txt'), 'unsaved');
  assert.equal((await status(root)).operation, '');
});

test('preview fetches only the selected branch and an ignored local file remains protected', async (t) => {
  const { root, origin, run, read, base, preview, integrate, publish, local, oid } = await team(t);
  const remote = await publish('private.env', 'incoming');
  await git(origin, ['branch', 'unrequested', remote]);
  await git(origin, ['tag', 'unrequested', remote]);
  await run('config', 'remote.origin.prune', 'true');
  await run('update-ref', 'refs/remotes/origin/keep', base);
  await writeFile(join(root, '.git', 'info', 'exclude'), 'private.env\n');
  await writeFile(join(root, 'private.env'), 'private');
  const plan = await preview();
  assert.equal(plan.dirty, false);
  assert.equal(await run('branch', '-r', '--list', 'origin/unrequested'), '');
  assert.equal(await run('tag', '--list', 'unrequested'), '');
  assert.equal(await oid(root, 'refs/remotes/origin/keep'), base);
  await assert.rejects(integrate(plan, 'ff-only'), /覆盖|忽略|overwrite/i);
  assert.equal(await oid(root), base);
  assert.equal(await read('private.env'), 'private');
  // The three-way ort strategy can silently overwrite ignored files even
  // when --no-overwrite-ignore protects a simple fast-forward.
  const mine = await local('local.txt', 'diverge');
  await assert.rejects(integrate(await preview(), 'merge'), /覆盖|忽略|overwrite/i);
  assert.equal(await oid(root), mine);
  assert.equal(await read('private.env'), 'private');
});

test('conflicting integration can abort without data loss or continue after resolution', async (t) => {
  const { root, preview, integrate, local, publish, op, read, oid } = await team(t);
  const mine = await local('base.txt', 'local side');
  const theirs = await publish('base.txt', 'remote side');
  await assert.rejects(integrate(await preview(), 'rebase'), /冲突/);
  assert.equal((await status(root)).operation, 'rebase');
  await op('abort');
  assert.equal(await oid(root), mine);
  assert.equal(await read('base.txt'), 'local side');
  await assert.rejects(integrate(await preview(), 'merge'), /冲突/);
  const conflict = await status(root);
  assert.equal(conflict.operation, 'merge');
  assert.ok(conflict.files.find((f) => f.path === 'base.txt')?.conflict);
  await assert.rejects(op('continue'), /冲突/);
  await op('resolve', { paths: ['base.txt'], side: 'theirs' });
  await op('continue');
  assert.equal(await read('base.txt'), 'remote side');
  assert.equal(await oid(root, 'HEAD^2'), theirs);
  assert.equal((await status(root)).operation, '');
});

test('equal, behind, ahead and unrelated histories are distinct and never implicitly combined', async (t) => {
  const { root, run, preview, integrate, oid, local, publish } = await team(t);
  assert.equal((await preview()).relation, 'equal');
  const next = await publish('change.txt', 'remote');
  const plan = await preview();
  assert.equal(plan.relation, 'behind');
  await integrate(plan, 'ff-only');
  assert.equal(await oid(root), next);
  await local('change.txt', 'mine');
  assert.equal((await preview()).relation, 'ahead');
  await run('switch', '--orphan', 'isolated');
  const separate = await local('unrelated.txt', 'independent root');
  await run('branch', '--set-upstream-to=origin/develop');
  const unrelated = await preview();
  assert.equal(unrelated.relation, 'unrelated');
  for (const strategy of ['merge', 'rebase']) await assert.rejects(integrate(unrelated, strategy));
  assert.equal(await oid(root), separate);
  assert.equal((await status(root)).operation, '');
});
