import { S, inspect } from './state.js';

// One active checkout, one ref listing, one ordinary push preview. Shared
// promises coalesce a user's click with an idle read already in flight.
const lifetime = 30_000, maxDisplayAge = 5 * 60_000;
let scope = '', generation = 0, timer;
let refs, reading, stored, preparing;
const now = () => performance.now();
const current = (id) => {
  if (id !== generation) throw new DOMException('项目或分支已变化', 'AbortError');
};

export function invalidateRefs() {
  generation++;
  clearTimeout(timer);
  refs = reading = stored = preparing = null;
  // Keep the last identity. A manual refresh already invalidated old
  // results, so completing the same status check must not cancel new reads.
}

// While a local refresh runs the branch views can paint the last listing.
// Writes, manual refreshes and project changes discard it unconditionally.
export function cachedBranches(whileRefreshing = false) {
  const maxAge = whileRefreshing ? maxDisplayAge : lifetime;
  return refs && now() - refs.at < maxAge ? refs.data : null;
}

function sameListing(a, b) {
  const equal = (list, rows) => list.length === rows.length && list.every((item, i) =>
    item.name === rows[i].name && item.hash === rows[i].hash && item.current === rows[i].current &&
    item.remote === rows[i].remote && item.upstream === rows[i].upstream &&
    item.subject === rows[i].subject && item.date === rows[i].date);
  return equal(a.branches, b.branches) && equal(a.tags, b.tags) &&
    JSON.stringify(a.remotes) === JSON.stringify(b.remotes);
}

export async function readBranches(background = false) {
  const cached = cachedBranches();
  if (cached) return cached;
  const id = generation;
  if (reading) {
    const result = await reading;
    current(id);
    return result || (background ? null : readBranches());
  }
  const request = inspect('branches', { background }).then((data) => {
    current(id);
    if (refs && sameListing(refs.data, data)) {
      refs.at = now();
      return refs.data;
    }
    if (refs) stored = null;
    refs = { data, at: now() };
    return data;
  }).catch((error) => {
    if (background) return null;
    throw error;
  }).finally(() => {
    if (reading === request) reading = null;
  });
  reading = request;
  return request;
}

function preparePush(state) {
  const name = state.upstream?.split('/')[0];
  if (name && state.ahead && !state.behind && !state.operation && state.stamp === S.status?.stamp)
    return readPush({ name }, false, false, true);
}

export async function readRemotes(staged) {
  // If the user beats the idle timer or the last snapshot has expired,
  // begin verifying the local upstream alongside the destination picker.
  if (!staged) preparePush(S.status)?.catch(() => {});
  const id = generation;
  const data = cachedBranches() || await readBranches(true);
  current(id);
  // A large or partially cloned repository can still list its remotes
  // even when the optional full branch listing is unavailable.
  return data ? data.remotes : inspect('remotes');
}

export async function readPush(remote, staged, live, background = false) {
  const stamp = S.status.stamp;
  const expectedPushUrl = remote.pushUrl || remote.url;
  const id = generation;
  const key = JSON.stringify([S.active, stamp, remote.name]);
  const matches = (result) => result && (background || result.address === expectedPushUrl);
  const options = { remote: remote.name, expectedPushUrl, staged, live, stamp };
  // The index and an explicit live query must always be read afresh.
  if (staged || live) {
    stored = preparing = null;
    return inspect('push-preview', options);
  }
  if (stored?.key === key && now() < stored.until && matches(stored.data)) return stored.data;
  if (preparing?.key === key) {
    const result = await preparing.request;
    current(id);
    if (background || matches(result)) return result;
    // A speculative miss (including a changed address) needs a fresh read.
    return readPush(remote, staged, live);
  }
  const request = inspect('push-preview', { ...options, background }).then((data) => {
    current(id);
    if (preparing?.request === request && data && !data.live && data.stamp === stamp &&
        data.files && data.files.length <= 4000) {
      stored = { key, data, until: now() + lifetime };
    }
    return data;
  }).catch((error) => {
    if (background) return null;
    throw error;
  }).finally(() => {
    if (preparing?.request === request) preparing = null;
  });
  preparing = { key, request };
  return request;
}

// Prepare local data once after opening a project or changing its refs.
// A failed speculative read never prevents a subsequent foreground retry.
export function updateRefs(state, force = false) {
  const next = JSON.stringify([S.active, state.branch, state.head, state.upstream, state.ahead, state.behind]);
  if (force || scope !== next) {
    invalidateRefs();
    scope = next;
  } else if (cachedBranches() || reading) return;
  const id = generation;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    if (id !== generation || S.busy || !S.status) return;
    try {
      await Promise.all([readBranches(true), preparePush(state)]);
    } catch {
      // Foreground reads report errors in the current view.
    }
  }, 40);
}
