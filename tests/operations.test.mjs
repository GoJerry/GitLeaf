import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { temporary } from './environment.mjs';
import { git } from '../server/git.mjs';
import { status } from '../server/status.mjs';
import { inspect, operate, validateRemoteUrl, redactUrls } from '../server/operations.mjs';

async function project(t, empty = false) {
  const dir = await temporary(t, 'ops');
  const root = join(dir, '测试 项目');
  await git(dir, ['init', '-b', 'main', root]);
  const run = (...args) => git(root, args);
  const op = (action, data) => operate(root, action, data);
  const get = (kind, data) => inspect(root, kind, data);
  const write = (name, value) => writeFile(join(root, name), value);
  const read = (name) => readFile(join(root, name), 'utf8');
  async function save(name, value, message) {
    await write(name, value);
    await run('add', '--', name);
    await run('commit', '-m', message);
    return (await status(root)).head;
  }
  await op('identity', { name: '测试者', email: 'user@example.test' });
  await run('config', 'core.autocrlf', 'false');
  const initial = empty ? '' : await save('base.txt', 'base', '首次提交');
  return { dir, root, run, op, get, write, read, save, initial };
}

test('unborn branch, literal paths, staged and unstaged changes, amend and history', async (t) => {
  const { root, run, op, get, read, write } = await project(t, true);
  assert.deepEqual(await get('identity'), { name: '测试者', email: 'user@example.test' });
  assert.deepEqual(await get('history'), { commits: [], more: false });
  assert.deepEqual(await get('reflog'), { entries: [] });
  const path = '中文 [a].txt';
  const paths = [path];
  await write(path, 'one');
  await write('中文 a.txt', 'two');
  await assert.rejects(op('stage', { paths: ['.'] }), /刷新/);
  await assert.rejects(op('discard', { paths }), /新增/);
  await operate(root, 'stage', { paths }, await status(root));
  assert.equal((await status(root)).files.filter((f) => f.staged).length, 1);
  await op('unstage', { paths });
  assert.equal(
    (await status(root)).files.some((f) => f.staged),
    false
  );
  await op('stage', { paths });
  await op('commit', { message: '初次提交' });
  await op('commit', { message: '修正标题\n\n详细说明', amend: true });
  const { commits } = await get('history');
  assert.equal(commits.length, 1);
  const first = await get('detail', { ref: commits[0].hash });
  assert.equal(first.commit.body, '详细说明');
  assert.equal(first.from, '');
  assert.deepEqual(first.files, [{ path, oldPath: '', status: 'A' }]);
  await write(path, 'staged');
  await op('stage', { paths });
  await write(path, 'unstaged');
  await op('discard', { paths });
  assert.equal(await read(path), 'staged');
  await op('unstage', { paths });
  await op('discard', { paths });
  assert.equal(await read(path), 'one');
  await run('mv', path, '新名.txt');
  await op('unstage', { paths: ['新名.txt'] });
  assert.equal(
    (await status(root)).files.some((f) => f.staged),
    false
  );
  await op('stage', { paths: [path, '新名.txt'] });
  await op('commit', { message: '更名' });
  assert.equal((await get('history', { limit: 1 })).more, true);
  assert.equal((await get('history', { skip: 1 })).commits[0].subject, '修正标题');
  assert.equal((await get('history', { search: '更名' })).commits.length, 1);
  assert.equal((await get('history', { path })).commits.length, 2);
  const diff = await get('compare', { from: first.to, to: 'main' });
  assert.deepEqual(diff.files, [{ path: '新名.txt', oldPath: path, status: 'R' }]);
  assert.match((await get('reflog')).entries[0].date, /^\d{4}-/);
});

test('branches, annotated and lightweight tags, safe deletion and protected refs', async (t) => {
  const { root, op, get, save, initial } = await project(t);
  await assert.rejects(op('branch-create', { name: '--force' }));
  await assert.rejects(op('branch-delete', { name: 'main' }));
  await assert.rejects(get('detail', { ref: '--help' }));
  await op('branch-create', { name: 'feat/一' });
  await op('branch-rename', { name: 'feat/一', newName: 'feat/two' });
  const second = await save('feature.txt', 'feature', 'feature');
  await op('switch', { name: 'main' });
  await assert.rejects(op('branch-delete', { name: 'feat/two' }), /合入/);
  await op('merge', { ref: 'feat/two', noFF: true });
  await op('branch-delete', { name: 'feat/two' });
  await op('tag-create', { name: 'v1', ref: initial });
  await op('tag-create', { name: 'v2', ref: second, message: '第二版' });
  const { branches, tags } = await get('branches');
  assert.equal(branches.length, 1);
  assert.equal(branches[0].current, true);
  assert.equal(tags.find((t) => t.name === 'v2').hash, second);
  assert.equal(tags.find((t) => t.name === 'v1').hash, initial);
  await op('tag-delete', { name: 'v2' });
  assert.equal((await get('branches')).tags.length, 1);
  assert.notEqual((await status(root)).head, second);
  await assert.rejects(op('revert', { ref: 'HEAD' }), /主线/);
  await op('revert', { ref: 'HEAD', mainline: 1 });
});

test('stash review includes untracked files and stale stash indices are rejected', async (t) => {
  const { root, op, get, write, read } = await project(t);
  await write('base.txt', 'one');
  await write('-new.txt', 'two');
  await op('stash-save', { message: '临时改动' });
  assert.equal((await status(root)).files.length, 0);
  const [entry] = (await get('stash')).stashes;
  assert.equal(entry.ref, 'stash@{0}');
  const { files } = await get('detail', { ref: entry.hash, stash: true });
  assert.equal(files.length, 2);
  assert.ok(files.find((f) => f.path === '-new.txt').to);
  await write('base.txt', 'newer');
  await op('stash-save');
  await assert.rejects(op('stash-drop', entry), /刷新/);
  await op('stash-drop', (await get('stash')).stashes[0]);
  await op('stash-apply', entry);
  assert.equal(await read('-new.txt'), 'two');
  await op('stash-save');
  await op('stash-pop', (await get('stash')).stashes[0]);
  assert.equal(await read('base.txt'), 'one');
  assert.equal((await get('stash')).stashes.length, 1);
});

test('conflict resolution, abort, continue, and modify/delete selection', async (t) => {
  const { root, run, op, save, read, initial } = await project(t);
  await op('branch-create', { name: 'other' });
  await save('base.txt', 'other', 'other');
  await op('switch', { name: 'main' });
  await save('base.txt', 'main', 'main');
  await assert.rejects(op('merge', { ref: 'other' }), /冲突/);
  assert.equal((await status(root)).operation, 'merge');
  await assert.rejects(op('stage', { paths: ['base.txt'] }), /冲突标记/);
  await assert.rejects(op('continue'), /冲突/);
  await op('abort');
  assert.equal(await read('base.txt'), 'main');
  await assert.rejects(op('merge', { ref: 'other' }), /冲突/);
  await op('resolve', { paths: ['base.txt'], side: 'theirs' });
  await op('continue');
  assert.equal(await read('base.txt'), 'other');
  assert.equal((await status(root)).operation, '');
  await op('branch-create', { name: 'delete', ref: initial });
  await run('rm', 'base.txt');
  await run('commit', '-m', 'delete');
  await op('switch', { name: 'main' });
  await assert.rejects(op('merge', { ref: 'delete' }), /冲突/);
  await op('resolve', { paths: ['base.txt'], side: 'theirs' });
  await op('continue');
  await assert.rejects(read('base.txt'), { code: 'ENOENT' });
});

test('cherry-pick, rebase, revert, guarded resets and recovery branches', async (t) => {
  const { root, op, get, save, initial, read, write } = await project(t);
  await op('branch-create', { name: 'feature' });
  const pick = await save('feature.txt', 'feature', 'feat');
  await op('switch', { name: 'main' });
  const second = await save('main.txt', 'main', 'main');
  await op('cherry-pick', { ref: pick });
  await op('revert', { ref: 'HEAD' });
  await op('switch', { name: 'feature' });
  await op('rebase', { ref: second });
  assert.equal(await read('main.txt'), 'main');
  await write('main.txt', 'dirty');
  await assert.rejects(op('reset', { mode: 'hard', ref: initial }), /储藏/);
  await op('discard', { paths: ['main.txt'] });
  await op('reset', { mode: 'soft', ref: initial });
  assert.equal((await status(root)).files.filter((f) => f.staged).length, 2);
  await assert.rejects(op('reset', { mode: 'mixed', ref: second }), /暂存/);
  await op('unstage', { paths: ['main.txt', 'feature.txt'] });
  await op('reset', { mode: 'mixed', ref: second });
  assert.equal(await read('feature.txt'), 'feature');
  await op('stash-save');
  await op('reset', { mode: 'hard', ref: initial });
  assert.equal(
    (await get('branches')).branches.filter((b) => b.name.startsWith('gitleaf-backup/')).length,
    3
  );
  await assert.rejects(read('main.txt'), { code: 'ENOENT' });
});

test('hard reset keeps ignored local files that an old version would overwrite', async (t) => {
  const { root, run, op, initial, write, read } = await project(t);
  await mkdir(join(root, 'private'));
  await write('private/child', 'old version');
  await run('add', 'private');
  await run('commit', '-m', 'track directory');
  const old = (await status(root)).head;
  await run('rm', '-r', 'private');
  await run('rm', '--cached', 'base.txt');
  await write('.gitignore', 'base.txt\nprivate\n');
  await run('add', '.gitignore');
  await run('commit', '-m', 'ignore local data');
  await write('base.txt', 'private');
  assert.equal((await status(root)).files.length, 0);
  await assert.rejects(op('reset', { mode: 'hard', ref: initial }), /忽略/);
  assert.equal(await read('base.txt'), 'private');
  await rename(join(root, 'base.txt'), join(root, 'private'));
  await assert.rejects(op('reset', { mode: 'hard', ref: old }), /忽略/);
  assert.equal(await read('private'), 'private');
  await mkdir(join(root, 'base.txt'));
  await write('base.txt/data', 'never delete');
  await assert.rejects(op('reset', { mode: 'hard', ref: initial }), /忽略/);
  assert.equal(await read('base.txt/data'), 'never delete');
});

test('local bare remote, first push, tag push, fetch and fast-forward-only pull', async (t) => {
  const { dir, root, op, get, run, save, read } = await project(t);
  const url = join(dir, 'origin.git');
  await git(dir, ['init', '--bare', '-b', 'main', url]);
  await op('remote-add', { name: 'origin', url });
  assert.deepEqual((await get('branches')).remotes, [{ name: 'origin', url }]);
  await op('push');
  assert.equal((await status(root)).upstream, 'origin/main');
  await op('tag-create', { name: 'v1' });
  await op('push-tag', { name: 'v1' });
  assert.equal((await git(url, ['tag'])).trim(), 'v1');
  const clone = join(dir, 'clone');
  await git(dir, ['clone', url, clone]);
  await operate(clone, 'identity', { name: 'Teammate', email: 'team@example.test' });
  await operate(clone, 'branch-create', { name: 'team' });
  await operate(clone, 'push');
  await operate(clone, 'switch', { name: 'main' });
  async function publish(value) {
    await writeFile(join(clone, 'team.txt'), value);
    await operate(clone, 'stage', { paths: ['team.txt'] });
    await operate(clone, 'commit', { message: value });
    await operate(clone, 'push');
  }
  await publish('one');
  await op('fetch');
  assert.equal((await status(root)).behind, 1);
  await op('switch', { name: 'origin/team' });
  assert.equal((await status(root)).upstream, 'origin/team');
  await op('switch', { name: 'origin/team', remote: true, localName: 'review-team' });
  assert.equal((await status(root)).branch, 'review-team');
  assert.equal((await status(root)).upstream, 'origin/team');
  await op('switch', { name: 'main' });
  await op('pull');
  assert.equal(await read('team.txt'), 'one');
  const before = await save('local.txt', 'local', 'local change');
  await publish('two');
  await assert.rejects(op('pull'), /分叉/);
  assert.equal((await status(root)).head, before);
  await run('remote', 'set-url', 'origin', 'https://token:secret@example.test/repo?token=hidden');
  assert.equal((await get('branches')).remotes[0].url, 'https://example.test/repo');
  await op('remote-url', { name: 'origin', url });
  await op('remote-remove', { name: 'origin' });
  assert.deepEqual((await get('branches')).remotes, []);
});

test('remote addresses must use supported transports and contain no secrets', () => {
  assert.equal(
    redactUrls("fetch https://reader:wo'rd@example.test/repo?hidden=1"),
    'fetch https://example.test/repo'
  );
  for (const invalid of [
    '-o',
    'ext::bad',
    'https://token@example.test/path',
    'https://repo/path?secret=abc',
    'ssh://-option/path',
    'git@host::path',
    'a\nb',
  ])
    assert.throws(() => validateRemoteUrl(invalid));
  for (const valid of ['https://example.com/path', 'git@host:owner/repo', 'ssh://git@host/repo', tmpdir()]) {
    assert.equal(validateRemoteUrl(valid), valid);
  }
});

test('only the confirmed, single effective push destination may receive branches or tags', async (t) => {
  const { dir, op, get, run, initial } = await project(t);
  const url = join(dir, 'source.git');
  const pushUrl = join(dir, 'publish.git');
  for (const repo of [url, pushUrl]) await git(dir, ['init', '--bare', '-b', 'main', repo]);
  await op('remote-add', { name: 'origin', url });
  await run('config', 'remote.origin.pushurl', pushUrl);
  assert.deepEqual((await get('branches')).remotes, [{ name: 'origin', url, pushUrl }]);
  await assert.rejects(op('push', { expectedPushUrl: url }), /地址已变化/);
  assert.equal(await git(pushUrl, ['branch']), '');
  await op('push', { expectedPushUrl: pushUrl });
  assert.equal((await git(pushUrl, ['rev-parse', 'refs/heads/main'])).trim(), initial);
  assert.equal(await git(url, ['branch']), '');
  await op('tag-create', { name: 'v1' });
  await run('config', '--add', 'remote.origin.pushurl', url);
  assert.equal((await get('branches')).remotes[0].multiplePushUrls, true);
  await assert.rejects(op('push-tag', { name: 'v1' }), /多个推送地址/);
  for (const repo of [url, pushUrl]) assert.equal(await git(repo, ['tag']), '');
  await run('config', '--unset-all', 'remote.origin.pushurl');
  await run('config', '--add', 'remote.origin.url', pushUrl);
  await assert.rejects(op('push'), /多个推送地址/);
  assert.equal(await git(url, ['branch']), '');
});

test('remote inspection exposes sanitized pushInsteadOf rewrites without contacting the host', async (t) => {
  const { op, get, run } = await project(t);
  const url = 'https://fetch.example.test/repo';
  await op('remote-add', { name: 'upstream', url });
  await run(
    'config',
    'url.https://user:private@push.example.test/.pushInsteadOf',
    'https://fetch.example.test/'
  );
  assert.deepEqual((await get('branches')).remotes, [
    { name: 'upstream', url, pushUrl: 'https://push.example.test/repo' },
  ]);
});
