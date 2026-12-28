import { $, esc, base, dir, fileIcon, btn, ib, entry, menu, short } from './ui.js';
import { primaryKey } from './keys.js';

export const versionLabel = (rev) => (!rev ? '工作区' : rev === 'index' ? '暂存区' : '提交 ' + short(rev));
export const sameFile = (a, b) => a?.path === b?.path && a?.rev === b?.rev;
const items = [],
  closed = [],
  cache = new Map();
let active,
  serial = 0;

export function currentTab() {
  return active;
}

export function resetTabs() {
  items.length = closed.length = 0;
  active = null;
  invalidateDocuments();
}

export function invalidateDocuments() {
  cache.clear();
}

export function activateTab({ path, rev }) {
  active = path ? items.find((tab) => sameFile(tab, { path, rev })) : null;
  if (path && !active) {
    active = { id: ++serial, path, rev };
    items.push(active);
  }
  return active;
}

// Inactive tabs keep only reading state. Cache a bounded set of recently viewed
// documents, never a second editor, DOM subtree or persistent copy on disk.
export function rememberDocument(doc) {
  if (!active || !sameFile(doc, active)) return;
  const cost = doc.text.length * 2 + doc.symbols.length * 540;
  cache.delete(active.id);
  if (cost > 4 * 1024 * 1024) return;
  cache.set(active.id, { doc, cost, at: Date.now() });
  let bytes = [...cache.values()].reduce((sum, row) => sum + row.cost, 0);
  while (cache.size > 12 || bytes > 8 * 1024 * 1024) {
    const first = cache.keys().next().value;
    bytes -= cache.get(first).cost;
    cache.delete(first);
  }
}

export function cachedDocument() {
  const value = cache.get(active?.id);
  if (!value) return;
  if ((!active.rev || active.rev === 'index') && Date.now() - value.at > 15000) {
    cache.delete(active.id);
    return;
  }
  cache.delete(active.id);
  cache.set(active.id, value);
  return value.doc;
}

export function tabsMarkup() {
  const names = new Map();
  for (const tab of items) names.set(base(tab.path), (names.get(base(tab.path)) || 0) + 1);
  return `<div id="file-tabs" role="tablist" aria-label="打开的文件">${items
    .map((tab) => {
      const { id, path, rev } = tab;
      const name = base(path),
        selected = tab === active;
      const hint = rev ? versionLabel(rev) : names.get(name) > 1 ? base(dir(path)) || '项目根目录' : '';
      const text = selected ? `<b class="ell">${esc(name)}</b>` : `<span class="ell">${esc(name)}</span>`;
      return `<div class="source-tab${selected ? ' active' : ''}" data-tab="${id}" role="presentation">
      ${btn(
        'tab-open',
        fileIcon(path) + text + (hint ? `<small class="ell">${esc(hint)}</small>` : ''),
        '',
        path + ' · ' + versionLabel(rev),
        'tab-label',
        `role="tab" tabindex="${selected ? 0 : -1}" aria-selected="${selected}" data-id="${id}"`
      )}
      ${ib('tab-close', 'x', '关闭 ' + name, 'tab-close', `data-id="${id}" tabindex="-1"`)}
    </div>`;
    })
    .join(
      ''
    )}</div>${items.length || closed.length ? ib('tab-list', 'chevron-down', '已打开的文件和标签操作', 'tab-list') : ''}`;
}

export function bindTabs(action) {
  const bar = $('#file-tabs');
  if (!bar) return;
  const selected = $('.source-tab.active', bar);
  const reveal = () => {
    if (selected?.isConnected) selected.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  reveal();
  bar.onwheel = (e) => {
    if (e.ctrlKey || e.metaKey || !e.deltaY || bar.scrollWidth <= bar.clientWidth) return;
    e.preventDefault();
    bar.scrollLeft += e.deltaY;
  };
  bar.onmousedown = (e) => {
    if (e.button === 1) e.preventDefault();
  };
  bar.onauxclick = (e) => {
    const tab = e.target.closest('.source-tab');
    if (e.button === 1 && tab) action('tab-close', +tab.dataset.tab);
  };
  bar.oncontextmenu = (e) => {
    const tab = e.target.closest('.source-tab');
    if (!tab) return;
    e.preventDefault();
    tabMenu(tab, +tab.dataset.tab);
  };
  bar.onkeydown = (e) => {
    if (e.key === 'Delete') action('tab-close');
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      action(e.key === 'ArrowLeft' ? 'tab-prev' : 'tab-next');
    }
  };
}

export function tabMenu(el, id = active?.id) {
  const chosen = items.find((t) => t.id === id);
  const attr = `data-id="${id}"`;
  const list = el.classList.contains('tab-list')
    ? items
        .map((t) =>
          entry(
            'tab-open',
            t.path,
            'file-code-2',
            versionLabel(t.rev),
            active === t ? 'chosen' : '',
            `data-id="${t.id}"`
          )
        )
        .join('')
    : '';
  menu(
    el,
    list +
      (list ? '<hr>' : '') +
      (chosen ? entry('tab-close', '关闭标签', 'x', primaryKey + ' + W', '', attr) : '') +
      (items.length > 1 ? entry('tab-others', '关闭其他标签', 'square-stack', '', '', attr) : '') +
      (items.length ? entry('tab-all', '关闭全部标签', 'files') : '') +
      (closed.length ? entry('tab-reopen', '重新打开关闭的标签', 'undo-2', primaryKey + ' + Shift + T') : ''),
    true
  );
}

export function tabCommand(act, id, open, repaint) {
  const index = items.indexOf(active);
  const target = id ? items.find((t) => t.id === id) : active;
  if (act === 'tab-next' || act === 'tab-prev') {
    if (items.length > 1)
      return open(items[(index + (act === 'tab-next' ? 1 : -1) + items.length) % items.length]);
    return;
  }
  if (act === 'tab-open') {
    if (target && target !== active) return open(target);
    return;
  }
  if (act === 'tab-reopen') {
    const last = closed.pop();
    if (last) return open(last);
    return;
  }
  if (!target || !['tab-close', 'tab-all', 'tab-others'].includes(act)) return;
  for (let i = items.length - 1; i >= 0; i--) {
    const tab = items[i];
    if ((act === 'tab-close' && tab !== target) || (act === 'tab-others' && tab === target)) continue;
    closed.push(tab);
    if (closed.length > 20) closed.shift();
    cache.delete(tab.id);
    items.splice(i, 1);
  }
  if (items.includes(active)) return repaint();
  active = null;
  return open(items[Math.min(index, items.length - 1)] || null);
}
