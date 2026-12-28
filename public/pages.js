import {
  $,
  esc,
  icon,
  btn,
  ib,
  entry,
  menu,
  help,
  time,
  short,
  empty,
  loading,
  friendly,
  copy,
  modal,
  field,
  note,
  showError,
} from './ui.js';
import { S, A, inspect } from './state.js';
import { cachedBranches, readBranches } from './refs.js';
import { showDetail, destroyDiff } from './workspace.js';

const attr = (key, value) => `data-${key}="${esc(value)}"`;
const page = (title, lesson, tools, body) =>
  `<section class="page"><div class="page-inner"><div class="page-head"><h2>${esc(title)}</h2>${help(lesson)}<i class="grow"></i>${tools}</div>${body}</div></section>`;
const panel = (title, body, extra = '') =>
  `<div class="list-panel"><div class="row list-header"><b>${esc(title)}</b><i class="grow"></i>${extra}</div>${body}</div>`;
const summary = (title, meta) =>
  `<div class="item-summary"><b class="ell" title="${esc(title)}">${esc(title)}</b><small class="ell">${esc(meta)}</small></div>`;
const refTag = (ref) => (ref ? `<span class="pill ell ref optional" title="${esc(ref)}">${esc(ref)}</span>` : '');
const act = (id, label, ico, props = '', cls = 'border') => btn(id, label, ico, '', cls, props);
export const history = (options) => A.navigate('history', options);
let branchProject, branchFilter = '',
  branchLimit = 200;
function drawHistory({ commits, more, entries }) {
  const h = S.history;
  S.historyRows = commits || entries;
  const list = S.historyRows
    .map((c, i) =>
      btn(
        'open-commit',
        `<i class="line-dot"></i>${summary(c.subject || '无标题提交', [c.author || c.ref, time(c.date)].join('  ·  '))}
    ${refTag(c.refs)}<code class="muted">${short(c.hash)}</code>${icon('chevron-right', 15)}`,
        '',
        '',
        '',
        attr('i', i)
      )
    )
    .join('');
  const filters = h.reflog
    ? act('nav', '返回提交历史', 'arrow-left', 'data-id="history"')
    : `<form id="history-filter" class="search-form"><input type="search" aria-label="搜索提交说明" name="search" value="${esc(h.search)}" placeholder="搜索提交说明"><button type="submit" class="border">${icon('search')}搜索</button></form>` +
      act('compare', '版本对比', 'git-compare') +
      ib('reflog', 'history', '操作记录与恢复', 'border');
  const title = h.reflog ? '操作记录与恢复' : '提交历史';
  const context = h.path || h.ref || h.search;
  return page(
    title,
    h.reflog ? 'undo' : 'history',
    filters,
    (h.reflog
      ? note('显示当前项目最近的 HEAD 移动记录。找到之前的版本后，可以从该版本新建分支来恢复工作。') + '<br>'
      : context
        ? `<div class="row">${btn('nav', esc(context), 'x', '取消筛选', 'chosen', 'data-id="history"')}</div><br>`
        : '') +
      (list
        ? `<div class="list-panel timeline">${list}</div>`
        : empty(
            'history',
            '暂无匹配的提交',
            S.status.head ? '请尝试其他关键词。' : '完成第一次提交后，这里会出现历史记录。'
          )) +
      (!h.reflog && (more || h.skip)
        ? `<div class="row">${btn('history-prev', '上一页', 'chevron-left', '', 'border', !h.skip ? 'disabled' : '')}<span>第 ${(h.skip || 0) / 60 + 1} 页</span>${btn('history-next', '下一页', 'chevron-right', '', 'border', !more ? 'disabled' : '')}</div>`
        : '')
  );
}
function drawBranches(data) {
  const query = branchFilter.toLowerCase();
  const match = (x) => !query || x.name.toLowerCase().includes(query);
  const tracking = new Map();
  for (const b of data.branches) {
    if (!b.remote && b.upstream && (b.current || !tracking.has(b.upstream))) tracking.set(b.upstream, b);
  }
  const local = data.branches
    .filter((b) => !b.remote && match(b))
    .sort((a, b) => Number(b.current) - Number(a.current));
  const remote = data.branches.filter((b) => b.remote && match(b));
  const tags = data.tags.filter(match);
  const more = (rows) =>
    rows.length > branchLimit ? act('branch-more', '显示更多', 'chevron-down', '', 'link') : '';
  const rows = (items) =>
    items
      .slice(0, branchLimit)
      .map((b) => {
        const props = attr('name', b.name) + ' ' + attr('ref', b.name);
        const tracked = b.remote && tracking.get(b.name);
        const checkout = tracked
          ? tracked.current
            ? '<span class="pill">正在跟踪</span>'
            : btn('switch', '切换本地', '', '切换到 ' + tracked.name, 'border', attr('name', tracked.name))
          : act('switch', b.remote ? '检出' : '切换', '', props + ' ' + attr('remote', b.remote));
        return `<div class="row"><span class="${b.current ? 'blue' : 'muted'}">${icon(b.remote ? 'cloud' : 'git-branch', 18)}</span>
      ${summary(b.name, short(b.hash) + '  ·  ' + b.subject)}${b.upstream ? refTag(b.upstream) : ''}
      <div class="row op">${
        b.current
          ? '<span class="pill chosen">当前分支</span>'
          : checkout + act('merge', '合并', 'git-merge', props, 'optional border')
      }
      ${ib('branch-menu', 'ellipsis', '分支操作', '', '' + props + ' ' + attr('remote', b.remote))}</div></div>`;
      })
      .join('') + more(items);
  const tagRows =
    tags
      .slice(0, branchLimit)
      .map(
        (t) => `<div class="row">${icon('tag', 18)}${summary(t.name, short(t.hash) + '  ·  ' + t.subject)}
    <div class="row op">${act('open-commit', '查看', '', attr('ref', t.hash))}${ib('tag-menu', 'ellipsis', '标签操作', '', attr('name', t.name) + ' ' + attr('ref', t.hash))}</div></div>`
      )
      .join('') + more(tags);
  const tools =
    `<form id="branch-filter" class="search-form"><input type="search" name="query" placeholder="搜索分支或标签" value="${esc(branchFilter)}" aria-label="搜索分支或标签"><button type="submit" class="ib border" aria-label="查找">${icon('search')}</button></form>` +
    act('sync', '远程管理', 'globe') +
    act('branch-create', '新建分支', 'plus', '', 'primary');
  return page(
    '分支与标签',
    'branch',
    tools,
    panel(
      '本地分支  ' + local.length,
      rows(local) || empty('git-branch', S.status.head ? '没有匹配的分支' : '首次提交后即可管理分支')
    ) +
      panel(
        '远程分支  ' + remote.length,
        rows(remote) || empty('cloud', '没有匹配的远程分支', '先在远程管理中添加地址，再获取远端。'),
        act('fetch', '获取远端', 'cloud-download', '', 'link')
      ) +
      panel(
        '标签  ' + tags.length,
        tagRows || empty('tag', '暂无标签'),
        act('tag-create', '新建标签', 'plus', '', 'link')
      )
  );
}
function drawStash({ stashes }) {
  S.stashes = stashes;
  return page(
    '储藏',
    'stash',
    act('stash-save', '储藏当前修改', 'archive', '', 'primary'),
    stashes.length
      ? panel(
          '本地储藏  ' + stashes.length,
          stashes
            .map(
              (v, i) => `<div class="row">
      ${icon('archive', 18)}${summary(v.subject, v.ref + ' · ' + time(v.date))}
      <div class="row op">${act('stash-detail', '查看', '', attr('i', i))}${act('stash-apply', '恢复', '', attr('i', i), 'optional border')}${ib('stash-menu', 'ellipsis', '储藏操作', '', attr('i', i))}</div></div>`
            )
            .join('')
        )
      : `<div class="list-panel">${empty('archive', '还没有储藏', '需要临时切换分支？可以将未完成的修改存放在这里，稍后再恢复。', act('learn', '了解储藏', 'book-open', 'data-lesson="stash"', 'link'))}</div>`
  );
}
export function updateBranchPanels(latest) {
  const form = $('#branch-filter');
  if (!form || form.listing === latest) return;
  // Preserve the search draft, focus and scroll position on refresh.
  const section = form.closest('.page');
  const temp = document.createElement('div');
  temp.innerHTML = drawBranches(latest);
  const panels = temp.querySelectorAll('.list-panel');
  const position = section.scrollTop;
  section.querySelectorAll('.list-panel').forEach((node, i) => node.replaceWith(panels[i]));
  section.scrollTop = position;
  form.listing = latest;
}

export async function drawPage(name, seq) {
  const main = $('#main');
  if (name === 'branches' && branchProject !== S.active) {
    branchProject = S.active;
    branchFilter = '';
    branchLimit = 200;
  }
  const cached = name === 'branches' && cachedBranches(true);
  if (!cached && (name !== 'branches' || !$('#branch-filter'))) main.innerHTML = loading();
  try {
    const data = cached || (name === 'branches' ? await readBranches() : await inspect(
      name === 'history' && S.history.reflog ? 'reflog' : name,
      name === 'history' ? S.history : {}
    ));
    if (!A.current(seq)) return;
    main.innerHTML =
      name === 'branches' ? drawBranches(data) : name === 'stash' ? drawStash(data) : drawHistory(data);
    const filter = $('#history-filter');
    if (filter)
      filter.onsubmit = (e) => {
        e.preventDefault();
        history({ ...S.history, skip: 0, search: filter.elements.search.value.trim() }).catch(showError);
      };
    const find = $('#branch-filter');
    if (find) {
      find.listing = data;
      const go = () => {
        branchFilter = find.elements.query.value.trim();
        branchLimit = 200;
        drawPage(name, A.step()).catch(showError);
      };
      find.onsubmit = (e) => {
        e.preventDefault();
        go();
      };
      find.elements.query.onsearch = () => {
        if (!find.elements.query.value) go();
      };
      if (cached && !cachedBranches()) {
        const section = $('.page', main);
        const heading = $('h2', section);
        heading.textContent = '分支与标签 · 正在更新';
        const latest = await readBranches();
        if (!A.current(seq) || !find.isConnected) return;
        heading.textContent = '分支与标签';
        updateBranchPanels(latest);
      }
    }
  } catch (e) {
    if (A.current(seq))
      main.innerHTML = empty('triangle-alert', '读取失败', friendly(e), act('refresh', '重试', 'refresh-cw'));
  }
}
export async function displayDetail(value, preferred) {
  S.detail = value;
  const c = value.commit,
    stash = value.stash;
  const ref = value.to;
  let info = `<div class="row">${btn('back-list', S.view === 'history' ? '返回历史' : '返回列表', 'arrow-left', '', 'muted')}<i class="grow"></i>
    ${ib('copy-hash', 'copy', '复制提交哈希', '', attr('ref', ref))}<code>${short(ref)}</code></div>`;
  if (c)
    info += `<h3>${esc(c.subject)}</h3><small class="muted">${esc(c.author)} · ${time(c.date)}</small>${c.body ? `<p>${esc(c.body)}</p>` : ''}`;
  else
    info += `<h3>${esc(value.label)}</h3><small class="muted">${short(value.from)} → ${short(value.to)}</small>`;
  const props = attr('ref', ref);
  info +=
    '<div class="row actions wrap">' +
    (stash
      ? act('stash-apply', '恢复', '', attr('i', value.idx)) +
        act('stash-pop', '恢复并移除', '', attr('i', value.idx)) +
        ib('stash-drop', 'trash-2', '删除储藏', 'caution', attr('i', value.idx))
      : (c ? act('revert', '撤销这次提交', 'undo-2', props) : act('compare', '重新对比', 'git-compare')) +
        act('reset', '回退到此版本', 'history', props) +
        ib('commit-options', 'ellipsis', '更多版本操作', '', props)) +
    '</div>';
  destroyDiff();
  await showDetail(
    `<div class="detail-head">${info}</div><div class="row side-head"><b>变更文件</b><span class="count">${value.files.length}</span></div>`,
    preferred
  );
}
async function detail(ref, idx) {
  const seq = A.step(),
    stash = idx != null;
  const value = await inspect('detail', { ref, stash });
  if (A.current(seq)) await displayDetail({ ...value, stash, idx });
}
async function compare(from) {
  const { branches, tags } = await readBranches();
  const names = ['HEAD', ...branches.map((b) => b.name), ...tags.map((t) => t.name)];
  modal(
    '对比两个版本',
    field('from', '旧版本', '分支、标签或提交哈希', from || S.detail?.from || '', 'list="refs" required') +
      field('to', '新版本', '分支、标签或提交哈希', 'HEAD', 'list="refs" required') +
      `<datalist id="refs">${names
        .slice(0, 1000)
        .map((n) => `<option value="${esc(n)}"></option>`)
        .join('')}</datalist>` +
      note('对比两个提交的完整快照，不包含未提交的本地改动。'),
    {
      submit: '查看差异',
      onSubmit: async (data) => {
        const value = await inspect('compare', data);
        S.history = {};
        S.view = 'history';
        A.step();
        A.chrome();
        await displayDetail({ ...value, label: data.from + ' → ' + data.to });
      },
    }
  );
}
function branchMenu(el) {
  const name = el.dataset.name;
  const remote = el.dataset.remote === 'true',
    current = S.branch === name && !remote;
  const attrs = attr('name', name) + ' ' + attr('ref', name);
  const item = (a, t, i, c = '') => entry(a, t, i, '', c, attrs);
  menu(
    el,
    item('branch-history', '查看提交历史', 'history') +
      item('compare', '与 HEAD 对比', 'git-compare') +
      item('branch-create', '从此处新建分支', 'git-branch-plus') +
      (current
        ? ''
        : item('merge', '合并到当前分支', 'git-merge') +
          item('rebase', '将当前分支变基至此', 'git-pull-request')) +
      (!remote
        ? '<hr>' +
          item('branch-rename', '重命名', 'pencil') +
          (current ? '' : item('branch-delete', '删除本地分支', 'trash-2', 'caution'))
        : ''),
    true
  );
}
export async function pageAction(act, el) {
  const { i, name, ref } = el?.dataset || {};
  switch (act) {
    case 'open-commit':
      await detail(ref || S.historyRows[+i].hash);
      break;
    case 'branch-history':
      await history({ ref });
      break;
    case 'history-prev':
    case 'history-next':
      await history({ ...S.history, skip: (S.history.skip || 0) + (act === 'history-next' ? 60 : -60) });
      break;
    case 'reflog':
      await history({ reflog: true });
      break;
    case 'back-list':
      await A.navigate(S.view, S.history);
      break;
    case 'compare':
      await compare(ref);
      break;
    case 'copy-hash':
      await copy(ref);
      break;
    case 'branch-more':
      branchLimit += 200;
      await drawPage('branches', A.step());
      break;
    case 'branch-menu':
      branchMenu(el);
      break;
    case 'stash-menu':
      menu(
        el,
        entry('stash-apply', '恢复并保留储藏', 'archive', '', '', attr('i', i)) +
          entry('stash-pop', '恢复并移除储藏', 'package-check', '', '', attr('i', i)) +
          '<hr>' +
          entry('stash-drop', '删除储藏', 'trash-2', '', 'caution', attr('i', i)),
        true
      );
      break;
    case 'stash-detail':
      await detail(S.stashes[+i].hash, +i);
      break;
    case 'tag-menu':
      menu(
        el,
        entry('branch-create', '从此标签新建分支', 'git-branch-plus', '', '', attr('ref', ref)) +
          entry('push-tag', '推送标签', 'upload', '', '', attr('name', name)) +
          entry('tag-delete', '删除本地标签', 'trash-2', '', 'caution', attr('name', name)),
        true
      );
      break;
    case 'commit-options':
      menu(
        el,
        [
          ['branch-create', '从此版本新建分支', 'git-branch-plus'],
          ['tag-create', '新建标签', 'tag'],
          ['cherry-pick', '拣选到当前分支', 'git-commit-horizontal'],
          ['compare', '与其他版本对比', 'git-compare'],
          ['copy-hash', '复制提交哈希', 'copy'],
        ]
          .map(([a, t, i]) => entry(a, t, i, '', '', attr('ref', ref)))
          .join('')
      );
      break;
    default:
      return false;
  }
  return true;
}
