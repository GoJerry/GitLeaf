import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { git } from './git.mjs';
import { readIdentity } from './identity.mjs';

const markers = [
  ['rebase-merge', 'rebase'],
  ['rebase-apply', 'rebase'],
  ['MERGE_HEAD', 'merge'],
  ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ['REVERT_HEAD', 'revert'],
];
async function currentOperation(root) {
  const dir = (await git(root, ['rev-parse', '--absolute-git-dir'])).trimEnd();
  const values = await Promise.all(
    markers.map(([file, op]) =>
      access(join(dir, file)).then(
        () => op,
        () => ''
      )
    )
  );
  return values.find(Boolean) || '';
}

export async function status(root) {
  const [raw, operation, identity] = await Promise.all([
    git(root, [
      '--no-optional-locks',
      'status',
      '--porcelain=v2',
      '-z',
      '--branch',
      '--untracked-files=all',
      '--renames',
    ]),
    currentOperation(root),
    readIdentity(root),
  ]);
  const result = { branch: '', head: '', upstream: '', ahead: 0, behind: 0, operation, identity, files: [] };
  const rows = raw.split('\0');
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    if (row[0] === '#') {
      const [, key, ...tail] = row.split(' ');
      const value = tail.join(' ');
      if (key === 'branch.oid' && value !== '(initial)') result.head = value;
      if (key === 'branch.head' && value !== '(detached)') result.branch = value;
      if (key === 'branch.upstream') result.upstream = value;
      if (key === 'branch.ab') [result.ahead, result.behind] = [Number(tail[0]), -Number(tail[1])];
      continue;
    }
    const type = row[0];
    if (!'12u?'.includes(type)) continue;
    const parts = row.split(' ');
    const path = parts.slice({ 1: 8, 2: 9, u: 10, '?': 1 }[type]).join(' ');
    const oldPath = type === '2' ? rows[++i] : '';
    const [x, y] = type === '?' ? '??' : parts[1].replaceAll('.', ' ');
    const conflict = type === 'u';
    const code = conflict
      ? 'U'
      : type === '?' || x === 'A'
        ? 'A'
        : x === 'R'
          ? 'R'
          : y === 'D' || x === 'D'
            ? 'D'
            : x === 'C'
              ? 'C'
              : 'M';
    result.files.push({
      path,
      oldPath,
      x,
      y,
      status: code,
      staged: !conflict && ![' ', '?'].includes(x),
      unstaged: conflict || y !== ' ',
      conflict,
      submodule: type !== '?' && parts[2][0] === 'S',
    });
  }
  result.stamp = createHash('sha256').update(raw).update(operation).update(JSON.stringify(identity)).digest('hex');
  return result;
}
