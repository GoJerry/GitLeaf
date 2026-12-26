import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, readFile, mkdir, readdir, rename, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { temporary } from './environment.mjs';
import { createApp, verifyVersions } from '../server/app.mjs';
import { git } from '../server/git.mjs';
import { Library } from '../server/projects.mjs';

test('startup and --check agree on minimum versions, work outside the install folder and leave no profile', async (t) => {
  for (const version of ['2.38.0', '2.44.0.windows.1', '2.39.3 (Apple Git-146)', '3.0.0'])
    assert.equal(verifyVersions(version, '22.0.0'), version);
  for (const version of ['2.37.999', '2.9.0', 'unknown'])
    assert.throws(() => verifyVersions(version, '22.0.0'), /Git 2.38/);
  assert.throws(() => verifyVersions('2.38.0', '21.9.0'), /Node.js 22/);
  const cwd = await temporary(t, 'check');
  const main = fileURLToPath(new URL('../server/main.mjs', import.meta.url));
  const { stdout } = await promisify(execFile)(process.execPath, [main, '--check'], {
    cwd,
    windowsHide: true,
    timeout: 15000,
    env: { ...process.env, GITLEAF_HOME: join(cwd, 'profile') },
  });
  assert.match(stdout, /GitLeaf\s+http:\/\/127\.0\.0\.1:\d+/);
  assert.deepEqual(await readdir(cwd), []);
});

test('saved projects cannot be redirected and failed discovery never reinitializes existing metadata', async (t) => {
  const dir = await temporary(t, 'library');
  const folder = join(dir, 'selected');
  const other = join(dir, 'other');
  const library = new Library(dir);
  const { active } = await library.open({ type: 'init', path: folder });
  await git(dir, ['init', '-b', 'main', other]);
  await git(folder, ['config', 'core.worktree', other]);
  await assert.rejects(library.open({ type: 'open', path: folder }), /工作区|工作目录/);
  await rename(folder, join(dir, 'original'));
  await symlink(other, folder, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(library.root(active), /位置已变化/);
  const broken = join(dir, 'incomplete');
  await mkdir(broken);
  await writeFile(join(broken, '.git'), 'broken metadata');
  await assert.rejects(library.open({ type: 'init', path: broken }), /已存在 .git/);
  assert.equal(await readFile(join(broken, '.git'), 'utf8'), 'broken metadata');
});

test('local API: trust boundaries, demo, project switching, stale state, conflict editing and persistence', async (t) => {
  const dir = await temporary(t, 'api');
  const server = createApp({ dir });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    server.close();
  });
  const url = 'http://127.0.0.1:' + server.address().port;
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(await (await fetch(url + '/health')).json(), {
    app: 'GitLeaf',
    version: manifest.version,
  });
  const res = await fetch(url);
  assert.equal(res.headers.get('cross-origin-resource-policy'), 'same-origin');
  const session = (await res.text()).match(/<meta name="session" content="([^"]+)"/)[1];
  const request = (name, p = {}, headers = {}) =>
    fetch(url + '/api/' + name, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-gitleaf': session, ...headers },
      body: JSON.stringify(p),
    });
  assert.equal((await request('boot', {}, { origin: 'https://example.org' })).status, 403);
  assert.equal((await request('boot', {}, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await request('boot', {}, { 'content-type': 'text/plain' })).status, 403);
  assert.equal((await request('boot', {}, { 'x-gitleaf': 'no' })).status, 403);
  assert.equal((await fetch(url + '/missing.js')).status, 404);
  assert.equal((await fetch(url + '/server/git.mjs')).status, 404);
  const malformed = await fetch(url + '/api/boot', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-gitleaf': session },
    body: 'private-data',
  });
  assert.equal(malformed.status, 400);
  assert.doesNotMatch(await malformed.text(), /private-data/);
  let id;
  const post = async (name, data = {}) => {
    const r = await request(name, { id, ...data });
    const json = await r.json();
    if (!r.ok) throw Error(json.error);
    return json;
  };
  const app = await post('boot');
  assert.equal(app.appVersion, manifest.version);
  assert.equal(app.version, (await git(dir, ['--version'])).trim().replace(/^git version /, ''));
  id = app.active;
  assert.ok(app.projects[0].demo);
  const demo = await post('status');
  assert.equal(demo.branch, 'feature/dashboard');
  assert.equal(demo.ahead, 1);
  assert.equal(demo.files.filter((f) => f.staged).length, 2);
  assert.equal(demo.files.length, 7);
  const path = 'src/pages/Dashboard.tsx';
  const tree = await post('tree');
  assert.ok(tree.paths.includes('src/components/StatCard.tsx'));
  assert.ok(tree.paths.includes('src/utils/format.ts'));
  assert.ok(!tree.paths.includes('docs/overview.md'));
  assert.ok((await post('tree', { rev: demo.head })).paths.includes('docs/overview.md'));
  assert.ok((await post('source', { path })).text.includes('useStats(period)'));
  assert.ok((await post('source', { path, rev: 'index' })).text.includes('getStats(period)'));
  const target = await post('definitions', { path, line: 12, name: 'useStats' });
  assert.equal(target.matches[0].path, 'src/hooks/useStats.ts');
  await assert.rejects(post('source', { path: '../projects.json' }), /路径无效/);
  await assert.rejects(post('source', { path: '.git/config' }), /路径无效/);
  await assert.rejects(post('tree', { rev: '--all' }), /无效/);
  assert.equal((await post('status')).stamp, demo.stamp);
  const diff = await post('diff', { path });
  assert.ok(diff.added && diff.removed && diff.hunkToken);
  const act = (action, data, stamp = demo.stamp, check) => post('action', { action, data, stamp, check });
  const staged = await act('stage-hunk', { path, hunkToken: diff.hunkToken, index: 1 });
  const f = staged.state.files.find((f) => f.path === path);
  assert.ok(f.staged && f.unstaged);
  await assert.rejects(act('commit', { message: 'unexpected' }), /仓库状态已变化/);
  const paths = [path];
  const { check } = await post('discard-check', { paths });
  await writeFile(join(app.projects[0].root, path), 'external save');
  await assert.rejects(act('discard', { paths }, staged.state.stamp, check), /刚刚被修改/);
  assert.equal(await readFile(join(app.projects[0].root, path), 'utf8'), 'external save');
  await assert.rejects(post('status', { id: 'missing' }), /选择项目/);
  await post('prefs', { lesson: 'changes', fontSize: 16, wrap: true });
  const root = join(dir, '新项目 甲');
  const user = await post('open', { path: root, type: 'init' });
  id = user.active;
  assert.notEqual(id, app.active);
  assert.deepEqual(user.progress, ['changes']);
  assert.equal(user.settings.fontSize, 16);
  assert.equal(user.settings.wrap, true);
  assert.equal(user.projects.length, 2);
  const run = (...args) => git(root, args);
  await run('config', 'user.name', 'GitLeaf');
  await run('config', 'user.email', 'test@example.test');
  const privateFile = 'local [backup] (1).txt';
  await writeFile(join(root, privateFile), 'untouched');
  const ignored = await act('ignore-file', { path: privateFile }, (await post('status')).stamp);
  assert.deepEqual(
    ignored.state.files.map((f) => f.path),
    ['.gitignore']
  );
  const name = 'docs/中文.txt';
  await mkdir(join(root, 'docs'));
  async function commit(line) {
    await writeFile(join(root, name), 'start\r\n' + line + '\r\nend\r\n');
    await run('add', '-A');
    await run('commit', '-m', line);
  }
  await commit('base');
  await run('switch', '-c', 'topic');
  await commit('topic');
  await run('switch', 'main');
  await commit('main');
  await assert.rejects(act('merge', { ref: 'topic' }, (await post('status')).stamp), /冲突/);
  const conflict = await post('status');
  assert.equal(conflict.operation, 'merge');
  const doc = await post('conflict-file', { path: name });
  await assert.rejects(post('conflict-file', { path: privateFile }), /冲突/);
  await assert.rejects(act('resolve-text', { ...doc, path: name }, conflict.stamp), /冲突标记/);
  const content = 'start\nboth\nend\n';
  await assert.rejects(
    act('resolve-text', { token: 'invalid', content, path: name }, conflict.stamp),
    /其他程序/
  );
  const resolved = await act('resolve-text', { token: doc.token, content, path: name }, conflict.stamp);
  assert.equal(resolved.state.files[0].staged, true);
  const finished = await act('continue', {}, resolved.state.stamp);
  assert.equal(finished.state.files.length, 0);
  assert.equal((await readFile(join(root, name), 'utf8')).replaceAll('\r', ''), content);
  const cloned = await post('open', { path: join(dir, '克隆 乙'), type: 'clone', url: root });
  assert.equal((await post('status', { id: cloned.active })).head, finished.state.head);
  const opened = await post('open', { path: join(root, 'docs'), type: 'open' });
  assert.equal(opened.active, id);
  assert.equal(opened.projects.length, 3);
  await post('select', { id: app.active });
  const last = await post('forget');
  assert.equal(last.active, app.active);
  assert.equal(last.projects.length, 2);
  assert.equal(await readFile(join(root, privateFile), 'utf8'), 'untouched');
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'projects.json'), 'utf8')), last);
});
