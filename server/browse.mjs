import { isUtf8 } from 'node:buffer';
import { join, relative } from 'node:path';
import { lstat, open, realpath } from 'node:fs/promises';
import { git, gitBuffer } from './git.mjs';
import { validatePath } from './diff.mjs';
import { symbols, definitions } from './symbols.mjs';

const MAX_BYTES = 2 * 1024 * 1024;
const large = '文件超过 2 MiB，请在外部编辑器中打开。';
const special = '不读取符号链接、子模块或特殊文件。';
const hash = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

// Do not traverse a filesystem link, including a junction midway down a tracked path.
// Read at most MAX_BYTES + 1 even if another program changes the file after stat.
async function readWorktree(root, path) {
  let target = root;
  for (const part of path.split('/')) {
    target = join(target, part);
    if ((await lstat(target)).isSymbolicLink()) throw Error(special);
  }
  const stat = await lstat(target, { bigint: true });
  if (!stat.isFile() || relative(target, await realpath(target))) throw Error(special);
  if (stat.size > MAX_BYTES) throw Error(large);
  const fd = await open(target, 'r');
  try {
    const current = await fd.stat({ bigint: true });
    // Win32 path-based lstat may omit the volume ID returned by fstat.
    if (
      !current.isFile() ||
      (stat.dev !== 0n && current.dev !== stat.dev) ||
      current.ino !== stat.ino ||
      current.size !== stat.size
    )
      throw Error('文件已变化，请刷新后重试。');
    const buffer = Buffer.allocUnsafe(Number(stat.size) + 1);
    let bytes = 0;
    while (bytes < buffer.length) {
      const { bytesRead } = await fd.read(buffer, bytes, buffer.length - bytes, bytes);
      if (!bytesRead) break;
      bytes += bytesRead;
    }
    if (bytes !== Number(stat.size)) throw Error('文件已变化，请刷新后重试。');
    return buffer.subarray(0, bytes);
  } finally {
    await fd.close();
  }
}

// A snapshot is per request. The selected project's index or tree authorizes *every*
// read, including imported paths guessed while resolving a function definition.
async function snapshot(root, rev) {
  if (typeof rev !== 'string' || (rev !== '' && rev !== 'index' && !hash.test(rev)))
    throw Error('无效的源码版本。');
  const files = new Map();
  if (!rev) {
    const [all, missing] = await Promise.all([
      git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '--deduplicate', '-z']),
      git(root, ['ls-files', '--deleted', '-z']),
    ]);
    for (const path of all.split('\0')) if (path && !path.endsWith('/')) files.set(path, null);
    for (const path of missing.split('\0')) files.delete(path);
  } else {
    const index = rev === 'index';
    if (!index && (await git(root, ['cat-file', '-t', rev])).trim() !== 'commit') throw Error('找不到指定提交。');
    const raw = await git(
      root,
      index ? ['ls-files', '--stage', '-z'] : ['ls-tree', '-r', '-z', '--full-tree', rev]
    );
    for (const row of raw.split('\0')) {
      const tab = row.indexOf('\t');
      if (tab === -1) continue;
      const [mode, middle, last] = row.slice(0, tab).split(' ');
      if (index && last !== '0') continue;
      const oid = index ? middle : last;
      if (hash.test(oid)) files.set(row.slice(tab + 1), mode.startsWith('100') ? oid : false);
    }
  }
  const read = async (path) => {
    validatePath(path);
    if (!files.has(path)) throw Error('当前版本没有此文件，或它已被 Git 忽略。');
    const oid = files.get(path);
    if (oid === false) throw Error(special);
    let data;
    if (!oid) data = await readWorktree(root, path);
    else {
      if (Number(await git(root, ['cat-file', '-s', oid])) > MAX_BYTES) throw Error(large);
      data = await gitBuffer(root, ['cat-file', 'blob', oid], { maxBytes: MAX_BYTES });
    }
    if (data.includes(0) || !isUtf8(data)) throw Error('二进制文件或非 UTF-8 文本，无法显示源码。');
    return data.toString('utf8').replace(/^\uFEFF/, '');
  };
  return { rev, read, list: async () => [...files.keys()] };
}

export async function browse(root, kind, { rev = '', path, name, line }) {
  if (kind !== 'tree') validatePath(path);
  const helpers = await snapshot(root, rev);
  if (kind === 'tree') return { paths: await helpers.list(), rev };
  if (kind === 'definitions') {
    if (
      typeof name !== 'string' ||
      name.length > 180 ||
      !/^[$_\p{ID_Start}][$_\p{ID_Continue}]*$/u.test(name) ||
      !Number.isSafeInteger(line) ||
      line < 1
    )
      throw Error('请选择代码中的函数或方法名。');
    return definitions(root, { path, name, line }, helpers);
  }
  const text = await helpers.read(path);
  const eol = text.includes('\r\n') ? 'CRLF' : text.includes('\n') ? 'LF' : '';
  return { path, rev, text, eol, symbols: symbols(path, text) };
}
