import { primaryKey, altKey } from './keys.js';
import {
  $,
  $$,
  icon,
  btn,
  ib,
  esc,
  base,
  dir,
  short,
  badge,
  fileIcon,
  language,
  loading,
  empty,
  toast,
  menu,
  entry,
  modal,
  dlg,
  copy,
  showError,
  friendly,
  help,
  closeMenu,
} from './ui.js';
import { A, S, request } from './state.js';
import { workShell, destroyDiff, diffSnapshot, diffTarget, restoreDiff } from './workspace.js';
import { mountReader } from './reader.js';

const back = [],
  forward = [];
const B = {
  rev: '',
  path: '',
  query: '',
  open: new Set(),
  paths: [],
  tree: new Map(),
  changes: new Map(),
  locations: [],
  outline: innerWidth >= 1050,
  treeLimit: 600,
  line: 1,
};
const guarded =
  (fn) =>
  (...args) =>
    Promise.resolve(fn(...args)).catch(showError);
let reader, doc, pending, lookup, treePending;
const label = (rev) => (!rev ? '工作区' : rev === 'index' ? '暂存区' : '提交 ' + short(rev));
const scope = () => ({ rev: B.rev, path: B.path });
const isSource = () => S.view === 'browse';
const attr = (key, v) => `data-${key}="${esc(v)}"`;
const more = (action) => btn(action, '加载更多', 'chevron-down', '', 'link');
function position() {
  if (!isSource()) return diffSnapshot();
  return {
    view: 'browse',
    ...scope(),
    pos: reader?.location(),
    query: B.query,
    sideScroll: $('#tree-files')?.scrollTop || 0,
  };
}
function remember(item) {
  if (!item) return;
  back.push(item);
  if (back.length > 100) back.shift();
  forward.length = 0;
  updateArrows();
}
export function trailButtons(optional = false) {
  if (optional && !back.length && !forward.length) return '';
  return `<span class="row nav-trail">${ib('code-back', 'arrow-left', `后退  ${altKey} + ←`, '', back.length ? '' : 'disabled')}${ib('code-forward', 'arrow-right', `前进  ${altKey} + →`, '', forward.length ? '' : 'disabled')}</span>`;
}
function updateArrows() {
  for (const b of $$('[data-act=code-back]')) b.disabled = !back.length;
  for (const b of $$('[data-act=code-forward]')) b.disabled = !forward.length;
}
function destroyReader() {
  reader?.destroy();
  reader = null;
  doc = null;
  pending?.abort();
  lookup?.abort();
}
export function leaveCode(reset = false) {
  destroyReader();
  treePending?.abort();
  B.tree.clear();
  B.paths = [];
  B.changes.clear();
  if (reset) {
    back.length = forward.length = 0;
    B.open.clear();
    B.query = '';
    B.rev = '';
    B.path = '';
    B.locations = [];
    B.line = 1;
  }
}
async function travel(delta) {
  const [from, to] = delta < 0 ? [back, forward] : [forward, back];
  if (!from.length) return;
  const target = from.pop(),
    previous = position();
  if (previous) to.push(previous);
  if (target.view === 'browse') await openCode(target, false);
  else {
    leaveCode();
    await restoreDiff(target);
  }
  updateArrows();
}

function buildTree(paths) {
  const root = new Map();
  for (const path of paths) {
    const parts = path.split('/');
    let branch = root,
      prefix = '';
    for (let i = 0; i < parts.length; i++) {
      const name = parts[i];
      prefix += (i ? '/' : '') + name;
      const folder = i !== parts.length - 1;
      if (!branch.has(name)) branch.set(name, { name, path: prefix, children: folder ? new Map() : null });
      branch = branch.get(name).children;
    }
  }
  return root;
}
function parents(path) {
  for (let folder = dir(path); folder; folder = dir(folder)) B.open.add(folder);
}
function renderTree(reveal = false) {
  const el = $('#tree-files');
  if (!el) return;
  const old = el.scrollTop;
  const query = B.query.trim().toLocaleLowerCase();
  let list = [];
  if (query) {
    for (const path of B.paths) {
      if (path.toLocaleLowerCase().includes(query)) list.push({ name: base(path), path, depth: 0 });
      if (list.length > B.treeLimit) break;
    }
  } else {
    const visit = (tree, depth) => {
      const children = [...tree.values()].sort(
        (a, b) => Number(!!b.children) - Number(!!a.children) || a.name.localeCompare(b.name)
      );
      for (const node of children) {
        list.push({ ...node, depth });
        if (node.children && B.open.has(node.path)) visit(node.children, depth + 1);
        if (list.length > B.treeLimit && !reveal) break;
      }
    };
    visit(B.tree, 0);
    if (reveal) B.treeLimit = Math.max(B.treeLimit, list.findIndex((n) => n.path === B.path) + 60);
  }
  const canLoad = list.length > B.treeLimit;
  list = list.slice(0, B.treeLimit);
  el.innerHTML =
    list
      .map(({ name, path, children, depth }) => {
        const opened = children && B.open.has(path),
          selected = path === B.path;
        const mark = !B.rev && B.changes.get(path);
        const attrs =
          attr('path', path) +
          ` style="--depth:${Math.min(depth, 18)}" ` +
          (children ? `aria-expanded="${!!opened}"` : selected ? 'aria-current="true"' : '');
        const head = children
          ? icon(opened ? 'chevron-down' : 'chevron-right', 14) + icon(opened ? 'folder-open' : 'folder', 16)
          : fileIcon(path);
        return btn(
          children ? 'code-dir' : 'code-file',
          head +
            `<span class="ell">${esc(name)}</span>${query ? `<small class="ell muted">${esc(dir(path))}</small>` : ''}<i class="grow"></i>${mark ? badge(mark.status) : ''}`,
          '',
          path,
          'tree-item ' + (children ? 'tree-folder ' : '') + (selected ? 'selected' : ''),
          attrs
        );
      })
      .join('') + (canLoad ? more('code-tree-more') : '') ||
    empty('file-search', query ? '未找到匹配的文件' : '当前版本中没有文件');
  el.scrollTop = old;
  if (reveal) $('.selected', el)?.scrollIntoView({ block: 'nearest' });
}
function fileHeader() {
  const f = B.changes.get(B.path);
  return `<div class="viewer-head code-head">
    ${ib('back-sidebar', 'chevron-left', '返回文件树', 'back-sidebar')}${trailButtons()}<i class="sep"></i>
    <div class="file-title row" title="${esc(B.path)}">${fileIcon(B.path)}<b class="ell">${esc(base(B.path))}</b></div>
    ${!B.rev && f ? badge(f.status) : ''}<i class="grow"></i>
    ${!B.rev && f ? btn('code-compare', '查看差异', 'file-diff', '在工作区对比此文件', 'link code-compare') : ''}
    ${ib('code-find', 'search', `在文件中查找  ${primaryKey} + F`)}
    ${btn('code-outline', '大纲', 'list-tree', `函数与类型大纲  ${primaryKey} + Shift + O`, 'outline-toggle ' + (B.outline ? 'chosen' : ''), `aria-pressed="${B.outline}"`)}
    ${ib('code-menu', 'ellipsis', '文件操作')}</div>
    <div class="code-crumb">
      ${btn('code-rev', esc(label(B.rev)) + icon('chevron-down', 13), B.rev ? 'git-commit-horizontal' : 'folder-git-2', '切换源码版本')}
      ${icon('chevron-right', 13)}<span class="ell" title="${esc(B.path)}">${esc(B.path)}</span>
      <i class="grow"></i>${ib('code-copy-path', 'copy', '复制文件路径')}
      <span class="code-tip">${primaryKey} + 单击跳到定义</span>
    </div>`;
}
function renderOutline(filter = '') {
  const target = $('#code-symbols');
  if (!target) return;
  const q = filter.trim().toLowerCase();
  const results = doc.symbols.filter((item) => item.name.toLowerCase().includes(q));
  const html = results
    .slice(0, B.symbolLimit)
    .map((item) => {
      const kind = { class: 'C', enum: 'E', interface: 'I', struct: 'S', type: 'T', trait: 'T' }[item.kind] || 'ƒ';
      return btn(
        'code-symbol',
        `<span class="sym-kind ${kind === 'ƒ' ? 'func' : ''}">${kind}</span><span class="ell">${esc(item.name)}</span><i class="grow"></i><small>${item.line}</small>`,
        '',
        item.signature || item.name,
        'sym-row',
        attr('line', item.line)
      );
    })
    .join('');
  target.innerHTML =
    html + (results.length > B.symbolLimit ? more('code-symbols-more') : '') ||
    `<div class="symbol-empty">${q ? '没有匹配的符号' : '当前文件未识别到函数或类型'}</div>`;
  selectSymbol(B.line);
}
function selectSymbol(line) {
  const outline = $('#code-symbols');
  if (!outline) return;
  const active = $$('.sym-row', outline).findLast((el) => Number(el.dataset.line) <= line);
  const previous = $('.chosen', outline);
  if (active === previous) return;
  previous?.classList.remove('chosen');
  active?.classList.add('chosen');
  active?.scrollIntoView({ block: 'nearest' });
}
function showOutline(open, focus = false) {
  if (!doc) return;
  B.outline = open;
  const panel = $('#code-outline');
  panel.hidden = !open;
  const button = $('.outline-toggle');
  button.classList.toggle('chosen', open);
  button.setAttribute('aria-pressed', open);
  if (!open) return;
  B.symbolLimit = 400;
  panel.innerHTML = `<div class="outline-head row"><b>文件大纲</b><span class="muted">${doc.symbols.length}</span><i class="grow"></i>${ib('code-outline', 'x', '关闭大纲')}</div>
    <input type="search" id="symbol-input" aria-label="筛选函数与类型" placeholder="筛选函数与类型">
    <div id="code-symbols"></div>`;
  renderOutline();
  const field = $('#symbol-input');
  field.oninput = () => renderOutline(field.value);
  field.onkeydown = (e) => {
    if (e.key === 'Enter') $('.sym-row', panel)?.click();
  };
  if (focus) field.focus();
}
function setLine(n, count) {
  B.line = n;
  const button = $('[data-act=code-line]');
  if (button) button.textContent = `第 ${n} / ${count} 行`;
  selectSymbol(n);
}
function seek(line, save = true) {
  if (!reader) return;
  if (save) remember(position());
  reader.go(line);
  reader.focus();
  if (innerWidth < 920) showOutline(false);
}
function showPosition(target) {
  if (!reader) return;
  if (target.pos) reader.restore(target.pos);
  else if (target.line) seek(target.line, false);
  else setLine(1, reader.count);
}
async function loadSource(target) {
  const el = $('#viewer');
  if (!el) return;
  if (target.path === B.path && reader && !target.refresh) {
    renderTree(true);
    if (target.sideScroll != null) $('#tree-files').scrollTop = target.sideScroll;
    showPosition(target);
    return;
  }
  destroyReader();
  B.path = target.path;
  B.line = 1;
  parents(B.path);
  renderTree(true);
  if (target.sideScroll != null) $('#tree-files').scrollTop = target.sideScroll;
  if (!B.path) {
    el.innerHTML = empty(
      'folder-open',
      '当前版本没有文件',
      '请选择其他版本或返回工作区。',
      btn('code-rev', '切换版本', 'git-branch', '', 'border') +
        btn('nav', '工作区', 'panels-top-left', '', 'border', 'data-id="changes"')
    );
    return;
  }
  el.innerHTML = fileHeader() + loading('读取源码…');
  const ctrl = (pending = new AbortController());
  try {
    const result = await request('source', scope(), ctrl.signal);
    if (ctrl.signal.aborted) return;
    doc = result;
    el.innerHTML =
      fileHeader() +
      `<div id="code-findbar" hidden></div>
      <div class="code-body"><div id="reader"></div><aside id="code-outline" hidden></aside></div>
      <div class="code-status">${icon('lock', 13)}只读<i class="grow"></i>
      <span class="code-how">点击函数名后按 F12 跳转 · ${altKey} + ← 回退</span>
      ${btn('code-line', '跳至行', '', `跳转到行  ${primaryKey} + G`)}</div>`;
    reader = mountReader($('#reader'), doc, { onDefinition: definition, onLine: setLine });
    showOutline(B.outline && innerWidth >= 920);
    showPosition(target);
    A.foot(language(B.path), doc.eol);
  } catch (e) {
    if (ctrl.signal.aborted) return;
    el.innerHTML =
      fileHeader() +
      empty('file', base(B.path), friendly(e), btn('folder', '打开项目文件夹', 'folder-open', '', 'border'));
    A.foot(language(B.path), '', true);
  }
}

export async function openCode(target = {}, save = true) {
  if (dlg.open) dlg.close();
  closeMenu();
  const direct = isSource();
  if (save) remember(position());
  if (!direct) {
    destroyDiff();
    S.view = 'browse';
    S.detail = null;
    A.chrome();
  }
  const version = target.rev ?? (direct ? B.rev : '');
  const changeVersion = version !== B.rev;
  B.query = target.query ?? (changeVersion || !direct || target.line ? '' : B.query);
  if (target.path && B.query && !target.path.toLowerCase().includes(B.query.toLowerCase())) B.query = '';
  B.rev = version;
  const id = A.step();
  if (!direct || changeVersion || target.refresh || !B.tree.size) {
    destroyReader();
    treePending?.abort();
    const ctrl = (treePending = new AbortController());
    $('#main').innerHTML = loading('读取项目文件…');
    let paths;
    try {
      ({ paths } = await request('tree', { rev: version }, ctrl.signal));
    } catch (e) {
      if (ctrl.signal.aborted || !A.current(id)) return;
      $('#main').innerHTML = empty(
        'folder',
        '无法读取文件列表',
        friendly(e),
        btn('code-working', '返回工作区源码', 'folder-open', '', 'primary')
      );
      return;
    }
    if (!A.current(id)) return;
    B.paths = paths;
    B.tree = buildTree(paths);
    B.treeLimit = 600;
    B.changes = new Map(S.status.files.map((f) => [f.path, f]));
    workShell(`<div class="side-head"><h2>全部文件</h2><span class="count">${paths.length}</span><i class="grow"></i>
      ${ib('code-reveal', 'circle-dot', '定位当前文件')}${ib('code-collapse', 'folder-closed', '折叠全部目录')}${help('browse')}</div>
      <div class="tree-filter">${icon('search', 15)}<input type="search" id="tree-input" autocomplete="off" aria-label="搜索文件或路径" placeholder="搜索文件或路径" spellcheck="false"><kbd>${primaryKey} P</kbd></div>
      <div id="tree-files"></div>`);
    const input = $('#tree-input');
    input.oninput = () => {
      B.query = input.value;
      B.treeLimit = 600;
      renderTree();
    };
    input.onkeydown = (e) => {
      if (e.key === 'Enter') $('#tree-files .tree-item:not(.tree-folder)')?.click();
    };
  }
  if (!A.current(id)) return;
  $('#tree-input').value = B.query;
  const requested = target.path || B.path;
  const path = B.paths.includes(requested)
    ? requested
    : B.paths.find((p) => /^(readme(\.md)?|main\.py)$/i.test(p)) ||
      B.paths.find((p) => /\.(py|ts|tsx|js|java|go|vue|rs)$/.test(p)) ||
      B.paths[0] ||
      '';
  if (target.path && path !== target.path) toast('该版本中没有原文件，已显示其他可用文件。');
  $('#main').classList.toggle('file-open', !!(target.path || direct) && !!path);
  await loadSource({ ...target, path, line: path === target.path ? target.line : undefined });
  updateArrows();
}

export function enterBrowser() {
  const target = diffTarget();
  return openCode(target);
}
export function refreshCode() {
  const point = position();
  return openCode({ ...point, refresh: true }, false);
}

function fileFind() {
  if (!reader) return;
  const bar = $('#code-findbar');
  bar.hidden = false;
  if (!bar.childElementCount) {
    bar.innerHTML = `${icon('search', 15)}<input type="search" id="reader-query" aria-label="查找当前文件" placeholder="在当前文件查找" autocomplete="off" spellcheck="false">
      <span id="hit-label" class="muted"></span>${ib('find-up', 'arrow-up', '上一个  Shift + Enter')}${ib('find-down', 'arrow-down', '下一个  Enter')}${ib('find-close', 'x', '关闭查找  Esc')}`;
    const input = $('#reader-query');
    input.oninput = () => findHit(false, true);
    input.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        findHit(e.shiftKey);
      }
    };
  }
  const selection = getSelection()?.toString() || '';
  const field = $('#reader-query');
  if (selection.length < 120 && selection && !selection.includes('\n')) field.value = selection;
  field.focus();
  field.select();
  findHit(false, true);
}
function findHit(reverse = false, reset = false) {
  const query = $('#reader-query').value;
  const result = reader.find(query, reverse, reset);
  $('#hit-label').textContent = query ? `${result.index} / ${result.count}${result.limited ? '+' : ''}` : '';
}
function closeFind() {
  $('#code-findbar').hidden = true;
  reader?.find('');
  reader?.focus();
}
function goLine() {
  if (!reader) return;
  modal(
    '跳转到行',
    `<label class="field">行号（1 – ${reader.count}）<input type="text" name="line" inputmode="numeric" placeholder="输入行号" required autocomplete="off"></label>`,
    {
      submit: '跳转',
      onSubmit: ({ line }) => {
        const n = Number(line);
        if (!Number.isInteger(n) || n < 1 || n > reader.count) throw Error('行号超出当前文件的范围。');
        dlg.close();
        seek(n);
      },
    }
  );
}
function revisionMenu(el) {
  const head = S.status.head;
  menu(
    el,
    entry('code-revision', '工作区', 'file-pen-line', '', !B.rev ? 'chosen' : '', 'data-rev=""') +
      entry('code-revision', '暂存区', 'layers', '', B.rev === 'index' ? 'chosen' : '', 'data-rev="index"') +
      (head
        ? entry(
            'code-revision',
            '最近一次提交',
            'git-commit-horizontal',
            short(head),
            B.rev === head ? 'chosen' : '',
            attr('rev', head)
          )
        : '') +
      (B.rev && B.rev !== 'index' && B.rev !== head
        ? entry('code-revision', '当前历史版本', 'history', short(B.rev), 'chosen', attr('rev', B.rev))
        : '')
  );
}
function openMenu(el) {
  menu(
    el,
    (doc
      ? entry('code-line', '跳转到行', 'corner-down-left', `${primaryKey} + G`) + entry('code-copy', '复制全部代码', 'copy')
      : '') +
      entry('code-copy-path', '复制相对路径', 'clipboard') +
      entry('code-history', '查看文件历史', 'history') +
      entry('folder', '打开项目文件夹', 'folder-open') +
      '<hr>' +
      entry('learn', '阅读与跳转', 'book-open', '', '', 'data-lesson="browse"'),
    true
  );
}

export const definition = guarded(async ({ name, line, side }) => {
  const current = isSource() ? scope() : diffTarget(side);
  if (!current.path || S.busy || dlg.open) return;
  lookup?.abort();
  const ctrl = (lookup = new AbortController());
  const el = $('#viewer'),
    origin = $('#diffbody') || $('#reader');
  const tip = document.createElement('span');
  tip.className = 'code-progress';
  tip.textContent = '正在查找 ' + name + '…';
  const timer = setTimeout(() => el?.append(tip), 260);
  try {
    const result = await request('definitions', { ...current, name, line }, ctrl.signal);
    if (ctrl.signal.aborted || !origin?.isConnected) return;
    const matches = result.matches;
    if (!matches.length) {
      toast(result.truncated ? '搜索已达上限，尚未找到 ' + name : '当前版本中未找到 ' + name + ' 的定义。');
      return;
    }
    if (matches.length === 1) {
      const hit = matches[0];
      await openCode({ rev: current.rev, path: hit.path, line: hit.line });
      return;
    }
    B.locations = matches.map((hit) => ({ rev: current.rev, path: hit.path, line: hit.line }));
    modal(
      '选择 ' + name + ' 的定义',
      `<p class="muted">找到 ${matches.length} 处候选定义${result.truncated ? '，已限制搜索范围' : ''}</p>
      <div class="definition-list">${matches
        .map((hit, i) =>
          btn(
            'code-location',
            `<span class="sym-kind func">ƒ</span><span class="item-summary"><b class="ell">${esc(hit.signature || hit.name)}</b><small class="ell">${esc(hit.path)} · 第 ${hit.line} 行</small></span>${icon('chevron-right', 15)}`,
            '',
            hit.path,
            '',
            attr('i', i)
          )
        )
        .join('')}</div>`,
      { size: 'wide' }
    );
  } finally {
    clearTimeout(timer);
    tip.remove();
  }
});

function revealPath() {
  $('#main').classList.remove('file-open');
  B.query = '';
  $('#tree-input').value = '';
  parents(B.path);
  renderTree(true);
}
function searchTree() {
  if (!isSource()) return;
  $('#main').classList.remove('file-open');
  const el = $('#tree-input');
  el?.focus();
  el?.select();
}
export async function codeAction(act, el) {
  switch (act) {
    case 'source-open':
      await enterBrowser();
      break;
    case 'code-back':
    case 'code-forward':
      await travel(act === 'code-back' ? -1 : 1);
      break;
    case 'code-revision':
      await openCode({ rev: el.dataset.rev, path: B.path });
      break;
    case 'code-working':
      await openCode({ rev: '', refresh: true }, false);
      break;
    case 'code-rev':
      revisionMenu(el);
      break;
    case 'code-file':
      await openCode({ path: el.dataset.path });
      break;
    case 'code-dir': {
      const path = el.dataset.path;
      if (B.open.has(path)) B.open.delete(path);
      else B.open.add(path);
      renderTree();
      break;
    }
    case 'code-tree-more':
      B.treeLimit += 600;
      renderTree();
      break;
    case 'code-collapse':
      B.open.clear();
      B.query = '';
      $('#tree-input').value = '';
      renderTree();
      break;
    case 'code-reveal':
      revealPath();
      break;
    case 'code-menu':
      openMenu(el);
      break;
    case 'code-copy':
      await copy(doc.text);
      break;
    case 'code-copy-path':
      await copy(B.path);
      break;
    case 'code-history':
      await A.history({ path: B.path, ...(B.rev && B.rev !== 'index' ? { ref: B.rev } : {}) });
      break;
    case 'code-outline':
      showOutline(!B.outline);
      break;
    case 'code-symbol':
      seek(+el.dataset.line);
      break;
    case 'code-symbols-more':
      B.symbolLimit += 400;
      renderOutline($('#symbol-input').value);
      break;
    case 'code-location':
      await openCode(B.locations[+el.dataset.i]);
      break;
    case 'code-compare': {
      remember(position());
      const path = B.path;
      leaveCode();
      await restoreDiff({
        view: 'changes',
        mode: 'working',
        path,
        detail: null,
        query: '',
        filter: 'all',
        collapsed: new Set(),
        mobileOpen: true,
      });
      break;
    }
    case 'code-find':
      fileFind();
      break;
    case 'code-line':
      goLine();
      break;
    case 'find-up':
    case 'find-down':
      findHit(act === 'find-up');
      break;
    case 'find-close':
      closeFind();
      break;
    default:
      return false;
  }
  return true;
}
export function codeKey(event) {
  if (dlg.open || S.busy) return false;
  const key = event.key.toLowerCase(),
    ctrl = event.ctrlKey || event.metaKey;
  let action;
  if (event.altKey && (key === 'arrowleft' || key === 'arrowright') && (isSource() || $('#diffbody'))) {
    action = () => travel(key === 'arrowleft' ? -1 : 1);
  } else if (isSource()) {
    if (ctrl && key === 'p') action = searchTree;
    if (ctrl && key === 'f') action = fileFind;
    if (ctrl && key === 'g') action = goLine;
    if (ctrl && event.shiftKey && key === 'o') action = () => showOutline(true, true);
    if (key === 'escape' && $('#code-findbar:not([hidden])')) action = closeFind;
  }
  if (!action) return false;
  event.preventDefault();
  guarded(action)();
  return true;
}
matchMedia('(max-width: 920px)').addEventListener('change', (event) => {
  if (event.matches && reader) showOutline(false);
});
