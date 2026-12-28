import { constants } from 'node:fs';
import { copyFile, lstat, rename, unlink } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import { git } from './git.mjs';
import { identityFields } from './accounts.mjs';

// One targeted query respects Git's includeIf order without reading credential sections.
const pattern = '^(user|author|committer)[.](name|email)$';
async function entries(root) {
  const raw = await git(root, ['config', '-z', '--show-scope', '--show-origin', '--get-regexp', pattern], {
    allow: [1],
  });
  const parts = raw.split('\0');
  const rows = [];
  for (let i = 0; i + 2 < parts.length; i += 3) {
    const [key, value = ''] = parts[i + 2].split(/\n(.*)/s);
    rows.push({ scope: parts[i], source: parts[i + 1], key, value });
  }
  return rows;
}

function summarize(rows) {
  const config = new Map(rows.map((item) => [item.key, item]));
  const name = config.get('user.name');
  const email = config.get('user.email');
  const user = { name: name?.value || '', email: email?.value || '' };
  const scope = name && email && name.scope !== email.scope ? 'mixed' : name?.scope || email?.scope || 'none';
  const effective = (role) => Object.fromEntries(['name', 'email'].map((field) => {
    const env = process.env['GIT_' + role.toUpperCase() + '_' + field.toUpperCase()];
    return [field, env ?? config.get(role + '.' + field)?.value ?? user[field]];
  }));
  const author = effective('author');
  const committer = effective('committer');
  const managed = rows.some((r) => ['worktree', 'command'].includes(r.scope) || !r.key.startsWith('user.')) ||
    Object.keys(process.env).some((key) => /^GIT_(AUTHOR|COMMITTER)_(NAME|EMAIL)$/i.test(key));
  const inherited = new Map(rows.filter((r) => ['global', 'system'].includes(r.scope)).map((r) => [r.key, r.value]));
  return {
    ...user, scope, author, committer, managed,
    local: rows.some((r) => r.scope === 'local' && r.key.startsWith('user.')),
    inherited: { name: inherited.get('user.name') || '', email: inherited.get('user.email') || '' },
  };
}

export async function readIdentity(root) {
  return summarize(await entries(root));
}

// Use the same exclusive lock path Git uses. Edit a private copy with Git's
// own config parser so a second-key error cannot leave a mixed identity.
export async function setIdentity(root, data, expected) {
  const reset = data?.inherit === true;
  const next = reset ? null : identityFields(data);
  const config = (await git(root, ['rev-parse', '--path-format=absolute', '--git-path', 'config'])).trimEnd();
  const file = await lstat(config);
  if (!file.isFile() || !(file.mode & 0o222)) throw Error('仓库配置不是可写的普通文件，未更改身份。');
  const lock = config + '.lock';
  try {
    await copyFile(config, lock, constants.COPYFILE_EXCL);
  } catch (e) {
    if (e.code === 'EEXIST') throw Error('仓库配置正被占用，请稍后刷新并重试。');
    throw e;
  }
  let committed = false;
  try {
    const rows = await entries(root);
    const current = summarize(rows);
    if (expected && JSON.stringify(expected) !== JSON.stringify(current))
      throw Error('提交身份已变化，请刷新后重新确认。');
    if (current.managed) throw Error('当前有工作树、作者、提交者或环境变量的额外配置。请先核对，未改动仓库。');
    const local = rows.filter((r) => r.scope === 'local');
    if (local.some((r) => !r.source.startsWith('file:') || relative(config, resolve(root, r.source.slice(5)))))
      throw Error('当前仓库通过其他配置文件指定身份，请在原配置文件中管理。');
    if (reset && !current.local) throw Error('当前仓库已经使用 Git 默认配置。');
    for (const field of ['name', 'email']) {
      const key = 'user.' + field;
      if (reset && !local.some((r) => r.key === key)) continue;
      await git(root, ['config', '--file', lock, '--no-includes', ...(reset
        ? ['--unset-all', key]
        : ['--replace-all', key, next[field]])]);
    }
    await rename(lock, config);
    committed = true;
    return reset ? '当前仓库已恢复 Git 默认身份' : '已保存当前项目的提交身份';
  } finally {
    if (!committed) await unlink(lock).catch(() => {});
  }
}
