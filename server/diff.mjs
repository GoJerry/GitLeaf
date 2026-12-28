import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import { git, gitBuffer } from './git.mjs';

// Check sizes before asking Git to materialize a blob or generate a patch.
const MAX_BYTES = 1024 * 1024;
const MAX_LINES = 20_000;
const MAX_WIDTH = 32_768;
const id = /^(?:[\da-f]{40}|[\da-f]{64})$/i;
const large = '文件超过预览范围（每侧 1 MiB、对比 20,000 行或单行 32,768 个字符）。请用编辑器查看。';

export function validatePath(file) {
  if (
    typeof file !== 'string' ||
    file.length > 4096 ||
    /[\0\\]/.test(file) ||
    file
      .split('/')
      .some(
        (part) =>
          !part ||
          part === '.' ||
          part === '..' ||
          /^\.git$/i.test(part) ||
          (process.platform === 'win32' &&
            /[:<>"|?*\x01-\x1f]|[. ]$|^(?:git~\d+|nul|con|prn|aux|com\d|lpt\d)(?:\.|$)/i.test(part))
      )
  ) {
    throw new Error('文件路径无效，请从变更列表重新选择。');
  }
}

// Only inspect Git-visible files. Never follow a directory junction or a symlink to its target.
async function workingFile(root, file) {
  let location = root,
    stat;
  try {
    for (const component of file.split('/')) {
      location = join(location, component);
      stat = await lstat(location);
      if (stat.isSymbolicLink()) return { message: '为避免打开项目外的文件，不跟随符号链接。' };
    }
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return null;
    throw err;
  }
  if (!stat.isFile()) return { message: '这是目录、子模块或特殊文件，无法按文本对比。' };
  if (stat.size > MAX_BYTES) return { size: stat.size };
  const output = await git(
    root,
    ['ls-files', '-z', '--eol', '--cached', '--others', '--exclude-standard', '--', file],
    { literal: true }
  );
  const entry = output.split('\0').find((line) => line.slice(line.indexOf('\t') + 1) === file);
  if (!entry) throw new Error('此文件已被忽略或不属于当前项目。');
  const eol = entry.match(/\bw\/(crlf|lf)\s/)?.[1].toUpperCase() || '';
  return { size: stat.size, file, eol };
}

// Use one process for both sides. -z also handles paths with whitespace and line breaks.
async function objects(root, names) {
  const queries = names.filter(Boolean);
  const output = await git(root, ['cat-file', '--batch-check', '-z'], { input: queries.join('\0') + '\0' });
  let cursor = 0;
  return names.map((name) => {
    if (!name) return null;
    const missing = name + ' missing\n';
    if (output.startsWith(missing, cursor)) {
      cursor += missing.length;
      return null;
    }
    const end = output.indexOf('\n', cursor);
    const [hash, type, size] = output.slice(cursor, end).split(' ');
    if (end < 0 || !id.test(hash) || !/^\d+$/.test(size)) throw new Error('读取 Git 文件信息失败。');
    cursor = end + 1;
    return { hash, type, size: Number(size) };
  });
}

async function sides(root, mode, path, oldPath, from, to) {
  if (mode === 'commit') {
    if (typeof from !== 'string' || typeof to !== 'string' || (from && !id.test(from)) || !id.test(to)) {
      throw new Error('请选择有效的提交版本。');
    }
    const [a, b, left, right] = await objects(root, [from, to, from && from + ':' + oldPath, to + ':' + path]);
    if ((from && a?.type !== 'commit') || b?.type !== 'commit') throw new Error('找不到指定的提交。');
    return [left, right];
  }
  if (mode === 'push-staged') {
    if (typeof from !== 'string' || (from && !id.test(from))) throw Error('请选择有效的对比版本。');
    const [base, left, right] = await objects(root, [from, from && from + ':' + oldPath, ':0:' + path]);
    if (from && base?.type !== 'commit') throw Error('找不到对应的远端提交。');
    return [left, right];
  }
  if (mode === 'staged') return objects(root, ['HEAD:' + oldPath, ':0:' + path]);
  if (mode !== 'working' && mode !== 'unstaged') throw new Error('未知的对比方式。');
  // After a staged rename, the index already uses the new name. In a conflict stage 2 is ours.
  const [[head, index, ours], work] = await Promise.all([
    objects(root, ['HEAD:' + oldPath, ':0:' + path, mode === 'unstaged' && ':2:' + path]),
    workingFile(root, path),
  ]);
  const left = mode === 'working' ? head : index || ours;
  const canStage = head && index && left?.hash === index.hash;
  return [left, work, canStage];
}

async function patch(root, left, right, ignoreSpace) {
  const args = [
    '-c',
    'diff.suppressBlankEmpty=false',
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--no-color',
    '--no-relative',
    '--no-renames',
    '--src-prefix=a/',
    '--dst-prefix=b/',
    '-U' + (MAX_LINES + 1),
  ];
  if (ignoreSpace) args.push('--ignore-all-space');
  if (!left) args.push('--no-index', '--', '/dev/null', './' + right.file);
  else if (right.file) args.push(left.hash, '--', './' + right.file);
  else args.push(left.hash, right.hash);
  return gitBuffer(root, args, { literal: true, allow: [1], maxBytes: 5 * MAX_BYTES });
}

function readLines(data, prefix = '') {
  if (data.includes(0) || !isUtf8(data)) return { binary: true };
  const text = data.toString('utf8');
  const rows = [];
  let start = 0,
    before = 0,
    after = 0,
    added = 0,
    removed = 0,
    inHunk = false;
  while (start < text.length) {
    const end = text.indexOf('\n', start);
    const line = text.slice(start, end < 0 ? text.length : end).replace(/\r$/, '');
    start = end < 0 ? text.length : end + 1;
    if (!prefix && !inHunk) {
      if (line.startsWith('Binary files ')) return { binary: true };
      if (line.startsWith('@@ -')) inHunk = true;
      continue;
    }
    if (rows.length >= MAX_LINES || line.length > MAX_WIDTH + (prefix ? 0 : 1)) return { tooLarge: true };
    const op = prefix || line[0];
    if (op === '\\' && rows.length) {
      rows.at(-1).eof = true;
      continue;
    }
    // One full-context hunk fits for every file within the preview budget.
    if (!['+', '-', ' '].includes(op)) return { tooLarge: true };
    if (op === '-') removed++;
    if (op === '+') added++;
    const row = { a: op === '+' ? 0 : ++before, b: op === '-' ? 0 : ++after, text: prefix ? line : line.slice(1) };
    if (end < 0) row.eof = true;
    rows.push(row);
  }
  return { rows, added, removed, eol: text.includes('\r\n') ? 'CRLF' : text.includes('\n') ? 'LF' : '' };
}

export async function diff(
  root,
  { path, oldPath = '', mode = 'working', from = '', to = '', ignoreSpace = false, full = false }
) {
  validatePath(path);
  if (oldPath !== '') validatePath(oldPath);
  const result = {
    path,
    oldPath,
    rows: [],
    added: 0,
    removed: 0,
    eol: '',
    message: '',
    hunkToken: '',
    binary: false,
    tooLarge: false,
    full: !!full,
  };
  const [left, right, canStage] = await sides(root, mode, path, oldPath || path, from, to);
  if (right?.message) return { ...result, message: right.message };
  if (!left && !right) return { ...result, message: '这两个版本中没有对应文件，请刷新变更列表。' };
  if ([left, right].some((side) => side?.type && side.type !== 'blob')) {
    return { ...result, message: '这是目录或子模块，无法按文本对比。' };
  }
  if (left?.size > MAX_BYTES || right?.size > MAX_BYTES) return { ...result, tooLarge: true, message: large };

  let parsed;
  if (!right || (!left && right.hash)) {
    const blob = await gitBuffer(root, ['cat-file', 'blob', (left || right).hash]);
    parsed = readLines(blob, left ? '-' : '+');
  } else {
    const data = await patch(root, left, right, ignoreSpace);
    parsed = readLines(data);
    if (canStage && !oldPath && !ignoreSpace && (parsed.added || parsed.removed)) {
      result.hunkToken = fingerprint(mode, path, left.hash, data);
    }
    if (!parsed.rows?.length && !parsed.binary && !parsed.tooLarge && left) {
      if (ignoreSpace) return { ...result, message: '忽略空白后，两边的内容相同。', eol: right.eol || '' };
      // Metadata-only changes (renames, executable bit) have no patch. Show the unchanged source.
      parsed = readLines(await gitBuffer(root, ['cat-file', 'blob', left.hash]), ' ');
    }
  }
  if (parsed.tooLarge) return { ...result, tooLarge: true, message: large };
  if (parsed.binary) return { ...result, binary: true, message: '二进制文件或非 UTF-8 文本，无法逐行对比。' };
  return {
    ...result,
    ...parsed,
    eol: right?.eol ?? parsed.eol,
    message: parsed.rows.length ? '' : '空文件，没有文本内容。',
  };
}

function fingerprint(mode, path, base, patchData) {
  return (
    mode + '.' + createHash('sha256').update([mode, path, base, ''].join('\0')).update(patchData).digest('hex')
  );
}

// Derive one zero-context change from the very same full-context patch used by the viewer.
// Its new line numbers must ignore earlier, unselected insertions and deletions.
function selectHunk(data, index) {
  const lines = data.toString('utf8').split('\n');
  const start = lines.findIndex((line) => line.startsWith('@@ -'));
  if (start < 2 || !/^--- "?a\//.test(lines[start - 2]) || !/^\+\+\+ "?b\//.test(lines[start - 1])) {
    throw new Error('无法识别文件的补丁头，请改用整文件暂存。');
  }
  const selected = [];
  let active = false,
    current = 0,
    seen = 0,
    offset = 0,
    before = 0,
    after = 0;
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith(' ')) {
      if (current === index) break;
      active = false;
      seen++;
    } else if (line.startsWith('\\')) {
      if (active && current === index) selected.push(line); // no newline at EOF
    } else if (line.startsWith('+') || line.startsWith('-')) {
      if (!active) {
        current++;
        active = true;
        offset = seen;
      }
      if (current === index) {
        selected.push(line);
        if (line[0] === '-') before++;
        else after++;
      }
      if (line[0] === '-') seen++;
    }
  }
  if (!selected.length) throw new Error('找不到这处修改，请刷新后重试。');
  const range = (n) => offset + (n ? 1 : 0) + ',' + n;
  const header = '@@ -' + range(before) + ' +' + range(after) + ' @@';
  return [lines[start - 2], lines[start - 1], header, ...selected, ''].join('\n');
}

export async function stagedHunk(root, { path, hunkToken, index }, state) {
  validatePath(path);
  const file = state.files.find((f) => f.path === path);
  const mode = typeof hunkToken === 'string' && /^(working|unstaged)\.[a-f0-9]{64}$/.exec(hunkToken)?.[1];
  if (
    !file ||
    file.status !== 'M' ||
    file.y !== 'M' ||
    ![' ', 'M'].includes(file.x) ||
    file.submodule ||
    file.conflict ||
    !mode ||
    (mode === 'working' && file.staged) ||
    !Number.isSafeInteger(index) ||
    index < 1
  ) {
    throw new Error('请在普通文件的未暂存差异中选择一处修改。');
  }
  const stale = new Error('文件或暂存区已变化，请刷新对比后重新选择。');
  const [left, right, canStage] = await sides(root, mode, path, path);
  if (!canStage || !right?.file || left.size > MAX_BYTES || right.size > MAX_BYTES) throw stale;
  const data = await patch(root, left, right, false);
  if (fingerprint(mode, path, left.hash, data) !== hunkToken) throw stale;
  const parsed = readLines(data);
  if (!parsed.added && !parsed.removed) throw stale;
  // Keep Git's quoted paths and raw CRLF/EOF markers. Do not carry over permission changes.
  await git(root, ['apply', '--cached', '--unidiff-zero', '--whitespace=nowarn', '-p1', '-'], {
    input: selectHunk(data, index),
  });
  return { message: '已暂存第 ' + index + ' 处修改。' };
}
