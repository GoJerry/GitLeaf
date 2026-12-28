import { openPush } from './push.js';
import { cachedBranches, readBranches, readRemotes } from './refs.js';
import { authHint } from './accounts.js';
import { primaryKey, altKey } from './keys.js';
import {
  $,
  esc,
  short,
  icon,
  btn,
  ib,
  entry,
  modal,
  confirmAction,
  dlg,
  note,
  help,
  field,
  select,
  check,
  toast,
  showError,
  appearanceSettings,
  loading,
} from './ui.js';
import { S, A, inspect, request } from './state.js';
import { editConflict } from './conflict.js';
import { lessonCount, mountLearn } from './learn.js';

const nameAttr = (name) => `data-name="${esc(name)}"`;
const refLine = (ref, ico = 'git-branch') => `<div class="preview-path">${icon(ico)}<b>${esc(ref)}</b></div>`;
const describe = (s) => `<p>${esc(s)}</p>`;
function ask(title, body, submit, action, data, danger = false, lesson = '') {
  confirmAction(title, body, submit, () => A.run(action, data), danger, lesson ? help(lesson) : '');
}
const bind =
  (fn) =>
  (...args) =>
    Promise.resolve()
      .then(() => fn(...args))
      .catch(showError);
export function openLearning(lesson) {
  modal('学习中心', '<div id="learn"></div>', { size: 'learning', focus: false });
  mountLearn($('#learn'), {
    demo: !!S.project?.demo,
    icon,
    lesson,
    progress: S.progress,
    status: S.status,
    navigate: bind(A.navigate),
    mark: (id) => A.pref({ lesson: id }),
    practice: bind(() => A.library('practice', {})),
  });
}
export function openImport(type = 'open') {
  const clone = type === 'clone',
    init = type === 'init';
  const tabs = `<div class="segment">${[
    ['open', '本地导入'],
    ['init', '初始化'],
    ['clone', '克隆'],
  ]
    .map(([key, t]) => btn('import-mode', t, '', '', key === type ? 'pressed' : '', `data-type="${key}"`))
    .join('')}</div>`;
  modal(
    '导入项目',
    tabs +
      (clone ? field('url', '远程仓库地址', 'https://… 或 git@host:team/repo.git') : '') +
      `<div class="import-path"><div class="grow">${field('path', clone ? '克隆目标文件夹' : init ? '新仓库的文件夹' : '项目文件夹', '选择文件夹或粘贴绝对路径')}</div>${ib('browse', 'folder-open', '浏览本机目录', 'border')}</div>` +
      note(
        clone
          ? '请选择空目录或新的子目录，Git 会将文件下载到这里。认证使用本机 Git 的凭据。'
          : init
            ? '将创建本地 Git 仓库，默认分支为 main，已有文件仍保留在原目录。'
            : '可以选择 Git 仓库内的任意文件夹。项目保留在原位置，之后可从顶部快速切换。'
      ) +
      '<small class="muted">只打开信任的项目。提交等操作会使用本机 Git 配置，可能触发仓库钩子。</small>',
    {
      submit: clone ? '开始克隆' : init ? '初始化仓库' : '导入项目',
      footer: help('import'),
      onSubmit: (data) => A.library('open', { ...data, type }),
    }
  );
}
async function browse() {
  const input = $('#dlg-form [name=path]');
  const { path } = await request('pick');
  if (path && input.isConnected) input.value = path;
}
export async function settings() {
  const p = S.project;
  const id = S.status?.identity;
  const options = select(
    'fontSize',
    '代码字号',
    [12, 13, 14, 15, 16].map((i) => [i, i + ' px']),
    S.settings.fontSize || 14
  );
  modal(
    '设置',
    appearanceSettings(S.settings.theme) + '<hr>' +
    (id
      ? `<div><div class="row"><h3 class="grow ell">提交身份 · ${esc(p.name)}</h3>${btn('accounts', '管理账号', 'user-round', '', 'border')}</div><small class="muted">可从账号列表选择，也可直接修改下方姓名与邮箱。仅对当前仓库生效。</small></div>
    <div class="row"><div class="grow">${field('name', '用户名', '显示在提交记录中', id.name, '')}</div><div class="grow">${field('email', '邮箱', 'name@example.com', id.email, '')}</div></div><hr>`
      : btn('accounts', '管理提交账号', 'user-round', '', 'border')) +
      options +
      check('wrap', '自动换行', S.wrap) +
      check('ignoreSpace', '忽略空白字符', S.settings.ignoreSpace) +
      `<hr><div class="row wrap"><span class="muted">GitLeaf ${esc(S.appVersion)} · Git ${esc(S.version)}</span><i class="grow"></i>${btn('shortcuts', '快捷键', 'keyboard', '', 'link')}</div>
      <div class="row wrap about-links">
        <a href="https://github.com/GoJerry/GitLeaf" target="_blank" rel="noopener noreferrer">GitHub 项目</a>
        <a href="https://github.com/GoJerry/GitLeaf/releases/latest" target="_blank" rel="noopener noreferrer">查看新版本</a>
        <a href="https://github.com/GoJerry/GitLeaf/issues/new/choose" target="_blank" rel="noopener noreferrer">反馈问题</a>
        <i class="grow"></i>
        <a href="https://github.com/GoJerry/GitLeaf/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">MIT 许可</a>
      </div>`,
    {
      size: 'wide',
      submit: '保存设置',
      focus: false,
      onSubmit: async (data) => {
        if (id && (id.name !== data.name || id.email !== data.email)) {
          if (!data.name.trim() || !data.email.trim()) throw Error('请同时填写用户名和邮箱。');
          await A.run('identity', { name: data.name, email: data.email });
        }
        const opts = { theme: data.theme, fontSize: +data.fontSize, ignoreSpace: !!data.ignoreSpace, wrap: !!data.wrap };
        const redraw = opts.wrap !== S.wrap || opts.ignoreSpace !== !!S.settings.ignoreSpace ||
          opts.fontSize !== (S.settings.fontSize || 14);
        // A theme-only change must not pin the responsive wrapping default.
        if (opts.wrap === S.wrap && S.settings.wrap === undefined) delete opts.wrap;
        await A.pref(opts);
        if (redraw) {
          document.documentElement.style.setProperty('--code-size', opts.fontSize + 'px');
          await A.refresh();
        }
        toast('已保存设置');
      },
    }
  );
  const form = $('#dlg-form');
  $('.appearance-options', form).onchange = (event) => window.gitLeafTheme.apply(event.target.value);
  // Cancel, Escape and the account manager all dismiss the unsaved preview.
  const restore = () => {
    if (dlg.open && form.isConnected) return;
    window.gitLeafTheme.apply();
    observer.disconnect();
    dlg.removeEventListener('close', restore);
  };
  const observer = new MutationObserver(restore);
  observer.observe(dlg, { childList: true });
  dlg.addEventListener('close', restore);
}
function shortcuts() {
  const keys = [
    ['刷新项目', `${primaryKey} + R / F5`],
    ['查找变更文件 / 源码内容', `${primaryKey} + F`],
    ['查找文件，可加行号', `${primaryKey} + P`],
    ['搜索项目代码', `${primaryKey} + Shift + F`],
    ['搜索项目函数或类型', `${primaryKey} + T`],
    ['跳转到定义', `${primaryKey} + 单击 / ${primaryKey} + B / F12`],
    ['查找同名用法', 'Shift + F12'],
    ['上一个 / 下一个文件内匹配', 'Shift + F3 / F3'],
    ['上一个 / 下一个项目匹配', 'Shift + F4 / F4'],
    ['切换标签', 'Ctrl + Tab / Ctrl + Shift + Tab'],
    ['关闭当前标签', `${primaryKey} + W`],
    ['重新打开已关闭的标签', `${primaryKey} + Shift + T`],
    ['后退 / 前进', `${altKey} + ← / →`],
    ['筛选函数与类型', `${primaryKey} + Shift + O`],
    ['跳至行', `${primaryKey} + G`],
    ['提交暂存区', `${primaryKey} + Enter`],
    ['上一处差异', `${altKey} + ↑`],
    ['下一处差异', `${altKey} + ↓`],
    ['学习中心', 'F1'],
    ['关闭弹窗或菜单', 'Esc'],
  ];
  modal(
    '快捷键',
    `<div class="list-panel">${keys.map(([t, k]) => `<div class="row">${t}<i class="grow"></i><kbd>${k}</kbd></div>`).join('')}</div>`
  );
}
function demoInfo() {
  modal(
    '练习项目',
    describe(
      '练习仓库和它的远端 origin 都在这台电脑上。你可以自由试用提交、储藏、推送和回退，操作会真实保存在练习目录。'
    ) +
      refLine(S.project.root, 'folder') +
      `<div class="row wrap">${btn('practice-new', '新建一份练习', 'refresh-cw', '', 'border')}${btn('import', '导入自己的项目', 'folder-plus', '', 'border')}</div>` +
      `<hr><div class="row">已完成 ${S.progress.length} / ${lessonCount} 课<i class="grow"></i>${btn('learn', '打开学习中心', 'book-open', '', 'primary')}</div>`
  );
}

async function commit(act) {
  const amend = act === 'amend',
    push = act === 'commit-push';
  if (S.status.operation) throw Error('请通过顶部提示条继续或中止当前操作。');
  if (!amend && !S.staged.length) throw Error('请先勾选需要提交的文件。');
  if (!amend && !S.draft.trim()) {
    $('#message')?.focus();
    throw Error('请填写提交说明。');
  }
  if (amend) {
    if (!S.status.head) throw Error('请先完成首次提交。');
    const { commit: c } = await inspect('detail', { ref: 'HEAD' });
    return modal(
      '修改上一次提交',
      refLine(short(c.hash) + ' · ' + c.subject, 'git-commit-horizontal') +
        `<label class="field">提交说明<textarea rows="4" name="message" maxlength="100000" required>${esc(S.draft || c.subject + (c.body ? '\n\n' + c.body : ''))}</textarea></label>` +
        note(
          '已暂存的 ' + S.staged.length + ' 个文件会并入上一次提交，并生成新的提交哈希。不要改写已共享的历史。',
          true
        ),
      { submit: '确认修改', danger: true, onSubmit: (d) => A.run('commit', { message: d.message, amend: true }) }
    );
  }
  if (push) return sync('commit-push');
  const extra = S.staged.filter(
    (f) =>
      f.unstaged ||
      !f.path.toLowerCase().includes(S.query.toLowerCase()) ||
      S.filter === 'unstaged' ||
      S.collapsed.has(f.status) ||
      /(^|\/)\.env($|\.)|\.(key|p12|pem)$|(^|\/)id_(rsa|ed25519)$/i.test(f.path)
  );
  if (extra.length) {
    const names = extra
      .slice(0, 8)
      .map((f) => f.path + (f.unstaged ? ' （仅暂存部分）' : ''))
      .join('\n');
    return confirmAction(
      '检查本次提交',
      describe(
        '将提交暂存区中的全部 ' + S.staged.length + ' 个文件，包括部分暂存、视图中隐藏或可能含凭据的文件。'
      ) + note(names + (extra.length > 8 ? '\n…' : ''), true),
      '确认提交',
      () => A.run('commit', { message: S.draft })
    );
  }
  await A.run('commit', { message: S.draft });
}
// Keep each confirmation bound to the exact project and fetched commit that were reviewed.
const pullPlans = new WeakMap();
const hasTrackedChanges = () => S.status.files.some((file) => file.x !== '?');
const localChangesHint = () => S.status.files.length
  ? note('与本次更新无关的修改可以保留。若会覆盖本地文件，Git 会停止并列出需要处理的文件。')
  : '';
const rebaseBlocked = '变基前需要先提交或储藏已跟踪文件的修改和暂存内容。';

function pullSummary({ branch, target, remote, ahead, behind, head, hash, relation }) {
  const row = (side, label, ref, amount, id) =>
    `<div class="pull-line">${icon(side, 16)}<span>${label}</span><b>${esc(ref)}</b>
      <code title="${esc(id)}">${esc(short(id))}</code><strong>独有 ${esc(amount)} 个提交</strong></div>`;
  return `<div class="pull-summary" data-relation="${esc(relation)}">
    ${row('git-branch', '本地', branch, ahead, head)}
    ${row('cloud', '远端', remote + '/' + target, behind, hash)}
  </div>`;
}

function assertPlan({ project, stamp, preview }) {
  if (project !== S.active || stamp !== S.status?.stamp ||
      preview.branch !== S.status?.branch || preview.head !== S.status?.head)
    throw Error('项目或分支已变化，请重新拉取并核对。');
}

async function applyPull(plan, strategy) {
  assertPlan(plan);
  try {
    return await A.run('pull-integrate', { preview: plan.preview, strategy });
  } catch (e) {
    if (!dlg.open || plan.project !== S.active || !S.status || S.status.operation) throw e;
    modal(
      '未完成更新',
      note(e.message, true) + describe('本次没有自动推送。处理提示中的问题后，请重新检查远端和当前分支。'),
      {
        submit: '重新拉取…',
        footer: btn('nav', '查看工作区', 'panels-top-left', '', 'border', 'data-id="changes"'),
        onSubmit: () => sync('pull', undefined, plan.preview.remote),
      }
    );
    return false;
  }
}

function confirmIntegration(plan, strategy) {
  assertPlan(plan);
  const rebase = strategy === 'rebase';
  if (rebase && hasTrackedChanges()) throw Error(rebaseBlocked);
  const action = rebase ? '变基' : '合并';
  modal(
    '确认' + action,
    pullSummary(plan.preview) +
      note(rebase
        ? '会先创建 gitleaf-backup/… 备份分支，再将本地提交重新应用到远端版本之上。提交编号会变化，请确保这些提交尚未共享。'
        : '保留两边已有的提交，在当前分支创建一条合并提交。处理完毕后，请检查结果并自行推送。', rebase) +
      describe('如遇冲突，可在工作区逐个解决并继续，也可从顶部提示条中止' + action + '。此操作不会推送。'),
    {
      size: 'wide pull-review',
      footer: btn('pull-back', '返回选择', 'arrow-left', '', 'link'),
      danger: rebase,
      submit: '确认' + action,
      onSubmit: () => applyPull(plan, strategy),
    }
  );
  pullPlans.set($('#dlg-form'), plan);
}

function reviewPull(plan) {
  const { relation } = plan.preview;
  const title = {
    equal: '两个分支已同步',
    ahead: '本地领先远端',
    behind: '本地落后远端',
    diverged: '本地与远端已分叉',
    unrelated: '未找到共同提交',
  }[relation];
  let body = pullSummary(plan.preview);
  const options = { size: 'wide pull-review', footer: help('sync') };
  if (relation === 'unrelated') {
    body += note('未找到共同祖先。请核对仓库和分支是否正确。浅克隆可能缺少早期历史，需要先补全历史再检查。', true);
  } else if (relation === 'equal' || relation === 'ahead') {
    body += describe(relation === 'equal'
      ? '本地与远端指向同一个提交，无需更新。'
      : '本地已包含远端的全部提交。请检查本地提交，确认后再推送。');
  } else if (relation === 'behind') {
    body += describe('本地没有独有提交，可以把当前分支快进到以上远端版本。') + localChangesHint();
    options.submit = '快进更新';
    options.onSubmit = () => applyPull(plan, 'ff-only');
  } else if (relation === 'diverged') {
    const blocked = hasTrackedChanges();
    const rebaseInfo = blocked ? rebaseBlocked : '将本地提交移到远端最新提交之后。仅用于尚未共享的提交。';
    body += describe('两边都有对方没有的提交，无法直接快进。请选择处理方式，下一步再确认。') +
      `<div class="pull-choices">
        ${btn('pull-merge', '<span><b>合并</b><em>推荐</em><small>保留双方历史，新增一次合并提交。适用于共享分支。</small></span>' + icon('chevron-right', 16), 'git-merge', '', 'border')}
        ${btn('pull-rebase', '<span><b>变基</b><small>' + rebaseInfo + '</small></span>' + icon('chevron-right', 16), 'git-fork', '', 'border', blocked ? 'disabled' : '')}
      </div>` + localChangesHint();
    if (blocked) options.footer += btn('stash-save', '储藏修改…', 'archive', '', 'border');
  }
  modal(title, body, options);
  pullPlans.set($('#dlg-form'), plan);
  return false;
}

async function checkPull(selected, form, confirmedTarget) {
  const project = S.active;
  if (S.status.operation) throw Error('请先在工作区继续或中止当前操作。');
  if (!S.status.branch) throw Error('请先切换到一个本地分支。');
  const submit = $('button[type="submit"]', form);
  const previous = submit.textContent;
  const picker = $('select[name="remote"]', form);
  submit.textContent = '正在检查…';
  if (picker) picker.disabled = true;
  try {
    const preview = await A.run('pull-preview', { remote: selected.name, expectedFetchUrl: selected.url });
    if (!preview || !form.isConnected || !dlg.open || project !== S.active) return false;
    const plan = { preview, project, stamp: S.status.stamp };
    assertPlan(plan);
    if (confirmedTarget === preview.remote + '/' + preview.target && preview.relation === 'behind')
      return await applyPull(plan, 'ff-only');
    return reviewPull(plan);
  } finally {
    submit.textContent = previous;
    if (picker) picker.disabled = false;
  }
}

function rejectedPush(selected, target, committed) {
  const project = S.active, branch = S.status.branch;
  modal(
    '推送被拒绝',
    `<div id="push-rejected">${refLine(branch + ' → ' + target)}</div>` +
      note((committed ? '本地提交已保存。' : '') + '远端包含本地没有的提交。先获取并检查双方的进度，再决定如何更新。', true) +
      describe('本次检查不会改动工作区、自动合并或重试推送。'),
    {
      submit: '获取并检查',
      footer: help('sync'),
      onSubmit: (_, form) => {
        if (project !== S.active || branch !== S.status?.branch) throw Error('当前项目或分支已切换，请重新拉取。');
        return checkPull(selected, form);
      },
    }
  );
  return false;
}

export async function sync(act = 'sync', name, preferred) {
  const project = S.active;
  const pushing = act === 'push' || act === 'commit-push';
  let pending, remotes;
  if (pushing && !cachedBranches()) {
    modal(act === 'push' ? '推送' : '提交并推送',
      '<section id="push-preview" aria-busy="true">' + loading('正在读取本地推送目标…') + '</section>',
      { size: 'push-review', footer: help('sync'), focus: false });
    pending = $('#dlg-form');
  }
  const cancelled = () => pending && (!pending.isConnected || !dlg.open);
  try {
    remotes = pushing ? await readRemotes(act === 'commit-push') : await inspect('remotes');
  } catch (error) {
    if (cancelled()) return;
    if (pending) dlg.close();
    throw error;
  }
  if (cancelled() || project !== S.active || !S.status) return;
  S.remotes = remotes;
  const up = S.status.upstream,
    branch = S.status.branch;
  if (act === 'sync' || !remotes.length) {
    return modal(
      '远程管理',
      (remotes.length
        ? `<div class="list-panel">${remotes.map((r) => `<div class="row">${icon('globe')}<div class="item-summary"><b class="ell">${esc(r.name)}</b><small class="ell" title="${esc(r.url)}">${esc(r.url)}</small></div>${ib('remote-url', 'pencil', '修改地址', '', nameAttr(r.name))}${ib('remote-remove', 'trash-2', '移除远程配置', 'caution', nameAttr(r.name))}</div>`).join('')}</div>
      <p>当前分支 <b>${esc(S.branch)}</b> · ${up ? '跟踪 ' + esc(up) : '尚未设置跟踪分支'}</p>
      <div class="row wrap">${btn('fetch', '获取远端', 'cloud-download', '', 'border')}${btn('pull', '拉取', 'arrow-down', '', 'border')}${btn('push', '推送', 'arrow-up', '', 'border')}</div>`
        : note('还没有配置远端。添加团队仓库地址后，可以在这里获取、拉取和推送。')) +
        `<div class="row">${help('sync')}<i class="grow"></i>${btn('remote-add', '添加远端', 'plus', '', 'primary')}</div>`,
      { size: 'wide' }
    );
  }
  const def =
    remotes.find((r) => r.name === preferred)?.name ||
    remotes.find((r) => up?.startsWith(r.name + '/'))?.name ||
    remotes.find((r) => r.name === 'origin')?.name ||
    remotes[0].name;
  if (pushing)
    return openPush(remotes, def, act === 'commit-push', { checkPull, rejectedPush });
  const title = { fetch: '获取远端', pull: '拉取', 'push-tag': '推送标签' }[act];
  const txt = {
    fetch: '获取远端分支和提交信息，保留工作区内容。',
    pull: '先获取远端提交。本地仅落后时尝试快进，分叉时停下，由你选择合并或变基。',
    'push-tag': '将这个标签发布到远端仓库。',
  }[act];
  const incoming = act === 'pull';
  const outgoing = act === 'push-tag';
  const destination = (r) => (outgoing && r.pushUrl) || r.url;
  const targetFor = (remote) => act === 'push-tag'
    ? remote + '/tags/' + name
    : up?.startsWith(remote + '/') ? up : remote + '/' + branch;
  modal(
    title,
    select(
      'remote',
      '远程仓库',
      remotes.map((r) => [r.name, r.name + ' · ' + destination(r)]),
      def
    ) +
      '<div id="target-branch"></div>' +
      note(txt) +
      (incoming ? localChangesHint() : '') +
      (S.project.demo ? '<small class="muted">当前为练习项目，默认 origin 指向本地练习目录。</small>' : ''),
    {
      submit: title,
      footer: help('sync'),
      onSubmit: async ({ remote }, form) => {
        if (project !== S.active || branch !== S.status?.branch) throw Error('当前项目或分支已切换，请重新打开同步窗口。');
        const selected = remotes.find((r) => r.name === remote);
        if (incoming) return checkPull(selected, form, targetFor(remote));
        if (outgoing && selected.multiplePushUrls) throw Error('此远端有多个推送地址，请先确认并只保留一个目标。');
        const expectedPushUrl = outgoing ? destination(selected) : undefined;
        await A.run(act, { remote, name, expectedPushUrl });
      },
    }
  );
  const el = $('#dlg-form select');
  const update = () => {
    const target = targetFor(el.value);
    $('#target-branch').innerHTML = refLine(
      act === 'fetch'
        ? el.value
        : act === 'push-tag'
          ? target
          : incoming
            ? target + ' → ' + branch
            : branch + ' → ' + target,
      act === 'fetch' ? 'cloud' : 'git-branch'
    );
    const selected = remotes.find((r) => r.name === el.value);
    const method = authHint(destination(selected));
    if (method) {
      $('#target-branch').innerHTML += '<small class="muted">' + esc(method) + '，切换提交账号不会更换登录。</small>';
    }
    if (outgoing && selected.multiplePushUrls) {
      $('#target-branch').innerHTML += note('这个远端会推送到多个地址。请在 Git 中核对配置，保留一个目标后再试。', true);
    } else if (outgoing) {
      $('#target-branch').innerHTML += `<small class="muted push-address">推送到 ${esc(destination(selected))}</small>`;
    }
  };
  el.onchange = update;
  update();
}
function remoteAction(act, name) {
  const current = S.remotes?.find((r) => r.name === name);
  if (act === 'remote-remove')
    return ask(
      '移除远端配置？',
      refLine(name, 'globe') + note('本地跟踪信息会被移除。服务器上的仓库及其分支不受影响。', true),
      '移除',
      act,
      { name },
      true
    );
  const add = act === 'remote-add';
  modal(
    add ? '添加远端' : '修改远端地址',
    (add ? field('name', '远端名称', 'origin', S.remotes.length ? '' : 'origin') : refLine(name, 'globe')) +
      field('url', current?.pushUrl ? '获取地址' : '仓库地址', 'HTTPS、SSH 或本地绝对路径', current?.url || '') +
      (current?.pushUrl || current?.multiplePushUrls
        ? note('此远端单独配置了推送地址。修改获取地址后，请在推送时再次核对目标。', true)
        : '') +
      note('请勿在地址中填写令牌或密码。认证使用系统 Git 的凭据或 SSH 密钥。'),
    { submit: '保存', onSubmit: (d) => A.run(act, { name, ...d }) }
  );
}
function branchAction(act, name, ref, remote) {
  if (act === 'branch-create')
    return modal(
      '新建分支',
      field('name', '分支名称', '例如 feature/login') +
        field('ref', '从哪个版本开始', '分支名、标签或提交哈希', ref || 'HEAD') +
        check('switch', '创建后切换到新分支', true) +
        note('从 HEAD 创建时，新分支将从当前提交开始。'),
      { submit: '创建分支', footer: help('branch'), onSubmit: (d) => A.run(act, { ...d, switch: !!d.switch }) }
    );
  if (act === 'branch-rename')
    return modal(
      '重命名分支',
      field('newName', '新的分支名', '', name) + note('只改本地分支名称，不会修改团队远端上的名称。'),
      { submit: '重命名', onSubmit: (d) => A.run(act, { name, ...d }) }
    );
  if (act === 'branch-delete')
    return ask(
      '删除本地分支？',
      refLine(name) + note('仅允许删除已合入当前分支的本地分支。远端分支仍会保留。', true),
      '删除',
      act,
      { name },
      true
    );
  if (act === 'switch') {
    if (remote)
      return modal(
        '检出远程分支',
        refLine(name, 'cloud') +
          field('localName', '新建并切换到本地分支', '', name.slice(name.indexOf('/') + 1)) +
          note(
            '本地分支会跟踪所选远端。' +
              (S.status.files.length ? '未提交的改动会尝试带到新分支，建议先储藏。' : ''),
            !!S.status.files.length
          ),
        { submit: '检出', onSubmit: (d) => A.run('switch', { name, remote: true, localName: d.localName }) }
      );
    if (S.status.files.length)
      return confirmAction(
        '切换分支',
        refLine(S.branch + ' → ' + name) +
          note(
            '当前还有 ' +
              S.status.files.length +
              ' 个未提交的文件。Git 会尝试把这些更改带到目标分支。如果想分开处理，请先储藏。',
            true
          ),
        '带着修改切换',
        () => A.run(act, { name }),
        false,
        btn('stash-save', '先储藏', 'archive', '', 'border')
      );
    return A.run(act, { name });
  }
  if (act === 'tag-create')
    return modal(
      '新建标签',
      field('name', '标签名称', '例如 v1.0.0') +
        field('ref', '标记的版本', '', ref || 'HEAD') +
        field('message', '标签说明', '可选，填写后创建附注标签', '', ''),
      { submit: '创建标签', onSubmit: (d) => A.run(act, d) }
    );
  return ask(
    '删除本地标签？',
    refLine(name, 'tag') + note('将删除本机上的标签指针，不影响远端。', true),
    '删除标签',
    act,
    { name },
    true
  );
}
async function integrate(act, ref) {
  const merge = act === 'merge';
  const names = (await readBranches()).branches.filter((b) => !b.current).map((b) => [b.name, b.name]);
  if (ref && !names.some(([n]) => n === ref)) names.unshift([ref, ref]);
  if (!names.length) throw Error('没有其他分支，请先创建分支或获取远端。');
  const label = merge ? '合并分支' : '变基';
  const blocked = !merge && hasTrackedChanges();
  modal(
    label,
    select('ref', merge ? '合并来源' : '新的基准分支', names, ref) +
      refLine('当前分支 · ' + S.branch) +
      (merge ? check('noFF', '始终保留一次合并提交（--no-ff）') : '') +
      note(
        merge
          ? '将所选分支的提交合入当前分支。若出现冲突，可逐个选择保留的版本，或中止合并。'
          : '把当前分支的提交逐个重新应用到目标分支，会改写本地历史。只对尚未共享的提交使用。',
        !merge
      ) +
      (blocked ? note(rebaseBlocked, true) : localChangesHint()),
    {
      submit: label,
      danger: !merge,
      footer: help('branch') + (blocked ? btn('stash-save', '储藏修改…', 'archive', '', 'border') : ''),
      onSubmit: (d) => A.run(act, { ...d, noFF: !!d.noFF }),
    }
  );
  if (blocked) $('#dlg-form button[type="submit"]').disabled = true;
}
function revisionAction(act, ref) {
  const c = S.detail?.commit;
  const info = refLine(short(ref) + (c ? ' · ' + c.subject : ''), 'git-commit-horizontal');
  if (act === 'reset') {
    modal(
      '回退到此版本',
      info +
        select(
          'mode',
          '回退后如何处理原来的修改',
          [
            ['soft', '保留修改并暂存（soft）'],
            ['mixed', '保留修改，取消暂存（mixed）'],
            ['hard', '工作区也恢复到目标版本（hard）'],
          ],
          'soft'
        ) +
        note(
          '会移动当前分支指针，并自动创建 gitleaf-backup/… 备份分支。若提交已经推送，建议使用「撤销这次提交」。',
          true
        ) +
        '<div id="hard-confirm" hidden></div>',
      {
        submit: '确认回退',
        danger: true,
        footer: help('undo'),
        onSubmit: (d) => {
          if (d.mode === 'hard' && d.confirm !== 'RESET') throw Error('请输入 RESET 以确认硬重置。');
          return A.run(act, { ref, mode: d.mode });
        },
      }
    );
    $('#dlg-form select').onchange = (e) => {
      const area = $('#hard-confirm');
      area.hidden = e.target.value !== 'hard';
      area.innerHTML = area.hidden ? '' : field('confirm', '会覆盖工作区。请输入 RESET 确认', 'RESET');
    };
    return;
  }
  const revert = act === 'revert',
    label = revert ? '撤销这次提交' : '拣选到当前分支';
  modal(
    label,
    info +
      (c?.parents?.length > 1
        ? select(
            'mainline',
            '选择主线父提交',
            c.parents.map((p, i) => [i + 1, '父提交 ' + (i + 1) + ' · ' + short(p)]),
            1
          )
        : '') +
      note(
        revert
          ? '将在当前分支创建一次反向提交，抵消选中提交的改动。已有历史会保留。'
          : '将该提交的改动应用到当前分支，并创建一次新提交。'
      ) +
      refLine('目标分支 · ' + S.branch),
    {
      submit: revert ? '创建反向提交' : '确认拣选',
      footer: help('undo'),
      onSubmit: (d) => A.run(act, { ref, mainline: d.mainline ? +d.mainline : undefined }),
    }
  );
}
function stashAction(act, idx) {
  if (act === 'stash-save')
    return modal(
      '储藏当前修改',
      field('message', '储藏说明', '例如 暂停开发看板', '', '') +
        check('includeUntracked', '包含新增的未跟踪文件', true) +
        note('将未完成的工作保存到本地储藏列表，便于临时切换任务。已忽略文件不受影响。'),
      {
        submit: '储藏修改',
        footer: help('stash'),
        onSubmit: (d) => A.run(act, { ...d, includeUntracked: !!d.includeUntracked }, { view: 'stash' }),
      }
    );
  const { ref, hash, subject } = S.stashes[idx];
  const del = act === 'stash-drop',
    title = del ? '删除储藏' : act === 'stash-pop' ? '恢复并移除储藏' : '恢复并保留储藏';
  ask(
    title,
    refLine(subject, 'archive') +
      note(
        del
          ? '这条本地储藏将被移除，尚未恢复的修改可能丢失。'
          : '把储藏的修改应用到当前分支 ' +
              S.branch +
              '。' +
              (act === 'stash-pop' ? '成功后从储藏列表移除。' : '储藏列表中仍会保留副本。'),
        del
      ),
    title,
    act,
    { ref, hash },
    del,
    'stash'
  );
}
export function conflict(f) {
  const rebase = S.status.operation === 'rebase';
  modal(
    '解决文件冲突',
    refLine(f.path, 'file-diff') +
      btn(
        'edit-conflict',
        '逐段选择并编辑合并结果',
        'file-pen-line',
        '',
        'primary',
        `data-path="${esc(f.path)}"`
      ) +
      select(
        'choice',
        '其他处理方式',
        [
          ['manual', '已在编辑器中处理，标记为已解决'],
          ['ours', rebase ? '保留变基目标一侧（ours）' : '保留当前一侧（ours）'],
          ['theirs', rebase ? '保留正在重放的提交（theirs）' : '保留合入一侧（theirs）'],
        ],
        'manual'
      ) +
      note(
        '手动处理时，请先在编辑器中合并内容并清除冲突标记。选定一侧会用该版本替换整个文件并暂存，若该侧已删除文件则保留删除。',
        true
      ),
    {
      submit: '确认并暂存',
      footer: help('conflict'),
      onSubmit: (d) => A.run(d.choice === 'manual' ? 'stage' : 'resolve', { paths: [f.path], side: d.choice }),
    }
  );
}
export async function dialogAction(act, el) {
  const { name, ref, type, i } = el?.dataset || {};
  switch (act) {
    case 'edit-conflict':
      await editConflict(el.dataset.path);
      break;
    case 'settings':
      await settings();
      break;
    case 'shortcuts':
      shortcuts();
      break;
    case 'demo-info':
      demoInfo();
      break;
    case 'import':
    case 'init':
    case 'clone':
    case 'import-mode':
      openImport(type || (['init', 'clone'].includes(act) ? act : 'open'));
      break;
    case 'browse':
      await browse();
      break;
    case 'commit':
    case 'amend':
    case 'commit-push':
      await commit(act);
      break;
    case 'fetch':
    case 'pull':
    case 'push':
    case 'sync':
    case 'push-tag':
      await sync(act, name);
      break;
    case 'pull-merge':
    case 'pull-rebase':
    case 'pull-back': {
      const plan = pullPlans.get(el.form);
      if (!plan) throw Error('请重新拉取并检查分支。');
      if (act === 'pull-back') reviewPull(plan);
      else confirmIntegration(plan, act === 'pull-merge' ? 'merge' : 'rebase');
      break;
    }
    case 'remote-url':
    case 'remote-remove':
    case 'remote-add':
      remoteAction(act, name);
      break;
    case 'branch-create':
    case 'branch-rename':
    case 'branch-delete':
    case 'switch':
    case 'tag-create':
    case 'tag-delete':
      await branchAction(act, name, ref, el.dataset.remote === 'true');
      break;
    case 'merge':
    case 'rebase':
      await integrate(act, ref);
      break;
    case 'revert':
    case 'reset':
    case 'cherry-pick':
      revisionAction(act, ref);
      break;
    case 'stash-save':
    case 'stash-apply':
    case 'stash-pop':
    case 'stash-drop':
      stashAction(act, +i);
      break;
    case 'continue':
      await A.run('continue');
      break;
    case 'abort':
    case 'skip': {
      const title = act === 'abort' ? '中止当前操作' : '跳过当前提交';
      ask(
        title,
        note(
          act === 'abort'
            ? '将尝试恢复到操作开始前的状态，已处理的冲突内容可能丢失。'
            : '将放弃当前提交的改动并继续执行下一步。',
          true
        ),
        title,
        act,
        {},
        true,
        'conflict'
      );
      break;
    }
    default:
      return false;
  }
  return true;
}
