import { createHash, randomUUID } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { validatePath } from './diff.mjs';
import { git } from './git.mjs';
import { status } from './status.mjs';
import { setIdentity } from './identity.mjs';
import { previewPush, verifyPush, pushCommits, localRead } from './push-preview.mjs';

const editor = { GIT_EDITOR: 'true', GIT_SEQUENCE_EDITOR: 'true', GIT_MERGE_AUTOEDIT: 'no' };
const optional = { allow: [0, 1] };
const format = '%H%x00%P%x00%s%x00%an%x00%ae%x00%aI%x00%D';
const logFlags = ['--no-show-signature', '--no-notes', '--no-color', '--decorate=short', '-z'];

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function field(value, label, max = 1024) {
  check(
    typeof value === 'string' && value.trim() && value.length <= max && !/[\x00-\x1F\x7F]/.test(value),
    label + '不能为空、过长或包含控制字符'
  );
  return value.trim();
}

// Reject options, revision expressions and refspecs before invoking Git.
function refName(value, label = '分支或版本') {
  const name = field(value, label);
  check(
    !/^[-/]|[\/.]$|[\s\\~^:?*\[]|\.\.|\/\/|@\{|(^|\/)\.|\.lock(\/|$)/.test(name) && name !== '@',
    label + '格式不正确'
  );
  return name;
}

function remoteName(value) {
  const name = refName(value, '远程仓库名');
  check(!/[\/=]/.test(name), '远程仓库名不能包含斜杠或等号');
  return name;
}

export function validateRemoteUrl(value) {
  const url = field(value, '仓库地址', 4096);
  if (isAbsolute(url)) return url;
  if (/^[a-z\d_][a-z\d_.-]*@[a-z\d][a-z\d_.-]*:(?!:|-)\S+$/i.test(url)) return url;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    /* fail below */
  }
  check(
    /^(https?|ssh|git):\/\/[^/\s]/i.test(url) &&
      parsed?.hostname &&
      !parsed.hostname.startsWith('-') &&
      !/[\s\\]/.test(url),
    '请使用 HTTPS、SSH、Git 地址或本地绝对路径'
  );
  check(
    !parsed.password && (!parsed.username || parsed.protocol === 'ssh:') && !parsed.search && !parsed.hash,
    '仓库地址中请勿填写凭据、查询参数或锚点。请使用系统 Git 凭据管理器或 SSH 密钥'
  );
  return url;
}

function displayUrl(url) {
  if (isAbsolute(url)) return url;
  return url.replace(/(\/\/)[^/\s]*@/g, '$1').replace(/[?#].*$/, '');
}

export function redactUrls(text) {
  return text.replace(/[a-z]{2,16}:\/\/[^\s]+/gi, displayUrl);
}

// Git expands insteadOf/pushInsteadOf and reports *every* push destination here.
// Expose only sanitized addresses, keeping the usual single-URL response compact.
async function remoteList(root) {
  const entries = new Map();
  const raw = await git(root, ['remote', '-v']);
  for (const line of raw.split('\n')) {
    const match = /^([^\t]+)\t(.+) \((fetch|push)\)(?: .*)?$/.exec(line);
    if (!match) continue;
    const [, name, address, direction] = match;
    const entry = entries.get(name) || { name, url: '', pushes: [] };
    if (direction === 'fetch') entry.url = displayUrl(address);
    else entry.pushes.push(displayUrl(address));
    entries.set(name, entry);
  }
  return [...entries.values()].map(({ name, url, pushes }) => {
    const remote = { name, url };
    if (pushes.length > 1) remote.multiplePushUrls = true;
    if (pushes[0] && pushes[0] !== url) remote.pushUrl = pushes[0];
    return remote;
  });
}

async function resolve(root, ref, allowEmpty = false) {
  const name = refName(ref);
  const hash = (
    await git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', name + '^{commit}'], optional)
  ).trim();
  check(hash || (allowEmpty && name === 'HEAD'), '找不到该版本，请刷新后重试或先完成首次提交');
  return hash;
}

function records(raw, width) {
  const values = raw.split('\0');
  const rows = [];
  for (let i = 0; i + width <= values.length; i += width) rows.push(values.slice(i, i + width));
  return rows;
}

function commitRecord([hash, parents, subject, author, email, date, refs, body]) {
  return {
    hash,
    parents: parents ? parents.split(' ') : [],
    subject,
    author,
    email,
    date,
    refs,
    body: body?.trimEnd(),
  };
}

async function history(root, data) {
  const ref = await resolve(root, data.ref || 'HEAD', true);
  if (!ref) return { commits: [], more: false };
  const { limit = 60, skip = 0 } = data;
  check(
    Number.isSafeInteger(limit) && limit > 0 && limit <= 200 && Number.isSafeInteger(skip) && skip >= 0,
    '页码或条数不正确（每页 1 到 200 条）'
  );
  const args = ['log', ...logFlags, '--format=' + format, '--max-count=' + (limit + 1), '--skip=' + skip];
  if (data.search) args.push('-i', '--fixed-strings', '--grep=' + field(data.search, '搜索内容'));
  args.push(ref, '--');
  if (data.path) {
    check(typeof data.path === 'string' && !data.path.includes('\0'), '文件路径不正确');
    args.push(data.path);
  }
  const rows = records(await git(root, args, { literal: true }), 7);
  return { commits: rows.slice(0, limit).map(commitRecord), more: rows.length > limit };
}

async function changedFiles(root, from, to) {
  const args = from ? ['diff'] : ['diff-tree', '--root', '-r', '--no-commit-id'];
  args.push(
    '--no-ext-diff',
    '--no-textconv',
    '--name-status',
    '-z',
    '-M',
    ...(from ? [from, to] : [to]),
    '--'
  );
  const fields = (await git(root, args)).split('\0');
  const files = [];
  for (let i = 0; fields[i]; ) {
    const status = fields[i++][0];
    const oldPath = 'RC'.includes(status) ? fields[i++] : '';
    files.push({ status, oldPath, path: fields[i++] });
  }
  return files;
}

async function detail(root, data) {
  const to = await resolve(root, data.ref);
  const raw = await git(root, ['show', '-s', ...logFlags, '--format=' + format + '%x00%b', to, '--']);
  const commit = commitRecord(raw.split('\0'));
  const from = commit.parents[0] || '';
  const files = await changedFiles(root, from, to);
  // A stash created with -u stores untracked files in a separate root commit.
  const untracked = commit.parents[2];
  if (data.stash && untracked) {
    for (const file of await changedFiles(root, '', untracked)) files.push({ ...file, to: untracked });
  }
  return { commit, from, to, files };
}

async function branches(root, background) {
  const pattern =
    '%(refname)%00%(HEAD)%00%(upstream:short)%00%(objectname)%00%(subject)%00%(creatordate:iso-strict)%00%(symref)%00%(*objectname)';
  const [refs, remotes] = await Promise.all([
    git(root, [
      'for-each-ref',
      '--sort=-creatordate',
      '--format=' + pattern,
      'refs/heads',
      'refs/remotes',
      'refs/tags',
    ], background ? localRead : undefined),
    remoteList(root),
  ]);
  const result = { branches: [], tags: [], remotes };
  for (const line of refs.split('\n')) {
    if (!line) continue;
    const [ref, marker, upstream, hash, subject, date, symref, peeled] = line.split('\0');
    if (symref) continue;
    const name = ref.replace(/^refs\/(heads|tags|remotes)\//, '');
    if (ref.startsWith('refs/tags/')) result.tags.push({ name, hash: peeled || hash, subject, date });
    else
      result.branches.push({
        name,
        current: marker === '*',
        remote: ref.startsWith('refs/remotes/'),
        upstream,
        hash,
        subject,
        date,
      });
  }
  return result;
}

// The usual push is from the branch already displayed to its own upstream.
// Verify HEAD, the actual upstream mapping and its local tip in one Git process,
// while reading both effective URLs. Never trust a renderer-supplied revision.
async function trackedPush(root, data, recent) {
  if (!recent?.head || !recent.branch || !data.remote || data.staged || data.live) return;
  const remote = remoteName(data.remote);
  if (!recent.upstream?.startsWith(remote + '/')) return;
  const branch = 'refs/heads/' + recent.branch;
  const destination = 'refs/remotes/' + recent.upstream;
  const target = 'refs/heads/' + recent.upstream.slice(remote.length + 1);
  const format = '%(refname)%00%(objectname)%00%(HEAD)%00%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream)';
  const [raw, source] = await Promise.all([
    git(root, ['for-each-ref', '--format=' + format, branch, destination], localRead),
    pushSource(root, { branch, target, destination, remote }, data.expectedPushUrl),
  ]);
  const rows = raw.split('\n').map((line) => line.split('\0'));
  const local = rows.find(([name]) => name === branch);
  const tip = rows.find(([name]) => name === destination)?.[1];
  if (!local || local[1] !== recent.head || local[2] !== '*' || local[3] !== remote ||
      local[4] !== target || local[5] !== destination || !tip || !source.shared) return;
  const view = await previewPush(root, source, recent, data, networkOptions, tip);
  return { ...view, address: displayUrl(source.url) };
}

export async function inspect(root, kind, data = {}, recent) {
  switch (kind) {
    case 'branches':
      return branches(root, data.background);
    case 'push-preview': {
      try {
        const preview = await trackedPush(root, data, recent);
        // Speculative reads must never contact a remote or prompt for credentials.
        if (preview || data.background) return preview || null;
        const state = await status(root);
        const target = await syncTarget(root, data.remote, state);
        const source = await pushSource(root, target, data.expectedPushUrl);
        const view = await previewPush(root, source, state, data, networkOptions);
        return { ...view, address: displayUrl(source.url) };
      } catch (error) {
        throw Error(redactUrls(error.message));
      }
    }
    case 'push-commits':
      return pushCommits(root, data);
    case 'remotes':
    case 'account-remotes':
      return remoteList(root);
    case 'history':
      return history(root, data);
    case 'detail':
      return detail(root, data);
    case 'compare': {
      const [from, to] = await Promise.all([resolve(root, data.from), resolve(root, data.to)]);
      return { from, to, files: await changedFiles(root, from, to) };
    }
    case 'stash': {
      const raw = await git(root, ['stash', 'list', '-z', '--format=%gd%x00%H%x00%gs%x00%aI']);
      return { stashes: records(raw, 4).map(([ref, hash, subject, date]) => ({ ref, hash, subject, date })) };
    }
    case 'reflog': {
      if (!(await resolve(root, 'HEAD', true))) return { entries: [] };
      const raw = await git(root, [
        'reflog',
        'show',
        '-100',
        '-z',
        '--date=iso-strict',
        '--format=%H%x00%gD%x00%gs',
        'HEAD',
      ]);
      return {
        entries: records(raw, 3).map(([hash, selector, subject], i) => ({
          hash,
          ref: 'HEAD@{' + i + '}',
          date: selector.slice(6, -1),
          subject: redactUrls(subject),
        })),
      };
    }
    case 'identity': {
      const [name, email] = await Promise.all(
        ['user.name', 'user.email'].map((key) => git(root, ['config', '--get', key], optional))
      );
      return { name: name.trim(), email: email.trim() };
    }
    default:
      throw new Error('不支持的查询');
  }
}

// Paths are matched against a fresh status, never interpreted as pathspec patterns.
// Passing a NUL-delimited list on stdin also avoids Windows command-line length limits.
function runPaths(root, args, paths) {
  check(paths.length, '请先选择文件');
  return git(root, [...args, '--pathspec-from-file=-', '--pathspec-file-nul'], {
    literal: true,
    input: paths.join('\0') + '\0',
  });
}

async function filesAction(root, action, data, state) {
  check(Array.isArray(data.paths) && data.paths.length, '请先选择文件');
  const available = new Map();
  for (const file of state.files) {
    if (action === 'unstage' ? file.staged : file.unstaged) available.set(file.path, file);
  }
  const paths = [...new Set(data.paths)];
  const files = paths.map((path) => available.get(path));
  check(files.every(Boolean), '所选文件的状态已改变，请刷新后再操作');
  const withOldNames = (key) =>
    files.flatMap((f) => (f[key] === 'R' && f.oldPath ? [f.oldPath, f.path] : [f.path]));
  switch (action) {
    case 'stage':
      for (const file of files) {
        if (!file.conflict) continue;
        const issues = await git(
          root,
          ['diff', '--check', '--no-ext-diff', '--no-textconv', '--', file.path],
          {
            literal: true,
            allow: [2],
          }
        );
        check(
          !issues.includes('leftover conflict marker'),
          file.path + ' 中还有冲突标记，请编辑后再暂存，或直接选择一侧版本'
        );
      }
      await runPaths(root, ['add', '-A'], withOldNames('y'));
      return '已暂存 ' + paths.length + ' 个文件';
    case 'unstage':
      await runPaths(root, ['reset', '-q'], withOldNames('x'));
      return '已取消暂存，工作区内容保留';
    case 'discard':
      check(
        files.every((f) => !f.conflict && f.x !== '?' && f.y !== 'A' && f.y !== 'R' && !f.submodule),
        '只允许放弃已跟踪文件的未暂存修改，新增文件请在文件夹中手动处理'
      );
      await runPaths(root, ['restore', '--worktree'], paths);
      return '已还原 ' + paths.length + ' 个文件的未暂存修改';
    case 'resolve': {
      check(
        files.every((f) => f.conflict && !f.submodule),
        '请仅选择有冲突的普通文件'
      );
      check(['ours', 'theirs'].includes(data.side), '请选择要保留的版本');
      // For a modify/delete conflict one side may have no stage at all.
      const stage = data.side === 'ours' ? '2' : '3';
      const entries = (await git(root, ['ls-files', '--unmerged', '-z'])).split('\0');
      const conflicted = new Set();
      const present = new Set();
      for (const entry of entries) {
        const tab = entry.indexOf('\t');
        if (tab === -1) continue;
        const path = entry.slice(tab + 1);
        conflicted.add(path);
        if (entry[tab - 1] === stage) present.add(path);
      }
      check(
        paths.every((p) => conflicted.has(p)),
        '所选文件的冲突状态已改变，请刷新后再操作'
      );
      const keep = paths.filter((p) => present.has(p));
      const remove = paths.filter((p) => !present.has(p));
      if (keep.length) {
        await runPaths(root, ['restore', '--worktree', '--' + data.side], keep);
        await runPaths(root, ['add', '-A'], keep);
      }
      if (remove.length) await runPaths(root, ['rm', '-f'], remove);
      return '已解决并暂存 ' + paths.length + ' 个冲突文件';
    }
  }
}

async function commit(root, data, state) {
  check(
    typeof data.message === 'string' &&
      data.message.trim() &&
      !data.message.includes('\0') &&
      data.message.length <= 100000,
    '请填写有效的提交说明'
  );
  if (data.amend === true) check(state.head, '请先创建首次提交');
  else
    check(
      state.files.some((f) => f.staged),
      '请先暂存要提交的修改'
    );
  await git(root, ['commit', ...(data.amend === true ? ['--amend'] : []), '--file=-'], {
    input: data.message.trim() + '\n',
    env: editor,
    timeout: 120000,
  });
  return data.amend === true ? '已修改上一次提交' : '已提交到本地仓库';
}

async function branchAction(root, action, data, state) {
  const name = refName(data.name, '分支名');
  switch (action) {
    case 'branch-create': {
      const hash = await resolve(root, data.ref || 'HEAD');
      if (data.switch === false) {
        await git(root, ['branch', name, hash]);
        return '已创建分支 ' + name;
      }
      await git(root, ['switch', '--no-overwrite-ignore', '-c', name, hash]);
      return '已创建并切换到 ' + name;
    }
    case 'switch': {
      if (data.remote === true) {
        const localName = refName(data.localName, '本地分支名');
        await git(root, [
          'switch',
          '--no-overwrite-ignore',
          '--track',
          '-c',
          localName,
          'refs/remotes/' + name,
        ]);
        return '已检出 ' + name + '，当前分支为 ' + localName;
      }
      const local = await git(
        root,
        ['rev-parse', '--verify', '--quiet', '--end-of-options', 'refs/heads/' + name],
        optional
      );
      const args = local ? ['--no-guess', name] : ['--track', 'refs/remotes/' + name];
      await git(root, ['switch', '--no-overwrite-ignore', ...args]);
      return '已切换到 ' + name;
    }
    case 'branch-rename': {
      const newName = refName(data.newName, '新分支名');
      await git(root, ['branch', '-m', name, newName]);
      return '已将分支重命名为 ' + newName;
    }
    case 'branch-delete':
      check(name !== state.branch, '请先切换到其他分支再删除');
      try {
        await git(root, ['merge-base', '--is-ancestor', 'refs/heads/' + name, 'HEAD']);
      } catch (err) {
        if (err.code === 1) throw new Error('该分支尚未完全合入当前分支，为避免丢失提交已停止删除');
        throw err;
      }
      await git(root, ['branch', '-d', '--', name]);
      return '已删除本地分支 ' + name;
  }
}

async function tagAction(root, action, data) {
  const name = refName(data.name, '标签名');
  if (action === 'tag-delete') {
    await git(root, ['tag', '-d', '--', name]);
    return '已删除本地标签 ' + name;
  }
  const hash = await resolve(root, data.ref || 'HEAD');
  if (data.message)
    await git(root, ['tag', '-a', '--file=-', name, hash], { input: field(data.message, '标签说明', 4096) });
  else await git(root, ['tag', name, hash]);
  return '已创建标签 ' + name;
}

async function stashAction(root, action, data, state) {
  if (action === 'stash-save') {
    check(state.head, '完成首次提交后才能储藏');
    const untracked = data.includeUntracked !== false;
    check(
      state.files.some((f) => untracked || f.x !== '?'),
      '没有可储藏的修改'
    );
    const args = ['stash', 'push'];
    if (untracked) args.push('--include-untracked');
    if (data.message) args.push('-m', field(data.message, '储藏说明', 4096));
    await git(root, args);
    return '已储藏工作区修改';
  }
  const ref = data.ref;
  check(typeof ref === 'string' && /^stash@\{\d{1,8}\}$/.test(ref), '储藏编号格式错误');
  // Stash indices move whenever another client pushes or drops a stash.
  const hash = (
    await git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', ref], optional)
  ).trim();
  check(hash && hash === data.hash, '储藏列表已变化，请刷新后再操作');
  const verb = action.slice(6);
  await git(root, ['stash', verb, ref]);
  return { pop: '已恢复修改并移除储藏', apply: '已恢复修改，仍保留储藏', drop: '已删除储藏' }[verb];
}

// ls-files --directory collapses e.g. a local notes/draft.txt to notes/. Only
// reject notes/draft.txt or a file/directory collision, not notes/team.txt.
async function collides(root, file) {
  validatePath(file);
  let path = root;
  for (const component of file.split('/')) {
    path = join(path, component);
    const item = await lstat(path).catch((e) => {
      if (e.code !== 'ENOENT') throw e;
    });
    if (!item) return false;
    if (!item.isDirectory() || item.isSymbolicLink()) return true;
  }
  return true;
}

// Unlike status, ls-files --others without exclusion rules includes ignored files.
// Git's ort strategy can overwrite such files even with --no-overwrite-ignore.
async function protectLocalFiles(root, from, to, mode = 'reset') {
  const [created, local, replayed] = await Promise.all([
    git(root, mode === 'merge' && from
      ? ['diff', '--name-only', '--diff-filter=d', '--no-renames', '-z', from + '...' + to, '--']
      : from
        ? ['diff', '--name-only', '--diff-filter=A', '--no-renames', '-z', from, to, '--']
        : ['ls-tree', '-r', '--name-only', '-z', to]),
    git(root, ['ls-files', '--others', '--directory', '--no-empty-directory', '-z']),
    // A rebased commit may briefly re-create a file deleted again before HEAD.
    mode === 'rebase' && from
      ? git(root, ['log', '--format=', '--name-only', '--diff-filter=A', '--no-renames', '-z', to + '..' + from, '--'])
      : '',
  ]);
  if ((!created && !replayed) || !local) return;
  // Normalize only for finding possible overlaps. The actual checkout may use
  // case-sensitive paths even on Windows or macOS. Always probe the original
  // incoming name on disk before blocking an update or showing its path.
  const key = (file) => {
    const name = process.platform === 'linux' ? file : file.normalize('NFC').toLowerCase();
    return name.endsWith('/') ? name : name + '/';
  };
  const targets = (created + replayed).split('\0').filter(Boolean)
    .map((file) => ({ file, key: key(file) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const existing = local.split('\0').filter(Boolean).map(key).sort();
  // Detect exact matches as well as directory-to-file and file-to-directory changes.
  for (let i = 0, j = 0; i < targets.length && j < existing.length; ) {
    const { file, key: a } = targets[i];
    const b = existing[j];
    if (a.startsWith(b) || b.startsWith(a)) {
      check(!(await collides(root, file)),
        '目标版本可能覆盖本地未跟踪或忽略的文件，请先移走或备份后重试：' + file);
      i++;
    } else if (a < b) i++;
    else j++;
  }
}

async function reset(root, data, state) {
  check(['soft', 'mixed', 'hard'].includes(data.mode), '请选择有效的重置方式');
  check(state.head, '当前仓库还没有提交');
  if (data.mode === 'hard') check(!state.files.length, '硬重置前请先提交或储藏所有修改');
  if (data.mode === 'mixed') check(!state.files.some((f) => f.staged), '混合重置前请先取消暂存或储藏修改');
  const hash = await resolve(root, data.ref);
  check(hash !== state.head, '当前已在目标提交');
  if (data.mode === 'hard') await protectLocalFiles(root, state.head, hash);
  const backup = 'gitleaf-backup/' + Date.now() + '-' + state.head.slice(0, 8);
  await git(root, ['branch', backup, state.head]);
  await git(root, ['reset', '--' + data.mode, hash, '--']);
  return '已重置，原提交保留在 ' + backup;
}

async function configureRemote(root, action, data) {
  const name = remoteName(data.name);
  if (action === 'remote-remove') {
    await git(root, ['remote', 'remove', name]);
    return '已移除本地的远程仓库配置';
  }
  const url = validateRemoteUrl(data.url);
  await git(root, ['remote', action === 'remote-add' ? 'add' : 'set-url', name, url]);
  return action === 'remote-add' ? '已添加远程仓库 ' + name : '已更新远程仓库地址';
}

const networkOptions = { timeout: 180000, env: { ...editor, GIT_ALLOW_PROTOCOL: 'http:https:ssh:git:file' } };

async function syncTarget(root, selected, state) {
  const branch = 'refs/heads/' + state.branch;
  const [names, upstream] = await Promise.all([
    git(root, ['remote']),
    state.branch &&
      git(root, [
        'for-each-ref',
        '--count=1',
        '--format=%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream)',
        branch,
      ]),
  ]);
  const remotes = names.split('\n').filter(Boolean);
  const [tracking, trackedRef, trackingRef] = upstream.trimEnd().split('\0');
  const remote = remoteName(selected || tracking || (remotes.length === 1 ? remotes[0] : 'origin'));
  check(remotes.includes(remote), '找不到远程仓库，请先在远程管理中添加地址或选择仓库');
  const target = remote === tracking && trackedRef?.startsWith('refs/heads/') ? trackedRef : branch;
  const destination = remote === tracking && trackingRef ? trackingRef : 'refs/remotes/' + remote + '/' + target.slice(11);
  return { branch, remote, target, tracking, destination };
}

// A preview is valid only in this process and for this working tree. Never accept
// an arbitrary renderer-supplied commit or rely on the shared, mutable FETCH_HEAD.
const previews = new Map();
const stalePull = '拉取信息已变化或过期，请重新检查远端分支再确认。';

async function pullSource(root, selected, state, expectedUrl) {
  check(state.branch, '请先切换到一个本地分支');
  const { remote, target, destination } = await syncTarget(root, selected, state);
  check(destination.startsWith('refs/remotes/'), '目标不是远端跟踪分支，请核对上游配置。');
  const [symbolic, url] = await Promise.all([
    git(root, ['symbolic-ref', '-q', destination], optional),
    git(root, ['remote', 'get-url', remote]),
  ]);
  check(!symbolic, '远端跟踪分支指向其他引用，请核对上游配置。');
  if (expectedUrl !== undefined)
    check(expectedUrl === displayUrl(url.trimEnd()), '远端获取地址已变化，请刷新后重新确认。');
  const fingerprint = createHash('sha256').update(JSON.stringify([url, destination, state.upstream])).digest('hex');
  return { remote, target, destination, fingerprint };
}

async function trackingHash(root, destination) {
  const value = (await git(root, ['show-ref', '--verify', '--hash', destination])).trim();
  check(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value), stalePull);
  return value;
}

async function previewPull(root, data, state) {
  previews.delete(root);
  const source = await pullSource(root, data.remote, state, data.expectedFetchUrl);
  const { remote, target, destination } = source;
  // Restrict the refmap to this one remote-tracking ref even for a mirror or
  // a remote configured to fetch several branches, prune refs or follow tags.
  // As in a clone's default refspec, '+' allows a rewritten upstream to refresh
  // the local tracking ref. It never applies to a local branch or a push.
  await git(root, [
    'fetch', '--no-recurse-submodules', '--no-tags', '--no-prune', '--no-write-fetch-head',
    '--no-auto-maintenance', '--refmap=', remote, '+' + target + ':' + destination,
  ], networkOptions);
  const hash = await trackingHash(root, destination);
  const { head, branch } = state;
  const counts = (await git(root, ['rev-list', '--left-right', '--count', head ? head + '...' + hash : hash, '--'])).trim();
  const [ahead, behind] = counts.split(/\s+/).map(Number);
  check(Number.isSafeInteger(ahead) && Number.isSafeInteger(behind), '无法判断分支关系，请刷新后重试。');
  let relation = behind ? 'behind' : ahead ? 'ahead' : 'equal';
  if (ahead && behind) {
    const base = await git(root, ['merge-base', head, hash], optional);
    relation = base ? 'diverged' : 'unrelated';
  }
  const preview = {
    branch, head, remote, target: target.slice(11), hash, ahead, behind, relation,
    dirty: !!state.files.length, trackedDirty: hasTrackedChanges(state), token: randomUUID(),
  };
  if (previews.size >= 64) previews.delete(previews.keys().next().value);
  previews.set(root, { preview: { ...preview }, fingerprint: source.fingerprint });
  return preview;
}

async function applyPull(root, { preview, strategy }, state) {
  const stored = previews.get(root);
  check(stored && Object.entries(stored.preview).every(([key, value]) => preview?.[key] === value), stalePull);
  check(['ff-only', 'merge', 'rebase'].includes(strategy), '请选择拉取方式。');
  const { branch, head, remote, target, hash, relation } = stored.preview;
  check(branch === state.branch && state.head === head, stalePull);
  if (strategy === 'rebase') requireRebaseReady(state);
  check(relation !== 'unrelated', '分支没有可见的共同祖先，请核对远端、目标分支和浅克隆历史。');
  if (relation === 'diverged') {
    check(strategy !== 'ff-only', '本地与远端已分叉，无法快进。请重新拉取并选择合并或变基。');
  } else check(strategy === 'ff-only', '当前分支无需合并或变基，请使用快进。');

  const source = await pullSource(root, remote, state);
  check(source.fingerprint === stored.fingerprint && source.target.slice(11) === target, stalePull);
  if (!preview.behind) {
    check((await trackingHash(root, source.destination)) === hash, stalePull);
    return preview.ahead ? '本地已包含远端提交，可以推送。' : '本地与远端已同步。';
  }
  await protectLocalFiles(root, head, hash, strategy);
  // The preflight can walk a large project. Recheck the checked-out branch and
  // tracking tip before the first write, even if the ahead/behind counts match.
  const [latest, tip] = await Promise.all([status(root), trackingHash(root, source.destination)]);
  check(latest.stamp === state.stamp && tip === hash, stalePull);
  previews.delete(root);
  const label = remote + '/' + target;
  if (strategy === 'rebase') {
    const backup = 'gitleaf-backup/' + Date.now() + '-' + head.slice(0, 8);
    await git(root, ['branch', '--no-track', backup, head]);
    try {
      await integrate(root, 'rebase', { ref: hash }, state, label);
    } catch (e) {
      throw Error(e.message + '\n变基前的原提交已保留在 ' + backup);
    }
    return '已变基到 ' + label + '，原提交保留在 ' + backup;
  }
  if (strategy === 'merge') {
    await integrate(root, 'merge', { ref: hash, noFF: true }, state, label);
    return '已将 ' + label + ' 合并到 ' + branch;
  }
  await git(root, [...pullMergeArgs(branch), '--ff-only', '--no-overwrite-ignore', '--no-autostash', hash], networkOptions);
  return '已快进到 ' + label;
}

async function pushSource(root, refs, expectedUrl) {
  // Never fan out a single confirmation to multiple destinations.
  const [pushUrls, fetchUrl] = await Promise.all([
    git(root, ['remote', 'get-url', '--push', '--all', refs.remote]),
    git(root, ['remote', 'get-url', refs.remote]),
  ]);
  const urls = pushUrls.replace(/\r?\n$/, '').split('\n');
  check(urls.length === 1 && urls[0], '该远端存在多个推送地址或地址无效，请在终端明确选择一个目标。');
  if (expectedUrl !== undefined)
    check(expectedUrl === displayUrl(urls[0]), '远端推送地址已变化，请刷新后重新确认。');
  return { ...refs, url: urls[0], shared: fetchUrl.trimEnd() === urls[0] };
}

async function sync(root, action, data, state) {
  const refs = await syncTarget(root, data.remote, state);
  const { branch, remote, target, tracking } = refs;
  if (action === 'push') check(state.branch, '请先切换到一个本地分支');
  if (action === 'fetch') {
    await git(root, ['fetch', '--no-recurse-submodules', remote], networkOptions);
    return '已获取 ' + remote + ' 的最新信息';
  }
  const source = await pushSource(root, refs, data.expectedPushUrl);
  const args = [
    '-c',
    'remote.' + remote + '.mirror=false',
    'push',
    '--no-force',
    '--no-follow-tags',
    '--no-recurse-submodules',
  ];
  if (action === 'push-tag') {
    const tag = 'refs/tags/' + refName(data.name, '标签名');
    await git(root, [...args, remote, tag + ':' + tag], networkOptions);
    return '已推送标签到 ' + remote;
  }
  check(state.head, '请先完成首次提交');
  if (data.proof !== undefined) await verifyPush(root, source, state, data.proof, networkOptions);
  if (!tracking) args.push('--set-upstream');
  // Existing upstreams can be pushed by immutable ID. On first publication Git
  // needs the source ref name to set up tracking for the newly published branch.
  const ref = data.proof && tracking ? state.head : branch;
  try {
    await git(root, [...args, remote, ref + ':' + target], networkOptions);
  } catch (e) {
    if (!/\[rejected\].*(non-fast-forward|fetch first)/i.test(e.message)) throw e;
    if (!source.shared) throw Error('推送与获取地址不同，推送目标包含本地没有的提交。请先核对两个地址和目标分支。');
    throw Object.assign(Error('推送被拒绝，远端包含本地没有的提交。请先拉取并检查分支关系，更新后再推送。'), {
      reason: 'push-needs-update',
    });
  }
  return '已推送到 ' + remote + '/' + target.slice(11);
}

function requireClean(state) {
  check(!state.files.length, '工作区还有改动，请先提交或储藏后再操作');
}

function hasTrackedChanges(state) {
  return state.files.some((file) => file.x !== '?');
}

function requireRebaseReady(state) {
  check(!hasTrackedChanges(state), '变基前请先提交或储藏已跟踪文件的改动和已暂存的修改。');
}

// A branch's configured --squash / --no-commit / -s ours can silently
// contradict the explicit integration strategy. Override only for this command.
function pullMergeArgs(branch) {
  return ['-c', 'branch.' + branch + '.mergeOptions=--no-squash', 'merge'];
}

async function integrate(root, action, data, state, label) {
  // Native merge checks which files it actually needs to update, including
  // ignored paths via --no-overwrite-ignore. Never stash the user's work.
  if (action === 'rebase') requireRebaseReady(state);
  else if (action !== 'merge') requireClean(state);
  const hash = label ? data.ref : await resolve(root, data.ref);
  const args = label && action === 'merge' ? pullMergeArgs(state.branch) : [action];
  if (action === 'merge') {
    if (!label) await protectLocalFiles(root, state.head, hash, 'merge');
    args.push(
      '--no-edit',
      '--no-overwrite-ignore',
      '--no-autostash',
      data.noFF === true ? '--no-ff' : '--ff',
      '-m',
      'Merge ' + (label || data.ref) + (state.branch ? ' into ' + state.branch : '')
    );
  } else if (action === 'rebase') {
    check(state.branch, '变基前请切换到一个本地分支');
    if (!label) await protectLocalFiles(root, state.head, hash, 'rebase');
    args.push('--no-autostash', '--no-update-refs');
  } else {
    args.push('--no-edit');
    if (data.mainline != null) {
      check(Number.isSafeInteger(data.mainline) && data.mainline > 0, '请选择主线父提交');
      args.push('--mainline', String(data.mainline));
    }
  }
  try {
    await git(root, [...args, hash], { env: editor, timeout: 180000 });
  } catch (err) {
    if (/is a merge but no -m option/i.test(err.message))
      throw new Error('所选版本为合并提交，请指定主线父提交');
    if (/CONFLICT|fix conflicts|resolve all conflicts/i.test(err.message + '\n' + err.stdout)) {
      throw new Error('遇到文件冲突，请处理冲突并暂存，再选择继续或中止操作');
    }
    throw err;
  }
  return { merge: '合并完成', rebase: '变基完成', revert: '已创建反向提交', 'cherry-pick': '已拣选提交' }[
    action
  ];
}

async function run(root, action, data, latest) {
  if (action === 'identity') return setIdentity(root, data, latest?.identity);
  const state = latest ?? (await status(root));
  if (['continue', 'abort', 'skip'].includes(action)) {
    check(['merge', 'rebase', 'revert', 'cherry-pick'].includes(state.operation), '没有正在进行的操作');
    check(action !== 'skip' || state.operation !== 'merge', '合并不能跳过');
    if (action === 'continue') check(!state.files.some((f) => f.conflict), '请先处理所有冲突并暂存');
    await git(root, [state.operation, '--' + action], { env: editor, timeout: 180000 });
    return { continue: '操作已继续', abort: '已中止操作', skip: '已跳过当前提交' }[action];
  }
  if (action === 'stage' || action === 'resolve') return filesAction(root, action, data, state);
  check(!state.operation, '请先继续或中止当前的 Git 操作');
  check(!state.files.some((f) => f.conflict), '请先处理所有冲突并暂存');
  switch (action) {
    case 'unstage':
    case 'discard':
      return filesAction(root, action, data, state);
    case 'commit':
      return commit(root, data, state);
    case 'branch-create':
    case 'branch-delete':
    case 'branch-rename':
    case 'switch':
      return branchAction(root, action, data, state);
    case 'tag-create':
    case 'tag-delete':
      return tagAction(root, action, data);
    case 'stash-save':
    case 'stash-apply':
    case 'stash-pop':
    case 'stash-drop':
      return stashAction(root, action, data, state);
    case 'reset':
      return reset(root, data, state);
    case 'remote-add':
    case 'remote-remove':
    case 'remote-url':
      return configureRemote(root, action, data);
    case 'pull-preview':
      return { message: '已检查远端分支', preview: await previewPull(root, data, state) };
    case 'pull-integrate':
      return applyPull(root, data, state);
    case 'pull': {
      const preview = await previewPull(root, data, state);
      return applyPull(root, { preview, strategy: 'ff-only' }, await status(root));
    }
    case 'fetch':
    case 'push':
    case 'push-tag':
      return sync(root, action, data, state);
    case 'merge':
    case 'rebase':
    case 'revert':
    case 'cherry-pick':
      return integrate(root, action, data, state);
    default:
      throw new Error('不支持的 Git 操作');
  }
}

// A server-side status already checked under the write lock can be reused.
export async function operate(root, action, data = {}, latest) {
  try {
    const result = await run(root, action, data, latest);
    return action === 'pull-preview' ? result : { message: result };
  } catch (error) {
    if (/would be overwritten by (checkout|merge)|would be lost by switching/i.test(error.message)) {
      throw new Error('操作会覆盖本地文件，请先备份、提交或储藏这些修改。\n' + redactUrls(error.message));
    }
    // An existing project may have credentials embedded in its remote URL.
    if (['pull', 'pull-preview', 'pull-integrate', 'fetch', 'push', 'push-tag', 'remote-url', 'remote-add', 'remote-remove'].includes(action)) {
      const redacted = new Error(redactUrls(error.message));
      if (action === 'push' && error.reason === 'push-needs-update') redacted.reason = error.reason;
      throw redacted;
    }
    throw error;
  }
}
