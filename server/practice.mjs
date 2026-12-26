import { mkdir, mkdtemp, writeFile, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { git } from './git.mjs';

const original = `import { useEffect, useState } from 'react'
import { getStats } from '@/api/stats'
import { StatCard } from '@/components/StatCard'
import './dashboard.css'

type Period = 'week' | 'month'

export function Dashboard() {
  const [period, setPeriod] =
    useState<Period>('week')
  const [stats, setStats] = useState([])

  useEffect(() => {
    getStats(period).then(setStats)
  }, [period])

  return (
    <main className="dashboard">
      <h1>数据概览</h1>
      <section className="cards">
        {stats.map(item => (
          <StatCard key={item.id} {...item} />
        ))}
      </section>
    </main>
  )
}
`;
const updated = `import { useState } from 'react'
import { useStats } from '@/hooks/useStats'
import { StatCard } from '@/components/StatCard'
import { TrendCard } from '@/components/TrendCard'
import './dashboard.css'

type Period = 'week' | 'month' | 'year'

export function Dashboard() {
  const [period, setPeriod] =
    useState<Period>('month')
  const { stats, loading } = useStats(period)

  if (loading) {
    return <p>正在加载数据…</p>
  }

  return (
    <main className="dashboard">
      <h1>数据概览</h1>
      <TrendCard period={period} />
      <section className="cards">
        {stats.map(item => (
          <StatCard key={item.id} {...item} />
        ))}
      </section>
    </main>
  )
}
`;

export async function practice(base) {
  await mkdir(base, { recursive: true });
  const dir = await mkdtemp(join(base, 'practice-'));
  const root = join(dir, 'aurora-web');
  const remote = join(dir, 'origin.git');
  const hooks = join(dir, 'hooks');
  await Promise.all([root, remote, hooks].map((d) => mkdir(d)));
  const run = (...args) =>
    git(root, args, {
      env: { GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    });
  await run('init', '--bare', '-b', 'main', remote);
  await run('init', '-b', 'main');
  for (const [key, value] of Object.entries({
    'user.name': 'GitLeaf',
    'user.email': 'learner@example.test',
    'commit.gpgSign': 'false',
    'tag.gpgSign': 'false',
    'core.hooksPath': hooks,
    'core.autocrlf': 'false',
  }))
    await run('config', key, value);
  async function put(path, text) {
    const dest = join(root, path);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, text);
  }
  async function commit(title) {
    await run('add', '-A');
    await run('commit', '-m', title);
  }
  await put('README.md', '# Aurora Web\n\n数据看板 · GitLeaf 本地练习项目\n');
  await put('docs/overview.md', '# 旧版看板\n\n迁移后可删除此文档。\n');
  const pkg = (version) =>
    JSON.stringify(
      {
        name: 'aurora-web',
        private: true,
        version,
        scripts: { dev: 'vite', build: 'vite build' },
        dependencies: { react: '^19.0.0' },
      },
      null,
      2
    ) + '\n';
  await put('package.json', pkg('1.0.0'));
  await commit('初始化数据看板项目');
  await put(
    'src/components/StatCard.tsx',
    'type Props = { label: string, value: number }\n\nexport function StatCard({ label, value }: Props) {\n  return <article>{label} · {value}</article>\n}\n'
  );
  await put(
    'src/api/stats.ts',
    `export function getStats(period: string) {
  return fetch('/api/stats?period=' + period)
    .then(response => response.json())
}
`
  );
  await commit('新增统计卡片与数据接口');
  await put('src/pages/Dashboard.tsx', original);
  const css = '.dashboard {\n  padding: 24px;\n}\n\n.cards {\n  display: grid;\n  gap: 12px;\n}\n';
  await put('src/pages/dashboard.css', css);
  await commit('搭建数据概览页面');
  await run('tag', 'v1.0.0');
  await run('remote', 'add', 'origin', remote);
  await run('push', '-u', 'origin', 'main');
  await run('switch', '-c', 'feature/dashboard');
  const hook = `import { useEffect, useState } from 'react'
import { getStats } from '@/api/stats'

export function useStats(period: string) {
  const [stats, setStats] = useState([])

  useEffect(() => {
    getStats(period).then(setStats)
  }, [period])

  return { stats }
}
`;
  await put('src/hooks/useStats.ts', hook);
  await commit('提取可复用的统计数据 Hook');
  await run('push', '-u', 'origin', 'feature/dashboard');
  await put(
    'README.md',
    '# Aurora Web\n\n数据看板 · GitLeaf 本地练习项目\n\n## 功能\n- 按周期展示核心数据\n- 查看各项指标的变化趋势\n'
  );
  await commit('补充看板使用说明');
  await put('src/pages/Dashboard.tsx', updated);
  await put(
    'src/pages/dashboard.css',
    css
      .replace('12px', '16px')
      .replace('  display: grid;', '  display: grid;\n  grid-template-columns: repeat(3, 1fr);')
  );
  await put(
    'src/hooks/useStats.ts',
    hook
      .replace('  useEffect', '  const [loading, setLoading] = useState(true)\n\n  useEffect')
      .replace(
        '    getStats(period).then(setStats)',
        '    setLoading(true)\n    getStats(period)\n      .then(setStats)\n      .finally(() => setLoading(false))'
      )
      .replace('return { stats }', 'return { stats, loading }')
  );
  await put('package.json', pkg('1.1.0'));
  await put(
    'src/components/TrendCard.tsx',
    `type Props = { period: string }

export function TrendCard({ period }: Props) {
  return (
    <section className="trend">
      <h2>趋势分析</h2>
      <p>统计周期 · {period}</p>
    </section>
  )
}
`
  );
  await put(
    'src/utils/format.ts',
    `export function formatNumber(value: number) {
  return new Intl.NumberFormat('zh-CN').format(value)
}
`
  );
  await unlink(join(root, 'docs/overview.md'));
  await run('add', 'src/components/TrendCard.tsx', 'src/hooks/useStats.ts');
  return root;
}
