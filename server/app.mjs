import { createServer } from 'node:http';
import { readFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { Library, pickFolder, openTool } from './projects.mjs';
import { status } from './status.mjs';
import { git } from './git.mjs';
import { diff, stagedHunk } from './diff.mjs';
import { conflictFile, resolveText, ignoreFile } from './files.mjs';
import { inspect, operate, redactUrls } from './operations.mjs';
import { browse } from './browse.mjs';

const media = { html: 'text/html', svg: 'image/svg+xml', css: 'text/css', js: 'text/javascript' };
const assets = new URL('../public/', import.meta.url);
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

async function parse(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    if ((size += chunk.length) > 2 * 1024 * 1024) throw Error('请求过大，请减少一次操作的文件数量。');
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Error('请求内容不是有效的 JSON。');
  }
  if (!data || Array.isArray(data) || typeof data !== 'object') throw Error('无效的请求。');
  return data;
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

export function createApp({ dir, gitVersion, onActivity = () => {} }) {
  const token = randomUUID();
  const library = new Library(dir);
  let ready,
    version,
    busy = false,
    picking = false;
  const init = async () => {
    version = gitVersion ?? (await checkRuntime());
    await library.load();
  };
  async function route(name, p) {
    if (name === 'ping') return {};
    if (name === 'pick') {
      if (picking) throw Error('目录选择器已打开。');
      picking = true;
      try {
        return await pickFolder();
      } finally {
        picking = false;
      }
    }
    await (ready ||= init().catch((e) => {
      ready = null;
      throw e;
    }));
    if (name === 'boot') return { ...library.state, version, appVersion };
    const write = ['open', 'select', 'practice', 'forget', 'prefs', 'action'].includes(name);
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
      if (name === 'tool') return await openTool(root, p.tool);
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
  }

  return createServer(async (req, res) => {
    const host = '127.0.0.1:' + req.socket.localPort;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:"
    );
    const send = (code, data, type = 'application/json') => {
      res.writeHead(code, { 'Content-Type': type + '; charset=utf-8' });
      res.end(typeof data === 'string' ? data : JSON.stringify(data));
    };
    if (
      !['127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
      req.headers.host !== host ||
      (req.headers.origin !== undefined && req.headers.origin !== 'http://' + host) ||
      ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])
    )
      return send(403, { error: '仅允许本机同源访问。' });
    try {
      if (req.method === 'GET') {
        if (req.url === '/health') return send(200, { app: 'GitLeaf', version: appVersion });
        const file = req.url === '/' ? 'index.html' : req.url.slice(1);
        if (!/^[\w-]+\.(html|css|js|svg)$/.test(file)) return send(404, {});
        const asset = new URL(file, assets);
        const stat = await lstat(asset).catch(() => null);
        if (!stat?.isFile()) return send(404, {});
        const text = await readFile(asset, 'utf8');
        onActivity();
        return send(
          200,
          file === 'index.html' ? text.replace('__SESSION__', token) : text,
          media[file.split('.').pop()]
        );
      }
      if (
        req.method !== 'POST' ||
        !/^\/api\/[a-z-]+$/.test(req.url) ||
        req.headers['x-gitleaf'] !== token ||
        req.headers['content-type'] !== 'application/json'
      )
        return send(403, { error: '连接已失效，请刷新页面。' });
      onActivity();
      const result = await route(req.url.slice(5), await parse(req));
      onActivity();
      send(200, result);
    } catch (e) {
      onActivity();
      if (req.method === 'GET') return send(500, { error: '读取应用资源失败。' });
      const msg = redactUrls(String(e.message || '操作失败')).slice(0, 2500);
      send(400, { error: msg });
    }
  });
}
