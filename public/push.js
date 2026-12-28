import { $, dlg, esc, fileIcon, friendly, help, icon, labels, loading, modal, note, select, short } from './ui.js';
import { S, A, inspect, request } from './state.js';
import { renderDiff } from './diff.js';
import { readPush } from './refs.js';
import { authHint } from './accounts.js';

const destination = (remote) => remote.pushUrl || remote.url;
const hint = (text) => `<div class="push-empty">${esc(text)}</div>`;
const more = (text) => `<button type="button" class="push-more">${esc(text)}</button>`;
const kinds = { A: '新增', M: '修改', D: '删除', R: '重命名', C: '复制', T: '类型变更' };
const waiting = '正在计算待推送的变更…';
const filePage = 80;

function fileRow(file, index) {
  const { path, oldPath, status } = file;
  const old = oldPath ? `<del>${esc(oldPath)}</del> ${icon('arrow-right', 13)} ` : '';
  const title = oldPath ? oldPath + ' → ' + path : path;
  return `<button class="push-file" type="button" data-index="${index}" aria-expanded="false" title="${esc(title)}">
    <span class="badge b-${status}">${esc(kinds[status] || labels[status])}</span>
    ${fileIcon(path)}<span class="push-path">${old}<bdi>${esc(path)}</bdi></span>${icon('chevron-right', 14)}
  </button>`;
}

// A single diff viewer is shared by the net file list and individual commits.
// Files are looked up only on demand and never read from the working directory.
function review(container, plan, stagedFiles, message) {
  const total = plan.ahead + Number(plan.staged);
  const extra = plan.staged && stagedFiles.some((f) => f.unstaged);
  const groups = new Map();
  for (const f of plan.files) groups.set(f.status, (groups.get(f.status) || 0) + 1);
  const types = Object.keys(kinds).filter((key) => groups.has(key));
  const noFiles = total
    ? '最终文件内容没有变化。这些提交仍会推送，可在「提交记录」中查看中间改动。'
    : plan.behind ? '本地没有待推送的提交，远端有更新。' : '本地与目标分支一致，没有待推送的提交。';
  const subtitle = plan.relation === 'new'
    ? '将新建远端分支，清单显示该分支创建后的全部文件。'
    : plan.behind
      ? '仅列出本地自共同版本以来的改动。远端另有 ' + plan.behind + ' 个提交，请先更新。'
      : plan.staged
        ? '本次暂存 ' + stagedFiles.length + ' 个文件，将与已有提交一起推送。' + (extra ? '部分暂存的文件只包含已暂存的修改。' : '未暂存的改动不会推送。')
        : '按最终文件差异统计。未提交的改动不会推送，筛选只影响显示。';
  container.innerHTML = `
    <div class="push-tabs">
      <button type="button" data-tab="files" aria-pressed="true">${icon('files')}${plan.relation === 'new' ? '分支文件' : '变更文件'}<b>${plan.files.length}</b></button>
      <button type="button" data-tab="commits" aria-pressed="false">${icon('git-commit-horizontal')}提交记录<b>${total}</b></button>
      <span class="grow"></span>
      <small></small>${plan.staged ? '<button class="push-pending" type="button">查看本次暂存</button>' : ''}
    </div>
    <div class="push-filter">
      <label>${icon('search', 15)}<input type="search" aria-label="搜索待推送的文件" placeholder="搜索文件名或路径" autocomplete="off" spellcheck="false"></label>
      <select aria-label="筛选文件状态"><option value="">全部状态（${plan.files.length}）</option>${types.map((key) =>
        `<option value="${key}">${kinds[key]}（${groups.get(key)}）</option>`).join('')}</select>
    </div>
    <div class="push-list" aria-label="待推送内容"></div>
    <div class="push-caption${plan.behind ? ' caution' : ''}">${icon(plan.behind ? 'triangle-alert' : 'info', 15)}<span>${esc(subtitle)}</span></div>`;
  const list = $('.push-list', container);
  const toolbar = $('.push-filter', container);
  const search = $('input', toolbar);
  const filter = $('select', toolbar);
  const tabs = [...container.querySelectorAll('[data-tab]')];
  let viewer, current, generation = 0;

  function clearDiff() {
    viewer?.destroy();
    viewer = null;
    if (!current) return;
    current.setAttribute('aria-expanded', 'false');
    if (current.nextElementSibling?.classList.contains('push-diff')) current.nextElementSibling.remove();
    current = null;
  }

  async function openFile(button, file, sides) {
    const isOpen = button === current;
    clearDiff();
    if (isOpen) return;
    current = button;
    button.setAttribute('aria-expanded', 'true');
    const box = document.createElement('div');
    box.className = 'push-diff';
    box.innerHTML = loading('正在读取差异…');
    button.after(box);
    try {
      const result = await request('diff', { path: file.path, oldPath: file.oldPath, ...sides });
      if (!box.isConnected || !dlg.open || current !== button) return;
      if (result.message) box.innerHTML = hint(result.message);
      else if (!result.added && !result.removed) box.innerHTML = hint('文件内容相同，仅路径或文件属性有变化。');
      else {
        box.style.setProperty('--push-diff-height', Math.min(225, result.rows.length * 24 + 32) + 'px');
        viewer = renderDiff(box, result, { layout: 'unified' });
      }
      // Keep both the clicked file and its first changed lines visible at the end of a list.
      const offset = button.getBoundingClientRect().top - list.getBoundingClientRect().top;
      const space = list.clientHeight - button.offsetHeight - box.offsetHeight;
      list.scrollTop += offset - Math.max(0, Math.min(offset, space)) - 1;
    } catch (e) {
      if (box.isConnected) box.innerHTML = hint(friendly(e));
    }
  }

  function showFiles(host, files, sides) {
    let count = 0;
    const next = () => {
      const start = count;
      count = Math.min(count + filePage, files.length);
      host.insertAdjacentHTML('beforeend', files.slice(start, count).map((f, i) => fileRow(f, i + start)).join('') +
        (count < files.length ? more('显示更多文件（剩余 ' + (files.length - count) + '）') : ''));
    };
    host.onclick = (e) => {
      const button = e.target.closest('button');
      if (button?.matches('.push-more')) {
        button.remove();
        next();
      } else if (button?.matches('.push-file')) openFile(button, files[Number(button.dataset.index)], sides);
    };
    next();
  }

  function filterFiles() {
    clearDiff();
    const query = search.value.trim().toLowerCase();
    const files = plan.files.filter((f) => (!filter.value || f.status === filter.value) &&
      (!query || f.path.toLowerCase().includes(query) || f.oldPath.toLowerCase().includes(query)));
    list.innerHTML = files.length ? '' : hint(plan.files.length ? '没有符合条件的文件。' : noFiles);
    list.scrollTop = 0;
    showFiles(list, files, {
      mode: plan.staged ? 'push-staged' : 'commit', from: plan.base, to: plan.head,
    });
  }

  function commitRow(commit) {
    const pending = !commit.hash;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'push-commit';
    button.setAttribute('aria-expanded', 'false');
    button.innerHTML = `${icon('git-commit-horizontal')}<span class="ell">${esc(commit.subject || '无提交说明')}</span>
      <code>${pending ? '本次暂存' : short(commit.hash)}</code>${icon('chevron-right', 14)}`;
    button.title = commit.subject + (pending ? '' : '\n' + commit.hash);
    button.onclick = async () => {
      const wasOpen = button.getAttribute('aria-expanded') === 'true';
      clearDiff();
      $('.push-commit-files', list)?.remove();
      $('.push-commit[aria-expanded=true]', list)?.setAttribute('aria-expanded', 'false');
      if (wasOpen) return;
      button.setAttribute('aria-expanded', 'true');
      const rows = document.createElement('div');
      rows.className = 'push-commit-files';
      rows.innerHTML = loading('正在读取提交…');
      button.after(rows);
      try {
        const item = pending ? { files: stagedFiles } : await inspect('detail', { ref: commit.hash });
        if (!rows.isConnected || !dlg.open) return;
        rows.innerHTML = item.files.length ? '' : hint('本次提交没有文件差异。');
        showFiles(rows, item.files, pending ? { mode: 'staged' } : { mode: 'commit', from: item.from, to: item.to });
      } catch (e) {
        rows.innerHTML = hint(friendly(e));
      }
    };
    list.append(button);
  }

  async function history(id, skip = 0) {
    const placeholder = document.createElement('div');
    placeholder.innerHTML = loading('正在读取提交…');
    list.append(placeholder);
    try {
      const page = await inspect('push-commits', { head: plan.head, tip: plan.tip, skip });
      if (generation !== id || !list.isConnected || !dlg.open) return;
      placeholder.remove();
      for (const commit of page.commits) commitRow(commit);
      if (page.more) {
        list.insertAdjacentHTML('beforeend', more('显示更多提交'));
        list.lastElementChild.onclick = (e) => {
          e.currentTarget.remove();
          history(id, skip + page.commits.length);
        };
      }
    } catch (e) {
      placeholder.innerHTML = hint(friendly(e));
    }
  }

  function switchTab(tab) {
    const files = tab.dataset.tab === 'files';
    generation++;
    clearDiff();
    for (const button of tabs) button.setAttribute('aria-pressed', String(tab === button));
    toolbar.hidden = !files || !plan.files.length;
    list.onclick = null;
    list.replaceChildren();
    list.scrollTop = 0;
    $('.push-tabs small', container).textContent = files
      ? plan.staged || !plan.files.length ? '' : '点击文件查看差异'
      : '点击提交查看文件';
    if (files) return filterFiles();
    if (!total) list.innerHTML = hint('没有待推送的提交。');
    if (plan.staged) commitRow({ subject: message });
    if (plan.ahead) history(generation);
  }
  for (const tab of tabs) tab.onclick = () => switchTab(tab);
  if (plan.staged) $('.push-pending', container).onclick = () => {
    switchTab(tabs[1]);
    $('.push-commit', list).click();
  };
  search.oninput = filterFiles;
  search.onkeydown = (e) => { if (e.key === 'Enter') e.preventDefault(); };
  filter.onchange = filterFiles;
  switchTab(tabs[0]);
  return clearDiff;
}

export function openPush(remotes, preferred, staged, { checkPull, rejectedPush }) {
  const project = S.active;
  const branch = S.status.branch;
  const title = staged ? '提交并推送' : '推送';
  const remoteLabel = (r) => r.name + ' · ' + (authHint(destination(r)) || destination(r).split(/[\\/]/).pop());
  let serial = 0, plan, cleanup;
  modal(
    title,
    `<div class="push-source">
      ${select('remote', '远程仓库', remotes.map((r) => [r.name, remoteLabel(r)]), preferred)}
      <button type="button" class="border" id="push-refresh" title="只读取远端版本，不修改仓库">${icon('refresh-cw', 14)}核对远端</button>
    </div>
    <div id="target-branch"></div>
    <section id="push-preview" aria-label="本次推送预览"></section>`,
    {
      size: 'push-review',
      footer: help('sync') + '<small id="push-footer" class="muted" role="status"></small>',
      submit: title,
      focus: false,
      onSubmit: async ({ remote }, form) => {
        if (!plan || submit.disabled) return false;
        if (project !== S.active || branch !== S.status?.branch || plan.remote !== remote ||
            plan.stamp !== S.status.stamp) throw Error('项目或分支已变化，请重新打开推送窗口。');
        const selected = remotes.find((r) => r.name === remote);
        const target = remote + '/' + plan.target;
        const proof = plan.proof;
        picker.disabled = refresh.disabled = true;
        try {
          if (plan.behind || plan.relation === 'unknown') return await checkPull(selected, form);
          if (!proof) return false;
          if (staged) {
            if (!(await A.run('commit', { message: S.draft }, { originForm: form }))) return false;
            if (project !== S.active || branch !== S.status?.branch)
              throw Error('本地提交已保存。项目或分支已切换，已停止推送。');
          }
          try {
            await A.run('push', { remote, proof, expectedPushUrl: destination(selected) });
          } catch (e) {
            if (e.reason === 'push-needs-update' && project === S.active && branch === S.status?.branch &&
                (staged || (form.isConnected && dlg.open))) return rejectedPush(selected, target, staged);
            if (staged) throw Error('本地提交已保存，推送失败。' + e.message);
            throw e;
          }
        } finally {
          picker.disabled = refresh.disabled = false;
        }
      },
    }
  );
  const form = $('#dlg-form');
  const picker = $('select[name=remote]', form);
  const refresh = $('#push-refresh', form);
  const panel = $('#push-preview', form);
  const target = $('#target-branch', form);
  const footer = $('#push-footer', form);
  const submit = $('button[type=submit]', form);
  const dispose = () => {
    serial++;
    cleanup?.();
    observer.disconnect();
    dlg.removeEventListener('close', closed);
    if (!dlg.open && form.isConnected) form.remove();
  };
  const closed = () => { if (!dlg.open || !form.isConnected) dispose(); };
  // The dialog may also be replaced in place by a tutorial or a pull review.
  const observer = new MutationObserver(closed);
  observer.observe(dlg, { childList: true });
  dlg.addEventListener('close', closed);

  async function load(live) {
    const id = ++serial;
    const active = () => id === serial && form.isConnected && dlg.open && S.active === project;
    cleanup?.();
    plan = null;
    const selected = remotes.find((r) => r.name === picker.value);
    const url = destination(selected);
    submit.disabled = refresh.disabled = true;
    submit.textContent = title;
    $('#dlg-error', form).hidden = true;
    footer.textContent = '';
    target.replaceChildren();
    panel.setAttribute('aria-busy', 'true');
    panel.innerHTML = loading(live ? '正在核对远端分支…' : waiting);
    try {
      if (selected.multiplePushUrls) throw Error('此远端配置了多个推送地址，请先确认并只保留一个目标。');
      if (live) await A.refresh();
      if (!active()) return;
      const view = await readPush(selected, staged, live);
      if (!active()) return;
      if (branch !== view.branch || S.status?.stamp !== view.stamp)
        throw Error('工作区或分支已变化，请重新核对远端和待推送内容。');
      const route = selected.name + '/' + view.target;
      const location = authHint(url);
      target.innerHTML = `<div class="push-route">${icon('git-branch', 16)}
        <b>${esc(view.branch)}</b>${icon('arrow-right', 15)}<b>${esc(route)}</b></div>
        <div class="push-address muted" title="${esc(url)}">推送到 ${esc(url)}</div>`;
      if (location) target.title = location + '，切换提交账号不会更换登录。';
      footer.textContent = view.tip ? (view.live ? '已核对远端 · ' : '本机记录 · ') + short(view.tip) : '远端新分支';
      footer.title = view.tip ? route + ' · ' + view.tip : '尚未在远端找到此分支';
      if (view.relation === 'unrelated') {
        panel.innerHTML = note('找不到共同提交，请核对仓库、分支和浅克隆历史。', true);
        return;
      }
      if (view.relation === 'unknown') {
        panel.innerHTML = note('本地缺少目标分支的最新提交，暂时无法计算准确的文件清单。请先获取远端更新。', true);
      } else {
        cleanup = review(panel, view, staged ? S.staged.map((f) => ({ ...f, status: f.x })) : [], S.draft);
      }
      if (view.behind || view.relation === 'unknown') {
        if (!view.shared) {
          panel.insertAdjacentHTML('beforeend', note('获取和推送地址不同，请先核对推送目标的历史。', true));
          return;
        }
        submit.textContent = '获取并检查';
      } else if (view.relation === 'equal') {
        submit.textContent = '已同步';
        return;
      }
      plan = view;
      submit.disabled = false;
    } catch (e) {
      if (active()) panel.innerHTML = note(friendly(e), true);
    } finally {
      if (active()) {
        refresh.disabled = false;
        panel.removeAttribute('aria-busy');
      }
    }
  }
  picker.onchange = () => load(false);
  refresh.onclick = () => load(true);
  load(false);
}
