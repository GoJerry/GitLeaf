import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { temporary } from './environment.mjs';
import { git } from '../server/git.mjs';
import { diff, stagedHunk } from '../server/diff.mjs';
import { status } from '../server/status.mjs';

async function fixture(t) {
  const root = await temporary(t, 'diff');
  const run = (...args) =>
    git(
      root,
      [
        '-c',
        'user.name=GitLeaf',
        '-c',
        'user.email=diff@example.test',
        '-c',
        'commit.gpgSign=false',
        '-c',
        'core.hooksPath=' + join(root, '.git', 'empty-hooks'),
        ...args,
      ],
      { literal: true }
    );
  await run('init', '-q', '-b', 'main', '--template=');
  await run('config', 'core.autocrlf', 'false');
  return {
    root,
    run,
    write: (name, data) => writeFile(join(root, name), data),
    read: (path, options) => diff(root, { path, ...options }),
    commit: async () => {
      await run('commit', '-qm', 'test');
      return (await run('rev-parse', 'HEAD')).trim();
    },
  };
}

test('unborn HEAD, literal paths, line endings, empty and ignored files', async (t) => {
  const { run, write, read } = await fixture(t);
  const file = '-笔记 [01].ts';
  await write(file, '中文\r\n\r\n+++ text\r\n最后一行');
  const initial = await read(file);
  assert.equal(initial.eol, 'CRLF');
  assert.equal(initial.added, 4);
  assert.equal(initial.removed, 0);
  assert.deepEqual(
    initial.rows.map((r) => r.text),
    ['中文', '', '+++ text', '最后一行']
  );
  assert.equal(initial.rows.at(-1).eof, true);
  await run('add', '--', file);
  assert.deepEqual((await read(file, { mode: 'staged' })).rows, initial.rows);
  await write('empty', '');
  assert.deepEqual((await read('empty')).rows, []);
  await write('.gitignore', 'private.txt\n');
  await write('private.txt', 'must not be exposed');
  await assert.rejects(read('private.txt'), /已被忽略/);
});

test('HEAD, index and working tree stay distinct during a partial stage and staged rename', async (t) => {
  const { run, write, read, commit } = await fixture(t);
  const oldPath = 'before.ts',
    path = 'after [0].ts';
  await write(oldPath, 'keep\nold\nkeep\n');
  await run('add', '--', oldPath);
  const first = await commit();
  await run('mv', '--', oldPath, path);
  const renamed = await read(path, { oldPath });
  assert.equal(renamed.added + renamed.removed, 0);
  assert.equal(renamed.rows.length, 3);
  await write(path, 'keep\nindex\nkeep\n');
  await run('add', '--', path);
  await write(path, 'keep\nwork\nkeep\n');
  const staged = await read(path, { mode: 'staged', oldPath });
  const unstaged = await read(path, { mode: 'unstaged', oldPath });
  const all = await read(path, { oldPath });
  const changes = (result) => result.rows.filter((r) => !r.a || !r.b).map((r) => r.text);
  assert.deepEqual(changes(staged), ['old', 'index']);
  assert.deepEqual(changes(unstaged), ['index', 'work']);
  assert.deepEqual(changes(all), ['old', 'work']);
  assert.deepEqual(all.rows.at(-1), { a: 3, b: 3, text: 'keep' });
  const second = await commit();
  assert.deepEqual(
    (await read(path, { mode: 'commit', oldPath, from: first, to: second })).rows,
    staged.rows
  );
  assert.equal((await read(oldPath, { mode: 'commit', to: first })).added, 3);
  await write(path, 'keep\n i n d e x \nkeep\n');
  assert.equal((await read(path, { ignoreSpace: true })).added, 0);
  assert.equal((await read(path)).added, 1);
  await run('rm', '-f', '--', path);
  const deletion = await read(path, { mode: 'staged' });
  assert.equal(deletion.removed, 3);
  assert.equal(deletion.added, 0);
  assert.equal(deletion.rows[1].text, 'index');
});

test('reject invalid paths, symlink parents and revision expressions', async (t) => {
  const { read, root } = await fixture(t);
  for (const file of [
    '../hidden',
    'dir/../hidden',
    '/absolute',
    'a\\..\\x',
    'a/.git/config',
    '.Git/HEAD',
    'a\0b',
    123,
  ]) {
    await assert.rejects(read(file), /路径/);
  }
  await assert.rejects(read('a', { oldPath: '../hidden' }), /路径/);
  await assert.rejects(read('a', { mode: 'commit', to: 'HEAD~1' }), /提交/);
  await assert.rejects(read('a', { mode: 'commit', to: '0'.repeat(40) }), /提交/);
  await assert.rejects(read('a', { mode: 'other' }), /对比方式/);
  const target = join(root, 'target');
  await mkdir(target);
  await writeFile(join(target, 'data'), 'must not be exposed');
  await symlink(target, join(root, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
  const link = await read('link/data');
  assert.match(link.message, /符号链接/);
  assert.deepEqual(link.rows, []);
});

test('binary, oversized and very long content have bounded previews', async (t) => {
  const { write, read } = await fixture(t);
  await write('binary', Buffer.from([0, 1, 2, 3]));
  assert.equal((await read('binary')).binary, true);
  await write('large', Buffer.alloc(1024 * 1024 + 1));
  assert.equal((await read('large')).tooLarge, true);
  await write('many', 'x\n'.repeat(20001));
  assert.equal((await read('many')).tooLarge, true);
  await write('wide', 'x'.repeat(32769));
  assert.equal((await read('wide')).tooLarge, true);
});

test('stage one exact edit with earlier insertions, repeated lines, CRLF and no final newline', async (t) => {
  const { root, write, run, commit, read } = await fixture(t);
  const path = '-修改 [2].ts';
  const before = 'top\r\nremove\r\nsame\r\nsame\r\nsame\r\nsame\r\nend';
  const after = 'new\r\nnew2\r\ntop\r\nsame\r\nsame\r\nedited\r\nsame\r\nsame\r\nlast';
  await write(path, before);
  await run('add', '--', path);
  await commit();
  await write(path, after);
  const stage = async (hunkToken, index) => stagedHunk(root, { path, hunkToken, index }, await status(root));
  const { hunkToken } = await read(path);
  assert.match(hunkToken, /^working\./);
  assert.equal((await read(path, { ignoreSpace: true })).hunkToken, '');
  await assert.rejects(stage(hunkToken, 5), /找不到/);
  await stage(hunkToken, 3);
  assert.equal(await run('show', ':' + path), before.replace('same\r\nsame', 'same\r\nsame\r\nedited'));
  assert.equal((await read(path)).hunkToken, '');
  assert.equal((await read(path, { mode: 'staged' })).hunkToken, '');
  const next = async (index) => stage((await read(path, { mode: 'unstaged' })).hunkToken, index);
  await next(3); // EOF replacement
  await next(2); // deletion after earlier unselected insertion
  await next(1); // first-line insertion
  assert.equal(await run('show', ':' + path), after);
  assert.equal(await run('show', 'HEAD:' + path), before);
  assert.equal(await readFile(join(root, path), 'utf8'), after);
});

test('partial staging refuses changed files and changed index contents', async (t) => {
  const { root, write, run, commit, read } = await fixture(t);
  const path = 'state.txt';
  await write(path, 'old\n');
  await run('add', '--', path);
  await commit();
  await write(path, 'first\n');
  const { hunkToken } = await read(path, { mode: 'unstaged' });
  assert.match(hunkToken, /^unstaged\./);
  await write(path, 'second\n');
  const stale = async () => stagedHunk(root, { path, hunkToken, index: 1 }, await status(root));
  await assert.rejects(stale(), /已变化/);
  await run('add', '--', path);
  await write(path, 'first\n');
  await assert.rejects(stale(), /已变化/);
  assert.equal(await run('show', ':' + path), 'second\n');
});
