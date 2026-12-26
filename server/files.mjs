import { isUtf8 } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import { join, resolve, sep, dirname } from 'node:path';
import { lstat, readFile, rename, writeFile, unlink, realpath } from 'node:fs/promises';
import { operate } from './operations.mjs';

const max = 512 * 1024;
function text(buffer) {
  if (buffer.length > max || !isUtf8(buffer) || buffer.includes(0))
    throw Error('仅支持编辑 512 KiB 以内的 UTF-8 文本，请使用外部编辑器。');
  return buffer.toString('utf8');
}

// Only edit regular, non-linked worktree files verified against the current Git status.
async function source(root, path, empty = false) {
  const target = resolve(root, path);
  if (
    !target.startsWith(root.endsWith(sep) ? root : root + sep) ||
    (await realpath(dirname(target))) !== dirname(target)
  )
    throw Error('路径不在项目内。');
  const stat = await lstat(target).catch((e) => {
    if (!empty || e.code !== 'ENOENT') throw e;
  });
  if (stat && (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > max))
    throw Error('仅支持编辑 512 KiB 以内的普通文本文件。');
  const data = stat ? text(await readFile(target)) : '';
  const token = createHash('sha256').update([path, stat?.ino, stat?.mtimeMs, data].join('\0')).digest('hex');
  return { data, token, mode: stat?.mode, target };
}
async function replace(original, data) {
  // Don't overwrite a .gitignore created by another editor while the dialog was open.
  if (original.mode === undefined) return writeFile(original.target, data, { flag: 'wx' });
  const tmp = join(dirname(original.target), '.gitleaf-' + randomUUID() + '.tmp');
  await writeFile(tmp, data, { flag: 'wx', mode: original.mode });
  try {
    const recent = await lstat(original.target);
    if (!recent.isFile() || recent.size > max || text(await readFile(original.target)) !== original.data)
      throw Error('文件刚刚发生变化，请刷新后重试。');
    await rename(tmp, original.target);
  } catch (e) {
    await unlink(tmp).catch(() => {});
    throw e;
  }
}
export async function conflictFile(root, path, state) {
  if (!state.files.some((f) => f.conflict && f.path === path && !f.submodule))
    throw Error('冲突状态已改变，请刷新。');
  const { data, token } = await source(root, path);
  return { content: data, token };
}
export async function resolveText(root, { path, content, token }, state) {
  if (typeof content !== 'string' || content.includes('\0') || Buffer.byteLength(content) > max)
    throw Error('合并内容无效或过大。');
  if (/^(?:<{7,}|\|{7,}|={7,}|>{7,})(?: |$)/m.test(content)) throw Error('仍有冲突标记，请处理完毕再暂存。');
  if (!state.files.some((f) => f.conflict && f.path === path && !f.submodule))
    throw Error('冲突状态已改变，请刷新。');
  const original = await source(root, path);
  if (token !== original.token) throw Error('文件已被其他程序修改，请重新打开冲突编辑器。');
  const result = original.data.includes('\r\n')
    ? content.replace(/\r?\n/g, '\r\n')
    : content.replace(/\r\n/g, '\n');
  await replace(original, result);
  await operate(root, 'stage', { paths: [path] }, state);
  return { message: '已保存合并结果并暂存' };
}
export function ignoreRule(path) {
  if (typeof path !== 'string' || /[\r\n]/.test(path) || path.endsWith('/') || path === '.gitignore')
    throw Error('无法为此路径自动生成忽略规则。');
  return '/' + path.replace(/([*?\[\]\\ ])/g, '\\$1');
}
export async function ignoreFile(root, { path }, state) {
  if (!state.files.some((f) => f.path === path && f.x === '?' && !f.conflict))
    throw Error('只能忽略尚未跟踪的文件。');
  const rule = ignoreRule(path);
  const original = await source(root, '.gitignore', true);
  const eol = original.data.includes('\r\n') ? '\r\n' : '\n';
  await replace(
    original,
    original.data + (original.data && !original.data.endsWith('\n') ? eol : '') + rule + eol
  );
  return { message: '已将该文件的路径加入 .gitignore，原文件仍保留在磁盘上。' };
}
