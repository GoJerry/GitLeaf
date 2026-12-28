import { $, $$, esc, base, dir, fileIcon, btn, ib, icon, friendly, showError } from './ui.js';
import { primaryKey } from './keys.js';
import { request } from './state.js';
import { versionLabel } from './code-tabs.js';

const defaults = () => ({ query: '', filter: '', sensitive: false, whole: false });
let mode = 'files',
  rev = '',
  options = { text: defaults(), symbol: defaults() };
let open,
  timer,
  pending,
  result,
  cursor = -1,
  limit = 100,
  jumpWhenReady = false;

export function stopSearch(reset = false) {
  clearTimeout(timer);
  timer = null;
  pending?.abort();
  pending = null;
  jumpWhenReady = false;
  if (reset) {
    mode = 'files';
    options = { text: defaults(), symbol: defaults() };
    result = null;
    cursor = -1;
  }
}

export function modeButtons() {
  return `<div class="browse-modes" role="group" aria-label="搜索范围">
    ${btn('scope-files', '文件', 'folder-tree', '查找文件或路径  ' + primaryKey + ' + P')}
    ${btn('scope-text', '搜索代码', 'search', '在项目中搜索代码  ' + primaryKey + ' + Shift + F')}
    ${btn('scope-symbol', '符号', 'list-tree', '搜索项目中的函数和类型  ' + primaryKey + ' + T')}
    </div>`;
}

export function mountSearch(version, onOpen) {
  stopSearch();
  rev = version;
  open = onOpen;
  result = null;
  cursor = -1;
  showSearch(mode, null, false);
}

export function showSearch(next, preset, focus = true) {
  const area = $('#project-find');
  if (!area) return;
  const files = next === 'files';
  if (next !== mode || preset) {
    stopSearch();
    result = null;
    cursor = -1;
  }
  mode = next;
  for (const b of $$('.browse-modes button')) {
    const active = b.dataset.act === 'scope-' + mode;
    b.classList.toggle('selected', active);
    b.setAttribute('aria-pressed', active);
  }
  $('#file-filter').hidden = $('#tree-files').hidden = !files;
  area.hidden = files;
  if (focus) $('#main').classList.remove('file-open');
  if (files) {
    if (focus) {
      $('#tree-input').focus();
      $('#tree-input').select();
    }
    return;
  }
  if (preset) options[mode] = { ...defaults(), ...preset };
  const opt = options[mode];
  const title = mode === 'symbol' ? '搜索函数、方法或类型' : '搜索项目代码';
  area.innerHTML = `<div class="tree-filter query-box">
    <input type="search" id="project-query" aria-label="${title}" placeholder="${title}" maxlength="256" spellcheck="false" autocomplete="off">
    ${btn('query-case', 'Aa', '', '区分大小写', 'case-toggle', `aria-pressed="${opt.sensitive}"`)}
    ${btn('query-word', '<u>ab</u>', '', '全字匹配', 'case-toggle', `aria-pressed="${opt.whole}"`)}
    ${ib('query-path', 'list-filter', '筛选文件名或目录', 'path-toggle', `aria-pressed="${!!opt.filter}"`)}
  </div>
  <input id="project-path" type="search" maxlength="300" placeholder="目录或文件，例如 src/ 或 *.py,*.ts" aria-label="筛选文件名或目录" spellcheck="false" ${opt.filter ? '' : 'hidden'}>
  <div class="query-summary"><span id="project-summary" role="status" class="ell"></span>
    <i class="grow"></i>${ib('query-up', 'arrow-up', '上一处  Shift + F4')}${ib('query-down', 'arrow-down', '下一处  F4')}</div>
  <div id="project-results"></div>`;
  const input = $('#project-query'),
    filter = $('#project-path');
  input.value = opt.query;
  filter.value = opt.filter;
  const changed = (e) => {
    if (e.isComposing) return;
    opt.query = input.value;
    opt.filter = filter.value;
    schedule();
  };
  for (const field of [input, filter]) {
    field.oninput = field.oncompositionend = changed;
    field.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        if (timer || pending) {
          jumpWhenReady = true;
          if (timer) run();
        } else choose(cursor < 0 ? 0 : cursor);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        move(e.key === 'ArrowDown' ? 1 : -1, false);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        showSearch('files');
      }
    };
  }
  if (focus) {
    input.focus();
    input.select();
  }
  if (result) render();
  else schedule(true);
}

function status(message, hint = '') {
  const summary = $('#project-summary');
  if (!summary) return;
  summary.textContent = message;
  summary.title = message;
  for (const b of $$('.query-summary button')) b.disabled = !result?.matches.length;
  if (hint) $('#project-results').innerHTML = `<div class="query-help">${esc(hint)}</div>`;
}
function schedule(now = false) {
  stopSearch();
  result = null;
  cursor = -1;
  limit = 100;
  if (!options[mode].query.trim()) {
    status(
      versionLabel(rev) + ' · 全项目',
      mode === 'symbol'
        ? '按名称查找函数或类型。选中结果，按 Enter 跳到定义。'
        : '输入要查找的文字，点击结果跳到对应代码。按 F4 查看下一处。'
    );
    return;
  }
  status('正在搜索…', '正在搜索' + versionLabel(rev) + '中的文件…');
  if (now) run();
  else timer = setTimeout(run, 230);
}
async function run() {
  clearTimeout(timer);
  timer = null;
  const ctrl = (pending = new AbortController());
  try {
    const data = await request('search', { ...options[mode], rev, mode }, ctrl.signal);
    if (ctrl.signal.aborted || !$('#project-results')) return;
    result = data;
    render();
    if (jumpWhenReady) choose(0);
  } catch (error) {
    if (!ctrl.signal.aborted) status('搜索未完成', friendly(error));
  } finally {
    if (pending === ctrl) {
      pending = null;
      jumpWhenReady = false;
    }
  }
}

function render() {
  const { matches, files, truncated, skipped } = result;
  const area = $('#project-results');
  const info = matches.length + (truncated ? '+' : '') + ' 处 · ' + files + ' 个文件';
  status(versionLabel(rev) + ' · ' + info);
  const groups = new Map();
  for (const [i, item] of matches.slice(0, limit).entries()) {
    if (!groups.has(item.path)) groups.set(item.path, []);
    const { line, preview, start, length, kind } = item;
    const left = preview.slice(0, start).trimStart();
    const right = preview.slice(start + length);
    const html =
      '<span class="hit-before"><bdi dir="ltr">' +
      esc(left) +
      '</bdi></span>' +
      '<mark>' +
      esc(preview.slice(start, start + length)) +
      '</mark><span class="hit-after">' +
      esc(right) +
      '</span>';
    groups
      .get(item.path)
      .push(
        btn(
          'query-hit',
          `<small>${line}</small>${kind ? '<span class="sym-kind func">ƒ</span>' : ''}<span class="hit-text">${html}</span>`,
          '',
          item.path + ' · 第 ' + line + ' 行\n' + preview,
          'query-row' + (i === cursor ? ' selected' : ''),
          `data-i="${i}"`
        )
      );
  }
  const old = area.scrollTop;
  const note = (msg) => `<div class="query-help">${esc(msg)}</div>`;
  area.innerHTML =
    [...groups]
      .map(
        ([path, rows]) =>
          `<details open><summary title="${esc(path)}">${icon('chevron-right', 13)}${fileIcon(path)}
      <b class="ell">${esc(base(path))}</b><small class="ell">${esc(dir(path))}</small></summary>${rows.join('')}</details>`
      )
      .join('') +
    (limit < matches.length ? btn('query-more', '加载更多', 'chevron-down', '', 'link query-more') : '') +
    (!matches.length ? note('未找到匹配项，请检查关键词或文件筛选条件。') : '') +
    (truncated ? note('已达到搜索上限，请缩小搜索范围。') : '') +
    (skipped ? note(`跳过 ${skipped} 个过大或无法读取的文件。`) : '');
  area.scrollTop = old;
}

function choose(index, jump = true) {
  const hit = result?.matches[index];
  if (!hit) return;
  cursor = index;
  if (index >= limit) {
    limit = index + 100;
    render();
  }
  const row = $('#project-results [data-i="' + index + '"]');
  if (!row) return;
  $('.query-row.selected')?.classList.remove('selected');
  row.classList.add('selected');
  row.closest('details').open = true;
  row.scrollIntoView({ block: 'nearest' });
  if (jump)
    open({ path: hit.path, rev, line: hit.line, column: hit.column, length: hit.length }).catch(showError);
}
export function move(delta, jump = true) {
  const n = result?.matches.length;
  if (mode !== 'files' && n) choose(cursor < 0 ? (delta > 0 ? 0 : n - 1) : (cursor + delta + n) % n, jump);
}

export function searchAction(act, el) {
  if (act.startsWith('scope-')) return showSearch(act.slice(6));
  const opt = options[mode];
  switch (act) {
    case 'query-hit':
      return choose(Number(el.dataset.i));
    case 'query-up':
      return move(-1);
    case 'query-down':
      return move(1);
    case 'query-more':
      limit += 100;
      return render();
    case 'query-path': {
      const input = $('#project-path');
      input.hidden = !input.hidden;
      el.setAttribute('aria-pressed', !input.hidden);
      if (!input.hidden) input.focus();
      else if (opt.filter) {
        input.value = opt.filter = '';
        schedule(true);
      }
      return;
    }
    case 'query-case':
    case 'query-word': {
      const key = act === 'query-case' ? 'sensitive' : 'whole';
      opt[key] = !opt[key];
      el.setAttribute('aria-pressed', opt[key]);
      schedule(true);
      $('#project-query').focus();
    }
  }
}

// Rank exact filenames and contiguous matches before a short ordered subsequence.
export function fileMatches(paths, query) {
  const input = query.trim().replaceAll('\\', '/');
  const suffix = /:(\d+)$/.exec(input);
  const q = (suffix ? input.slice(0, suffix.index) : input).toLowerCase();
  const line = suffix ? Number(suffix[1]) : 0;
  const hits = [];
  for (const path of paths) {
    const lower = path.toLowerCase();
    const start = lower.lastIndexOf('/') + 1;
    const at = lower.indexOf(q, start);
    let score;
    if (lower === q || lower.slice(start) === q) score = 0;
    else if (at === start) score = 1;
    else if (at > start) score = 2;
    else if (lower.includes(q)) score = 3;
    else {
      let end = -1,
        first = 0;
      for (const c of q) {
        const next = lower.indexOf(c, end + 1);
        if (end < 0) first = next;
        end = next;
        if (next < 0) break;
      }
      if (end < 0) continue;
      score = (first >= start ? 4 : 5) + Math.min(end - first, 999) / 1000;
    }
    hits.push({ path, score, line, depth: 0, name: path.slice(start) });
  }
  return hits.sort((a, b) => a.score - b.score || a.path.length - b.path.length);
}
