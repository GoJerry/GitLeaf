import { once } from 'node:events';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { appVersion, checkRuntime, createApp } from './app.mjs';
import { launch } from './projects.mjs';

const check = process.argv.includes('--check');
const open = !check && process.argv.includes('--open');
const dir =
  process.env.GITLEAF_HOME ||
  join(process.env.LOCALAPPDATA || homedir(), process.platform === 'win32' ? 'GitLeaf' : '.gitleaf');
let last = Date.now();
const server = createApp({
  dir,
  gitVersion: await checkRuntime(),
  onActivity() {
    last = Date.now();
  },
});
const port = check ? 0 : Number(process.env.GITLEAF_PORT ?? 37718);
const listen = (port) => {
  server.listen(port, '127.0.0.1');
  return once(server, 'listening');
};
let url = 'http://127.0.0.1:' + port;
try {
  await listen(port);
} catch (e) {
  if (e.code !== 'EADDRINUSE') throw e;
  // A different local service may own the default port. Never follow its redirects.
  const service = await fetch(url + '/health', { signal: AbortSignal.timeout(1500), redirect: 'error' })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  if (service?.app !== 'GitLeaf' || service.version !== appVersion || !open || process.env.GITLEAF_HOME)
    await listen(0);
}
if (server.listening) url = 'http://127.0.0.1:' + server.address().port;
console.log('GitLeaf  ' + url);
if (check) {
  try {
    const app = await fetch(url);
    if (!app.ok || !(await app.text()).includes('GitLeaf')) throw Error('运行环境检查失败');
    if (!(await fetch(url + '/app.js')).ok) throw Error('缺少前端文件');
  } finally {
    server.close();
  }
}
if (open) {
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
    .filter(Boolean)
    .map((d) => join(d, 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
    .find(existsSync);
  if (edge) await launch(edge, ['--app=' + url, '--window-size=1440,920', '--no-first-run']);
  else await launch({ win32: 'explorer.exe', darwin: 'open' }[process.platform] || 'xdg-open', [url]);
  if (server.listening) {
    setInterval(() => {
      if (Date.now() - last > 150000) server.close();
    }, 30000).unref();
  }
}
