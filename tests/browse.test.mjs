import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdir, writeFile, unlink, symlink, rm } from 'node:fs/promises';
import { temporary } from './environment.mjs';
import { git } from '../server/git.mjs';
import { browse } from '../server/browse.mjs';

async function repository(t) {
  const base = await temporary(t, 'reader');
  const root = join(base, 'repo');
  await mkdir(root);
  const run = (...args) => git(root, args);
  await run('init', '-b', 'main');
  await run('config', 'core.autocrlf', 'false');
  const put = (path, value) => writeFile(join(root, path), value);
  const source = (path, rev) => browse(root, 'source', { path, rev });
  const paths = async (rev) => (await browse(root, 'tree', { rev })).paths;
  return { root, base, run, put, source, paths };
}
test('browse all visible paths, preserving Chinese, BOM, CRLF and version-specific file contents', async (t) => {
  const { root, run, put, source, paths } = await repository(t);
  const path = '中文 [tools].py';
  await put('.gitignore', 'local*\n');
  await put('local.env', 'omitted');
  await put(path, 'def first(): pass\n');
  await run('add', '-A');
  await run('-c', 'user.name=Tests', '-c', 'user.email=test@example.test', 'commit', '-m', 'base');
  const rev = (await run('rev-parse', 'HEAD')).trim();
  await put(path, 'def second(): pass\n');
  await run('add', '--', path);
  await put(path, '\ufeffasync def third():\r\n    pass\r\n');
  await put('未跟踪.txt', 'new');
  assert.ok((await paths()).includes('未跟踪.txt'));
  assert.ok(!(await paths('index')).includes('未跟踪.txt'));
  assert.ok(!(await paths()).includes('local.env'));
  await assert.rejects(source('local.env'), /忽略/);
  const work = await source(path);
  assert.equal(work.eol, 'CRLF');
  assert.equal(work.text, 'async def third():\r\n    pass\r\n');
  assert.equal(work.symbols[0].name, 'third');
  assert.equal((await source(path, 'index')).symbols[0].name, 'second');
  assert.equal((await source(path, rev)).symbols[0].name, 'first');
  await unlink(join(root, path));
  assert.ok(!(await paths()).includes(path));
  assert.ok((await paths(rev)).includes(path));
  await assert.rejects(source(path), /没有此文件/);
});
test('reject invalid revisions, junctions, binary and oversize without hiding readable long files', async (t) => {
  const { root, base, run, put, source } = await repository(t);
  await put('large.bin', Buffer.alloc(2 * 1024 * 1024 + 1));
  await put('binary', Buffer.from([1, 0, 2]));
  await put('long.py', '# source\n'.repeat(22000) + 'def end_here(): pass');
  await assert.rejects(source('large.bin'), /2 MiB/);
  await assert.rejects(source('binary'), /二进制/);
  assert.equal((await source('long.py')).symbols[0].line, 22001);
  for (const path of ['../x', '/etc/passwd', '.git/config', 'dir\\name', 'a/../b'])
    await assert.rejects(source(path), /路径无效/);
  for (const rev of ['main^', 'HEAD', '--all', 123]) await assert.rejects(source('long.py', rev), /无效/);
  await mkdir(join(root, 'linked'));
  await put('linked/test.txt', 'initial');
  await run('add', 'linked');
  await rm(join(root, 'linked', 'test.txt'));
  await rm(join(root, 'linked'), { recursive: true });
  await writeFile(join(base, 'test.txt'), 'private');
  await symlink(base, join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(source('linked/test.txt'), /链接|没有此文件/);
});
