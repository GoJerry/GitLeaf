import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';
import { Library } from './projects.mjs';
import { AccountBook } from './accounts.mjs';
import { status } from './status.mjs';
import { git } from './git.mjs';
import { diff, stagedHunk } from './diff.mjs';
import { conflictFile, resolveText, ignoreFile } from './files.mjs';
import { inspect, operate, redactUrls } from './operations.mjs';
import { createCodeBrowser } from './browse.mjs';

function profileDirectory() {
  return (
    process.env.GITLEAF_HOME ||
    join(process.env.LOCALAPPDATA || homedir(), process.platform === 'win32' ? 'GitLeaf' : '.gitleaf')
  );
}

export function requestError(e) {
  return redactUrls(String(e?.message || '操作失败')).slice(0, 2500);
}

export function requestFailure(e) {
  const failure = { ok: false, error: requestError(e) };
  if (e?.reason === 'push-needs-update') failure.reason = e.reason;
  return failure;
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

const writes = new Set(['open', 'select', 'practice', 'forget', 'prefs', 'account', 'action']);
const reads = new Set([
  'boot',
  'accounts',
  'status',
  'inspect',
  'diff',
  'tree',
  'source',
  'definitions',
  'search',
  'tool',
  'conflict-file',
  'discard-check',
]);

// One project library and one write lock per running GitLeaf instance.
// Transport, window lifetime and native file dialogs stay in their respective hosts.
export function createDispatcher({ dir = profileDirectory(), pickFolder } = {}) {
  const library = new Library(dir);
  const accounts = new AccountBook(dir);
  const browser = createCodeBrowser(library);
  // Retain only the last checked branch identity, never the list of working files.
  // Reads can reuse it for an ordinary push preview. Writes always reload status.
  let lastView, warming;
  // Coalesce only simultaneous speculative checks of the very same root.
  // Never reuse the result for a later request or for a write.
  function checkedRoot(id, background) {
    if (!background) return library.root(id);
    if (warming && warming.id === id) return warming.request;
    const request = library.root(id).finally(() => {
      if (warming?.request === request) warming = null;
    });
    warming = { id, request };
    return request;
  }
  function remember(root, state) {
    const { stamp, branch, head, upstream, ahead, behind, operation } = state;
    lastView = !operation && !state.files.some((f) => f.conflict)
      ? { root, stamp, branch, head, upstream, ahead, behind, operation, files: [] }
      : null;
    return state;
  }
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
    if (write && name !== 'prefs' && name !== 'account') browser.clear();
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
        case 'accounts':
          return await accounts.list();
        case 'account':
          return await accounts.update(p);
      }
      if (['tree', 'source', 'definitions', 'search'].includes(name)) return await browser.read(name, p);
      const root = await checkedRoot(p.id, name === 'inspect' && p.data?.background === true);
      if (name === 'status') return remember(root, await status(root));
      if (name === 'inspect') {
        const recent = lastView?.root === root && lastView.stamp === p.data?.stamp ? lastView : undefined;
        return await inspect(root, p.kind, p.data, recent);
      }
      if (name === 'diff') return await diff(root, p);
      if (name === 'tool') {
        if (p.id !== library.state.active) throw Error('当前项目已切换，请重新打开菜单。');
        if (p.tool !== 'folder' && p.tool !== 'terminal') throw Error('不支持该操作。');
        // Only a revalidated project root can reach the native shell. Never use a renderer path or command.
        return { tool: p.tool, root };
      }
      if (name === 'conflict-file') return await conflictFile(root, p.path, await status(root));
      if (name === 'discard-check') return { check: await fingerprint(root, await status(root), p.paths) };
      if (name === 'action') {
        if (p.action === 'identity') {
          if (p.id !== library.state.active) throw Error('当前项目已切换，请重新选择提交账号。');
          if (p.data?.accountId != null) {
            const record = (await accounts.list()).find((a) => a.id === p.data.accountId);
            if (!record || p.data.inherit || record.name !== p.data.name || record.email !== p.data.email)
              throw Error('账号已变化，请重新选择。');
          }
        }
        lastView = null;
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
        return { ...result, state: remember(root, await status(root)) };
      }
      throw Error('无效的操作。');
    } finally {
      if (write) busy = false;
    }
  };
}
