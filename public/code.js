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
import {
  currentTab,
  activateTab,
  resetTabs,
  sameFile,
  tabsMarkup,
  bindTabs,
  tabCommand,
  tabMenu,
  cachedDocument,
  rememberDocument,
  invalidateDocuments,
  versionLabel as label,
} from './code-tabs.js';
import {
  modeButtons,
  mountSearch,
  showSearch,
  stopSearch,
  searchAction,
  fileMatches,
  move,
} from './project-search.js';

const back = [],
  forward = [];
const B = {
  rev: '',
  project: '',
  path: '',
  query: '',
  open: new Set(),
  paths: [],
  tree: new Map(),
  changes: new Map(),
  locations: [],
  outline: innerWidth >= 1050,
  treeStart: 0,
  line: 1,
};
const TREE_PAGE = 350;
const guarded =
  (fn) =>
  (...args) =>
    Promise.resolve(fn(...args)).catch(showError);
let reader, doc, pending, lookup, treePending, contextPoint;
window.addEventListener('blur', invalidateDocuments);

const scope = () => ({ rev: B.rev, path: B.path });
const isSource = () => S.view === 'browse';
const attr = (key, v) => ` data-${key}="${esc(v)}"`;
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
function saveTab() {
  const tab = currentTab();
  if (!tab || !reader || !sameFile(tab, scope())) return;
  tab.pos = reader.location();
  tab.find = $('#code-findbar:not([hidden])') ? { ...B.find, query: $('#reader-query').value } : null;
  tab.outline = $('#symbol-input')?.value || '';
}
function destroyReader() {
  reader?.destroy();
  reader = null;
  doc = null;
  pending?.abort();
  lookup?.abort();
}
export function leaveCode(reset = false) {
  saveTab();
  destroyReader();
  stopSearch(true);
  invalidateDocuments();
  contextPoint = null;
  if (B.project !== S.active || !S.project) resetTabs();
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
      if (!branch.has(name) || (folder && !branch.get(name).children))
        branch.set(name, { name, path: prefix, children: folder ? new Map() : null });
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
  if (el.dataset.query !== B.query) B.treeStart = 0;
  el.dataset.query = B.query;
  const query = B.query.trim().toLocaleLowerCase();
  let list = [];
  if (query) {
    list = fileMatches(B.paths, query);
  } else {
    const visit = (tree, depth) => {
      const children = [...tree.values()].sort(
        (a, b) => Number(!!b.children) - Number(!!a.children) || a.name.localeCompare(b.name)
      );
      for (const node of children) {
        list.push({ ...node, depth });
        if (node.children && B.open.has(node.path)) visit(node.children, depth + 1);
        if (list.length > B.treeStart + TREE_PAGE && !reveal) break;
      }
    };
    visit(B.tree, 0);
  }
  // A definition near the end of a large directory should not mount thousands of rows.
  if (reveal) {
    const selected = list.findIndex((node) => node.path === B.path);
    if (selected >= 0 && (selected < B.treeStart || selected >= B.treeStart + TREE_PAGE))
      B.treeStart = Math.floor(selected / TREE_PAGE) * TREE_PAGE;
  }
  if (B.treeStart >= list.length) B.treeStart = 0;
  const canLoad = list.length > B.treeStart + TREE_PAGE;
  list = list.slice(B.treeStart, B.treeStart + TREE_PAGE);
  el.innerHTML =
    (B.treeStart ? btn('code-tree-prev', '上一页', 'chevron-up', '', 'link') : '') +
      list
        .map(({ name, path, children, depth, line }) => {
          const opened = children && B.open.has(path),
            selected = path === B.path;
          const mark = !B.rev && B.changes.get(path);
          const attrs =
            attr('path', path) +
            (line ? attr('line', line) : '') +
            ` style="--depth:${Math.min(depth, 18)}" ` +
            (children ? `aria-expanded="${!!opened}"` : selected ? 'aria-current="true"' : '');
          const head = children
            ? icon(opened ? 'chevron-down' : 'chevron-right', 14) +
              icon(opened ? 'folder-open' : 'folder', 16)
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
        .join('') +
      (canLoad ? btn('code-tree-more', '下一页', 'chevron-down', '', 'link') : '') ||
    empty('file-search', query ? '未找到匹配的文件' : '当前版本中没有文件');
  el.scrollTop = old;
  if (reveal) $('.selected', el)?.scrollIntoView({ block: 'nearest' });
}
function syncTree(reveal = true) {
  const tree = $('#tree-files');
  if (!tree) return;
  const current = $$('.tree-item:not(.tree-folder)', tree).find((item) => item.dataset.path === B.path);
  if (!current || tree.dataset.query !== B.query) return renderTree(reveal);
  const old = $('.selected', tree);
  old?.classList.remove('selected');
  old?.removeAttribute('aria-current');
  current.classList.add('selected');
  current.setAttribute('aria-current', 'true');
  if (reveal && !tree.hidden) current.scrollIntoView({ block: 'nearest' });
}
function tabBar() {
  return `<div class="viewer-head code-head">
    ${ib('back-sidebar', 'chevron-left', '返回文件树', 'back-sidebar')}${trailButtons()}<i class="sep"></i>
    ${tabsMarkup()}</div>`;
}
function wireTabs() {
  bindTabs(guarded(changeTab));
}
function updateTabs() {
  const bar = $('.code-head');
  if (!bar) return;
  bar.outerHTML = tabBar();
  wireTabs();
}
async function changeTab(act, id) {
  saveTab();
  await tabCommand(
    act,
    id,
    (tab) =>
      tab ? openCode({ path: tab.path, rev: tab.rev, saved: tab }) : openCode({ empty: true }, false),
    updateTabs
  );
}
function fileHeader() {
  const f = B.changes.get(B.path);
  return (
    tabBar() +
    `<div class="code-crumb">
      ${btn('code-rev', esc(label(B.rev)) + icon('chevron-down', 13), B.rev ? 'git-commit-horizontal' : 'folder-git-2', '切换源码版本')}
      ${icon('chevron-right', 13)}<span class="ell" title="${esc(B.path)}">${esc(B.path)}</span>
      ${!B.rev && f ? badge(f.status) : ''}<i class="grow"></i>
      ${!B.rev && f ? btn('code-compare', '查看差异', 'file-diff', '在工作区对比此文件', 'link code-compare') : ''}
      ${ib('code-copy-path', 'copy', '复制文件路径')}
      ${ib('code-find', 'search', `在文件中查找  ${primaryKey} + F`)}
      ${btn('code-outline', '大纲', 'list-tree', `函数与类型大纲  ${primaryKey} + Shift + O`, 'outline-toggle ' + (B.outline ? 'chosen' : ''), `aria-pressed="${B.outline}"`)}
      ${ib('code-menu', 'ellipsis', '文件操作')}
    </div>`
  );
}
function renderOutline(filter = '') {
  const target = $('#code-symbols');
  if (!target) return;
  const q = filter.trim().toLowerCase();
  const results = doc.symbols.filter((item) => item.name.toLowerCase().includes(q));
  const html = results
    .slice(0, B.symbolLimit)
    .map((item) => {
      const kind =
        { class: 'C', enum: 'E', interface: 'I', struct: 'S', type: 'T', trait: 'T' }[item.kind] || 'ƒ';
      return btn(
        'code-symbol',
        `<span class="sym-kind ${kind === 'ƒ' ? 'func' : ''}">${kind}</span><span class="ell">${esc(item.name)}</span><i class="grow"></i><small>${item.line}</small>`,
        '',
        item.signature || item.name,
        'sym-row',
        attr('line', item.line) + attr('column', item.column) + attr('length', item.name.length)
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
  const field = $('#symbol-input');
  field.value = focus ? '' : currentTab()?.outline || '';
  renderOutline(field.value);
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
function seek(line, save = true, column, length) {
  if (!reader) return;
  if (save) {
    lookup?.abort();
    remember(position());
  }
  const start = Number(column) - 1;
  reader.go(line, start >= 0 && length > 0 ? { line, start, end: start + Number(length) } : null);
  reader.focus();
  if (innerWidth < 920) showOutline(false);
}
function showPosition(target) {
  if (!reader) return;
  if (target.pos) reader.restore(target.pos);
  else if (target.line) seek(target.line, false, target.column, target.length);
  else if (currentTab()?.pos) reader.restore(currentTab().pos);
  else setLine(1, reader.count);
}
async function loadSource(target) {
  const el = $('#viewer');
  if (!el) return;
  if (target.path === B.path && reader && !target.refresh && !target.fresh) {
    syncTree();
    if (target.sideScroll != null) $('#tree-files').scrollTop = target.sideScroll;
    if (target.line || target.pos) showPosition(target);
    return;
  }
  destroyReader();
  B.path = target.path;
  B.line = 1;
  const tab = activateTab(scope());
  if (target.saved && tab && tab !== target.saved) {
    const { pos, outline, find } = target.saved;
    Object.assign(tab, { pos, outline, find });
  }
  parents(B.path);
  syncTree();
  if (target.sideScroll != null) $('#tree-files').scrollTop = target.sideScroll;
  if (!B.path) {
    el.innerHTML =
      tabBar() +
      (B.paths.length
        ? empty(
            'files',
            '选择文件开始阅读',
            `${primaryKey} + P 查找文件，${primaryKey} + Shift + F 搜索整个项目。`,
            btn('scope-files', '查找文件', 'folder-tree', '', 'border') +
              btn('scope-text', '搜索代码', 'search', '', 'border')
          )
        : empty(
            'folder-open',
            '当前版本没有文件',
            '请选择其他版本或返回工作区。',
            btn('code-rev', '切换版本', 'git-branch', '', 'border') +
              btn('nav', '工作区', 'panels-top-left', '', 'border', 'data-id="changes"')
          ));
    wireTabs();
    A.foot('');
    return;
  }
  const ctrl = (pending = new AbortController());
  const prepared = sameFile(target.document, scope())
    ? target.document
    : !target.refresh && !target.fresh && cachedDocument();
  if (!prepared) {
    el.innerHTML = fileHeader() + loading('读取源码…');
    wireTabs();
  }
  try {
    const result = prepared || (await request('source', scope(), ctrl.signal));
    if (ctrl.signal.aborted) return;
    doc = result;
    if (!prepared || prepared === target.document) rememberDocument(doc);
    el.innerHTML =
      fileHeader() +
      `<div id="code-findbar" hidden></div>
      <div class="code-body"><div id="reader"></div><aside id="code-outline" hidden></aside></div>
      <div class="code-status">${icon('lock', 13)}只读<i class="grow"></i>
      <span class="code-how">${primaryKey} + 单击跳转 · Shift + F12 查找用法 · ${altKey} + ← 回退</span>
      ${btn('code-line', '跳至行', '', `跳转到行  ${primaryKey} + G`)}</div>`;
    wireTabs();
    reader = mountReader($('#reader'), doc, { onDefinition: definition, onLine: setLine });
    showOutline(B.outline && innerWidth >= 920);
    if (tab.find) fileFind(tab.find);
    showPosition(target);
    A.foot(language(B.path), doc.eol);
  } catch (e) {
    if (ctrl.signal.aborted) return;
    el.innerHTML =
      fileHeader() +
      empty('file', base(B.path), friendly(e), btn('folder', '打开项目文件夹', 'folder-open', '', 'border'));
    wireTabs();
    A.foot(language(B.path), '', true);
  }
}

function mountExplorer(version, tree, initialSearch) {
  workShell(`<div class="side-head code-side-head"><h2>全部文件</h2><span class="count" id="source-count">…</span><i class="grow"></i>
    ${ib('code-reveal', 'circle-dot', '定位当前文件')}${ib('code-collapse', 'folder-closed', '折叠全部目录')}${help('browse')}</div>
    ${modeButtons()}
    <div class="tree-filter" id="file-filter">${icon('search', 15)}<input type="search" id="tree-input" autocomplete="off" aria-label="搜索文件或路径" placeholder="搜索文件或路径，可加 :行号" spellcheck="false" maxlength="512"><kbd>${primaryKey} P</kbd></div>
    <div id="tree-files"></div><section id="project-find" hidden></section>`);
  const host = $('#sidebar');
  $('#tree-files').innerHTML = loading('读取目录…');
  $('#viewer').innerHTML = tabBar() + loading('读取项目文件…');
  wireTabs();
  mountSearch(version, async (hit) => {
    await tree.catch(() => null);
    if (host.isConnected) return openCode({ ...hit, fresh: true });
  });
  if (initialSearch) showSearch(initialSearch.mode, initialSearch.preset);
  const input = $('#tree-input');
  let frame;
  input.value = B.query;
  const filterTree = () => {
    cancelAnimationFrame(frame);
    B.query = input.value;
    B.treeStart = 0;
    renderTree();
  };
  input.oninput = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (input.isConnected) filterTree();
    });
  };
  input.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && !B.paths.length) {
      const query = input.value;
      tree
        .then(() => {
          if (input.isConnected && query === input.value) {
            filterTree();
            $('#tree-files .tree-item:not(.tree-folder)')?.click();
          }
        })
        .catch(() => {});
      return;
    }
    if (input.value !== B.query) filterTree();
    const rows = $$('#tree-files .tree-item:not(.tree-folder)');
    const idx = rows.findIndex((row) => row.classList.contains('focused'));
    if (e.key === 'Enter') rows[Math.max(0, idx)]?.click();
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows.length) {
      e.preventDefault();
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      rows[idx]?.classList.remove('focused');
      const next =
        rows[idx < 0 ? (delta === 1 ? 0 : rows.length - 1) : (idx + delta + rows.length) % rows.length];
      next.classList.add('focused');
      next.scrollIntoView({ block: 'nearest' });
    }
  };
}

export async function openCode(target = {}, save = true) {
  if (dlg.open) dlg.close();
  closeMenu();
  const direct = isSource();
  if (direct) saveTab();
  if (B.project !== S.active) {
    resetTabs();
    stopSearch(true);
    B.project = S.active;
  }
  if (target.refresh) invalidateDocuments();
  if (
    save &&
    (!direct || B.path || target.path) &&
    !(direct && B.path === target.path && B.rev === (target.rev ?? B.rev) && !target.line)
  )
    remember(position());
  if (!direct) {
    destroyDiff();
    S.view = 'browse';
    S.detail = null;
    A.chrome();
  }
  const version = target.rev ?? (direct ? B.rev : '');
  const changeVersion = version !== B.rev;
  B.query = target.query ?? (changeVersion || !direct || target.line ? '' : B.query);
  if (
    !target.fromTree &&
    target.path &&
    B.query &&
    !target.path.toLowerCase().includes(B.query.toLowerCase())
  )
    B.query = '';
  B.rev = version;
  const id = A.step();
  const discovered = (target.fresh || target.document) && target.path && !B.paths.includes(target.path);
  if (!direct || changeVersion || discovered || target.refresh || !B.tree.size || !$('#tree-input')) {
    stopSearch();
    destroyReader();
    treePending?.abort();
    const ctrl = (treePending = new AbortController());
    B.paths = [];
    B.tree.clear();
    const tree = request('tree', { rev: version }, ctrl.signal);
    mountExplorer(version, tree, target.initialSearch);
    let paths;
    try {
      ({ paths } = await tree);
    } catch (e) {
      if (ctrl.signal.aborted || !A.current(id)) return;
      stopSearch();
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
    B.treeStart = 0;
    B.changes = new Map(S.status.files.map((f) => [f.path, f]));
    $('#source-count').textContent = String(paths.length);
    B.query = $('#tree-input').value;
  }
  if (!A.current(id)) return;
  $('#tree-input').value = B.query;
  const requested = target.path || B.path;
  const path = target.empty
    ? ''
    : B.paths.includes(requested)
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

export function enterBrowser(fromDiff = false) {
  const tab = currentTab();
  return openCode(tab && !fromDiff ? { rev: tab.rev, path: tab.path } : diffTarget());
}
export function refreshCode() {
  const point = position();
  return openCode({ ...point, empty: !point?.path && !!B.paths.length, refresh: true }, false);
}

function selectionText() {
  const selection = getSelection();
  if (!selection || !selection.rangeCount || !$('#viewer')?.contains(selection.anchorNode)) return '';
  const text = selection.toString();
  return text.length <= 256 && !/[\r\n]/.test(text) ? text : '';
}
function fileFind(saved) {
  if (!reader) return;
  const bar = $('#code-findbar');
  bar.hidden = false;
  if (!bar.childElementCount) {
    B.find = { sensitive: false, whole: false, ...saved };
    bar.innerHTML = `${icon('search', 15)}<input type="search" id="reader-query" aria-label="查找当前文件" placeholder="在当前文件查找" autocomplete="off" spellcheck="false" maxlength="256">
      ${btn('find-case', 'Aa', '', '区分大小写', 'case-toggle', `aria-pressed="${B.find.sensitive}"`)}
      ${btn('find-word', '<u>ab</u>', '', '全字匹配', 'case-toggle', `aria-pressed="${B.find.whole}"`)}
      <span id="hit-label" class="muted"></span>${ib('find-up', 'arrow-up', '上一个  Shift + Enter')}${ib('find-down', 'arrow-down', '下一个  Enter')}${ib('find-close', 'x', '关闭查找  Esc')}`;
    const input = $('#reader-query');
    input.oninput = () => findHit(false, true);
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        findHit(e.shiftKey);
      }
    };
  }
  const field = $('#reader-query');
  if (saved) {
    field.value = saved.query;
    findHit(false, true, saved.index);
    return;
  }
  field.value = selectionText() || field.value;
  field.focus();
  field.select();
  findHit(false, true);
}
function findHit(reverse = false, reset = false, index) {
  const query = $('#reader-query').value;
  const result = reader.find(query, reverse, reset, { ...B.find, index });
  B.find.index = result.index;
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
    entry('scope-text', '搜索项目代码', 'search', primaryKey + ' + Shift + F') +
      entry('scope-symbol', '查找函数或类型', 'list-tree', primaryKey + ' + T') +
      '<hr>' +
      (doc
        ? entry('code-line', '跳转到行', 'corner-down-left', `${primaryKey} + G`) +
          entry('code-copy', '复制全部代码', 'copy')
        : '') +
      entry('code-copy-path', '复制相对路径', 'clipboard') +
      entry('code-history', '查看文件历史', 'history') +
      entry('folder', '打开项目文件夹', 'folder-open') +
      '<hr>' +
      entry('learn', '阅读与跳转', 'book-open', '', '', 'data-lesson="browse"'),
    true
  );
}

async function projectSearch(mode, preset, target) {
  if (!S.status) return;
  const selection = selectionText();
  const query = preset || (selection ? { query: selection } : null);
  if (!isSource()) {
    const previous = currentTab();
    const start =
      S.detail || S.mode === 'staged'
        ? diffTarget()
        : previous && !previous.rev
          ? { path: previous.path }
          : { path: S.selected?.path };
    return openCode({ ...(target || start), initialSearch: { mode, preset: query } });
  }
  if ($('#tree-input')) showSearch(mode, query);
}
function locationFor(hit, rev) {
  return { rev, path: hit.path, line: hit.line, column: hit.column, length: hit.name.length };
}
export const definition = guarded(
  async ({ name, line, column, side, context, usages, moduleLink = false }) => {
    const current = isSource() ? scope() : diffTarget(side);
    if (!current.path || S.busy || dlg.open) return;
    lookup?.abort();
    if (context) {
      contextPoint = { name, line, column, side, moduleLink };
      menu(
        context,
        entry(
          'jump-definition',
          moduleLink ? '打开导入模块' : '跳转到定义',
          'arrow-right',
          primaryKey + ' + B / F12'
        ) +
          entry('jump-usages', '查找同名用法', 'search', 'Shift + F12') +
          entry('jump-copy', '复制名称', 'copy', name)
      );
      return;
    }
    if (usages)
      return projectSearch(
        'text',
        { query: moduleLink ? name.slice(1, -1) : name, sensitive: true, whole: !moduleLink },
        current
      );
    const ctrl = (lookup = new AbortController());
    const el = $('#viewer'),
      origin = $('#diffbody') || $('#reader');
    const tip = document.createElement('span');
    tip.className = 'code-progress';
    tip.textContent = '正在查找 ' + name + '…';
    const timer = setTimeout(() => el?.append(tip), 260);
    try {
      const result = await request(
        'definitions',
        { ...current, name: moduleLink ? '_' : name, moduleLink, line, column, quick: true },
        ctrl.signal
      );
      if (ctrl.signal.aborted || !origin?.isConnected) return;
      const matches = result.matches;
      if (!matches.length) {
        if (moduleLink) return toast('项目中未找到该模块，请确认路径或别名配置。');
        toast(
          (result.truncated ? '搜索已达上限，未定位到 ' : '未定位到 ') + name + ' 的定义，已改查同名用法。'
        );
        return projectSearch('text', { query: name, sensitive: true, whole: true }, current);
      }
      if (matches.length === 1) {
        const hit = matches[0];
        await openCode({ ...locationFor(hit, current.rev), document: result.document });
        if (result.truncated) toast('已跳到匹配的定义，部分文件未能检索。');
        return;
      }
      B.locations = matches.map((hit) => locationFor(hit, current.rev));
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
      const list = $('.definition-list', dlg);
      const choices = $$('button', list);
      choices[0]?.focus();
      list.onkeydown = (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const next = choices.indexOf(document.activeElement) + (e.key === 'ArrowUp' ? -1 : 1);
        choices[(next + choices.length) % choices.length].focus();
      };
    } finally {
      clearTimeout(timer);
      tip.remove();
    }
  }
);

function revealPath() {
  showSearch('files', null, false);
  $('#main').classList.remove('file-open');
  B.query = '';
  $('#tree-input').value = '';
  parents(B.path);
  renderTree(true);
}
export async function codeAction(act, el) {
  if (act === 'tab-list') {
    tabMenu(el);
    return true;
  }
  if (act.startsWith('tab-')) {
    await changeTab(act, Number(el.dataset.id));
    return true;
  }
  if (act.startsWith('scope-') || act.startsWith('query-')) {
    searchAction(act, el);
    return true;
  }
  switch (act) {
    case 'jump-definition':
    case 'jump-usages':
      if (contextPoint) await definition({ ...contextPoint, usages: act === 'jump-usages' });
      break;
    case 'jump-copy':
      if (contextPoint) await copy(contextPoint.name);
      break;
    case 'project-search':
      await projectSearch('text');
      break;
    case 'source-open':
      await enterBrowser(true);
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
      await openCode({ path: el.dataset.path, line: Number(el.dataset.line) || undefined, fromTree: true });
      reader?.focus();
      break;
    case 'code-dir': {
      const path = el.dataset.path;
      if (B.open.has(path)) B.open.delete(path);
      else B.open.add(path);
      renderTree();
      break;
    }
    case 'code-tree-prev':
    case 'code-tree-more':
      B.treeStart = Math.max(0, B.treeStart + (act === 'code-tree-prev' ? -1 : 1) * TREE_PAGE);
      renderTree();
      $('#tree-files').scrollTop = 0;
      break;
    case 'code-collapse':
      showSearch('files', null, false);
      B.open.clear();
      B.treeStart = 0;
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
      seek(+el.dataset.line, true, +el.dataset.column, +el.dataset.length);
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
    case 'find-case':
    case 'find-word': {
      const key = act === 'find-case' ? 'sensitive' : 'whole';
      B.find[key] = !B.find[key];
      el.setAttribute('aria-pressed', B.find[key]);
      findHit(false, true);
      $('#reader-query').focus();
      break;
    }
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
  if (dlg.open || S.busy || event.defaultPrevented || event.isComposing) return false;
  const key = event.key.toLowerCase(),
    ctrl = event.ctrlKey || event.metaKey;
  let action;
  if (event.altKey && (key === 'arrowleft' || key === 'arrowright') && (isSource() || $('#diffbody'))) {
    action = () => travel(key === 'arrowleft' ? -1 : 1);
  } else if (S.status && ctrl && event.shiftKey && key === 'f') {
    action = () => projectSearch('text');
  } else if (S.status && ctrl && !event.shiftKey && key === 't') {
    action = () => projectSearch('symbol');
  } else if (S.status && ctrl && !event.shiftKey && key === 'p') {
    action = () => projectSearch('files');
  } else if (isSource()) {
    if (ctrl && key === 'f') action = fileFind;
    if (ctrl && (key === 'w' || key === 'f4')) action = () => changeTab('tab-close');
    if (ctrl && event.shiftKey && key === 't') action = () => changeTab('tab-reopen');
    if (ctrl && ['tab', 'pageup', 'pagedown'].includes(key)) {
      action = () => changeTab(key === 'pageup' || event.shiftKey ? 'tab-prev' : 'tab-next');
    }
    if (!ctrl && key === 'f3')
      action = () => ($('#code-findbar:not([hidden])') ? findHit(event.shiftKey) : fileFind());
    if (!ctrl && key === 'f4') action = () => move(event.shiftKey ? -1 : 1);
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
