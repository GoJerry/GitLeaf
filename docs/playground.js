'use strict';

// The playground has no access to the desktop bridge or a real Git repository.
// Each array pairs a line before and after the change. A null line is absent.
(() => {
  const $ = (id) => document.getElementById(id);
  const files = {
    Dashboard: {
      name: 'Dashboard.tsx',
      path: 'src/pages',
      links: { useStats: 'useStats', TrendCard: 'TrendCard' },
      lines: [
        "import { useStats } from './useStats'",
        [null, "import TrendCard from './TrendCard'"],
        '',
        'export function Dashboard() {',
        ['  const range = "day"', '  const range = "week"'],
        ['  const data = useStats()', '  const data = useStats(range)'],
        '',
        '  return (',
        '    <main className="grid">',
        ['      <b>{data.total}</b>', '      <TrendCard data={data} />'],
        '    </main>',
        '  )',
        '}',
      ],
    },
    useStats: {
      name: 'useStats.ts',
      path: 'src/pages',
      links: { getStats: 'stats' },
      lines: [
        "import { getStats } from '../api/stats'",
        '',
        ['export function useStats() {', 'export function useStats(range = "day") {'],
        ['  const rows = getStats("day")', '  const rows = getStats(range)'],
        '  return {',
        '    total: rows.length,',
        [null, '    range,'],
        '  }',
        '}',
      ],
    },
    TrendCard: {
      name: 'TrendCard.tsx',
      path: 'src/pages',
      added: true,
      lines: [
        'type Stats = {',
        '  range: string; total: number',
        '}',
        'export default function TrendCard(',
        '  { data }: { data: Stats }',
        ') {',
        '  return (',
        '    <article className="card">',
        '      <span>{data.range}</span>',
        '      <strong>{data.total}</strong>',
        '    </article>',
        '  )',
        '}',
      ],
    },
    dashboard: {
      name: 'dashboard.css',
      path: 'src/styles',
      lines: [
        '.grid {',
        '  display: grid;',
        ['  gap: 8px;', '  gap: 16px;'],
        '}',
        '',
        [null, '.card {'],
        [null, '  border-radius: 12px;'],
        [null, '  padding: 20px;'],
        [null, '  background: #101829;'],
        [null, '}'],
      ],
    },
    stats: {
      name: 'stats.ts',
      path: 'src/api',
      source: true,
      lines: [
        "import { events } from './events'",
        '',
        'export function getStats(range: string) {',
        '  const days = range === "day" ? 1 : 7',
        '  const cutoff = Date.now() - days * 86400000',
        '  return events.filter(event => event.time > cutoff)',
        '}',
      ],
    },
  };
  const initial = Object.keys(files).filter((key) => !files[key].source);
  const messages = {
    start: [
      '勾选要暂存的文件，或点击代码中的 useStats 跳到定义。',
      'Check files to stage them, or click useStats in the code to open its definition.',
    ],
    select: [
      '已勾选的文件会一起提交，未选的改动会保留。',
      'Only the checked files will be committed. Other changes stay in the file list.',
    ],
    none: ['勾选至少一个文件，就能试一次提交。', 'Check at least one file to stage it for your first commit.'],
    jump: [
      '已跳到定义。用文件路径左侧的箭头返回刚才的代码。',
      'Definition opened. Use the arrow beside the path to return to the call.',
    ],
    done: [
      '提交成功。切到「提交历史」查看记录，或撤销本次提交。',
      'Committed. Open Commits to review the changes or undo the latest commit.',
    ],
    log: [
      '选择一条记录查看这次提交的文件。撤销只影响最近一次提交。',
      'Select a commit to review its files. Undo affects the latest commit only.',
    ],
    undone: [
      '已撤销最近一次提交。文件和暂存状态已恢复，可重新提交。',
      'Latest commit undone. Its changes are staged again.',
    ],
  };
  const escape = (value) =>
    value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const icon = (key) =>
    `<svg class="ico" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${key}"/></svg>`;
  let english = false;
  const t = (zh, en) => (english ? en : zh);
  let state;
  function reset() {
    state = {
      current: 'Dashboard',
      prev: [],
      next: [],
      staged: new Set(['Dashboard']),
      pending: [...initial],
      commits: [],
      log: false,
      selected: 0,
      draft: '',
      tip: 'start',
    };
    render();
  }
  function hint(key) {
    state.tip = key;
    $('hint').textContent = t(...messages[key]);
  }

  function colorize(text, file, links) {
    let cursor = 0,
      result = '';
    const tokens =
      /'[^']*'|"[^"]*"|\b(?:import|from|export|function|const|return|default|string)\b|[a-zA-Z_]\w*|\d+/g;
    for (const match of text.matchAll(tokens)) {
      const word = match[0];
      result += escape(text.slice(cursor, match.index));
      cursor = match.index + word.length;
      const target = links && file.links?.[word];
      if (target && !text.startsWith('import')) {
        result += `<button class="jump" data-jump="${target}" title="${t('跳转到定义', 'Go to definition')} · ${files[target].name}">${word}</button>`;
        continue;
      }
      const type = /^['"]/.test(word)
        ? 'str'
        : /^(import|from|export|function|const|return|default|string)$/.test(word)
          ? 'kw'
          : /^[A-Z]/.test(word) || text[cursor] === '('
            ? 'fn'
            : /^\d/.test(word)
              ? 'num'
              : '';
      result += type ? `<span class="${type}">${escape(word)}</span>` : escape(word);
    }
    return result + escape(text.slice(cursor));
  }
  function viewer() {
    const file = files[state.current];
    if (!file) return `<div class="empty">${icon('check')}${t('所有改动都已提交', 'All changes committed')}</div>`;
    let before = 0,
      after = 0,
      plus = 0,
      minus = 0;
    const line = (text, number, side, kind = '') =>
      `<div class="line ${side} ${kind}${text === null ? ' blank' : ''}"><span class="ln">${number || ''}</span><span class="sign">${kind === 'add' ? '+' : kind === 'del' ? '−' : ''}</span><code>${text ? colorize(text, file, side === 'right' && !state.log) : ''}</code></div>`;
    const rows = file.lines
      .map((row) => {
        const [oldText, newText] = file.added ? [null, row] : Array.isArray(row) ? row : [row, row];
        const changed = oldText !== newText;
        if (changed && oldText !== null) minus++;
        if (changed && newText !== null) plus++;
        const left = file.source
          ? ''
          : line(oldText, oldText !== null && ++before, 'left', changed && oldText !== null ? 'del' : '');
        return (
          left + line(newText, newText !== null && ++after, 'right', changed && newText !== null ? 'add' : '')
        );
      })
      .join('');
    const heading = file.source
      ? t('源文件', 'Source')
      : state.log
        ? t('提交后', 'After')
        : t('工作区', 'Working tree');
    return `<div class="viewer">
       <div class="filepath">
       ${state.log ? '' : `<button id="back" aria-label="${t('后退', 'Back')}" ${state.prev.length ? '' : 'disabled'}>${icon('prev')}</button><button id="forward" aria-label="${t('前进', 'Forward')}" ${state.next.length ? '' : 'disabled'}>${icon('next')}</button>`}
       <span class="path">${file.path}/<b>${file.name}</b></span>
       ${file.source ? '' : `<span class="plus">+${plus}</span><span class="minus">−${minus}</span>`}
       </div>
       <div class="codebox${file.source ? ' source' : ''}">
         ${file.source ? '' : `<div class="pane-title left">${state.log ? t('提交前', 'Before') : file.added ? t('新文件', 'New file') : t('上次提交 · HEAD', 'Last commit · HEAD')}</div>`}
         <div class="pane-title right">${heading}</div>
         ${rows}
       </div></div>`;
  }
  function list(keys, readonly) {
    return keys
      .map((key) => {
        const { name, added } = files[key];
        const status = added ? t('新增', 'Added') : t('修改', 'Modified');
        return `<div class="filerow${state.current === key ? ' active' : ''}">
       ${readonly ? '' : `<input type="checkbox" data-stage="${key}" aria-label="${t('暂存', 'Stage')} ${name}" ${state.staged.has(key) ? 'checked' : ''}>`}
       <button data-file="${key}" aria-pressed="${state.current === key}"><span>${name}</span>
        <small class="${added ? 'added' : 'modified'}" title="${status}">${added ? 'A' : 'M'}<span> · ${status}</span></small>
       </button></div>`;
      })
      .join('');
  }
  function changes() {
    return `<div class="sidebar">
      <label class="list-label"><input id="selectAll" type="checkbox">${t('全部变更', 'All changes')} <span id="selection"></span></label>
      <div class="filelist">${list(state.pending, false)}</div>
      <div class="composer">
        <input id="message" maxlength="72" autocomplete="off" aria-label="${t('提交说明', 'Commit message')}" placeholder="${t('提交说明（可选）', 'Commit message (optional)')}">
        <button id="commit">${icon('check')}<span id="commitLabel"></span></button>
      </div></div>${viewer()}`;
  }
  function historyView() {
    if (!state.commits.length)
      return `<div class="empty wide">${t('还没有提交。去「变更」勾选文件试一试。', 'No commits yet. Stage a file in Changes to get started.')}<button id="toChanges">${t('查看变更', 'View changes')}</button></div>`;
    const entries = state.commits
      .map(
        ({ message }, i) =>
          `<button data-entry="${i}" aria-pressed="${state.selected === i}"><small>#${state.commits.length - i}</small><span>${escape(message)}</span></button>`
      )
      .join('');
    return `<div class="sidebar">
      <div class="entries">${entries}</div><div class="list-label">${t('本次提交', 'Files in this commit')}</div>
      <div class="filelist">${list(state.commits[state.selected].keys, true)}</div>
    </div>${viewer()}`;
  }
  function refreshSelection() {
    const n = state.staged.size;
    const all = $('selectAll');
    all.disabled = state.pending.length === 0;
    all.checked = n > 0 && n === state.pending.length;
    all.indeterminate = n > 0 && !all.checked;
    $('commit').disabled = !n;
    $('selection').textContent = t(`已暂存 ${n}`, `${n} staged`);
    $('commitLabel').textContent = t(`提交 (${n})`, `Commit (${n})`);
  }
  function render() {
    $('changedCount').textContent = state.pending.length;
    $('commitCount').textContent = state.commits.length;
    $('changes').setAttribute('aria-pressed', String(!state.log));
    $('history').setAttribute('aria-pressed', String(state.log));
    $('undo').hidden = !state.commits.length;
    $('starPrompt').hidden = !state.commits.length;
    $('sim').innerHTML = state.log ? historyView() : changes();
    if (!state.log) {
      $('message').value = state.draft;
      $('message').disabled = !state.pending.length;
      refreshSelection();
    }
    hint(state.tip);
  }
  function switchView(log, tip, index = 0) {
    state.log = log;
    state.selected = index;
    state.current = log ? state.commits[index]?.keys[0] : state.pending[0];
    state.prev = [];
    state.next = [];
    state.tip = tip;
    render();
  }
  function commit() {
    const keys = state.pending.filter((key) => state.staged.has(key));
    if (!keys.length) return;
    const message = state.draft.trim() || t('更新仪表盘', 'Update dashboard');
    state.commits.unshift({ keys, message });
    state.pending = state.pending.filter((key) => !state.staged.has(key));
    state.staged.clear();
    state.draft = '';
    switchView(false, 'done');
  }
  $('undo').onclick = () => {
    const last = state.commits.shift();
    if (!last) return;
    for (const key of last.keys) state.staged.add(key);
    state.pending = initial.filter((key) => state.pending.includes(key) || last.keys.includes(key));
    if (!state.draft) state.draft = last.message;
    switchView(false, 'undone');
  };
  $('sim').onchange = ({ target }) => {
    if (target.id === 'selectAll') {
      state.staged = new Set(target.checked ? state.pending : []);
      for (const box of document.querySelectorAll('[data-stage]')) box.checked = target.checked;
    } else if (target.dataset.stage) {
      if (target.checked) state.staged.add(target.dataset.stage);
      else state.staged.delete(target.dataset.stage);
    } else return;
    refreshSelection();
    hint(state.staged.size ? 'select' : 'none');
  };
  $('sim').oninput = ({ target }) => {
    if (target.id === 'message') state.draft = target.value;
  };
  $('sim').onclick = ({ target }) => {
    const btn = target.closest('button');
    if (!btn) return;
    const { file, jump, entry } = btn.dataset;
    if (btn.id === 'commit') return commit();
    if (btn.id === 'toChanges') return $('changes').click();
    if (entry !== undefined) return switchView(true, 'log', Number(entry));
    if (btn.id === 'back' || btn.id === 'forward') {
      const [from, to] = btn.id === 'back' ? [state.prev, state.next] : [state.next, state.prev];
      if (!from.length) return;
      to.push(state.current);
      state.current = from.pop();
    } else if (file || jump) {
      if (state.current === (file || jump)) return;
      if (!state.log) state.prev.push(state.current);
      state.next = [];
      state.current = file || jump;
    } else return;
    state.tip = state.log ? 'log' : jump ? 'jump' : state.staged.size ? 'select' : 'none';
    render();
    const focus = file ? document.querySelector('[data-file][aria-pressed="true"]') : $(jump ? 'back' : btn.id);
    focus?.focus({ preventScroll: true });
  };
  $('history').onclick = () => {
    if (!state.log) switchView(true, 'log');
  };
  $('changes').onclick = () => {
    if (state.log) switchView(false, 'select');
  };
  $('reset').onclick = reset;
  window.GitLeafDemo = {
    setLanguage(en) {
      english = en;
      if (state) render();
      else reset();
    },
  };
})();
