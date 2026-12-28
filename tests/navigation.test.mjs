import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { temporary } from './environment.mjs';
import { git } from '../server/git.mjs';
import { browse, createCodeBrowser } from '../server/browse.mjs';
import { definitions } from '../server/symbols.mjs';

async function fixture(t) {
  const root = await temporary(t, 'navigation');
  const run = (...args) => git(root, ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args]);
  await run('init', '-q', '-b', 'main', '--template=');
  await run('config', 'core.autocrlf', 'false');
  const put = async (path, contents) => {
    const file = join(root, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, contents);
  };
  const search = (query, params) => browse(root, 'search', { query, ...params });
  const jump = (path, name, line, params) =>
    browse(root, 'definitions', { path, name, line, quick: true, ...params });
  return { root, run, put, search, jump };
}

test('project search respects the exact snapshot, Unicode columns, literal input and file masks', async (t) => {
  const { put, run, search } = await fixture(t);
  const path = 'src/中文 [1].py';
  await put('.gitignore', '*.private\n');
  await put('keys.private', '加载');
  await put(path, 'def 加载(): pass\n');
  await put('n.bin', Buffer.from('加载\0'));
  await put('invalid.txt', Buffer.concat([Buffer.from('加载\n'), Buffer.of(255)]));
  await run('add', '-A');
  await run('commit', '-qm', 'initial');
  const rev = (await run('rev-parse', 'HEAD')).trim();
  await put(path, '# 注释\r\ndef 加载(): pass\r\n');
  await run('add', '-A');
  await put(path, '\ufeff# 💡\r\n\r\n# 💡加载() 加载() 重新加载()\r\ndef 加载(): pass\r\n');
  await put('-new.js', 'const 加载 = () => 0\n// -n [a].* $1\n');
  for (const [version, line] of [
    [rev, 1],
    ['index', 2],
    ['', 4],
  ]) {
    const symbols = await search('加载', { mode: 'symbol', rev: version, filter: 'src/*.py,*.ts' });
    assert.deepEqual(
      symbols.matches.map((hit) => [hit.path, hit.line, hit.column]),
      [[path, line, 5]]
    );
    assert.equal(symbols.files, 1);
  }
  const exact = await search('加载', { whole: true });
  assert.deepEqual(
    exact.matches.filter((h) => h.path === path).map((h) => [h.line, h.column]),
    [
      [3, 5],
      [3, 10],
      [4, 5],
    ]
  );
  assert.equal(exact.files, 2);
  assert.ok(exact.skipped >= 1);
  for (const item of exact.matches)
    assert.equal(item.preview.slice(item.start, item.start + item.length), '加载');
  assert.equal((await search('-n [a].* $1')).matches[0].path, '-new.js');
  assert.equal((await search('加载', { filter: 'src/' })).matches.length, 4);
  assert.equal((await search('加载', { filter: '*.js' })).matches.length, 1);
  assert.equal((await search('加载', { filter: '*.java' })).matches.length, 0);
  assert.equal((await search('加载', { filter: '**/中文 [1].py' })).matches.length, 4);
  for (const query of [null, '', '   ', 'x\n--help', 'x\0y', 'x'.repeat(257)])
    await assert.rejects(search(query), /搜索内容/);
  await assert.rejects(search('abc', { rev: 'HEAD' }), /无效/);
  await assert.rejects(search('abc', { mode: 'shell' }), /选项/);
  await assert.rejects(search('abc', { filter: ['*'] }), /筛选/);
});

test('search handles case, whole words, large files, UI-safe limits and cancellation', async (t) => {
  const { put, search, root } = await fixture(t);
  await put('example.ts', 'log(); LOG(); logger(); $log(); log_2(); log你好();\n');
  await put('very-big.ts', 'log();' + 'x'.repeat(2097152));
  assert.equal((await search('log', { sensitive: true, whole: true })).matches.length, 1);
  assert.equal((await search('log', { whole: true })).matches.length, 2);
  const all = await search('log');
  assert.equal(all.matches.length, 6);
  assert.equal(all.skipped, 1);
  await put('many.ts', '<img src=x>amount\n'.repeat(600));
  const many = await search('amount');
  assert.equal(many.matches.length, 500);
  assert.ok(many.truncated);
  const ctrl = new AbortController();
  ctrl.abort();
  await assert.rejects(browse(root, 'search', { query: 'log' }, { signal: ctrl.signal }), {
    name: 'AbortError',
  });
});

test('quick jumps distinguish receivers on one line, aliases, re-exports and self methods', async (t) => {
  const { put, jump } = await fixture(t);
  const line = 'left.run(); right.run()';
  await put(
    'view.py',
    ['from handlers import Left, Right as Remote', 'left = Left()', 'right = Remote()', line].join('\n')
  );
  await put(
    'handlers.py',
    [
      'class Left:',
      '    def run(self): pass',
      'class Right:',
      '    def run(self): pass',
      '    def call(self): self.run()',
    ].join('\n')
  );
  await put('namesake.py', 'def run(): pass\n');
  for (const [column, expected] of [
    [line.indexOf('run') + 1, 2],
    [line.lastIndexOf('run') + 1, 4],
  ]) {
    const result = await jump('view.py', 'run', 4, { column });
    assert.deepEqual(
      result.matches.map((m) => [m.path, m.line]),
      [['handlers.py', expected]]
    );
    assert.equal(result.document.path, 'handlers.py');
    assert.equal(result.document.symbols.length, 5);
  }
  const self = await jump('handlers.py', 'run', 5);
  assert.deepEqual(
    self.matches.map((m) => m.line),
    [4]
  );
  await put('src/home.ts', "import { call as start } from './api'\nstart()\n");
  await put('src/api/index.ts', "export { send as call } from './request'\n");
  await put('src/api/request.ts', 'export function send() {}\n');
  await put('src/other.ts', 'export function start() {}');
  const renamed = await jump('src/home.ts', 'start', 2);
  assert.deepEqual(
    renamed.matches.map((m) => m.name),
    ['send']
  );
  assert.equal(renamed.document.path, 'src/api/request.ts');
  await put('src/client.ts', 'go()');
  await put('src/one.ts', 'function go() {}');
  await put('src/two.ts', 'function go() {}');
  const ambiguous = await jump('src/client.ts', 'go', 1);
  assert.equal(ambiguous.matches.length, 2);
  assert.equal(ambiguous.document, undefined);
});

test('a tracked tree authorizes fast reads only for its root and unchanged index', async (t) => {
  const { root, put, run } = await fixture(t);
  await put('app.ts', "import { run } from './api'\nrun()");
  await put('api.ts', 'export function run() { return 1 }');
  await run('add', '-A');
  let checks = 0;
  const browser = createCodeBrowser({
    find: () => ({ root }),
    root: async () => {
      checks++;
      return root;
    },
  });
  const read = (kind, data) => browser.read(kind, { id: 'test', ...data });
  await read('tree');
  assert.equal((await read('source', { path: 'api.ts' })).text.includes('return 1'), true);
  await put('api.ts', '\nexport function run() { return 2 }');
  const result = await read('definitions', { path: 'app.ts', name: 'run', line: 2, quick: true });
  assert.equal(result.matches[0].line, 2);
  assert.match(result.document.text, /return 2/);
  assert.equal(checks, 1);
  await put('local.py', 'private');
  await read('tree');
  await put('.gitignore', 'local.py\napi.ts\n');
  await assert.rejects(read('source', { path: 'local.py' }), /忽略/);
  assert.equal(checks, 3);
  await run('add', 'api.ts');
  await run('rm', '--cached', 'api.ts');
  await assert.rejects(read('source', { path: 'api.ts' }), /忽略/);
  assert.equal(checks, 4);
  await unlink(join(root, 'app.ts'));
  await assert.rejects(read('source', { path: 'app.ts' }), /没有此文件/);
});

test('fallback finds declarations beyond the first 1024 paths without reading unrelated files', async (t) => {
  const { root, put } = await fixture(t);
  await put('a.py', 'far_away()');
  await put('z/last.py', 'def far_away(): pass');
  const files = ['a.py', ...Array.from({ length: 2400 }, (_, i) => 'd/' + i + '.py'), 'z/last.py'];
  const read = [];
  const located = await definitions(
    root,
    { path: 'a.py', name: 'far_away', line: 1, quick: true },
    {
      list: async () => files,
      read: async (file) => {
        read.push(file);
        return file === 'a.py' ? 'far_away()' : 'def far_away(): pass';
      },
    }
  );
  assert.equal(located.matches[0]?.path, 'z/last.py');
  assert.deepEqual(read, ['a.py', 'z/last.py']);
});

test('local navigation distinguishes a parameter, nearby variables, constants and module paths', async (t) => {
  const { put, jump } = await fixture(t);
  await put(
    'service.py',
    'def first(key):\n    found = key\n    return found\n\ndef second(found):\n    return found'
  );
  assert.equal((await jump('service.py', 'key', 2)).matches[0].line, 1);
  assert.equal((await jump('service.py', 'found', 3)).matches[0].line, 2);
  assert.equal((await jump('service.py', 'found', 6)).matches[0].line, 5);
  await put('main.py', 'import service as api\napi.first()');
  assert.equal((await jump('main.py', 'api', 2)).matches[0].path, 'service.py');
  await put('src/const.ts', 'export const TIMEOUT = 2000;\n');
  await put(
    'src/call.ts',
    [
      "import { TIMEOUT } from './const';",
      'const age = 1;',
      'function call(input: string) {',
      '  const age = TIMEOUT;',
      '  return input + age;',
      '}',
      'export const total = age + 10;',
      "const note = './const';",
    ].join('\n')
  );
  const resolve = (name, line) => jump('src/call.ts', name, line);
  assert.equal((await resolve('age', 5)).matches[0].line, 4);
  assert.equal((await resolve('input', 5)).matches[0].line, 3);
  assert.equal((await resolve('age', 7)).matches[0].line, 2);
  assert.equal((await resolve('TIMEOUT', 4)).matches[0].path, 'src/const.ts');
  const link = (line, column) => jump('src/call.ts', '_', line, { column, moduleLink: true });
  assert.equal((await link(1, 25)).matches[0].path, 'src/const.ts');
  assert.deepEqual((await link(8, 14)).matches, []);
});

test('a frequent Python call still jumps to a declaration after the candidate budget', async (t) => {
  const { put, jump } = await fixture(t);
  await put('main.py', 'process_event()');
  await Promise.all(Array.from({ length: 110 }, (_, i) => put('caller_' + i + '.py', 'process_event()')));
  await put('z/service.py', 'async def process_event(): pass');
  const resolved = await jump('main.py', 'process_event', 1);
  assert.deepEqual(
    resolved.matches.map((s) => s.path),
    ['z/service.py']
  );
  assert.ok(resolved.truncated);
  assert.equal(resolved.document.path, 'z/service.py');
});
