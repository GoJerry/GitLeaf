// The server sends Git's line order. Pair the two sides of each edit for split view,
// keeping original line numbers and the same navigation order in unified view.
function align(rows, unified) {
  const items = [];
  let count = 0;
  for (let i = 0; i < rows.length; ) {
    const row = rows[i];
    if (row.a && row.b) {
      items.push({ left: row, right: row });
      i++;
      continue;
    }
    const before = [],
      after = [];
    while (i < rows.length && (!rows[i].a || !rows[i].b)) {
      const next = rows[i++];
      (next.a ? before : after).push(next);
    }
    count++;
    if (unified) {
      before.forEach((left, index) => items.push({ left, peer: after[index], block: count }));
      after.forEach((right, index) => items.push({ right, peer: before[index], block: count }));
    } else {
      for (let n = 0; n < Math.max(before.length, after.length); n++) {
        items.push({ left: before[n], right: after[n], block: count });
      }
    }
  }
  return { items, count };
}

function foldContext(items, expanded) {
  const visible = [];
  for (let i = 0; i < items.length; ) {
    if (items[i].block) {
      visible.push(items[i++]);
      continue;
    }
    let end = i + 1;
    while (end < items.length && !items[end].block) end++;
    const a = i === 0 ? 0 : i + 6;
    const b = end === items.length ? end : end - 6;
    if (b - a > 4 && !expanded.has(a)) {
      visible.push(...items.slice(i, a), { fold: a, end: b }, ...items.slice(b, end));
    } else {
      visible.push(...items.slice(i, end));
    }
    i = end;
  }
  return visible;
}

const words = new Set(
  (
    'abstract as async await break case catch class const continue def default delete do elif else enum ' +
    'except export extends finally fn for from function if implements import in instanceof interface let match namespace ' +
    'new of package pass private protected public raise readonly record require return static struct switch throw ' +
    'try type typeof using var void while with yield'
  ).split(' ')
);
const types = new Set(
  'any bool boolean byte char double float int long never number object string unknown'.split(' ')
);
const literals = new Set('true false null undefined NaN Infinity this True False None'.split(' '));
const tokenPattern =
  /\/\/.*|\/\*.*?(?:\*\/|$)|<!--.*?(?:-->|$)|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\x60(?:[^\x60\\]|\\.)*\x60|(?:<\/?)?[$_\p{ID_Start}][$\p{ID_Continue}]*|\b(?:0[xX][\da-fA-F]+|\d+(?:\.\d+)?)(?:px|rem|em|ms|s|%|fr)?|=>|===|!==|&&|\|\|/gu;

function language(path) {
  if (/\.(?:txt|md|log|csv|rst)$/i.test(path)) return '';
  if (/\.(?:py|rb|pl|ya?ml|sh|ps1|toml|ini)$/i.test(path)) return 'hash';
  return 'code';
}

function tokenClass(token, next) {
  if (token.startsWith('/') || token.startsWith('<!--')) return 'comment';
  if (/^["'\x60]/.test(token)) return next.startsWith(':') ? 'key' : 'string';
  if (words.has(token) || /^(?:=>|===|!==|&&|\|\|)$/.test(token)) return 'kw';
  if (literals.has(token) || /^\d/.test(token)) return 'literal';
  if (token.startsWith('<')) return 'tag';
  if (next.startsWith('(') || /^use[A-Z]/.test(token)) return 'call';
  if (types.has(token) || /^[A-Z]/.test(token)) return 'type';
  if (next.startsWith(':') || /^=["'{]/.test(next)) return 'key';
  return '';
}

function changedRange(text, peer) {
  if (!peer || text.length > 1500 || peer.length > 1500) return null;
  const len = Math.min(text.length, peer.length);
  let a = 0,
    b = 0;
  while (a < len && text[a] === peer[a]) a++;
  while (b < len - a && text.at(-1 - b) === peer.at(-1 - b)) b++;
  if (a + b <= 2 || a + b >= text.length || a + b < Math.max(text.length, peer.length) / 4) return null;
  if (a && /[\udc00-\udfff]/.test(text[a])) a--;
  if (b && /[\ud800-\udbff]/.test(text[text.length - b - 1])) b--;
  return [a, text.length - b];
}

function node(cls, text, tag = 'span') {
  const el = document.createElement(tag);
  el.className = 'diff-' + cls;
  if (text != null) el.textContent = text;
  return el;
}

// Only static token classes become markup. Repository contents always go through text nodes.
function source(row, peer, syntax) {
  const code = node('source');
  const { text } = row;
  const span = changedRange(text, peer?.text);
  const append = (start, end, cls = '') => {
    if (start >= end) return;
    const value = text.slice(start, end);
    if (!span || start >= span[1] || end <= span[0]) {
      code.append(cls ? node(cls, value) : value);
      return;
    }
    const left = Math.max(0, span[0] - start);
    const right = Math.min(value.length, span[1] - start);
    const token = cls ? node(cls) : code;
    if (cls) code.append(token);
    token.append(value.slice(0, left), node('patch', value.slice(left, right)), value.slice(right));
  };
  let cursor = 0;
  if (syntax === 'hash' && /^\s*#/.test(text)) {
    append(0, text.length, 'comment');
    cursor = text.length;
  } else if (syntax && text.length <= 1500) {
    for (const match of text.matchAll(tokenPattern)) {
      const end = match.index + match[0].length;
      const cls = tokenClass(match[0], text.slice(end, end + 8).trimStart());
      const symbol =
        !cls ||
        cls === 'type' ||
        cls === 'call' ||
        cls === 'tag' ||
        (cls === 'key' && !/^["'\x60]/.test(match[0]));
      append(cursor, match.index);
      const moduleLink =
        cls === 'string' &&
        /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)$/.test(
          text.slice(Math.max(0, match.index - 50), match.index)
        );
      append(
        match.index,
        end,
        moduleLink ? 'string diff-id diff-module' : symbol ? (cls ? cls + ' diff-id' : 'id') : cls
      );
      cursor = end;
    }
  }
  append(cursor, text.length);
  if (row.eof) {
    const note = node('eof', '↵');
    note.title = '文件末尾没有换行符';
    code.append(note);
  }
  return code;
}

export function highlightLine(text, path) {
  return source({ text }, null, language(path));
}

// Event delegation keeps a large file to one set of listeners. Consumers mark each
// source row with data-line (1-based) and optionally data-side="left" or "right".
export function installDefinitionLinks(container, callback) {
  if (!callback) return () => {};
  const controller = new AbortController();
  const { signal } = controller;
  const identifier = (target) => target?.closest?.('.diff-source .diff-id');
  let selected = null;
  let hovered = null;
  const modifier = (on) => container.classList.toggle('diff-modifier', on);
  const jump = (token, event) => {
    if (!token || !container.contains(token)) return;
    const row = token.closest('[data-line]');
    const line = Number(row?.dataset.line);
    const name = token.textContent.replace(/^<\/?/, '');
    if (!name || !(line > 0)) return;
    event.preventDefault();
    event.stopPropagation();
    const prefix = document.createRange();
    prefix.setStart(token.closest('.diff-source'), 0);
    prefix.setEndBefore(token);
    const column = prefix.toString().length + 1 + token.textContent.length - name.length;
    callback({
      name,
      line,
      column,
      moduleLink: token.classList.contains('diff-module'),
      side: row.dataset.side === 'left' ? 'left' : 'right',
      usages: event.shiftKey || event.key === 'F7',
      context: event.type === 'contextmenu' ? token : null,
    });
  };
  container.addEventListener(
    'mouseover',
    (event) => {
      hovered = identifier(event.target);
      modifier(event.ctrlKey || event.metaKey);
    },
    { signal }
  );
  container.addEventListener(
    'mouseleave',
    () => {
      hovered = null;
      modifier(false);
    },
    { signal }
  );
  container.addEventListener(
    'click',
    (event) => {
      selected = identifier(event.target);
      if ((event.ctrlKey || event.metaKey) && window.getSelection()?.isCollapsed) jump(selected, event);
    },
    { signal, capture: true }
  );
  container.addEventListener(
    'contextmenu',
    (event) => {
      const token = identifier(event.target);
      if (!token) return;
      // macOS WebKit can select the clicked word before dispatching contextmenu.
      // Preserve the native copy menu for selections extending beyond that word.
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed && (
        !selection.containsNode(token, true) || selection.toString().trim() !== token.textContent.trim()
      ))
        return;
      jump(token, event);
    },
    { signal }
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Control' || event.key === 'Meta') modifier(true);
      const command = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b';
      const usages = event.altKey && event.key === 'F7';
      if (!(command || usages || event.key === 'F12') || event.repeat || event.defaultPrevented) return;
      if (event.target !== document.body && !container.contains(event.target)) return;
      const focus = window.getSelection()?.focusNode;
      const cursor = identifier(focus?.nodeType === Node.TEXT_NODE ? focus.parentElement : focus);
      const token = [cursor, selected, hovered].find((el) => el && container.contains(el));
      jump(token, event);
    },
    { signal, capture: true }
  );
  document.addEventListener('keyup', (event) => modifier(event.ctrlKey || event.metaKey), { signal });
  window.addEventListener('blur', () => modifier(false), { signal });
  return () => {
    controller.abort();
    modifier(false);
  };
}

function renderLine(item, side, syntax) {
  const unified = side === 'both';
  const row = unified ? item.left || item.right : item[side];
  const line = node('row', null, 'div');
  if (item.block) line.dataset.block = item.block;
  if (!row) {
    line.classList.add('diff-gap');
    line.setAttribute('aria-hidden', 'true');
    return line;
  }
  line.dataset.side = unified ? (row.b ? 'right' : 'left') : side;
  line.dataset.line = line.dataset.side === 'right' ? row.b : row.a;
  const same = row.a && row.b;
  if (!same) line.classList.add(row.a ? 'diff-del' : 'diff-add');
  const gutter = node('gutter');
  gutter.setAttribute('aria-hidden', 'true');
  if (item.block) gutter.title = '选择第 ' + item.block + ' 处修改';
  if (side !== 'right') gutter.append(node('num', row.a || ''));
  if (side !== 'left') gutter.append(node('num', row.b || ''));
  gutter.append(node('sign', same ? '' : row.a ? '−' : '+'));
  const peer = unified ? item.peer : item[side === 'left' ? 'right' : 'left'];
  line.append(gutter, source(row, same ? null : peer, syntax));
  return line;
}

// Compact mode keeps the page controls. Full mode exposes a continuous scrollbar
// and renders only the window around the viewport for large files.
const PAGE = 400;
const WINDOW = 240;
const LINE_HEIGHT = 24;

export function renderDiff(
  container,
  result,
  { layout = 'split', wrap = false, onChange, onDefinition } = {}
) {
  const unified = layout === 'unified';
  const { items, count } = align(result.rows, unified);
  const expanded = new Set();
  const syntax = language(result.path);
  const virtual = result.full && items.length > PAGE;
  const heights = virtual ? new Uint32Array(items.length).fill(LINE_HEIGHT) : null;
  const offsets = virtual ? Uint32Array.from({ length: items.length + 1 }, (_, i) => i * LINE_HEIGHT) : null;
  let current = count ? 1 : 0,
    start = 0,
    end = 0,
    widest = 0,
    frame = 0,
    visible = [],
    positions = [];
  const view = node('view', null, 'div');
  view.classList.toggle('diff-wrap', wrap);
  view.classList.toggle('diff-unified', unified);
  view.style.setProperty('--diff-digits', Math.max(2, String(result.rows.length).length) + 'ch');
  container.replaceChildren(view);
  const clearLinks = installDefinitionLinks(view, onDefinition);

  const panes = (unified ? ['both'] : ['left', 'right']).map((side) => {
    const pane = node('pane', null, 'div');
    pane.setAttribute('role', 'region');
    pane.setAttribute('aria-label', { both: '合并对比', left: '原版本', right: '新版本' }[side]);
    pane.tabIndex = wrap ? -1 : 0;
    const lines = node('lines', null, 'div');
    pane.append(lines);
    view.append(pane);
    return { pane, lines, side };
  });
  const primary = wrap ? view : panes[0].pane;
  if (wrap) view.tabIndex = 0;
  if (!wrap && !unified) {
    panes.forEach(({ pane }, i) => {
      const other = panes[1 - i].pane;
      pane.addEventListener(
        'scroll',
        () => {
          if (other.scrollTop !== pane.scrollTop) other.scrollTop = pane.scrollTop;
          if (other.scrollLeft !== pane.scrollLeft) other.scrollLeft = pane.scrollLeft;
        },
        { passive: true }
      );
    });
  }

  function fit() {
    if (wrap || (unified && !virtual)) return;
    const x = primary.scrollLeft;
    for (const { lines } of panes) {
      lines.style.width = '';
      lines.style.minWidth = '0px';
    }
    const width = Math.max(widest, ...panes.map(({ lines }) => lines.offsetWidth));
    if (virtual) widest = width;
    const overflow = panes.some(({ pane }) => pane.clientWidth < width);
    view.classList.toggle('diff-wide', overflow);
    for (const { lines } of panes) {
      lines.style.minWidth = '';
      if (overflow) lines.style.width = width + 'px';
    }
    setLeft(x);
  }
  const resize = new ResizeObserver(() => {
    if (!view.isConnected) return;
    fit();
    if (virtual && wrap) {
      const index = indexAt(primary.scrollTop);
      const delta = primary.scrollTop - offsets[index];
      measure();
      setTop(offsets[index] + delta);
    }
  });

  function selectBlock(index) {
    current = index;
    for (const line of view.querySelectorAll('.diff-current')) line.classList.remove('diff-current');
    for (const line of view.querySelectorAll('[data-block="' + current + '"]'))
      line.classList.add('diff-current');
  }
  view.addEventListener('click', (event) => {
    const line = event.target.closest('.diff-row[data-block]');
    if (!line || !window.getSelection()?.isCollapsed) return;
    selectBlock(Number(line.dataset.block));
    onChange?.(current, count);
  });

  function setTop(y) {
    if (wrap) view.scrollTop = y;
    else for (const { pane } of panes) pane.scrollTop = y;
  }
  function setLeft(x) {
    if (!wrap) for (const { pane } of panes) pane.scrollLeft = x;
  }
  function rowAt(index, lines = panes[0].lines) {
    // Both the top spacer and the previous-page button occupy one DOM row.
    return lines.children[index - start + (start ? 1 : 0)];
  }
  function indexAt(y) {
    let lo = 0,
      hi = visible.length;
    while (hi - lo > 1) {
      const mid = (lo + hi) >>> 1;
      if (offsets[mid] <= y) lo = mid;
      else hi = mid;
    }
    return lo;
  }
  function measure() {
    if (!virtual || !wrap) return;
    // Subgrid makes each row as tall as its taller side. Measure only live rows,
    // retaining previous heights for visited regions and estimating the rest.
    for (let i = start; i < end; i++) heights[i] = rowAt(i).offsetHeight || heights[i];
    for (let i = start; i < visible.length; i++) offsets[i + 1] = offsets[i] + heights[i];
  }
  function refreshWindow() {
    if (!virtual || !view.isConnected) return;
    const y = primary.scrollTop;
    const index = indexAt(y);
    const bottom = indexAt(y + primary.clientHeight);
    if ((!start || index >= start + 30) && (end === visible.length || bottom < end - 30)) return;
    const atEnd = y + primary.clientHeight >= primary.scrollHeight - 1;
    const delta = y - offsets[index],
      x = primary.scrollLeft;
    showPage(index);
    // A previously unseen tail may wrap to more than one line. End must still
    // reveal the last source line after its actual height becomes known.
    setTop(atEnd ? primary.scrollHeight : offsets[index] + delta);
    setLeft(x);
  }
  if (virtual) {
    primary.addEventListener(
      'scroll',
      () => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          refreshWindow();
        });
      },
      { passive: true }
    );
  }

  function showPage(index) {
    start = virtual
      ? Math.max(0, Math.min(index - WINDOW / 3, visible.length - WINDOW))
      : Math.floor(index / PAGE) * PAGE;
    end = Math.min(visible.length, start + (virtual ? WINDOW : PAGE));
    const slice = visible.slice(start, end);
    const chars = slice.reduce(
      (total, v) => total + (v.left?.text.length || 0) + (v.right?.text.length || 0),
      0
    );
    if (start) slice.unshift(virtual ? { space: offsets[start] } : { page: start - 1 });
    if (end < visible.length)
      slice.push(virtual ? { space: offsets[visible.length] - offsets[end] } : { page: end });
    view.style.setProperty('--diff-rows', slice.length);
    for (const { lines, side } of panes) {
      const fragment = document.createDocumentFragment();
      for (const item of slice) {
        if (item.space != null) {
          const space = node('space', null, 'div');
          space.style.height = item.space + 'px';
          space.setAttribute('aria-hidden', 'true');
          fragment.append(space);
        } else if (item.fold != null || item.page != null) {
          const more =
            item.fold != null
              ? '展开 ' + (item.end - item.fold) + ' 行未改动的代码'
              : item.page < start
                ? '上一页'
                : '下一页';
          const button = node('more', more, 'button');
          button.type = 'button';
          button.addEventListener('click', () => {
            const top = button.getBoundingClientRect().top - primary.getBoundingClientRect().top;
            if (item.fold != null) {
              expanded.add(item.fold);
              rebuild();
              const index = visible.indexOf(items[item.fold]);
              showPage(index);
              scrollToLine(index, top);
            } else {
              showPage(item.page);
              setTop(item.page === start ? 0 : primary.scrollHeight);
              const active = visible.slice(start, start + PAGE).find((v) => v.block);
              if (active) selectBlock(active.block);
              onChange?.(current, count);
            }
          });
          fragment.append(button);
        } else {
          const width = Math.max(item.left?.text.length || 0, item.right?.text.length || 0);
          fragment.append(renderLine(item, side, chars > 100000 && width > 250 ? '' : syntax));
        }
      }
      lines.replaceChildren(fragment);
    }
    measure();
    selectBlock(current);
    fit();
  }
  function scrollToLine(index, padding, flash = false) {
    if (index < start || index >= end) showPage(index);
    const line = rowAt(index);
    const y = line.getBoundingClientRect().top - primary.getBoundingClientRect().top;
    setTop(primary.scrollTop + y - padding);
    if (flash)
      for (const { lines } of panes) {
        rowAt(index, lines).animate(
          [{ boxShadow: 'inset 3px 0 #5481f0' }, { boxShadow: 'inset 3px 0 transparent' }],
          1250
        );
      }
  }
  function rebuild() {
    visible = !count || result.full || items.length <= 140 ? items : foldContext(items, expanded);
    positions = [];
    visible.forEach((v, i) => {
      if (v.block) positions[v.block] ??= i;
    });
  }
  function move(delta) {
    if (!count || !view.isConnected) return;
    selectBlock(((current - 1 + delta + count) % count) + 1);
    const index = positions[current];
    scrollToLine(index, Math.min(110, Math.round(primary.clientHeight / 4)), true);
    if (delta) onChange?.(current, count);
  }

  // Anchor navigation to a source line, not a rendered index. Indices change when
  // toggling layout, expanding context, or switching between pages and full view.
  function location() {
    if (!items.length || !view.isConnected) return null;
    refreshWindow();
    const origin = primary.getBoundingClientRect().top;
    for (let i = start; i < end; i++) {
      const { left, right } = visible[i];
      if (!left && !right) continue;
      const rect = rowAt(i).getBoundingClientRect();
      if (rect.bottom <= origin) continue;
      return {
        side: right ? 'right' : 'left',
        line: right?.b || left.a,
        top: rect.top - origin,
        x: primary.scrollLeft,
        widest,
        current,
        full: !!result.full,
        expanded: [...expanded],
      };
    }
    return null;
  }
  function seek(line, side, snapshot) {
    if (!Number.isInteger(line) || line < 1 || !view.isConnected) return false;
    const raw = items.findIndex((v) => (side === 'left' ? v.left?.a === line : v.right?.b === line));
    if (raw < 0) return false;
    if (virtual && snapshot?.widest > widest) {
      widest = snapshot.widest;
      fit();
    }
    let redraw = false;
    if (Array.isArray(snapshot?.expanded)) {
      expanded.clear();
      for (const key of snapshot.expanded) expanded.add(key);
      if (!result.full) {
        rebuild();
        redraw = true;
      }
    }
    const fold = visible.find((v) => v.fold <= raw && raw < v.end);
    // Returning from full view must actually collapse unchanged regions, even
    // if the viewport starts inside one. An explicit line jump opens it instead.
    const collapse = fold && snapshot?.full;
    if (fold && !collapse) {
      expanded.add(fold.fold);
      rebuild();
      redraw = true;
    }
    const index = visible.indexOf(collapse ? fold : items[raw]);
    if (redraw) showPage(index);
    const active = snapshot?.current ?? items[raw].block;
    if (active && active <= count && current !== active) {
      selectBlock(active);
      onChange?.(current, count);
    }
    const top = collapse ? 7 : (snapshot?.top ?? Math.min(110, Math.round(primary.clientHeight / 4)));
    scrollToLine(index, top, !snapshot);
    setLeft(snapshot?.x || 0);
    return true;
  }

  if (items.length) {
    rebuild();
    showPage(0);
    resize.observe(view);
    if (positions[1] > 8 && positions[1] * 24 > primary.clientHeight - 80) move(0);
  } else {
    view.replaceChildren(node('empty', result.message || '没有内容差异', 'div'));
  }
  return {
    next: () => move(1),
    prev: () => move(-1),
    location,
    restore: (snapshot) => seek(snapshot?.line, snapshot?.side, snapshot),
    goToLine: (line, side = 'right') => seek(line, side),
    get count() {
      return count;
    },
    get current() {
      return current;
    },
    destroy() {
      resize.disconnect();
      clearLinks();
      cancelAnimationFrame(frame);
      view.remove();
    },
  };
}
