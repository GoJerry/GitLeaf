import { isUtf8 } from 'node:buffer';
import { join, relative } from 'node:path';
import { lstat, open, realpath } from 'node:fs/promises';
import { git, gitBuffer } from './git.mjs';
import { validatePath } from './diff.mjs';
import { grepPaths } from './grep.mjs';
import { prepareSearch, searchProject } from './search.mjs';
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

function decode(data) {
  if (data.includes(0) || !isUtf8(data)) throw Error('二进制文件或非 UTF-8 文本，无法显示源码。');
  return data.toString('utf8').replace(/^\uFEFF/, '');
}

// A Git process per hit would make staged/historical searches unusable on Windows.
// Check blob sizes before requesting their content. Each chunk is bounded by the
// same per-file cap and the Git transport's output limit.
async function readBlobs(root, files, group, signal) {
  const bodies = new Map();
  const paths = group.filter((path) => files.get(path));
  if (!paths.length) return bodies;
  const input = (paths) => paths.map((path) => files.get(path)).join('\n') + '\n';
  const sizes = await git(root, ['cat-file', '--batch-check=%(objectsize)'], { input: input(paths), signal });
  const lines = sizes.trimEnd().split('\n');
  let chunk = [],
    bytes = 0;
  async function flush() {
    if (!chunk.length) return;
    const data = await gitBuffer(root, ['cat-file', '--batch'], { input: input(chunk), signal });
    let cursor = 0;
    for (const path of chunk) {
      const end = data.indexOf(10, cursor);
      const [oid, type, size] = data.toString('ascii', cursor, end).split(' ');
      const next = end + 1 + Number(size);
      if (
        end < 0 ||
        oid !== files.get(path) ||
        type !== 'blob' ||
        !Number.isSafeInteger(next) ||
        Number(size) > MAX_BYTES ||
        data[next] !== 10
      )
        throw Error('Git 文件内容不完整，请刷新重试。');
      try {
        bodies.set(path, decode(data.subarray(end + 1, next)));
      } catch {
        // Skip non-UTF-8 or binary blobs without dropping their readable siblings.
      }
      cursor = next + 1;
    }
    chunk = [];
    bytes = 0;
  }
  for (const [i, path] of paths.entries()) {
    const size = Number(lines[i]);
    if (!(size >= 0 && size <= MAX_BYTES)) continue;
    if (bytes + size > 6 * 1024 * 1024) await flush();
    bytes += size;
    chunk.push(path);
  }
  await flush();
  return bodies;
}

function access(root, rev, files, tracked) {
  const paths = [...files.keys()];
  const read = async (path) => {
    validatePath(path);
    if (!files.has(path)) throw Error('当前版本没有此文件，或它已被 Git 忽略。');
    const oid = files.get(path);
    if (oid === false) throw Error(special);
    if (!oid) {
      try {
        return decode(await readWorktree(root, path));
      } catch (error) {
        if (error.code === 'ENOENT') throw Error('当前版本没有此文件，或文件已被删除。');
        throw error;
      }
    }
    if (Number(await git(root, ['cat-file', '-s', oid])) > MAX_BYTES) throw Error(large);
    return decode(await gitBuffer(root, ['cat-file', 'blob', oid], { maxBytes: MAX_BYTES }));
  };
  const batch = async (group, signal) => {
    const paths = group.filter((path) => {
      try {
        validatePath(path);
        return files.has(path);
      } catch {
        return false;
      }
    });
    if (rev) return readBlobs(root, files, paths, signal);
    const bodies = new Map();
    await Promise.all(
      paths.map(async (path) => {
        try {
          bodies.set(path, await read(path));
        } catch {
          // Missing, special and oversize files cannot yield a safe result.
        }
      })
    );
    return bodies;
  };
  return { rev, read, batch, list: async () => paths, tracked };
}

async function snapshot(root, rev, { single, tree = false, signal } = {}) {
  if (typeof rev !== 'string' || (rev !== '' && rev !== 'index' && !hash.test(rev)))
    throw Error('无效的源码版本。');
  const files = new Map(),
    tracked = tree && !rev ? new Set() : null;
  const scope = single ? ['--', single] : [];
  const options = { literal: true, signal };
  if (!rev) {
    const [all, missing] = await Promise.all([
      git(
        root,
        ['ls-files', '--cached', '--others', '--exclude-standard', '--deduplicate', '-t', '-z', ...scope],
        options
      ),
      tree ? git(root, ['ls-files', '--deleted', '-z'], options) : '',
    ]);
    for (const entry of all.split('\0')) {
      const path = entry.slice(2);
      if (!path || path.endsWith('/')) continue;
      files.set(path, null);
      if (entry.startsWith('H ')) tracked?.add(path);
    }
    for (const path of missing.split('\0')) {
      files.delete(path);
      tracked?.delete(path);
    }
  } else {
    const index = rev === 'index';
    if (!index && (await git(root, ['cat-file', '-t', rev], options)).trim() !== 'commit')
      throw Error('找不到指定提交。');
    const raw = await git(
      root,
      index ? ['ls-files', '--stage', '-z', ...scope] : ['ls-tree', '-r', '-z', '--full-tree', rev, ...scope],
      options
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
  return access(root, rev, files, tracked);
}

function document(path, rev, text, found) {
  const eol = text.includes('\r\n') ? 'CRLF' : text.includes('\n') ? 'LF' : '';
  return { path, rev, text, eol, symbols: found ? found.map((e) => e.symbol) : symbols(path, text) };
}

async function lookup(root, kind, params, helpers) {
  const { rev, read } = helpers;
  const { path } = params;
  if (kind === 'source') return document(path, rev, await read(path));
  let target;
  const result = await definitions(root, params, {
    ...helpers,
    capture(file, text, found) {
      if (!target) target = { file, text, found };
    },
  });
  if (result?.matches.length === 1 && result.matches[0].path === target?.file) {
    result.document = document(target.file, rev, target.text, target.found);
  }
  return result;
}

export async function browse(root, kind, params, { signal, remember } = {}) {
  const { rev = '', path } = params;
  if (kind !== 'tree' && kind !== 'search') validatePath(path);
  const options = kind === 'search' ? prepareSearch(params) : null;
  if (options && rev === '') {
    // grep --untracked --exclude-standard supplies the worktree allowlist itself.
    // Avoid enumerating the whole tree again for each keystroke.
    const names = await grepPaths(root, rev, [options.query], { sensitive: options.sensitive, signal });
    const files = new Map();
    for (const file of names) files.set(file, null);
    return searchProject(root, options, access(root, rev, files), signal, names);
  }
  const helpers = await snapshot(root, rev, {
    single: kind === 'source' ? path : null,
    tree: kind === 'tree',
    signal,
  });
  if (kind === 'tree') {
    await remember?.(helpers);
    return { paths: await helpers.list(), rev };
  }
  if (kind === 'search') return searchProject(root, options, helpers, signal);
  return lookup(root, kind, params, helpers);
}

// A verified worktree can serve tracked reads without re-running Git. Never run
// Git via this shortcut. A replaced root, linked worktree, changed index or absent
// stamp requires full validation. Untracked paths must re-check ignore rules.
async function worktreeStamp(root) {
  try {
    if (relative(root, await realpath(root))) return null;
    const stats = await Promise.all(
      ['', '.git', '.git/index', '.git/HEAD'].map((name) => lstat(join(root, name), { bigint: true }))
    );
    if (!stats.every((s, i) => (i < 2 ? s.isDirectory() : s.isFile()))) return null;
    return stats
      .map((s, i) => [s.dev, s.ino, ...(i < 2 ? [] : [s.size, s.mtimeNs, s.ctimeNs])].join(':'))
      .join('/');
  } catch {
    return null;
  }
}

export function createCodeBrowser(library) {
  let current,
    search,
    generation = 0;
  function clear() {
    generation++;
    current = null;
    search?.abort();
  }
  async function read(kind, params) {
    const { id, rev = '', path } = params;
    if (kind === 'tree') clear();
    const turn = generation;
    const active = current;
    if (
      active &&
      id === active.id &&
      rev === '' &&
      (kind === 'source' || (kind === 'definitions' && params.quick === true)) &&
      active.helpers.tracked.has(path) &&
      library.find(id).root === active.root &&
      (await worktreeStamp(active.root)) === active.stamp
    ) {
      const { root, helpers } = active;
      const result = await lookup(root, kind, params, {
        ...helpers,
        localOnly: true,
        read: (file) => {
          if (!helpers.tracked.has(file)) throw Error('该文件需要重新检查。');
          return helpers.read(file);
        },
      });
      if (result && turn === generation && (await worktreeStamp(root)) === active.stamp) return result;
    }
    let signal;
    if (kind === 'search') {
      search?.abort();
      search = new AbortController();
      signal = search.signal;
    }
    const root = await library.root(id);
    signal?.throwIfAborted();
    const stamp = kind === 'tree' && !rev ? await worktreeStamp(root) : null;
    return browse(root, kind, params, {
      signal,
      async remember(helpers) {
        if (stamp && stamp === (await worktreeStamp(root)) && turn === generation)
          current = { id, root, stamp, helpers };
      },
    });
  }
  return { read, clear };
}
