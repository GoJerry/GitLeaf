import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { temporary } from './environment.mjs';
import { git } from '../server/git.mjs';
import { definitions, symbols } from '../server/symbols.mjs';
import { browse } from '../server/browse.mjs';

async function fixture(t) {
  const root = await temporary(t, 'symbols');
  async function put(path, text) {
    const file = join(root, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
  }
  const run = (...args) =>
    git(root, [
      '-c',
      'user.name=GitLeaf',
      '-c',
      'user.email=tests@example.test',
      '-c',
      'commit.gpgSign=false',
      '-c',
      'core.hooksPath=' + join(root, '.git', 'empty-hooks'),
      ...args,
    ]);
  await run('init', '-q', '-b', 'main', '--template=');
  await run('config', 'core.autocrlf', 'false');
  const find = (path, name, line, rev = '') => browse(root, 'definitions', { path, name, line, rev });
  return { root, run, put, find };
}

test('Python outlines skip strings and comments and preserve UTF-16 and multiline coordinates', () => {
  const code = [
    '# def fake():',
    '"""',
    'class NotAClass:',
    '"""',
    'class 服务:',
    '    @staticmethod',
    '    async def 请求(',
    '        参数,',
    '    ):',
    '        def callback(x): return x',
    '        return callback(参数)',
    '    def run(self): self.请求()',
    'def task(): return "def string():"',
    'double = lambda x: x * 2',
  ].join('\r\n');
  const found = symbols('pkg/服务.py', code);
  assert.deepEqual(
    found.map((s) => [s.name, s.line, s.column, s.kind]),
    [
      ['服务', 5, 7, 'class'],
      ['请求', 7, 15, 'method'],
      ['callback', 10, 13, 'function'],
      ['run', 12, 9, 'method'],
      ['task', 13, 5, 'function'],
      ['double', 14, 1, 'function'],
    ]
  );
  assert.ok(found[1].signature.includes('参数'));
  for (const { line, column, name } of found) {
    assert.ok(
      code
        .split('\n')
        [line - 1].slice(column - 1)
        .startsWith(name)
    );
  }
});

test('Vue script, TSX, typed arrows, generics and methods ignore calls, markup and comments', () => {
  const script = [
    '/* function fake() {} */',
    'export async function load<T>(x: T) { return prepare(x) }',
    'const useStats = async <T,>(data: T): Promise<T> => data',
    'const 页面: React.FC<Props> = (props) => <Chart />',
    'const $helper = x => x + 1',
    'class State { render(value: number): string { return format(value) } }',
    'const obj = { setData(v) { if (check(v)) { this.value = v } } }',
    '// function no() {}',
    'const msg = "function nope() {}"',
    'const t = \x60function nope() {}\x60',
    '/* 😀 */ function 🚥invalid() {}',
  ].join('\n');
  for (const [path, text] of [
    ['Page.tsx', script],
    [
      'Page.vue',
      '<template>function NotCode() {}</template>\n<script setup lang="ts">\n' + script + '\n</script>',
    ],
  ]) {
    const found = symbols(path, text);
    assert.deepEqual(
      found.map((s) => s.name),
      ['load', 'useStats', '页面', '$helper', 'State', 'render', 'setData']
    );
    for (const { line, column, name } of found)
      assert.ok(
        text
          .split('\n')
          [line - 1].slice(column - 1)
          .startsWith(name)
      );
  }
  const emoji = '/* 😀 */ function 好() {}';
  assert.equal(symbols('demo.js', emoji)[0].column, emoji.indexOf('好') + 1);
  assert.deepEqual(symbols('readme.md', script), []);
  assert.equal(symbols('demo.tsx', '// header\rexport default () => <div />')[0].line, 2);
});

test('typed languages distinguish declarations from common calls and control flow', () => {
  const samples = {
    java: [
      'public class Api { public int get(int id) throws Error { if (valid(id)) { return load(id); } } }',
      ['Api', 'get'],
    ],
    go: [
      'type Server struct {}\nfunc (s *Server) Fetch(x string) {}\nfunc Main[T any](x T) {}',
      ['Server', 'Fetch', 'Main'],
    ],
    rs: [
      "struct App {}\nimpl App { pub async fn fetch<'a>(&'a self) {} }\nfn main() {}",
      ['App', 'fetch', 'main'],
    ],
    c: ['int sum(int a, int b) { return a+b; }\nint main(void) { return sum(1, 2); }', ['sum', 'main']],
    cpp: ['class Api { int test() const { return 1; } };\nvoid Api::doWork() {}', ['Api', 'test', 'doWork']],
    php: ['<?php class Api { public function &load($x) {} }\nfunction test() {}', ['Api', 'load', 'test']],
  };
  for (const [ext, [code, names]] of Object.entries(samples)) {
    assert.deepEqual(
      symbols('demo.' + ext, code).map((s) => s.name),
      names,
      ext
    );
  }
});

test('self methods, async functions, aliases, packages and relative Python imports rank ahead of namesakes', async (t) => {
  const { put, find } = await fixture(t);
  const path = 'src/pkg/views/detail.py';
  await put(
    path,
    [
      'from pkg.services import (',
      '    加载 as 查询,',
      ')',
      'from ..helpers import render',
      'import pkg.utilities as tools',
      'class Nearby:',
      '    def save(self): pass',
      'class Detail:',
      '    async def display(self):',
      '        self.save()',
      '        await 查询()',
      '        render()',
      '        tools.convert()',
      '    def save(self): pass',
    ].join('\n')
  );
  await put('src/pkg/services.py', 'async def 加载(): pass\n');
  await put('src/pkg/helpers.py', 'def render(): pass\n');
  await put('src/pkg/utilities/__init__.py', 'def convert(): pass\n');
  await put('other.py', 'def save(): pass\ndef render(): pass\ndef 查询(): pass\ndef convert(): pass');
  await put('.gitignore', 'secret.py\n');
  await put('secret.py', 'def render(): pass');
  const saved = await find(path, 'save', 10);
  assert.deepEqual(
    saved.matches.map((s) => [s.path, s.line]),
    [
      [path, 14],
      [path, 7],
      ['other.py', 1],
    ]
  );
  assert.equal(saved.truncated, false);
  const alias = await find(path, '查询', 11);
  assert.equal(alias.matches[0].name, '加载');
  assert.equal(alias.matches[0].path, 'src/pkg/services.py');
  const same = await find(path, 'render', 12);
  assert.deepEqual(
    same.matches.map((s) => s.path),
    ['src/pkg/helpers.py', 'other.py']
  );
  assert.equal((await find(path, 'convert', 13)).matches[0].path, 'src/pkg/utilities/__init__.py');
});

test('Dashboard hooks, JS export/import aliases and default exports jump to the source identifier', async (t) => {
  const { put, find } = await fixture(t);
  const path = 'src/pages/Dashboard.tsx';
  await put(
    path,
    [
      "import { useStats } from '@/hooks/useStats'",
      "import { getStats as fetchStats } from '@/api/stats'",
      "import Board from '../components/Chart'",
      "import { create as prepare } from './tools'",
      "import Action from './action'",
      "const handler = require('./handler')",
      'export function Dashboard() { return useStats(fetchStats(), Board, prepare(), Action, handler()) }',
    ].join('\n')
  );
  await put(
    'src/hooks/useStats.ts',
    "import { getStats } from '@/api/stats'\nexport function useStats() { return getStats() }"
  );
  await put('src/api/stats.ts', 'export async function getStats() { return [] }');
  await put('src/components/Chart.tsx', 'export default function TrendChart() { return null }');
  await put('src/pages/tools/index.ts', 'const build = () => 42\nexport { build as create }');
  await put('src/pages/action.tsx', 'export default () => <button />');
  await put('src/pages/handler.cjs', 'function handleClick() {}\nmodule.exports = handleClick');
  await put('src/pages/a.ts', 'const getStats = () => []\nconst useStats = () => null');
  assert.equal((await find(path, 'useStats', 7)).matches[0].path, 'src/hooks/useStats.ts');
  assert.equal((await find('src/hooks/useStats.ts', 'getStats', 2)).matches[0].path, 'src/api/stats.ts');
  assert.equal((await find(path, 'fetchStats', 7)).matches[0].name, 'getStats');
  assert.equal((await find(path, 'Board', 7)).matches[0].name, 'TrendChart');
  assert.equal((await find(path, 'prepare', 7)).matches[0].name, 'build');
  assert.equal((await find(path, 'Action', 7)).matches[0].path, 'src/pages/action.tsx');
  assert.equal((await find(path, 'handler', 7)).matches[0].name, 'handleClick');
});

test('fallback search reads the exact worktree, staged or historical version and respects literal paths', async (t) => {
  const { root, put, run, find } = await fixture(t);
  const path = 'client.py',
    target = '-中文 [abc].py';
  await put(path, '任务()');
  await put(target, 'def 任务(): pass');
  await run('add', '-A');
  await run('commit', '-qm', 'first');
  const rev = (await run('rev-parse', 'HEAD')).trim();
  await put(target, '\nasync def 任务(): pass');
  await run('add', '-A');
  await put(target, '\n\nasync def 任务(): pass');
  for (const [snapshot, expected] of [
    [rev, 1],
    ['index', 2],
    ['', 3],
  ]) {
    const result = await find(path, '任务', 1, snapshot);
    assert.deepEqual(
      result.matches.map((m) => [m.path, m.line]),
      [[target, expected]]
    );
  }
  await assert.rejects(find(path, '--help', 1));
  await assert.rejects(find(path, '任务', 1, 'HEAD:../x'));
  await assert.rejects(find('../client.py', '任务', 1));
  const read = (file) => readFile(join(root, file), 'utf8');
  const restricted = await definitions(
    root,
    { path, name: '任务', line: 1 },
    { read, list: async () => [path] }
  );
  assert.deepEqual(restricted, { matches: [], truncated: false });
});

test('large sibling lists, repeated names and unreadable files have explicit search limits', async (t) => {
  const { root, put } = await fixture(t);
  const path = 'app.ts',
    files = [
      path,
      'very-big.ts',
      'other.ts',
      ...Array.from({ length: 1100 }, (_, i) => 'nested/module' + i + '.ts'),
    ];
  await put(path, "import { run } from './very-big'\nrun()");
  await put('other.ts', 'export function run() {}\n'.repeat(50));
  const opened = [];
  const result = await definitions(
    root,
    { path, name: 'run', line: 2 },
    {
      list: async () => files,
      read: async (file) => {
        opened.push(file);
        if (file === 'very-big.ts') throw Error('too large');
        return readFile(join(root, file), 'utf8');
      },
    }
  );
  assert.equal(result.truncated, true);
  assert.equal(result.matches.length, 32);
  assert.deepEqual(opened, [path, 'very-big.ts', 'other.ts']);
});
