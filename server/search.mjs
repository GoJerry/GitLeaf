import { grepPaths, prioritizeDeclarations } from './grep.mjs';
import { symbols } from './symbols.mjs';

const resultLimit = 500;
const readLimit = 40 * 1024 * 1024;
const pathLimit = 1200;

// Comma-separated path fragments or simple globs, never Git pathspecs or user regexes.
function pathFilter(value) {
  if (typeof value !== 'string' || value.length > 300 || /[\0\r\n]/.test(value))
    throw Error('文件筛选条件无效。');
  const patterns = value
    .toLowerCase()
    .replaceAll('\\', '/')
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const filters = patterns.map((pattern) => {
    if (!pattern.includes('*')) return (file) => file.includes(pattern);
    const mask = pattern.replace(/^\*\*\//, '');
    const parts = mask.split(/\*+/);
    return (path) => {
      const file = mask.includes('/') ? path : path.slice(path.lastIndexOf('/') + 1);
      if (parts.length === 1) return file === mask;
      if (!file.startsWith(parts[0]) || !file.endsWith(parts.at(-1))) return false;
      let start = parts[0].length;
      for (let i = 1; i < parts.length - 1; i++) {
        start = file.indexOf(parts[i], start);
        if (start < 0) return false;
        start += parts[i].length;
      }
      return start + parts.at(-1).length <= file.length;
    };
  });
  return (file) => !filters.length || filters.some((test) => test(file.toLowerCase()));
}

function snippet(text, offset, length) {
  const left = Math.max(0, offset - 55);
  const right = Math.min(text.length, offset + length + 90);
  return {
    preview: (left ? '…' : '') + text.slice(left, right) + (right < text.length ? '…' : ''),
    start: offset - left + (left ? 1 : 0),
    length,
  };
}

export function prepareSearch({ query, mode = 'text', sensitive = false, whole = false, filter = '' }) {
  if (typeof query !== 'string' || !query.trim() || query.length > 256 || /[\0\r\n]/.test(query))
    throw Error('请输入 1 到 256 个字符的单行搜索内容。');
  if (!['text', 'symbol'].includes(mode) || typeof sensitive !== 'boolean' || typeof whole !== 'boolean')
    throw Error('搜索选项无效。');
  const needle = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const word = '[$_\\p{ID_Continue}]';
  const re = new RegExp(whole ? `(?<!${word})${needle}(?!${word})` : needle, sensitive ? 'gu' : 'giu');
  return { query, mode, sensitive, accepts: pathFilter(filter), re };
}

// Git locates candidate filenames only. Inspect short batches and keep compact
// excerpts, never retain complete source files or an unbounded background index.
export async function searchProject(root, options, { rev, list, batch }, signal, worktreeHits) {
  const { query, mode, sensitive, accepts, re } = options;
  const paths = await list();
  signal?.throwIfAborted();
  const candidates = worktreeHits || (await grepPaths(root, rev, [query], { sensitive, signal }));
  const files = paths.filter((path) => candidates.has(path) && accepts(path));
  if (mode === 'symbol' && files.length > 96)
    await prioritizeDeclarations(root, rev, files, [query], { sensitive, signal });
  const matches = [];
  const found = new Set();
  let bytes = 0,
    skipped = 0,
    truncated = false;
  function add(hit) {
    if (matches.length >= resultLimit) {
      truncated = true;
      return false;
    }
    matches.push(hit);
    found.add(hit.path);
    return true;
  }
  outer: for (let index = 0; index < files.length; index += 8) {
    signal?.throwIfAborted();
    if (index >= pathLimit || bytes >= readLimit) {
      truncated = true;
      break;
    }
    const group = files.slice(index, index + 8);
    const bodies = await batch(group, signal);
    for (const path of group) {
      signal?.throwIfAborted();
      const text = bodies.get(path);
      if (text == null) {
        skipped++;
        continue;
      }
      bytes += Buffer.byteLength(text);
      if (mode === 'symbol') {
        for (const symbol of symbols(path, text)) {
          const hit = symbol.name.matchAll(re).next().value;
          if (!hit) continue;
          if (
            !add({
              path,
              line: symbol.line,
              column: symbol.column + hit.index,
              kind: symbol.kind,
              ...snippet(symbol.name, hit.index, hit[0].length),
            })
          )
            break outer;
        }
      } else {
        let line = 0;
        for (const row of text.split(/\r\n?|\n/)) {
          line++;
          for (const hit of row.matchAll(re)) {
            if (!add({ path, line, column: hit.index + 1, ...snippet(row, hit.index, hit[0].length) }))
              break outer;
          }
        }
      }
    }
  }
  return { matches, files: found.size, skipped, truncated };
}
