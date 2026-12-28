import { esc, icon, btn, ib, modal, field, help, note, toast } from './ui.js';
import { S, A, request, inspect } from './state.js';

const sources = {
  global: '全局默认', system: '系统默认', local: '仓库配置', worktree: '工作树配置',
  command: '临时配置', mixed: '混合配置', none: '尚未配置',
};
const same = (a, b) => a?.name === b?.name && a?.email === b?.email;
const back = () => btn('accounts', '返回账号列表', 'chevron-left', '', 'link');
const format = (p) => [p?.name, p?.email].filter(Boolean).join(' · ') || '未设置姓名和邮箱';

export function accountButton(compact = false) {
  const who = S.status?.identity?.author;
  const label = who?.name && who?.email ? who.name : '选择账号';
  const tip = S.status ? '提交账号 · ' + format(who) + '，点击管理' : '管理提交账号';
  return btn('accounts', '<span class="ell">' + esc(compact && who?.email ? format(who) : label) + '</span>',
    'user-round', tip, compact ? 'commit-who' : 'profile-button');
}

export function authHint(address) {
  if (/^https?:\/\//i.test(address)) return 'HTTPS · 使用系统 Git 凭据';
  if (/^ssh:\/\//i.test(address) ||
      (/^(?:[\w.-]+@)?[\w.-]+:(?!\/\/)/.test(address) && !/^[a-z]:[\\/]/i.test(address)))
    return 'SSH · 使用系统密钥配置';
  return '';
}

let profiles = [];
let remoteHint = '';
const summarize = (person) => '<span class="who-details"><b>' + esc(person?.name || '未设置姓名') +
  '</b><small>' + esc(person?.email || '未设置邮箱') + '</small></span>';

function render() {
  const id = S.status?.identity;
  const author = id?.author;
  const matched = profiles.some((p) => same(p, author));
  const canSave = author?.name && author.email && !matched;
  const source = id?.managed ? '有额外配置' : sources[id?.scope];
  const current = id ? `<section class="who-now">
    <div class="row">${icon('folder', 16)}<b class="ell grow" title="${esc(S.project.root)}">${esc(S.project.name)}</b>
      <span class="who-scope">${esc(source)}</span></div>
    <div class="row">${summarize(author)}<div class="row who-links">
    ${canSave ? btn('account-copy', '保存为账号', '', '将当前姓名与邮箱保存到本机', 'link') : ''}
    ${id.local && !id.managed ? btn('account-inherit', '恢复默认', 'rotate-ccw', '移除当前仓库的姓名与邮箱覆盖', 'link') : ''}
    </div></div>
    ${id.managed ? note('检测到作者、提交者、工作树或环境变量的额外配置。为避免覆盖，请先在 Git 中核对。提交者为 ' + format(id.committer), true) : ''}
  </section>` : note('你可以先保存账号，打开项目后再选择提交身份。');

  const list = profiles.map((p, index) => {
    const active = same(p, author);
    const attr = `data-profile="${index}"`;
    const apply = active && id.local ? '' : btn('account-apply', active ? '固定' : '使用', '',
      active ? '将此身份固定在本仓库' : '选择「' + p.label + '」并确认', 'border', attr);
    return `<div class="who-item">
      <span class="who-avatar" aria-hidden="true">${esc([...p.name][0].toUpperCase())}</span>
      <div class="grow"><div class="row"><b class="ell" title="${esc(p.label)}">${esc(p.label)}</b>
      ${active ? `<small class="who-match">${icon('check', 13)}当前使用</small>` : ''}</div>
      <small class="who-address">${esc(format(p))}</small></div>
      <div class="row who-actions">${id && !id.managed ? apply : ''}
      ${ib('account-edit', 'pencil', '编辑「' + p.label + '」', 'muted', attr)}
      ${ib('account-remove', 'trash-2', '移除「' + p.label + '」', 'caution', attr)}</div>
    </div>`;
  }).join('');
  modal('提交账号', current + `<section class="who-saved">
    <div class="row"><h3>本机账号 <small>${profiles.length}</small></h3>${help('accounts')}<i class="grow"></i>
    ${btn('account-add', '新建账号', 'plus', '', 'primary')}</div>
    ${list || '<p class="who-empty">保存公司的姓名和邮箱，再添加个人 GitHub 身份。每个项目由你选择。</p>'}
    </section>
    <div class="who-info">${icon('shield-check', 16)}<div>
      <b>${esc(remoteHint || '提交身份与远程登录分开管理')}</b>
      <p>保存账号只记录名称、姓名和邮箱。切换项目不会自动应用，推送时仍使用系统 Git 的凭据或 SSH 密钥。</p>
    </div></div>`, { size: 'wide who-dialog', focus: false });
}

async function load() {
  const project = S.active;
  const [saved, remotes] = await Promise.all([
    request('accounts'), S.status ? inspect('account-remotes').catch(() => []) : [],
  ]);
  if (project !== S.active) return;
  profiles = saved;
  const remote = remotes.find((r) => S.status.upstream?.startsWith(r.name + '/')) ||
    remotes.find((r) => r.name === 'origin') || remotes[0];
  const hint = remote && !remote.multiplePushUrls && authHint(remote.pushUrl || remote.url);
  remoteHint = hint ? remote.name + ' · ' + hint : '';
  render();
}

async function update(change, message) {
  profiles = await A.task('正在保存本机账号…', () => request('account', change));
  render();
  toast(message);
  return false;
}

function edit(existing, initial = existing || {}) {
  modal(existing ? '编辑账号' : '新建账号',
    field('label', '账号名称', '例如，企业项目、个人 GitHub', initial.label, 'required maxlength="48"') +
    field('name', '提交姓名', '显示在提交记录中的姓名', initial.name, 'required maxlength="200"') +
    field('email', '提交邮箱', 'name@example.com', initial.email, 'required maxlength="320"') +
    '<p class="muted">GitHub 可使用已验证邮箱，或在 GitHub 邮箱设置中复制自己的 noreply 地址。</p>' +
    note('仅保存到本机 GitLeaf。已配置的仓库不会随之修改。'), {
      submit: '保存到本机', footer: back(),
      onSubmit: (values) => update({ op: 'save', accountId: existing?.id, ...values }, '已保存到本机，项目配置未变'),
    });
}

function confirmUse(profile) {
  const { active, project, status } = S;
  const next = profile || status.identity.inherited;
  const data = profile
    ? { accountId: profile.id, name: profile.name, email: profile.email }
    : { inherit: true };
  modal(profile ? '切换提交账号' : '恢复 Git 默认身份',
    `<div class="who-target">${icon('folder', 16)}<div><b>${esc(project.name)}</b><small>${esc(project.root)}</small></div></div>
    <div class="who-preview"><span>当前</span>${summarize(status.identity.author)}
    <span>${profile ? '切换到' : '默认'}</span>${summarize(next)}</div>` +
    note(profile
      ? '确认后仅在此仓库设置 user.name 和 user.email。全局配置、其他仓库和历史提交保持不变。'
      : '将移除此仓库的 user.name 和 user.email，重新继承 Git 默认配置。', !next.name || !next.email) +
    '<small class="muted">同一仓库的关联工作树共享仓库配置。远程登录方式不变。</small>', {
      footer: back(), submit: profile ? '应用到此仓库' : '确认恢复默认',
      onSubmit: () => {
        if (active !== S.active || status.stamp !== S.status?.stamp) throw Error('请重新选择项目和账号。');
        return A.run('identity', data);
      },
    });
}

export async function accountAction(act, el) {
  if (act === 'accounts') return load();
  if (act === 'account-add') return edit();
  if (act === 'account-copy') return edit(null, S.status.identity.author);
  if (act === 'account-inherit') return confirmUse(null);
  const item = profiles[Number(el.dataset.profile)];
  if (!item) throw Error('请重新打开账号列表。');
  if (act === 'account-edit') return edit(item);
  if (act === 'account-apply') return confirmUse(item);
  if (act === 'account-remove') {
    modal('移除本机账号', `<p>从 GitLeaf 移除「${esc(item.label)}」？</p>` +
      note('仓库里已应用的提交身份会保留，系统登录凭据和历史提交也不会改变。'), {
        footer: back(), danger: true, submit: '移除账号',
        onSubmit: () => update({ op: 'remove', accountId: item.id }, '已移除本机账号'),
      });
  }
}
