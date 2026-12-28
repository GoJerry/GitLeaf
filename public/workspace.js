import { accountButton } from './accounts.js';
import { primaryKey, altKey } from './keys.js';
import {
  $,
  $$,
  icon,
  esc,
  base,
  dir,
  short,
  btn,
  ib,
  entry,
  menu,
  badge,
  fileIcon,
  language,
  labels,
  empty,
  loading,
  note,
  help,
  confirmAction,
  friendly,
  copy,
} from './ui.js';
import { S, A, request } from './state.js';
import { renderDiff } from './diff.js';

let viewer,
  diffRequest,
  cached,
  searchOpen = false,
  fileLimit = 500;
let visible = [],
  visibleGroups = {};
const order = ['U', 'M', 'A', 'D', 'R', 'C', 'T'];
const langOrder = { tsx: 1, jsx: 1, vue: 1, ts: 2, js: 2, css: 3, json: 4 };
const priority = (f) => langOrder[f.path.split('.').pop()] || 5;
const stagedTip = (f) =>
  f.conflict
    ? '处理冲突'
    : f.staged
      ? f.unstaged
        ? '部分已暂存，点击取消暂存'
        : '点击取消暂存'
      : '勾选以暂存此文件';

function toggleBox(files, id) {
  const n = files.filter((f) => f.staged).length;
  const full = n === files.length;
  const part = n > 0 && (!full || files.some((f) => f.unstaged));
  return `<button type="button" class="box ${part ? 'part' : full ? 'checked' : ''}" role="checkbox" aria-checked="${part ? 'mixed' : full}" title="${files.length === 1 ? stagedTip(files[0]) : full ? '取消暂存这组文件' : '暂存这组文件'}" data-act="toggle-stage" ${id} ${S.busy ? 'disabled' : ''}>${part ? icon('minus', 12) : full ? icon('check', 12) : ''}</button>`;
}

function fileRows(files, live) {
  visible = files.slice(0, fileLimit);
  visibleGroups = {};
  let body = '',
    last = '';
  for (const [i, f] of visible.entries()) {
    if (live && last !== f.status) {
      last = f.status;
      const group = files.filter((row) => row.status === last);
      visibleGroups[last] = group;
      const collapsed = S.collapsed.has(last);
      body += `<div class="group">${btn('collapse', `<span>${labels[last]}</span><span class="n">${group.length}</span>`, collapsed ? 'chevron-right' : 'chevron-down', collapsed ? '展开' : '折叠', '', `data-group="${last}" aria-expanded="${!collapsed}"`)}<i class="grow"></i>${last === 'U' ? help('conflict') : btn('stage-group', group.every((f) => f.staged) ? '取消暂存' : '全部暂存', '', '', 'group-act', `data-group="${last}"`)}</div>`;
    }
    if (live && S.collapsed.has(f.status)) continue;
    const title = (f.oldPath ? f.oldPath + ' → ' : '') + f.path + (live ? '\n' + stagedTip(f) : '');
    const id = `data-i="${i}"`;
    body += `<div class="file-row ${S.path === f.path ? 'selected' : ''}" ${id} title="${esc(title)}">
      ${live ? (f.conflict ? ib('conflict', 'triangle-alert', '解决冲突', 'red', id) : toggleBox([f], id)) : ''}
      <button type="button" class="file-main" data-act="choose-file" ${id}>${fileIcon(f.path)}<span class="filename ell">${esc(base(f.path))}</span><span class="directory ell">${esc(dir(f.path))}</span></button>
      ${badge(f.status)}
    </div>`;
  }
  if (files.length > fileLimit) body += btn('files-more', '加载更多文件', '', '', 'link');
  return body;
}

function changedFiles() {
  const q = S.query.toLowerCase();
  return S.status.files
    .filter(
      (f) =>
        (f.path.toLowerCase().includes(q) || f.oldPath?.toLowerCase().includes(q)) &&
        (S.filter === 'all' || f[S.filter])
    )
    .sort(
      (a, b) =>
        order.indexOf(a.status) - order.indexOf(b.status) ||
        priority(a) - priority(b) ||
        a.path.localeCompare(b.path)
    );
}
function renderFiles() {
  const live = !S.detail;
  const files = live ? changedFiles() : S.detail.files;
  const target = $('#filelist');
  const pos = target.scrollTop;
  target.innerHTML =
    fileRows(files, live) ||
    empty(
      live ? 'files' : 'file-diff',
      live ? (S.status.files.length ? '没有匹配的文件' : '没有未提交的变更') : '没有文件差异'
    );
  target.scrollTop = pos;
}
function editor() {
  const n = S.staged.length;
  return `<div class="commit-panel">
    <div class="row commit-label"><b>提交说明</b><i class="grow"></i><button type="button" data-act="review-staged" title="切换查看所有已暂存的文件" class="muted">已暂存 <strong>${n}</strong> / ${S.status.files.length}</button>${help('commit')}</div>
    <textarea id="message" placeholder="${n ? '填写提交说明…' : '勾选要提交的文件，再填写提交说明…'}" maxlength="100000" aria-label="提交说明" spellcheck="false">${esc(S.draft)}</textarea>
    ${accountButton(true)}
    <div class="commit-action">
      ${btn('commit', '提交' + (n ? ' (' + n + ')' : '') + `<kbd>${primaryKey} + Enter</kbd>`, 'git-commit-horizontal', '提交已暂存的文件到本地仓库', 'primary grow', !n || S.status.operation ? 'disabled' : '')}
      ${ib('commit-menu', 'chevron-down', '更多提交方式', 'primary')}
    </div>
  </div>`;
}
export function workShell(sidebar) {
  $('#main').innerHTML =
    `<aside id="sidebar">${sidebar}</aside><div id="resize" role="separator" aria-label="拖动调整侧栏宽度"></div><section id="viewer"></section>`;
  const handle = $('#resize');
  handle.onpointerdown = (e) => {
    handle.setPointerCapture(e.pointerId);
    handle.onpointermove = (ev) => {
      document.documentElement.style.setProperty(
        '--side',
        Math.min(Math.max(ev.clientX, 268), innerWidth * 0.5) + 'px'
      );
    };
    handle.onlostpointercapture = () => (handle.onpointermove = null);
  };
}
export function drawChanges(keepFile = false) {
  const oldPos = $('#filelist')?.scrollTop || 0;
  const focused = document.activeElement?.id === 'message';
  const selection = $('#message')?.selectionStart;
  S.detail = null;
  const q = searchOpen || S.query;
  const files = changedFiles();
  if (!S.status.files.some((f) => f.path === S.path)) {
    S.path = files[0]?.path || '';
    S.mode = 'working';
    if (!keepFile) S.collapsed.clear();
  }
  const n = S.status.files.length;
  workShell(`<div class="side-head">
    <h2>本次变更</h2><span class="count">${n}</span><i class="grow"></i>
    ${ib('search-file', 'search', `搜索文件  ${primaryKey} + F`, q ? 'chosen' : '')}
    ${ib('filter-files', 'list-filter', '筛选暂存状态', S.filter !== 'all' ? 'chosen' : '')}
    ${ib('list-menu', 'ellipsis', '变更操作')}
  </div>
  ${q ? `<div class="searchbox">${icon('search')}<input type="search" id="q" value="${esc(S.query)}" placeholder="搜索文件或路径" aria-label="搜索文件或路径">${ib('close-search', 'x', '收起搜索')}</div>` : ''}
  ${S.filter !== 'all' ? `<div class="filter-row">${btn('reset-filter', S.filter === 'staged' ? '已暂存' : '未暂存', 'x', '', 'chosen')}</div>` : ''}
  <div id="filelist"></div>
  ${editor()}`);
  renderFiles();
  $('#filelist').scrollTop = oldPos;
  if (q)
    $('#q').oninput = (e) => {
      S.query = e.target.value;
      renderFiles();
    };
  $('#message').oninput = (e) => {
    S.draft = e.target.value;
  };
  if (focused) {
    $('#message').focus();
    $('#message').setSelectionRange(selection, selection);
  }
  return drawFile();
}

export function showDetail(sidebar, preferred) {
  S.mode = 'commit';
  S.path = S.detail.files.find((f) => f.path === preferred)?.path || S.detail.files[0]?.path || '';
  $('#main').classList.remove('file-open');
  workShell(sidebar + '<div id="filelist" class="detail-files"></div>');
  renderFiles();
  return drawFile();
}
export function destroyDiff() {
  viewer?.destroy();
  viewer = null;
  cached = null;
  diffRequest?.abort();
}
function diffHead(f) {
  return `<div class="viewer-head">
    ${ib('back-sidebar', 'chevron-left', '返回文件列表', 'back-sidebar')}
    <div class="file-title row" title="${esc(f.path)}">${fileIcon(f.path)}<b class="ell">${esc(base(f.path))}</b></div>
    <div id="stats"></div><i class="grow"></i>
    ${btn('source-open', '查看源码', 'code-xml', '查看完整源码和函数大纲', 'open-code-btn')}
    ${btn('full-diff', '全文', 'align-justify', S.diffFull ? '折叠未修改的代码' : '完整显示所有未修改的代码', 'full-code-btn ' + (S.diffFull ? 'chosen' : ''), `aria-pressed="${!!S.diffFull}"`)}
    ${canPick(f) ? btn('stage-hunk', '暂存此块', 'plus', '仅暂存当前选中的一处差异', 'hunk-btn link') : ''}
    <div class="chunk-nav">${ib('prev', 'arrow-up', `上一处差异  ${altKey} + ↑`)}<span id="chunk">– / –</span>${ib('next', 'arrow-down', `下一处差异  ${altKey} + ↓`)}</div>
    <i class="sep"></i><div class="segment">
      ${btn('split', '双栏', 'columns-2', '左右对比', S.layout === 'split' ? 'pressed' : '')}
      ${btn('unified', '单栏', 'rows-2', '统一对比', S.layout === 'unified' ? 'pressed' : '')}
    </div>
    ${ib('wrap', 'wrap-text', '自动换行', S.wrap ? 'chosen' : '')}
    ${ib('file-menu', 'ellipsis', '文件与对比选项')}
  </div>`;
}
function captions() {
  const mode = S.mode,
    d = S.detail;
  const before = d ? short(d.from) || '空版本' : mode === 'unstaged' ? '暂存区' : 'HEAD';
  const after = d ? short(S.selected.to || d.to) : mode === 'staged' ? '暂存区' : '工作区';
  const oldText = d || mode === 'unstaged' ? '' : short(S.status.head) || '首次提交前';
  const sub =
    mode === 'working'
      ? '当前修改'
      : mode === 'unstaged'
        ? '未暂存的修改'
        : mode === 'staged'
          ? '将要提交的修改'
          : '';
  const right = d ? 'git-commit-horizontal' : mode === 'staged' ? 'layers' : 'file-pen-line';
  const item = (ico, text, suffix) =>
    `<div class="version">${icon(ico, 15)}<span>${esc(text)}</span>${suffix ? `<small>${esc(suffix)}</small>` : ''}</div>`;
  return `<div class="versions ${S.layout === 'unified' ? 'single' : ''}">${item(before === '暂存区' ? 'layers' : 'git-commit-horizontal', before, oldText)}${S.layout === 'unified' ? icon('arrow-right', 14) : ''}${item(right, after, sub)}</div>`;
}
export function paintDiff() {
  if (!cached) return;
  viewer?.destroy();
  const f = S.selected;
  $('#viewer').innerHTML =
    diffHead(f) +
    (f.conflict
      ? `<div class="conflict-row">${icon('triangle-alert')}此文件存在冲突${btn('conflict', '解决冲突', '', '', 'border')}</div>`
      : '') +
    (f.staged && f.unstaged
      ? `<div class="partial-row">部分已暂存${['working', 'staged', 'unstaged'].map((mode, i) => btn('mode', ['全部', '已暂存', '未暂存'][i], '', '', mode === S.mode ? 'chosen' : '', `data-mode="${mode}"`)).join('')}${btn('stage-file', '暂存剩余修改', '', '', 'link')}</div>`
      : '') +
    captions() +
    '<div id="diffbody"></div>';
  $('#stats').innerHTML = `<span class="green">+${cached.added}</span><span class="red">−${cached.removed}</span>`;
  viewer = renderDiff(
    $('#diffbody'),
    { ...cached, full: !!S.diffFull },
    {
      layout: S.layout,
      wrap: S.wrap,
      onChange: chunk,
      onDefinition: (point) => A.definition(point),
    }
  );
  chunk(viewer.current, viewer.count);
  A.foot(language(f.path), cached.eol, !!cached.binary);
}
function chunk(index, count) {
  if (!$('#chunk')) return;
  $('#chunk').textContent = index + ' / ' + count;
  for (const b of $$('.chunk-nav button')) b.disabled = count < 2;
}
async function drawFile() {
  destroyDiff();
  const f = S.selected;
  const el = $('#viewer');
  if (!f) {
    el.innerHTML = S.detail
      ? empty('file-diff', '没有可显示的差异')
      : S.status.files.length
        ? empty('files', '选择一个文件查看差异')
        : empty(
            'circle-check',
            '工作区很干净',
            S.status.head
              ? '所有修改都已提交，可查看历史记录或切换分支。'
              : '在项目文件夹中添加文件后，刷新即可开始首次提交。',
            btn('folder', '打开文件夹', 'folder-open', '', 'border') +
              btn('refresh', '刷新', 'refresh-cw', '', 'primary')
          );
    A.foot();
    return;
  }
  el.innerHTML = diffHead(f) + captions() + loading('读取文件差异…');
  const controller = (diffRequest = new AbortController());
  try {
    const result = await request(
      'diff',
      {
        path: f.path,
        oldPath: f.oldPath,
        mode: S.mode,
        from: S.detail?.from,
        to: f.to || S.detail?.to,
        ignoreSpace: !!S.settings.ignoreSpace,
      },
      controller.signal
    );
    if (controller.signal.aborted) return;
    cached = result;
    paintDiff();
  } catch (e) {
    if (e.name !== 'AbortError')
      el.innerHTML =
        diffHead(f) +
        empty('circle-alert', '无法对比文件', friendly(e), btn('refresh', '重试', 'refresh-cw', '', 'border'));
  }
}

function chooseFile(i) {
  const f = visible[i];
  S.path = f.path;
  S.mode = S.detail ? 'commit' : 'working';
  $$('.file-row').forEach((r) => r.classList.toggle('selected', Number(r.dataset.i) === i));
  $('#main').classList.add('file-open');
  return drawFile();
}

export function diffTarget(side) {
  const f = S.selected;
  if (!f) return {};
  const left = side ? side === 'left' : f.status === 'D';
  const rev = S.detail
    ? left
      ? S.detail.from
      : f.to || S.detail.to
    : left
      ? S.mode === 'unstaged'
        ? 'index'
        : S.status.head
      : S.mode === 'staged'
        ? 'index'
        : '';
  const path = left && S.mode !== 'unstaged' && f.oldPath ? f.oldPath : f.path;
  const top = side ? null : viewer?.location();
  return { path, rev, line: top?.line > 6 ? top.line : undefined };
}

export function diffSnapshot() {
  const { view, mode, path, query, filter, detail, history, diffFull } = S;
  if (view !== 'changes' && !detail) return null;
  return {
    view,
    mode,
    path,
    query,
    filter,
    detail,
    history,
    diffFull,
    collapsed: new Set(S.collapsed),
    pos: viewer?.location(),
    sideScroll: $('#filelist')?.scrollTop || 0,
    mobileOpen: $('#main').classList.contains('file-open'),
  };
}

export async function restoreDiff(point) {
  const { pos, sideScroll, mobileOpen, ...data } = point;
  const id = A.step();
  destroyDiff();
  Object.assign(S, data);
  A.chrome();
  if (data.detail) await A.displayDetail(data.detail, data.path);
  else await drawChanges(true);
  if (!A.current(id)) return;
  $('#main').classList.toggle('file-open', !!mobileOpen);
  if ($('#filelist')) $('#filelist').scrollTop = sideScroll || 0;
  if (pos && S.path === data.path) viewer?.restore(pos);
}
function stage(files, force) {
  const unstaging = force === 'unstage' || (!force && files.every((f) => f.staged));
  const paths = files.filter((f) => !f.conflict && (unstaging ? f.staged : f.unstaged)).map((f) => f.path);
  if (!paths.length) throw Error(unstaging ? '没有已暂存的文件。' : '没有可暂存的文件。');
  return A.run(unstaging ? 'unstage' : 'stage', { paths });
}
async function discard(f) {
  const paths = [f.path];
  const { check } = await request('discard-check', { paths });
  confirmAction(
    '放弃未暂存的修改？',
    `<p>${esc(f.path)}</p>` + note('将用暂存区的版本覆盖工作区文件。未暂存的修改无法通过 Git 恢复。', true),
    '放弃修改',
    () => A.run('discard', { paths }, { check }),
    true
  );
}
function canPick(f) {
  return (
    cached?.hunkToken &&
    f.status === 'M' &&
    f.y === 'M' &&
    !f.submodule &&
    (S.mode === 'unstaged' || (S.mode === 'working' && !f.staged))
  );
}
function fileMenu(el, f) {
  const live = !S.detail;
  menu(
    el,
    (live
      ? (f.conflict
          ? entry('conflict', '解决冲突', 'triangle-alert')
          : (canPick(f) ? entry('stage-hunk', '暂存当前差异块', 'file-input') : '') +
            (f.x === '?' && f.path !== '.gitignore' ? entry('ignore-file', '加入 .gitignore', 'eye-off') : '') +
            (f.unstaged ? entry('stage-file', '暂存文件', 'plus') : '') +
            (f.staged ? entry('unstage-file', '取消暂存', 'minus') : '') +
            (f.unstaged && f.x !== '?' && !f.submodule
              ? entry('discard', '放弃未暂存的修改', 'undo-2', '', 'caution')
              : '')) +
        '<hr>' +
        entry('mode', '全部修改', 'file-diff', '', S.mode === 'working' ? 'chosen' : '', 'data-mode="working"') +
        (f.staged
          ? entry('mode', '已暂存的修改', 'layers', '', S.mode === 'staged' ? 'chosen' : '', 'data-mode="staged"')
          : '') +
        (f.unstaged
          ? entry(
              'mode',
              '未暂存的修改',
              'file-text',
              '',
              S.mode === 'unstaged' ? 'chosen' : '',
              'data-mode="unstaged"'
            )
          : '') +
        '<hr>'
      : '') +
      entry('source-open', '查看完整源码', 'code-xml') +
      entry('full-diff', S.diffFull ? '折叠未更改的代码' : '显示全文', 'align-justify') +
      entry('ignore-space', '忽略空白字符', S.settings.ignoreSpace ? 'check' : 'square') +
      entry('copy-path', '复制相对路径', 'copy') +
      entry('file-history', '查看文件历史', 'history') +
      entry('folder', '打开项目文件夹', 'folder-open'),
    true
  );
}
export async function workspaceAction(act, el) {
  const i = el?.dataset.i,
    f = S.selected;
  switch (act) {
    case 'choose-file':
      return chooseFile(+i);
    case 'full-diff': {
      const pos = viewer?.location();
      S.diffFull = !S.diffFull;
      paintDiff();
      if (pos) viewer?.restore(pos);
      return;
    }
    case 'back-sidebar':
      return $('#main').classList.remove('file-open');
    case 'search-file':
    case 'close-search':
      searchOpen = act === 'search-file' && !searchOpen;
      if (!searchOpen) S.query = '';
      drawChanges(true);
      $('#q')?.focus();
      return;
    case 'filter-files':
      return menu(
        el,
        ['all', 'staged', 'unstaged']
          .map((v, i) =>
            entry(
              'filter',
              ['全部文件', '已暂存', '未暂存'][i],
              S.filter === v ? 'check' : 'file',
              '',
              '',
              `data-filter="${v}"`
            )
          )
          .join(''),
        false
      );
    case 'filter':
    case 'reset-filter':
      S.filter = el.dataset.filter || 'all';
      return drawChanges(true);
    case 'review-staged':
      S.query = '';
      searchOpen = false;
      S.collapsed.clear();
      S.filter = S.filter === 'staged' ? 'all' : 'staged';
      S.path = changedFiles()[0]?.path || '';
      S.mode = S.filter === 'staged' ? 'staged' : 'working';
      return drawChanges(true);
    case 'list-menu':
      return menu(
        el,
        entry('stage-all', '暂存全部', 'plus') +
          entry('unstage-all', '取消全部暂存', 'minus') +
          entry('stash-save', '储藏修改', 'archive') +
          '<hr>' +
          entry('learn', '如何选择要提交的文件', 'circle-help', '', '', 'data-lesson="commit"')
      );
    case 'collapse': {
      const type = el.dataset.group;
      if (S.collapsed.has(type)) S.collapsed.delete(type);
      else S.collapsed.add(type);
      return renderFiles();
    }
    case 'files-more':
      fileLimit += 500;
      return renderFiles();
    case 'stage-group':
      return stage(visibleGroups[el.dataset.group]);
    case 'toggle-stage':
      return stage([visible[i]]);
    case 'stage-hunk':
      return A.run('stage-hunk', { path: f.path, index: viewer.current, hunkToken: cached.hunkToken });
    case 'stage-all':
    case 'unstage-all':
      return stage(S.status.files, act.split('-')[0]);
    case 'stage-file':
    case 'unstage-file':
      return stage([f], act.split('-')[0]);
    case 'discard':
      return discard(f);
    case 'ignore-file':
      return confirmAction(
        '忽略这个文件？',
        `<p>${esc(f.path)}</p>` +
          note(
            '将向仓库根目录的 .gitignore 追加此文件的路径。文件保留在本机，提交 .gitignore 后规则也会对队友生效。'
          ),
        '添加规则',
        () => A.run('ignore-file', { path: f.path })
      );
    case 'conflict':
      return A.conflict(i != null ? visible[i] : f);
    case 'file-menu':
      return fileMenu(el, f);
    case 'copy-path':
      return copy(f.path);
    case 'file-history':
      return A.history({ path: f.path });
    case 'commit-menu':
      return menu(
        el,
        entry('commit', '提交到本地', 'git-commit-horizontal', `${primaryKey} + Enter`) +
          entry('commit-push', '提交并推送…', 'arrow-up') +
          entry('amend', '修改上一次提交…', 'pencil')
      );
    case 'mode':
      S.mode = el.dataset.mode;
      return drawFile();
    case 'prev':
      return viewer?.prev();
    case 'next':
      return viewer?.next();
    case 'wrap':
    case 'split':
    case 'unified':
    case 'ignore-space': {
      const value =
        act === 'ignore-space'
          ? { ignoreSpace: !S.settings.ignoreSpace }
          : act === 'wrap'
            ? { wrap: !S.wrap }
            : { layout: act };
      A.pref(value);
      if (act === 'ignore-space') return drawFile();
      return paintDiff();
    }
  }
}

export function contextFile(e) {
  const row = e.target.closest('.file-row');
  if (!row) return;
  e.preventDefault();
  const i = Number(row.dataset.i);
  chooseFile(i);
  fileMenu(
    {
      getBoundingClientRect: () => ({
        right: e.clientX + 170,
        left: e.clientX,
        top: e.clientY,
        bottom: e.clientY,
      }),
    },
    visible[i]
  );
}
