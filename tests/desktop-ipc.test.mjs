import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { temporary } from './environment.mjs';
import { appVersion, createDispatcher, requestError, requestFailure } from '../server/dispatcher.mjs';
import { git } from '../server/git.mjs';

const entry = fileURLToPath(new URL('../server/desktop.mjs', import.meta.url));
// Fail immediately if a future change introduces a listener, including an ephemeral port.
const noListener =
  'import { Server } from "node:net"; Server.prototype.listen = () => { throw Error("unexpected listener") }';

function start(t, dir) {
  const child = spawn(
    process.execPath,
    ['--import', 'data:text/javascript,' + encodeURIComponent(noListener), entry],
    {
      cwd: dir,
      env: { ...process.env, GITLEAF_HOME: dir },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      timeout: 25000,
    }
  );
  t.after(() => {
    if (child.exitCode === null && !child.killed) child.kill();
  });
  const output = [];
  let errors = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (text) => (errors += text));
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  lines.on('line', (line) => output.push(line));
  const closed = once(child, 'close');
  return {
    stdin: child.stdin,
    async finish(lastChunk) {
      child.stdin.end(lastChunk);
      const [code] = await closed;
      assert.equal(code, 0, errors);
      assert.equal(errors, '');
      return output.map((line) => JSON.parse(line));
    },
  };
}

test('desktop pipes reject invalid frames without loading a profile or exposing their contents', async (t) => {
  const dir = await temporary(t, 'bad-ipc');
  const child = start(t, dir);
  const invalid = [0, -1, 1.25, '1', null, Number.MAX_SAFE_INTEGER + 1];
  for (const id of invalid) child.stdin.write(JSON.stringify({ id, name: 'boot' }) + '\n');
  child.stdin.write('private-data\n');
  child.stdin.write(Buffer.from([0xff, 10]));
  child.stdin.write('x'.repeat(2 * 1024 * 1024 + 1) + '\n');
  const blocked = [
    { id: 10, name: 'boot', data: [] },
    { id: 11, name: 'boot', data: null },
    { id: 12, name: 'pick' },
    { id: 13, name: 'constructor' },
    { id: 14, name: '../shell' },
  ];
  for (const item of blocked) child.stdin.write(JSON.stringify(item) + '\n');
  // A broken pipe in the middle of a command must not start an operation.
  const responses = await child.finish('{"id":15,"name":"boot"}');
  assert.equal(responses.length, invalid.length + 3 + blocked.length);
  assert.ok(responses.every((r) => !r.ok && r.error));
  assert.equal(responses.filter((r) => r.id === null).length, invalid.length + 3);
  for (const { id } of blocked) assert.ok(responses.some((r) => r.id === id));
  assert.ok(responses.some((r) => r.error.includes('请求过大')));
  assert.doesNotMatch(JSON.stringify(responses), /private-data/);
  assert.deepEqual(await readdir(dir), []);
  assert.equal(
    requestError(Error('https://name:secret@example.org/test?token=private')),
    'https://example.org/test'
  );
});

test('only actionable push rejection metadata crosses the desktop pipe', () => {
  const e = Error('https://name:secret@example.org/test?token=private');
  e.reason = 'push-needs-update';
  assert.deepEqual(requestFailure(e), { ok: false, error: 'https://example.org/test', reason: e.reason });
  e.reason = 'private-data';
  assert.deepEqual(requestFailure(e), { ok: false, error: 'https://example.org/test' });
});

test('desktop pipes handle split UTF-8 and concurrent reads, then drain writes at EOF', async (t) => {
  const dir = await temporary(t, 'desktop-ipc');
  const root = join(dir, '测试 project');
  await mkdir(root);
  await git(root, ['init', '-b', 'main']);
  const path = '练习.js';
  const text = '// GitLeaf 🌱\nconst value = 1;\n';
  await writeFile(join(root, path), text);
  const id = 'demo-id';
  const profile = {
    active: id,
    initialized: true,
    projects: [{ id, name: '测试 project', root }],
    settings: {},
    progress: [],
  };
  const config = join(dir, 'projects.json');
  await writeFile(config, JSON.stringify(profile));
  const child = start(t, dir);
  const first = Buffer.from(
    '\uFEFF' + JSON.stringify({ id: 4294967296, name: 'source', data: { id, path } }) + '\r\n'
  );
  const split = first.indexOf('练') + 1;
  child.stdin.write(first.subarray(0, split));
  child.stdin.write(first.subarray(split));
  const batch = [
    { id: 1, name: 'boot' },
    { id: 2, name: 'status', data: { id } },
    { id: 3, name: 'prefs', data: { lesson: 'changes', wrap: true } },
  ];
  const responses = await child.finish(batch.map((item) => JSON.stringify(item) + '\n').join(''));
  assert.equal(responses.length, 4);
  for (const r of responses) assert.equal(r.ok, true, r.error);
  const results = new Map(responses.map((r) => [r.id, r.data]));
  assert.equal(results.get(4294967296).text, text);
  assert.equal(results.get(1).appVersion, appVersion);
  assert.equal(results.get(2).files[0].path, path);
  assert.deepEqual(results.get(3).progress, ['changes']);
  assert.deepEqual(JSON.parse(await readFile(config, 'utf8')), results.get(3));
});

test('only explicit project tools can open a validated active directory through the desktop host', async (t) => {
  const dir = await temporary(t, 'project-tools');
  const root = join(dir, '项目 & (beta) 100%');
  await mkdir(root);
  await git(root, ['init', '-b', 'main']);
  const id = 'active';
  const other = 'inactive';
  const config = { active: id, initialized: true, projects: [{ id, root }, { id: other, root }] };
  await writeFile(join(dir, 'projects.json'), JSON.stringify(config));
  const child = start(t, dir);
  const frames = [
    { id: 1, name: 'tool', data: { id, tool: 'folder', root: dir, path: dir } },
    { id: 2, name: 'tool', data: { id, tool: 'terminal', args: ['unexpected'], command: 'ignored' } },
    { id: 3, name: 'tool', data: { id, tool: 'unknown' } },
    { id: 4, name: 'tool', data: { id: other, tool: 'terminal' } },
    { id: 5, name: 'tool', data: { id: 'missing', tool: 'folder' } },
    { id: 6, name: 'boot', openProject: 'terminal', root },
  ];
  const replies = await child.finish(frames.map((frame) => JSON.stringify(frame) + '\n').join(''));
  assert.equal(replies.length, frames.length);
  const byID = new Map(replies.map((reply) => [reply.id, reply]));
  for (const frame of frames.slice(0, 2)) {
    const message = byID.get(frame.id);
    assert.equal(Object.keys(message)[0], 'openProject');
    assert.deepEqual(message, { openProject: frame.data.tool, id: frame.id, root });
  }
  for (const n of [3, 4, 5]) {
    assert.equal(byID.get(n).ok, false);
    assert.ok(byID.get(n).error);
  }
  assert.equal(byID.get(6).ok, true);
  assert.equal(replies.filter((reply) => reply.openProject).length, 2);
});

test('dispatcher serializes project writes, rejects overlap and releases the lock after errors', async (t) => {
  const dir = await temporary(t, 'write-lock');
  await writeFile(
    join(dir, 'projects.json'),
    JSON.stringify({ initialized: true, projects: [], settings: {}, progress: [] })
  );
  const dispatch = createDispatcher({ dir });
  await dispatch('boot');
  const first = dispatch('prefs', { wrap: true });
  await assert.rejects(dispatch('prefs', { wrap: false }), /操作正在进行/);
  assert.equal((await first).settings.wrap, true);
  await assert.rejects(dispatch('forget', { id: 'missing' }), /选择项目/);
  assert.equal((await dispatch('prefs', { wrap: false })).settings.wrap, false);
});
