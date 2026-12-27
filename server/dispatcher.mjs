import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';
import { Library } from './projects.mjs';
import { status } from './status.mjs';
import { git } from './git.mjs';
import { diff, stagedHunk } from './diff.mjs';
import { conflictFile, resolveText, ignoreFile } from './files.mjs';
import { inspect, operate, redactUrls } from './operations.mjs';
import { browse } from './browse.mjs';

function profileDirectory() {
  return (
    process.env.GITLEAF_HOME ||
    join(process.env.LOCALAPPDATA || homedir(), process.platform === 'win32' ? 'GitLeaf' : '.gitleaf')
  );
}

export function requestError(e) {
  return redactUrls(String(e?.message || '操作失败')).slice(0, 2500);
}

export const appVersion = JSON.parse(
  (await readFile(new URL('../package.json', import.meta.url), 'utf8')).replace(/^\uFEFF/, '')
).version;

export function verifyVersions(gitVersion, nodeVersion = process.versions.node) {
  const [, major, minor] = /^(\d+)\.(\d+)(?:\D|$)/.exec(gitVersion) || [];
  if (!(Number(nodeVersion.split('.')[0]) >= 22)) throw Error('请安装 Node.js 22 或更高版本。');
  if (!(Number(major) > 2 || (Number(major) === 2 && Number(minor) >= 38)))
    throw Error('请安装 Git 2.38 或更高版本。');
  return gitVersion;
}

export async function checkRuntime() {
  const version = (await git(process.cwd(), ['--version'])).trim().replace(/^git version /, '');
  return verifyVersions(version);
}

async function fingerprint(root, s, paths) {
  if (!Array.isArray(paths) || paths.length !== 1 || !s.files.some((f) => f.path === paths[0]))
    throw Error('请先选择一个有变更的文件。');
  const file = await lstat(join(root, paths[0]), { bigint: true }).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
  });
  return createHash('sha256')
    .update([s.stamp, paths[0], file?.ino, file?.mtimeNs, file?.ctimeNs, file?.size].join('\0'))
    .digest('hex');
}

const writes = new Set(['open', 'select', 'practice', 'forget', 'prefs', 'action']);
const reads = new Set([
  'boot',
  'status',
  'inspect',
  'diff',
  'tree',
  'source',
  'definitions',
  'tool',
  'conflict-file',
  'discard-check',
]);

// One project library and one write lock per running GitLeaf instance.
// Transport, window lifetime and native file dialogs stay in their respective hosts.
export function createDispatcher({ dir = profileDirectory(), pickFolder } = {}) {
  const library = new Library(dir);
  let ready,
    version,
    busy = false,
    picking = false;
  const init = async () => {
    version = await checkRuntime();
    await library.load();
  };
  return async function dispatch(name, p = {}) {
    if (!p || Array.isArray(p) || typeof p !== 'object') throw Error('无效的请求。');
    if (name === 'pick') {
      if (!pickFolder) throw Error('请通过桌面窗口选择项目目录。');
      if (picking) throw Error('目录选择器已打开。');
      picking = true;
      try {
        return await pickFolder();
      } finally {
        picking = false;
      }
    }
    const write = writes.has(name);
    if (!write && !reads.has(name)) throw Error('无效的操作。');
    await (ready ||= init().catch((e) => {
      ready = null;
      throw e;
    }));
    if (name === 'boot') return { ...library.state, version, appVersion };
    if (write && busy) throw Error('另一个 Git 操作正在进行，请稍后再试。');
    if (write) busy = true;
    try {
      switch (name) {
        case 'open':
          return await library.open(p);
        case 'select':
          return await library.select(p.id);
        case 'practice':
          return await library.practice(p.fresh === true);
        case 'forget':
          return await library.forget(p.id);
        case 'prefs':
          return await library.prefs(p);
      }
      const root = await library.root(p.id);
      if (name === 'status') return await status(root);
      if (name === 'inspect') return await inspect(root, p.kind, p.data);
      if (name === 'diff') return await diff(root, p);
      if (['tree', 'source', 'definitions'].includes(name)) return await browse(root, name, p);
      if (name === 'tool') {
        if (p.id !== library.state.active) throw Error('当前项目已切换，请重新打开菜单。');
        if (p.tool !== 'folder' && p.tool !== 'terminal') throw Error('不支持该操作。');
        // Only a revalidated project root can reach the native shell. Never use a renderer path or command.
        return { tool: p.tool, root };
      }
      if (name === 'conflict-file') return await conflictFile(root, p.path, await status(root));
      if (name === 'discard-check') return { check: await fingerprint(root, await status(root), p.paths) };
      if (name === 'action') {
        const latest = await status(root);
        if (latest.stamp !== p.stamp) throw Error('仓库状态已变化，请刷新并确认后重试。');
        if (p.action === 'discard' && (await fingerprint(root, latest, p.data?.paths)) !== p.check)
          throw Error('文件刚刚被修改，请重新检查差异。');
        let result;
        switch (p.action) {
          case 'stage-hunk':
            result = await stagedHunk(root, p.data, latest);
            break;
          case 'resolve-text':
            result = await resolveText(root, p.data, latest);
            break;
          case 'ignore-file':
            result = await ignoreFile(root, p.data, latest);
            break;
          default:
            result = await operate(root, p.action, p.data, latest);
        }
        return { ...result, state: await status(root) };
      }
      throw Error('无效的操作。');
    } finally {
      if (write) busy = false;
    }
  };
}
