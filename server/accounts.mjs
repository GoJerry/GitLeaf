import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

function text(value, field, limit) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /[\x00-\x1f\x7f]/.test(value))
    throw Error(field + '不能为空、过长或包含控制字符。');
  return value.trim();
}

export function identityFields(input) {
  const name = text(input?.name, '提交姓名', 200);
  const email = text(input?.email, '提交邮箱', 320);
  if (/[<>]/.test(name) || !/^[^<>\s@]+@[^<>\s@]+$/.test(email))
    throw Error('请填入有效的提交姓名和邮箱。');
  return { name, email };
}

// Profiles are reusable templates, never a binding to a particular project.
// Whitelist fields both on input and output. No credentials or remote URLs.
function profile(id, input) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) throw Error('账号编号无效。');
  return { id, label: text(input?.label, '账号名称', 48), ...identityFields(input) };
}

export class AccountBook {
  constructor(dir) {
    this.dir = dir;
    this.file = join(dir, 'accounts.json');
  }

  async list() {
    try {
      const records = JSON.parse(await readFile(this.file, 'utf8'));
      if (!Array.isArray(records)) throw Error();
      return records.map((r) => profile(r.id, r));
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw Error('无法读取本机账号列表，文件已保留。请检查 GitLeaf 用户目录中的 accounts.json。');
    }
  }

  async update({ op, accountId, ...input }) {
    const accounts = await this.list();
    const index = accounts.findIndex((a) => a.id === accountId);
    if (accountId != null && index < 0) throw Error('账号已变化，请重新打开账号管理。');
    if (op === 'remove' && index >= 0) {
      accounts.splice(index, 1);
    } else if (op === 'save') {
      const record = profile(accountId ?? randomUUID(), input);
      for (const a of accounts) {
        if (a.id === record.id) continue;
        if (a.label.toLowerCase() === record.label.toLowerCase()) throw Error('该账号名称已存在，请换个名称。');
        if (a.name === record.name && a.email === record.email) throw Error('这个姓名和邮箱已保存在「' + a.label + '」。');
      }
      if (index < 0) accounts.push(record);
      else accounts[index] = record;
    } else throw Error('无效的账号操作。');

    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const tmp = this.file + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(tmp, JSON.stringify(accounts, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      await rename(tmp, this.file);
    } catch (e) {
      await unlink(tmp).catch(() => {});
      throw e;
    }
    return accounts;
  }
}
