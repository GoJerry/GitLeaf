import { highlightLine, installDefinitionLinks } from './diff.js';

const rowHeight = 24;
const windowSize = 220;

// Only a viewport plus a buffer is highlighted in long files. The scrollbar, line
// numbers, find results and navigation targets always address the complete source.
export function mountReader(host, source, { onDefinition, onLine }) {
  const lines = source.text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 1 && !lines.at(-1)) lines.pop();
  let line = 1,
    from = -1,
    to = 0,
    raf,
    selected,
    mark;
  const virtual = lines.length > 900;
  const scroll = document.createElement('div');
  scroll.className = 'diff-view reader-scroll';
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', '只读源码');
  const plane = document.createElement('div');
  plane.className = 'reader-plane';
  scroll.append(plane);
  host.replaceChildren(scroll);
  if (virtual) {
    plane.style.height = lines.length * rowHeight + 'px';
    // Keep the horizontal scrollbar stable across virtual windows.
    const width = lines.reduce((n, s) => Math.max(n, s.length), 0);
    plane.style.minWidth = 'max(100%, ' + Math.min(width + 14, 1000000) + 'ch)';
  }
  scroll.style.setProperty('--gutter', Math.max(3, String(lines.length).length) + 'ch');
  const rows = document.createElement('div');
  rows.className = 'reader-rows';
  plane.append(rows);
  function draw(force = false) {
    const first = Math.floor(scroll.scrollTop / rowHeight);
    const span = Math.ceil(scroll.clientHeight / rowHeight);
    if (
      !force &&
      from >= 0 &&
      (from === 0 || first >= from + 20) &&
      (to === lines.length || first + span <= to - 20)
    )
      return;
    from = virtual ? Math.max(0, first - 60) : 0;
    to = virtual ? Math.min(lines.length, from + Math.max(windowSize, span + 130)) : lines.length;
    const chunk = document.createDocumentFragment();
    rows.style.paddingTop = from * rowHeight + 'px';
    for (let i = from; i < to; i++) {
      const row = document.createElement('div');
      row.className = 'reader-row' + (i + 1 === line ? ' current' : '');
      row.dataset.line = String(i + 1);
      const gutter = document.createElement('span');
      gutter.className = 'reader-num';
      gutter.textContent = String(i + 1);
      gutter.setAttribute('aria-hidden', 'true');
      const code = highlightLine(lines[i], source.path);
      row.append(gutter, code);
      chunk.append(row);
    }
    rows.replaceChildren(chunk);
    highlight();
  }
  function highlight() {
    if (!CSS.highlights) return;
    CSS.highlights.delete('source-match');
    if (!mark || mark.line <= from || mark.line > to) return;
    const code = rows.children[mark.line - 1 - from]?.querySelector('.diff-source');
    if (!code) return;
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    const range = new Range();
    let offset = 0;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const end = offset + n.length;
      if (offset <= mark.start && end > mark.start) range.setStart(n, mark.start - offset);
      if (offset < mark.end && end >= mark.end) {
        range.setEnd(n, mark.end - offset);
        CSS.highlights.set('source-match', new Highlight(range));
        return;
      }
      offset = end;
    }
  }
  function select(n) {
    rows.querySelector('.current')?.classList.remove('current');
    line = Math.max(1, Math.min(lines.length, Math.floor(n) || 1));
    rows.children[line - from - 1]?.classList.add('current');
    onLine(line, lines.length);
  }
  function go(n, match) {
    select(n);
    mark = match;
    scroll.scrollTop = Math.max(0, (line - 1) * rowHeight - Math.min(140, Math.round(scroll.clientHeight / 3)));
    scroll.scrollLeft = 0;
    draw();
    highlight();
    if (match && CSS.highlights?.has('source-match')) {
      const [range] = CSS.highlights.get('source-match');
      const rect = range.getBoundingClientRect(),
        area = scroll.getBoundingClientRect();
      if (rect.right > area.right - 16) scroll.scrollLeft = rect.left - area.left - 100;
    }
  }
  function find(query, reverse = false, reset = false) {
    if (!query) {
      mark = null;
      selected = null;
      highlight();
      return { count: 0, index: 0 };
    }
    // Store offsets, not DOM nodes. Only the active result needs a live Range.
    if (query !== selected?.query) {
      const hits = [];
      const needle = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(needle, 'giu');
      let limited = false;
      outer: for (let n = 0; n < lines.length; n++) {
        for (const m of lines[n].matchAll(pattern)) {
          if (hits.length >= 20000) {
            limited = true;
            break outer;
          }
          hits.push({ line: n + 1, start: m.index, end: m.index + m[0].length });
        }
      }
      selected = { query, hits, limited, pos: 0 };
      reset = true;
    }
    const count = selected.hits.length;
    if (!count) {
      mark = null;
      highlight();
      return { count: 0, index: 0 };
    }
    selected.pos = reset ? 0 : (selected.pos + (reverse ? -1 : 1) + count) % count;
    const match = selected.hits[selected.pos];
    go(match.line, match);
    return { count, index: selected.pos + 1, limited: selected.limited };
  }
  const cleanup = installDefinitionLinks(scroll, (point) => {
    select(point.line);
    onDefinition(point);
  });
  scroll.addEventListener('scroll', () => {
    if (!raf && virtual)
      raf = requestAnimationFrame(() => {
        raf = null;
        draw();
      });
  });
  scroll.addEventListener('click', (event) => {
    const row = event.target.closest('.reader-row');
    if (row) select(+row.dataset.line);
  });
  const resize = new ResizeObserver(() => draw());
  resize.observe(scroll);
  draw(true);
  return {
    count: lines.length,
    go,
    find,
    focus: () => scroll.focus({ preventScroll: true }),
    location: () => ({ line, top: scroll.scrollTop, x: scroll.scrollLeft }),
    restore(position) {
      select(position.line);
      scroll.scrollTop = position.top;
      scroll.scrollLeft = position.x;
      draw();
    },
    destroy() {
      cleanup?.();
      resize.disconnect();
      cancelAnimationFrame(raf);
      CSS.highlights?.delete('source-match');
    },
  };
}
