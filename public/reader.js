import { highlightLine, installDefinitionLinks } from './diff.js';

const rowHeight = 24;
const windowSize = 130;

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
  const virtual = lines.length > 180;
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
    from = virtual ? Math.max(0, first - 42) : 0;
    to = virtual ? Math.min(lines.length, from + Math.max(windowSize, span + 84)) : lines.length;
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
  function matchRange(hit, parts) {
    if (!hit || hit.line <= from || hit.line > to) return null;
    const code = rows.children[hit.line - 1 - from]?.querySelector('.diff-source');
    if (!code || hit.start < 0 || hit.end <= hit.start) return null;
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    const range = new Range();
    let offset = 0;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const end = offset + n.length;
      if (parts && n.length && offset < hit.end && end > hit.start) {
        const part = new Range();
        part.setStart(n, Math.max(0, hit.start - offset));
        part.setEnd(n, Math.min(n.length, hit.end - offset));
        parts.push(part);
      }
      if (offset <= hit.start && end > hit.start) range.setStart(n, hit.start - offset);
      if (offset < hit.end && end >= hit.end) {
        range.setEnd(n, hit.end - offset);
        return range;
      }
      offset = end;
    }
    return null;
  }
  function highlight() {
    // Use ordinary markup for the active target. Some WebKit versions expose
    // the Highlight API without painting it. Preserve each token's outer node
    // so Ctrl-click and keyboard navigation still work across syntax spans.
    CSS.highlights?.delete('source-hits');
    for (const el of rows.querySelectorAll('mark.reader-match')) {
      const parent = el.parentNode;
      el.replaceWith(el.textContent);
      parent.normalize();
    }
    const parts = [];
    if (mark && matchRange(mark, parts)) {
      for (const range of parts) {
        const el = document.createElement('mark');
        el.className = 'reader-match';
        range.surroundContents(el);
      }
    }
    if (selected?.hits.length && CSS.highlights && typeof Highlight === 'function') {
      const others = new Highlight();
      for (const hit of selected.hits) {
        if (hit.line > to || others.size >= 400) break;
        if (hit.line <= from || (hit.line === mark?.line && hit.start === mark.start)) continue;
        const range = matchRange(hit);
        if (range) others.add(range);
      }
      if (others.size) CSS.highlights.set('source-hits', others);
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
    scroll.scrollTop = Math.max(
      0,
      (line - 1) * rowHeight - Math.min(140, Math.round(scroll.clientHeight / 3))
    );
    scroll.scrollLeft = 0;
    draw();
    highlight();
    const range = matchRange(match);
    if (range) {
      const rect = range.getBoundingClientRect(),
        area = scroll.getBoundingClientRect();
      if (rect.right > area.right - 16) scroll.scrollLeft = rect.left - area.left - 100;
    }
  }
  function find(query, reverse = false, reset = false, { sensitive = false, whole = false, index } = {}) {
    if (!query) {
      mark = null;
      selected = null;
      highlight();
      return { count: 0, index: 0 };
    }
    // Store offsets. Only visible results need markup or live ranges.
    if (query !== selected?.query || selected.sensitive !== sensitive || selected.whole !== whole) {
      const hits = [];
      const needle = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const word = '[$_\\p{ID_Continue}]';
      const pattern = new RegExp(
        whole ? `(?<!${word})${needle}(?!${word})` : needle,
        sensitive ? 'gu' : 'giu'
      );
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
      selected = { query, hits, limited, sensitive, whole, pos: 0 };
      reset = true;
    }
    const count = selected.hits.length;
    if (!count) {
      mark = null;
      highlight();
      return { count: 0, index: 0 };
    }
    selected.pos =
      index != null
        ? Math.max(0, Math.min(count - 1, index - 1))
        : reset
          ? 0
          : (selected.pos + (reverse ? -1 : 1) + count) % count;
    const match = selected.hits[selected.pos];
    if (index == null) go(match.line, match);
    else {
      mark = match;
      highlight();
    }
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
    location: () => ({ line, top: scroll.scrollTop, x: scroll.scrollLeft, mark }),
    restore(position) {
      select(position.line);
      mark = position.mark;
      scroll.scrollTop = position.top;
      scroll.scrollLeft = position.x;
      draw();
      highlight();
    },
    destroy() {
      cleanup?.();
      resize.disconnect();
      cancelAnimationFrame(raf);
      CSS.highlights?.delete('source-hits');
    },
  };
}
