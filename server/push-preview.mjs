import { createHash, randomUUID } from 'node:crypto';
import { git } from './git.mjs';

const oid = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const stale = '推送目标或本地提交已变化。请重新核对远端和文件清单后再推送。';
const digest = (value) => createHash('sha256').update(value).digest('hex');
const optional = { allow: [1] };
// For partial clones, speculative reads must not fetch missing objects.
export const localRead = { env: { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '' } };

// The fetch ref is a useful local snapshot only for the same destination.
// ls-remote never updates refs, FETCH_HEAD, the index or the working tree.
async function liveTip(root, source, network) {
  const { remote, target, url, shared } = source;
  const name = shared ? remote : 'gitleaf-preview-' + randomUUID();
  // A separate push URL can contain credentials. Keep it out of argv and the renderer.
  const args = shared ? [] : ['--config-env=remote.' + name + '.url=GITLEAF_PUSH_URL'];
  const options = shared ? network : { ...network, env: { ...network.env, GITLEAF_PUSH_URL: url } };
  const text = await git(root, [...args, 'ls-remote', '--refs', '--heads', '--', name, target], options);
  const row = text.split('\n').find((line) => line.split('\t')[1] === target);
  if (!row) return '';
  const tip = row.split('\t')[0];
  if (!oid.test(tip)) throw Error('无法识别远端分支版本，请核对推送地址。');
  return tip;
}

async function snapshotTip(root, source) {
  const { destination, shared } = source;
  if (!shared || !destination.startsWith('refs/remotes/')) return '';
  const tip = (await git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', destination], optional)).trim();
  return oid.test(tip) ? tip : '';
}

// Compare two complete snapshots, never the working directory. For "commit
// and push" the index already represents the next commit, including partial
// staging. The raw format also lets us verify the exact blob IDs after hooks.
async function changes(root, from, head, staged, verifyIndex = false, options) {
  const base = from || (await git(root, ['hash-object', '-t', 'tree', '--stdin'], { input: '' })).trim();
  return git(root, [
    'diff', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none', '--no-relative',
    ...(staged || verifyIndex ? ['--raw', '--no-abbrev'] : ['--name-status']),
    '-z', '-M', ...(staged ? ['--cached', '--ita-invisible-in-index', base] : [base, head]), '--',
  ], options);
}

function filesFrom(raw) {
  const parts = raw.split('\0');
  const files = [];
  for (let i = 0; parts[i]; ) {
    const header = parts[i++];
    // --name-status returns e.g. R100. --raw puts the same status after the object IDs.
    const status = header[header.lastIndexOf(' ') + 1];
    const oldPath = 'RC'.includes(status) ? parts[i++] : '';
    const path = parts[i++];
    if (!path || !'ADMRCT'.includes(status)) throw Error('文件清单有未解决的冲突或未知状态，请刷新后检查。');
    files.push({ status, path, oldPath });
  }
  return files;
}

function fingerprint(source, head, tip, staged, raw) {
  const { remote, branch, target, url } = source;
  return digest(JSON.stringify([remote, branch, target, url, head, tip, staged, staged ? digest(raw) : '']));
}

async function known(root, tip) {
  return (await git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', tip + '^{commit}'], optional)).trim() === tip;
}

export async function previewPush(root, source, state, data, network, localTip) {
  const { head, branch } = state;
  const staged = data.staged === true;
  if (!branch) throw Error('请先切换到一个本地分支。');
  if (state.operation || state.files.some((file) => file.conflict)) throw Error('请先完成或中止当前 Git 操作。');
  if (staged && !state.files.some((file) => file.staged)) throw Error('请先暂存要提交的修改。');
  if (!staged && !head) throw Error('请先完成首次提交。');
  const cached = data.live === true ? '' : localTip || await snapshotTip(root, source);
  const tip = cached || await liveTip(root, source, network);
  const info = {
    remote: source.remote, branch, target: source.target.slice(11), shared: source.shared,
    head, tip, staged, live: !cached, stamp: state.stamp,
  };
  // A remote tip absent locally is necessarily not an ancestor of HEAD in
  // the visible history. Never report all local files as additions in this case.
  if (tip && (!head || (!localTip && !(await known(root, tip))))) return { ...info, relation: 'unknown' };
  if (head && head === tip && !staged) {
    return { ...info, relation: 'equal', ahead: 0, behind: 0, base: tip, files: [] };
  }
  const options = data.background ? localRead : undefined;
  const optimistic = localTip && !state.behind && !staged;
  const [count, initial] = await Promise.all([
    tip ? git(root, ['rev-list', '--left-right', '--count', head + '...' + tip, '--'], options)
      : head ? git(root, ['rev-list', '--count', head, '--']) : '0',
    optimistic ? changes(root, tip, head, false, false, options) : null,
  ]);
  const [ahead, behind] = tip ? count.trim().split(/\s+/).map(Number) : [Number(count), 0];
  if (!Number.isSafeInteger(ahead) || !Number.isSafeInteger(behind)) throw Error('无法判断待推送的提交范围。');
  let base = tip;
  if (behind) {
    base = (await git(root, ['merge-base', head, tip], { ...optional, ...options })).trim();
    if (!base) return { ...info, relation: 'unrelated' };
  }
  const relation = !tip ? 'new' : behind ? (ahead ? 'diverged' : 'behind') : ahead || staged ? 'ahead' : 'equal';
  const raw = initial !== null && base === tip ? initial : await changes(root, base, head, staged, false, options);
  const proof = { head, tip, staged, token: fingerprint(source, head, tip, staged, raw) };
  return { ...info, relation, ahead, behind, base, files: filesFrom(raw), proof };
}

export async function verifyPush(root, source, state, proof, network) {
  if (!proof || typeof proof.staged !== 'boolean' || !(proof.head === '' || oid.test(proof.head)) ||
      !(proof.tip === '' || oid.test(proof.tip))) throw Error(stale);
  const { head } = state;
  const parent = proof.staged
    ? (await git(root, ['show', '-s', '--no-show-signature', '--format=%P', head, '--'])).trim()
    : head;
  if (proof.head !== parent) throw Error(stale);
  const raw = proof.staged ? await changes(root, proof.tip, head, false, true) : '';
  if (proof.token !== fingerprint(source, parent, proof.tip, proof.staged, raw)) throw Error(stale);
  const current = await liveTip(root, source, network);
  if (current !== proof.tip) {
    if (current && source.shared && (!(await known(root, current)) ||
        (await git(root, ['merge-base', current, head], optional)).trim() !== current)) {
      throw Object.assign(Error('远端有新提交，请获取并检查后再推送。'), { reason: 'push-needs-update' });
    }
    throw Error('远端分支已更新。请点击「核对远端」重新查看文件清单。');
  }
  const ref = (await git(root, ['symbolic-ref', '-q', 'HEAD'], optional)).trim();
  const local = (await git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', source.branch], optional)).trim();
  if (ref !== source.branch || local !== head) throw Error(stale);
}

// Paginate history independently of the file list. A path can be introduced
// and removed within the range without appearing in the aggregate tree diff.
export async function pushCommits(root, { head, tip, skip = 0 }) {
  if (!oid.test(head) || (tip !== '' && !oid.test(tip)) || !Number.isSafeInteger(skip) || skip < 0)
    throw Error('待推送的版本或页码无效。');
  const range = tip ? tip + '..' + head : head;
  const raw = await git(root, [
    'log', '--no-show-signature', '--no-notes', '--no-color', '--format=%H%x00%s', '-z',
    '--max-count=41', '--skip=' + skip, range, '--',
  ]);
  const parts = raw.split('\0');
  const commits = [];
  for (let i = 0; parts[i]; i += 2) commits.push({ hash: parts[i], subject: parts[i + 1] });
  return { commits: commits.slice(0, 40), more: commits.length > 40 };
}
