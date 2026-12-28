import { primaryKey } from './keys.js';
import {
  $,
  $$,
  icon,
  esc,
  btn,
  ib,
  entry,
  api,
  appearanceButton,
  appearanceMenu,
  empty,
  loading,
  note,
  dlg,
  closeMenu,
  menu,
  toast,
  showError,
  friendly,
  confirmAction,
  short,
} from './ui.js';
import { S, A, request } from './state.js';
import { cachedBranches, readBranches, updateRefs, invalidateRefs } from './refs.js';
import { drawChanges, workspaceAction, contextFile, destroyDiff } from './workspace.js';
import { drawPage, updateBranchPanels, pageAction, history, displayDetail } from './pages.js';
import { accountAction, accountButton } from './accounts.js';
import { dialogAction, openLearning, conflict, openImport, settings, sync } from './dialogs.js';
import { codeAction, codeKey, enterBrowser, refreshCode, leaveCode, definition, trailButtons } from './code.js';

const tabs = [
  ['changes', '工作区', 'panels-top-left'],
  ['browse', '全部文件', 'folder-tree'],
  ['history', '提交历史', 'history'],
  ['branches', '分支', 'git-branch'],
  ['stash', '储藏', 'archive'],
];
const caret = icon('chevron-down', 14).replace('<svg ', '<svg class="caret" ');
const ops = { merge: '合并', rebase: '变基', 'cherry-pick': '拣选', revert: '撤销提交' };
const guard =
  (fn) =>
  (...args) =>
    Promise.resolve()
      .then(() => fn(...args))
      .catch(showError);
let seq = 0,
  pendingStatus,
  lastRefresh = 0,
  locale = [];
function chrome() {
  const s = S.status;
  document.title = (S.project?.name ? S.project.name + ' · ' : '') + 'GitLeaf';
  const branch = S.branch + (s && !s.branch ? ' ' + short(s.head) : '');
  $('#bar').innerHTML =
    `<div class="brand"><img src="./leaf.svg" alt=""><span>GitLeaf</span></div><i class="sep"></i>
    ${btn('projects', `<span class="ell">${esc(S.project?.name || '选择项目')}</span>${caret}`, 'folder-closed', S.project?.root || '管理项目', 'project')}
    ${s ? btn('quick-branches', `<span class="ell">${esc(branch)}</span>${caret}`, 'git-branch', '切换或创建分支', 'branch') : ''}
    <i class="grow"></i>
    ${
      s
        ? btn('fetch', '获取', 'cloud-download', '获取远端信息，不改变本地文件', 'sync-btn optional') +
          btn(
            'pull',
            '<b class="word">拉取</b>' + (s.behind ? `<span>${s.behind}</span>` : ''),
            'arrow-down',
            '拉取远端更新，分叉时先选择处理方式',
            'sync-btn'
          ) +
          btn(
            'push',
            '<b class="word">推送</b>' + (s.ahead ? `<span>${s.ahead}</span>` : ''),
            'arrow-up',
            '推送已提交的修改',
            'sync-btn'
          ) +
          ib('tools', 'ellipsis', '更多操作') +
          '<i class="sep"></i>'
        : ''
    }
    ${btn('learn', '<span class="word">学习中心</span>' + (!S.progress.length ? '<i></i>' : ''), 'book-open', '学习中心  F1', 'tutor')}
    ${accountButton()}
    ${appearanceButton(S.settings.theme)}
    ${ib('settings', 'settings', '设置')}
  `;
  $('#nav').innerHTML =
    tabs
      .map(([id, text, ico]) =>
        btn(
          'nav',
          text,
          ico,
          '',
          'tab ' + (id === S.view ? 'active' : ''),
          `data-id="${id}" ${s ? '' : 'disabled'} ${id === S.view ? 'aria-current="page"' : ''}`
        )
      )
      .join('') +
    `<i class="grow"></i><div class="row nav-right">${S.view === 'changes' || S.detail ? trailButtons(true) : ''}
    ${s ? btn('project-search', `<span>全局搜索</span><kbd>${primaryKey} ⇧ F</kbd>`, 'search', `在项目中搜索代码  ${primaryKey} + Shift + F`, 'project-search') : ''}
    ${S.project?.demo ? btn('demo-info', '练习项目', 'graduation-cap', '本机练习仓库 · 查看说明', 'demo') : ''}
    ${btn('import', '导入项目', 'plus', '导入、初始化或克隆项目', 'optional')}
    <i class="sep"></i>${ib('refresh', 'refresh-cw', `刷新  ${primaryKey} + R`)}</div>`;
  const b = $('#banner');
  b.hidden = !s?.operation && !s?.files.some((f) => f.conflict);
  if (!b.hidden) {
    const n = s.files.filter((f) => f.conflict).length;
    b.innerHTML =
      icon('triangle-alert') +
      `<b>${s.operation ? ops[s.operation] + '进行中' : '存在文件冲突'}</b><span>${n ? '还有 ' + n + ' 个冲突文件，解决后请暂存。' : '检查暂存区后可继续操作。'}</span><i class="grow"></i>` +
      btn('learn', '解决指南', 'book-open', '', '', 'data-lesson="conflict"') +
      (s.operation
        ? btn('abort', '中止', '', '', 'border') +
          (s.operation !== 'merge' ? btn('skip', '跳过', '', '', 'border') : '') +
          btn('continue', '继续' + ops[s.operation], 'play', '', 'primary', n ? 'disabled' : '')
        : '') +
      (S.view !== 'changes' ? btn('nav', '查看文件', '', '', 'border', 'data-id="changes"') : '');
  }
  locale = [];
  foot();
}
function foot(...file) {
  if (file.length) locale = file;
  const [lang, eol, binary] = locale;
  const s = S.status;
  $('#foot').innerHTML =
    (s
      ? `<span title="Git ${esc(S.version)}"><i class="dot"></i>Git ${esc(S.version.split('.windows')[0])}</span>
    <button data-act="quick-branches" title="${esc(s.upstream || '尚未关联远端分支')}">${icon('git-branch', 13)}<span class="ell">${esc(S.branch)}</span></button>
    <button data-act="sync" class="extra" title="落后 / 领先远端">${icon('arrow-down', 12)}${s.behind} ${icon('arrow-up', 12)}${s.ahead}</button>`
      : '') +
    '<i class="grow"></i>' +
    (lang
      ? `<span class="extra">${esc(lang)}</span>${binary ? '' : `<span class="extra">UTF-8</span><span class="extra">${esc(eol)}</span>`}`
      : '') +
    `<button data-act="shortcuts" class="optional" title="查看快捷键">${icon('keyboard', 15)} 快捷键</button>`;
}
function projectMenu(el) {
  menu(
    el,
    `<div class="menu-label">我的项目</div>` +
      S.projects
        .map(
          (p) => `<div class="menu-proj">
    ${btn('select-project', `<span class="ell">${esc(p.name)}${p.demo ? ' · 练习' : ''}<small>${esc(p.root)}</small></span>`, p.id === S.active ? 'check' : 'folder', p.root, 'menu-item ' + (p.id === S.active ? 'link' : ''), `data-id="${p.id}"`)}
    ${ib('forget', 'x', '从列表移除', 'muted', `data-id="${p.id}"`)}</div>`
        )
        .join('') +
      '<hr>' +
      entry('import', '导入项目', 'folder-plus', '', 'link') +
      entry('init', '初始化仓库', 'plus') +
      entry('clone', '克隆远程仓库', 'cloud-download') +
      '<hr>' +
      entry('practice', '打开练习项目', 'graduation-cap')
  );
}
async function quickBranches(el) {
  const popup = $('#menu');
  if (!popup.hidden && popup.source === el) return closeMenu();
  const data = cachedBranches(true);
  if (data) showBranches(el, data);
  if (cachedBranches()) return;
  if (!data) menu(el, '<div class="menu-label" role="status">正在读取本地分支…</div>');
  const label = popup.querySelector('.menu-label');
  if (data && label) label.textContent = '本地分支 · 正在更新';
  try {
    const latest = await readBranches();
    if (S.view === 'branches' && !S.detail && latest !== data) updateBranchPanels(latest);
    if (!el.isConnected || popup.hidden || popup.source !== el || !label?.isConnected) return;
    if (latest === data) {
      label.textContent = '本地分支';
      return;
    }
    const focus = popup.contains(document.activeElement) ? document.activeElement.dataset.name : null;
    closeMenu();
    showBranches(el, latest);
    if (focus) [...popup.querySelectorAll('[data-name]')].find((b) => b.dataset.name === focus)?.focus();
  } catch (error) {
    if (label?.isConnected && popup.source === el) closeMenu();
    throw error;
  }
}
function showBranches(el, data) {
  menu(
    el,
    entry('branch-create', '新建分支', 'git-branch-plus', '', 'link') +
      '<hr><div class="menu-label">本地分支</div>' +
      data.branches
        .filter((b) => !b.remote)
        .sort((a, b) => Number(b.current) - Number(a.current))
        .slice(0, 12)
        .map((b) =>
          entry(
            'switch',
            b.name,
            b.current ? 'check' : 'git-branch',
            '',
            b.current ? 'chosen' : '',
            `data-name="${esc(b.name)}" ${b.current ? 'disabled' : ''}`
          )
        )
        .join('') +
      '<hr>' +
      entry('nav', '管理分支与标签', 'git-merge', '', '', 'data-id="branches"')
  );
}
function toolsMenu(el) {
  menu(
    el,
    entry('fetch', '获取远端', 'cloud-download', 'Fetch') +
      entry('sync', '远程管理', 'globe') +
      '<hr>' +
      entry('branch-create', '新建分支', 'git-branch-plus') +
      entry('merge', '合并分支', 'git-merge', 'Merge') +
      entry('rebase', '变基', 'git-pull-request', 'Rebase') +
      entry('stash-save', '储藏修改', 'archive', 'Stash') +
      '<hr>' +
      entry('compare', '对比两个版本', 'git-compare') +
      entry('reflog', '操作记录与恢复', 'history', 'Reflog') +
      '<hr>' +
      entry('folder', '打开项目文件夹', 'folder-open') +
      entry('terminal', '在终端打开项目', 'square-terminal'),
    true
  );
}
async function task(message, fn) {
  if (S.busy) throw Error('正在执行操作，请稍后再试。');
  S.busy = true;
  const timer = setTimeout(() => {
    const el = $('#busy');
    el.innerHTML = `<span class="spin">${icon('loader-circle')}</span>${esc(message)}`;
    el.hidden = false;
  }, 360);
  try {
    return await fn();
  } finally {
    clearTimeout(timer);
    $('#busy').hidden = true;
    S.busy = false;
  }
}
async function library(name, data) {
  const info = await task(
    name === 'practice'
      ? '正在准备练习仓库…'
      : name === 'open' && data.type === 'clone'
        ? '正在克隆仓库…'
        : '正在载入项目…',
    () => api(name, data)
  );
  const changed = S.active !== info.active;
  Object.assign(S, info);
  window.gitLeafTheme.save(S.settings.theme);
  document.documentElement.style.setProperty('--code-size', (S.settings.fontSize || 14) + 'px');
  if (changed) {
    Object.assign(S, {
      status: null,
      view: 'changes',
      history: {},
      detail: null,
      query: '',
      filter: 'all',
      path: '',
      mode: 'working',
    });
    S.collapsed.clear();
  }
  if (dlg.open) dlg.close();
  await refresh(true);
}
function resetPanel() {
  leaveCode(true);
  destroyDiff();
  $('#main').className = '';
  S.detail = null;
  S.path = '';
  S.mode = 'working';
  S.filter = 'all';
  S.query = '';
  S.collapsed.clear();
}
async function refresh(force = false, manual = false) {
  const id = ++seq;
  if (force || manual) invalidateRefs();
  closeMenu();
  if (!S.project) {
    resetPanel();
    S.status = null;
    chrome();
    $('#main').innerHTML = empty(
      'folder-git-2',
      '打开你的第一个项目',
      '导入现有仓库，或从本地练习项目开始。',
      btn('practice', '打开练习项目', 'graduation-cap', '', 'border') +
        btn('import', '导入项目', 'plus', '', 'primary')
    );
    return;
  }
  if (force && S.view !== 'browse') {
    resetPanel();
    $('#main').innerHTML = loading('正在读取仓库…');
  }
  const checking = request('status');
  pendingStatus = checking;
  try {
    const state = await checking;
    if (id !== seq) return;
    S.status = state;
    updateRefs(state);
    lastRefresh = Date.now();
    chrome();
    if (S.view === 'browse') return refreshCode();
    if (S.view === 'changes') return drawChanges();
    if (S.detail && !force) return displayDetail(S.detail, S.path);
    return drawPage(S.view, id);
  } catch (e) {
    if (id !== seq) return;
    invalidateRefs();
    S.status = null;
    chrome();
    $('#main').innerHTML = empty(
      'circle-alert',
      '项目暂时无法打开',
      friendly(e),
      btn('refresh', '重试', 'refresh-cw', '', 'border') +
        btn('import', '导入其他项目', 'folder-open', '', 'primary')
    );
  } finally {
    if (pendingStatus === checking) pendingStatus = null;
  }
}
async function navigate(view, options) {
  if (dlg.open) dlg.close();
  closeMenu();
  if (view === 'import') return openImport();
  if (view === 'settings') return settings();
  if (view === 'accounts') return accountAction('accounts');
  if (view === 'sync' && S.status) return sync();
  if (!S.status) return openImport();
  if (view === 'branches' && S.view === view && !S.detail && $('#branch-filter') && cachedBranches()) {
    updateBranchPanels(cachedBranches());
    return;
  }
  if (view === 'browse') return S.view === 'browse' ? refreshCode() : enterBrowser();
  ++seq;
  resetPanel();
  S.view = view;
  if (view === 'history') S.history = options || {};
  chrome();
  return view === 'changes' ? drawChanges() : drawPage(view, seq);
}
async function run(action, data = {}, options = {}) {
  const prev = S.view;
  const fast = ['stage', 'unstage', 'stage-hunk', 'discard', 'resolve'].includes(action);
  let result;
  try {
    ++seq;
    result = await task(action === 'pull-preview' ? '正在获取远端并检查分支…' : 'Git 正在执行操作…', () =>
      request('action', { action, data, stamp: S.status.stamp, check: options.check })
    );
  } catch (e) {
    await refresh(false, true);
    const paused = action === 'pull-integrate' && S.status?.operation;
    if (paused || (S.status?.files.some((f) => f.conflict) && !['resolve', 'resolve-text', 'stage'].includes(action))) {
      await navigate('changes');
      toast(friendly(e), true);
      return false;
    }
    throw e;
  }
  S.status = result.state;
  updateRefs(result.state, !fast && !['ignore-file', 'identity', 'resolve-text'].includes(action));
  lastRefresh = Date.now();
  if (action === 'pull-preview') {
    chrome();
    return result.preview;
  }
  // Closing a commit-and-push dialog while the commit runs cancels the subsequent network write.
  const proceed = !options.originForm || (dlg.open && options.originForm.isConnected);
  if (dlg.open) dlg.close();
  if (action === 'commit') S.draft = '';
  if (!options.silent) toast(result.message);
  if (fast) {
    S.mode = 'working';
    chrome();
    await drawChanges(true);
  } else {
    const next =
      options.view ||
      ([
        'branch-delete',
        'branch-rename',
        'tag-create',
        'tag-delete',
        'push-tag',
        'identity',
        'remote-add',
        'remote-url',
        'remote-remove',
        'fetch',
        'push',
      ].includes(action)
        ? prev
        : 'changes');
    await navigate(next, next === 'history' ? S.history : undefined);
  }
  return proceed;
}
let prefsQueue = Promise.resolve();
function pref(changes) {
  if (changes.lesson) {
    if (!S.progress.includes(changes.lesson)) S.progress.push(changes.lesson);
    $('.tutor i')?.remove();
  } else Object.assign(S.settings, changes);
  if (changes.theme) {
    window.gitLeafTheme.save(changes.theme);
    const toggle = $('#bar .appearance-toggle');
    if (toggle) toggle.outerHTML = appearanceButton(changes.theme);
  }
  prefsQueue = prefsQueue.then(() => api('prefs', changes)).catch(showError);
  return prefsQueue;
}
Object.assign(A, {
  foot,
  navigate,
  refresh,
  run,
  library,
  pref,
  task,
  history,
  displayDetail,
  definition,
  conflict,
  chrome,
  current: (id) => id === seq,
  step: () => ++seq,
});

async function dispatch(act, el) {
  if (act === 'hide-toast') {
    $('#toast').hidden = true;
    return;
  }
  if (act === 'close') {
    dlg.close();
    return;
  }
  if (S.busy) return;
  // A refresh can replace the toolbar and change the checkout. Wait only
  // for its status reply, never the diff, before opening a ref-based view.
  if (pendingStatus && (['quick-branches', 'merge', 'rebase', 'compare', 'push', 'commit-push', 'pull'].includes(act) ||
      (act === 'nav' && el.dataset.id === 'branches'))) {
    const project = S.active, id = seq;
    try { await pendingStatus; } catch { return; } // refresh displays the error
    if (S.busy || project !== S.active || !S.status || id !== seq) return;
    if (act === 'quick-branches') el = $('#bar .branch');
  }
  switch (act) {
    case 'nav':
      return navigate(el.dataset.id);
    case 'appearance':
      return appearanceMenu(el, S.settings.theme);
    case 'set-appearance':
      return pref({ theme: el.dataset.themeMode });
    case 'projects':
      return projectMenu(el);
    case 'quick-branches':
      return quickBranches(el);
    case 'select-project':
      return library('select', { id: el.dataset.id });
    case 'forget': {
      const p = S.projects.find((p) => p.id === el.dataset.id);
      return confirmAction(
        '从项目列表移除？',
        `<p>${esc(p.root)}</p>` + note('仅从 GitLeaf 列表移除，磁盘上的文件和 Git 仓库都会保留。'),
        '移除',
        () => library('forget', { id: p.id })
      );
    }
    case 'tools':
      return toolsMenu(el);
    case 'refresh':
      return refresh(false, true);
    case 'practice':
      return library('practice', {});
    case 'practice-new':
      return library('practice', { fresh: true });
    case 'folder':
    case 'terminal':
      await request('tool', { tool: act });
      return toast(act === 'folder' ? '已请求系统打开项目文件夹' : '已请求在项目目录打开终端');
    case 'learn':
      return openLearning(el?.dataset.lesson);
  }
  if (act === 'accounts' || act.startsWith('account-')) return accountAction(act, el);
  if (await codeAction(act, el)) return;
  if (await pageAction(act, el)) return;
  if (await dialogAction(act, el)) return;
  return workspaceAction(act, el);
}
document.addEventListener(
  'click',
  guard(async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.closest('#menu')) closeMenu();
    await dispatch(b.dataset.act, b);
  })
);
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#menu') && !$('#menu').source?.contains?.(e.target)) closeMenu();
  if (e.target === dlg) {
    const r = dlg.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close();
  }
});
document.addEventListener('contextmenu', contextFile);
window.addEventListener('resize', closeMenu);
document.addEventListener('keydown', (e) => {
  if (codeKey(e)) return;
  guard(async (e) => {
    if (e.key === 'Escape') {
      closeMenu();
      return;
    }
    if (dlg.open || S.busy) return;
    let act;
    if (e.key === 'F1') act = 'learn';
    if (e.key === 'F5' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'r')) act = 'refresh';
    if (S.status && S.view === 'changes' && (e.metaKey || e.ctrlKey)) {
      if (e.key === 'Enter') act = 'commit';
      if (e.key.toLowerCase() === 'f') act = 'search-file';
    }
    if (e.altKey && e.key === 'ArrowDown') act = 'next';
    if (e.altKey && e.key === 'ArrowUp') act = 'prev';
    if (act) {
      e.preventDefault();
      await dispatch(act);
    }
  })(e);
});
window.addEventListener(
  'focus',
  guard(async () => {
    if (S.busy || dlg.open || !S.active || Date.now() - lastRefresh < 2500 || S.view !== 'changes') return;
    await refresh();
  })
);
guard(async () => {
  try {
    await library('boot', {});
  } catch (e) {
    $('#main').innerHTML = empty(
      'triangle-alert',
      'GitLeaf 启动失败',
      friendly(e),
      btn('reload', '重新加载', 'refresh-cw', '', 'border')
    );
    $('[data-act=reload]').onclick = () => location.reload();
  }
})();
