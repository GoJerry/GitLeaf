import { posix } from 'node:path';
import { git } from './git.mjs';

const languages = new Map();
for (const [language, extensions] of Object.entries({
  python: 'py pyw pyi',
  js: 'js jsx mjs cjs ts tsx mts cts vue svelte',
  java: 'java kt kts groovy',
  cpp: 'c cc cpp cxx h hh hpp hxx cu cuh',
  cs: 'cs',
  php: 'php phtml',
  go: 'go',
  rust: 'rs',
})) {
  for (const ext of extensions.split(' ')) languages.set('.' + ext, language);
}
const languageOf = (path) => languages.get(posix.extname(path).toLowerCase());
const identifier = /^[$_\p{ID_Start}][$_\p{ID_Continue}]*$/u;
const MAX_TOKENS = 100_000;
const MAX_SYMBOLS = 4000;
const MAX_MATCHES = 32;

// Offsets stay in UTF-16 code units, the same coordinate system as the editor.
// Skip quoted text and comments before interpreting declarations. Pairing brackets
// once keeps multiline signatures and nested parameter defaults inexpensive.
function tokenize(path, text, language) {
  const python = language === 'python';
  const script = /\.(vue|svelte)$/i.test(path);
  const pattern = /[$_\p{ID_Start}][$_\p{ID_Continue}]*|=>|::|->|\.\.\.|\S/gu;
  const tokens = [],
    stack = [];
  let line = 1,
    start = 0,
    newline = text.indexOf('\n'),
    scriptEnd = 0;
  while (tokens.length < MAX_TOKENS) {
    if (script && pattern.lastIndex >= scriptEnd) {
      const tag = /<script\b[^>]*>/gi;
      tag.lastIndex = scriptEnd;
      if (!tag.exec(text)) break;
      pattern.lastIndex = tag.lastIndex;
      const close = text.indexOf('</script', tag.lastIndex);
      scriptEnd = close === -1 ? text.length : close;
    }
    const match = pattern.exec(text);
    if (!match) break;
    const at = match.index;
    const value = match[0];
    if (script && at >= scriptEnd) continue;
    if ((value === '#' && (python || language === 'php')) || (!python && text.startsWith('//', at))) {
      const end = text.indexOf('\n', at);
      if (end === -1) break;
      pattern.lastIndex = end + 1;
      continue;
    }
    if (!python && text.startsWith('/*', at)) {
      const end = text.indexOf('*/', at + 2);
      if (end === -1) break;
      pattern.lastIndex = end + 2;
      continue;
    }
    while (newline !== -1 && newline < at) {
      start = newline + 1;
      newline = text.indexOf('\n', start);
      line++;
    }
    const token = { value, at, line, column: at - start + 1 };
    if (value === '"' || value === "'" || value === '\x60') {
      // Rust lifetimes ('a, 'static) have no closing quote.
      if (language === 'rust' && value === "'" && /[\w_]/.test(text[at + 1]) && text[at + 2] !== "'")
        continue;
      const triple = (python || language === 'java') && text.startsWith(value.repeat(3), at);
      const quote = triple ? value.repeat(3) : value;
      let end = at + quote.length;
      while (end < text.length && !text.startsWith(quote, end)) {
        if (text[end] === '\n' && !triple && value !== '\x60') break;
        end += text[end] === '\\' ? 2 : 1;
      }
      if (end - at < 1024) token.literal = text.slice(at + quote.length, end);
      pattern.lastIndex = end + (text.startsWith(quote, end) ? quote.length : 0);
    }
    if (['(', '[', '{'].includes(value)) stack.push(tokens.length);
    if (stack.length && [')', ']', '}'].includes(value)) {
      const open = stack.pop();
      if ('([{'.indexOf(tokens[open].value) === ')]}'.indexOf(value)) {
        tokens[open].end = tokens.length;
        token.open = open;
      }
    }
    tokens.push(token);
  }
  return tokens;
}

function signature(text, token, last) {
  const start = token.at - token.column + 1;
  const prefix = text.slice(Math.max(start, token.at - 120), token.at);
  const suffix = text.slice(token.at, token.at + 220);
  const end = last ? last.at - token.at + 1 : 0;
  const head = prefix.replace(/^.*(?:[;{}]|<script\b[^>]*>|<\?php)/, '') + suffix.slice(0, end);
  const tail = suffix.slice(end).split(/[\r\n;{}]|=>|<\/script>|\s*:\s*(?:pass|return|self\.)/, 1)[0];
  return (head + tail).replace(/\s+/g, ' ').trim().slice(0, 180);
}

const control = new Set([
  'if',
  'else',
  'while',
  'for',
  'foreach',
  'switch',
  'catch',
  'try',
  'return',
  'throw',
  'do',
  'with',
  'new',
  'case',
  'sizeof',
  'typeof',
  'super',
  'synchronized',
  'using',
  'when',
  'function',
]);
const typeKinds = {
  js: ['class', 'interface', 'enum', 'type'],
  java: ['class', 'interface', 'enum', 'record'],
  cpp: ['class', 'struct', 'enum', 'union'],
  cs: ['class', 'interface', 'enum', 'struct', 'record'],
  rust: ['struct', 'trait', 'enum', 'type'],
  php: ['class', 'interface', 'enum', 'trait'],
};

function analyze(path, text) {
  if (text.includes('\r')) text = text.replace(/\r\n?/g, '\n');
  const lang = languageOf(path);
  const tokens = lang ? tokenize(path, text, lang) : [];
  const found = [],
    scopes = [];
  const word = (i) => tokens[i]?.value || '';
  const endOf = (i) => tokens[i]?.end;
  const nameAt = (i) => identifier.test(word(i));
  const forms = new Set(typeKinds[lang] || []);
  const js = lang === 'js';
  const cLike = ['cpp', 'java', 'cs'].includes(lang);
  function add(i, kind, open, owner) {
    const token = tokens[i];
    if (!token || !nameAt(i) || found.at(-1)?.at === token.at) return;
    const { value: name, at, line, column } = token;
    const symbol = { name, line, column, kind, signature: signature(text, token, tokens[endOf(open)]) };
    found.push({ symbol, at, owner });
  }
  // Type parameters can occur on declarations as well as arrow expressions.
  function afterGeneric(i) {
    if (word(i) !== '<') return i;
    let depth = 1;
    for (let k = i + 1; k < i + 96 && tokens[k]; k++) {
      if (word(k) === '<') depth++;
      if (word(k) === '>' && !--depth) return k + 1;
      if (word(k) === ';') break;
    }
    return i;
  }
  function afterParams(open) {
    let k = endOf(open) + 1;
    if (!tokens[k]) return -1;
    if (
      (js && word(k) === ':') ||
      (cLike && ['throws', 'const', 'noexcept', 'override', 'final', '->', ':'].includes(word(k)))
    ) {
      const limit = k + 80;
      while (tokens[k] && k < limit && !['{', ';', '=>', '=', '}'].includes(word(k))) {
        k = (endOf(k) ?? k) + 1;
      }
    }
    return k;
  }
  function arrow(i) {
    let op = i + 1;
    if (word(op) === ':' && ['const', 'let', 'var'].includes(word(i - 1))) {
      while (tokens[op] && op < i + 80 && !['=', ';'].includes(word(op))) op = (endOf(op) ?? op) + 1;
    }
    if (word(op) !== '=' && word(op) !== ':') return;
    let rhs = op + 1;
    if (word(rhs) === 'async') rhs++;
    const assigned = word(rhs) === 'function';
    if (assigned) {
      rhs++;
      if (word(rhs) === '*') rhs++;
      if (nameAt(rhs)) rhs++;
    }
    rhs = afterGeneric(rhs);
    if (nameAt(rhs) && word(rhs + 1) === '=>') return add(i, 'function');
    if (word(rhs) === '(' && (assigned || word(afterParams(rhs)) === '=>')) add(i, 'function', rhs);
  }
  for (let i = 0; i < tokens.length && found.length < MAX_SYMBOLS; i++) {
    const tok = tokens[i],
      w = tok.value,
      prev = word(i - 1),
      next = word(i + 1);
    if (lang === 'python') {
      if (w === 'class' || w === 'def') {
        const indent = prev === 'async' ? tokens[i - 1].column : tok.column;
        while (scopes.length && scopes.at(-1).indent >= indent) scopes.pop();
        const owner = scopes.at(-1);
        const kind = w === 'class' ? 'class' : owner?.kind === 'class' ? 'method' : 'function';
        add(i + 1, kind, i + 2, owner?.line);
        scopes.push({ indent, kind, line: tok.line });
      } else if (next === '=' && word(i + 2) === 'lambda') add(i, 'function');
      continue;
    }
    if (lang === 'go') {
      if (w === 'func') {
        const method = next === '(';
        const id = method ? endOf(i + 1) + 1 : i + 1;
        const open = word(id + 1) === '[' ? endOf(id + 1) + 1 : id + 1;
        if (word(open) === '(') add(id, method ? 'method' : 'function', open);
      }
      if (w === 'type') add(i + 1, ['struct', 'interface'].includes(word(i + 2)) ? word(i + 2) : 'type');
      continue;
    }
    while (scopes.length && scopes.at(-1).end < i) scopes.pop();
    const owner = scopes.at(-1);
    if (js && w === 'default' && prev === 'export') {
      const begin = next === 'async' ? i + 2 : i + 1;
      const form = word(begin);
      if (form === 'function' && word(begin + 1) === '(') add(i, 'function', begin + 1);
      if (form === 'class' && word(begin + 1) === '{') add(i, 'class');
      if (form === '(' && word(afterParams(begin)) === '=>') add(i, 'function', begin);
      if (nameAt(begin) && word(begin + 1) === '=>') add(i, 'function');
    }
    if (forms.has(w) || (lang === 'rust' && w === 'impl')) {
      if ((w !== 'impl' && !nameAt(i + 1)) || prev === '.' || prev === 'import') continue;
      let k = i + 2;
      while (tokens[k] && k < i + 64 && !['{', ';', '=', '}', ')'].includes(word(k))) k++;
      if (lang === 'cpp' && word(k) !== '{') continue;
      if (w === 'type' && word(k) !== '=') continue;
      if (w !== 'impl') add(i + 1, w);
      if (word(k) === '{' && endOf(k)) scopes.push({ end: endOf(k), line: tok.line });
      continue;
    }
    if (
      (w === 'function' && (js || lang === 'php')) ||
      (w === 'fn' && lang === 'rust') ||
      (w === 'fun' && lang === 'java')
    ) {
      const id = i + (['*', '&'].includes(next) ? 2 : 1);
      const open = afterGeneric(id + 1);
      if (word(open) === '(' && prev !== 'use') add(id, owner ? 'method' : 'function', open, owner?.line);
      continue;
    }
    if (
      !(js || cLike) ||
      !nameAt(i) ||
      control.has(w) ||
      ['.', '->', 'new', 'function', 'fun'].includes(prev)
    )
      continue;
    if (js && (next === '=' || next === ':')) arrow(i);
    if (
      js &&
      tokens[i - 1]?.line === tok.line &&
      ![
        '{',
        '}',
        ',',
        ';',
        '*',
        '#',
        'async',
        'static',
        'private',
        'protected',
        'public',
        'override',
        'get',
        'set',
      ].includes(prev)
    )
      continue;
    const open = afterGeneric(i + 1);
    if (word(open) !== '(' || endOf(open) === undefined) continue;
    const tail = word(afterParams(open));
    const declaration = tail === '{' || (lang === 'cs' && tail === '=>');
    const prototype = cLike && tail === ';' && nameAt(i - 1) && !control.has(prev);
    if (declaration || prototype)
      add(i, owner || js || prev === '::' || lang !== 'cpp' ? 'method' : 'function', open, owner?.line);
  }
  return { found, tokens, truncated: tokens.length >= MAX_TOKENS || found.length >= MAX_SYMBOLS };
}

export function symbols(path, text) {
  return analyze(path, text).found.map((entry) => entry.symbol);
}

function bindings(path, tokens, name, line) {
  const lang = languageOf(path),
    directory = posix.dirname(path);
  const word = (i) => tokens[i]?.value || '';
  const at = tokens.findIndex((t) => t.value === name && t.line === line);
  const object = ['.', '::', '->'].includes(word(at - 1)) ? word(at - 2) : '';
  const imports = [];
  function bind(specifier, original = name) {
    if (!specifier || imports.length === 12 || specifier.length > 512 || original.length > 180) return;
    let module = specifier,
      relative = false;
    if (lang === 'python') {
      const levels = module.match(/^\.+/)?.[0].length || 0;
      relative = levels > 0;
      module = '../'.repeat(Math.max(0, levels - 1)) + module.slice(levels).replaceAll('.', '/');
    } else {
      relative = module.startsWith('.');
      module = module.replace(/^[@~]\//, 'src/').replace(/\.(?:[cm]?[tj]sx?|vue|svelte|h|hpp)$/, '');
    }
    if (relative) module = posix.join(directory, module);
    module = module.replace(/\/(?:index|__init__)$/, '');
    if (module && !module.startsWith('../')) imports.push({ module, relative, original });
  }
  // Named imports are tokenized so multiline lists, comments and aliases use the
  // same rules as declarations. Do not evaluate imports or load project modules.
  function names(start, end, specifier) {
    for (let j = start; j < end; j++) {
      const original = word(j);
      if (!identifier.test(original) && original !== '*') continue;
      let local = original;
      if (word(j + 1) === 'as' || word(j + 1) === ':') {
        j += 2;
        local = word(j);
      }
      if (local === name || original === '*') bind(specifier, original === '*' ? name : original);
      if (object && local === object) {
        bind(specifier);
        if (lang === 'python') bind(specifier + (specifier.endsWith('.') ? '' : '.') + original);
      }
    }
  }
  for (let i = 0; i < tokens.length && imports.length < 12; i++) {
    const w = word(i),
      row = tokens[i].line;
    if (lang === 'python' && w === 'from') {
      let j = i + 1,
        spec = '';
      while (tokens[j]?.line === row && word(j) !== 'import' && spec.length < 512) spec += word(j++);
      if (word(j) !== 'import') continue;
      const start = ++j;
      if (word(j) === '(' && tokens[j].end) j = tokens[j].end + 1;
      else while (tokens[j]?.line === row || word(j - 1) === '\\') j++;
      names(start, j, spec);
      i = j - 1;
    } else if (lang === 'python' && w === 'import' && object) {
      let j = i + 1;
      while (tokens[j]?.line === row) {
        let spec = '';
        while (tokens[j]?.line === row && ![',', 'as', ';'].includes(word(j))) spec += word(j++);
        const local = word(j) === 'as' ? word(j + 1) : spec.split('.').at(-1);
        if (object === local) bind(spec);
        j += word(j) === 'as' ? 3 : 1;
      }
    } else if (lang === 'js' && w === 'import' && word(i + 1) !== '(') {
      let j = i + 1;
      while (tokens[j] && j < i + 256 && !['from', ';', 'import'].includes(word(j))) j++;
      const spec = tokens[j + 1]?.literal;
      if (word(j) !== 'from' || !spec) continue;
      let start = i + (word(i + 1) === 'type' ? 2 : 1);
      if (identifier.test(word(start))) {
        if (word(start) === name) bind(spec, 'default');
        if (word(start) === object) bind(spec);
        start += 2;
      }
      names(start, j, spec);
    } else if (lang === 'js' && w === 'require' && word(i - 1) === '=' && tokens[i + 2]?.literal) {
      const spec = tokens[i + 2].literal;
      if (word(i - 2) === '}' && tokens[i - 2].open != null) names(tokens[i - 2].open + 1, i - 2, spec);
      else if (word(i - 2) === name) bind(spec, 'default');
      else if (word(i - 2) === object) bind(spec);
    } else if (lang === 'cpp' && w === 'include' && tokens[i + 1]?.literal) {
      bind(tokens[i + 1].literal);
    } else if (lang === 'java' && w === 'import') {
      const parts = [];
      for (let j = i + 1; tokens[j]?.line === row && word(j) !== ';'; j++) {
        if (identifier.test(word(j)) && word(j) !== 'static') parts.push(word(j));
      }
      if (parts.at(-1) === name || parts.at(-1) === object) {
        if (word(i + 1) === 'static') parts.pop();
        bind(parts.join('/'));
      }
    }
  }
  return { imports, object };
}

function stem(file) {
  return file.slice(0, -posix.extname(file).length).replace(/\/(?:index|__init__)$/, '');
}

function exportedNames(tokens, original, name) {
  const names = new Set([original]);
  for (let i = 0; i < tokens.length; i++) {
    const common =
      tokens[i].value === 'exports' &&
      tokens[i - 1]?.value === '.' &&
      tokens[i - 2]?.value === 'module' &&
      tokens[i + 1]?.value === '=';
    if (!common && tokens[i].value !== 'export') continue;
    if (original === 'default' && (common || tokens[i + 1]?.value === 'default')) {
      let start = i + 2;
      if (tokens[start]?.value === 'async') start++;
      if (['function', 'class'].includes(tokens[start]?.value)) start++;
      if (tokens[start]?.value === '*') start++;
      if (identifier.test(tokens[start]?.value || '')) names.add(tokens[start].value);
    }
    if (tokens[i + 1]?.value === '{') {
      const end = tokens[i + 1].end;
      for (let j = i + 2; j < end; j++) {
        if (tokens[j + 1]?.value === 'as' && tokens[j + 2]?.value === original) names.add(tokens[j].value);
      }
      i = end || i;
    }
  }
  if (original === 'default') names.add(name);
  return names;
}

// The caller supplies an allowlist for one worktree, index or immutable commit.
// Literal path batches avoid wildcards, long Windows command lines and whole-repo
// scans. Ask Git for filenames only, then inspect declarations in the selected files.
async function shortlist(root, rev, files, names) {
  const source = !rev ? ['--untracked', '--exclude-standard'] : rev === 'index' ? ['--cached'] : [];
  const tree = rev && rev !== 'index' ? [rev] : [];
  const prefix = tree.length ? rev + ':' : '';
  const matched = new Set();
  let cursor = 0;
  for (let count = 0; count < 3 && cursor < files.length; count++) {
    const batch = [];
    let size = 0;
    while (cursor < files.length && size + files[cursor].length + 3 < 20000) {
      size += files[cursor].length + 3;
      batch.push(files[cursor++]);
    }
    if (!batch.length) break;
    try {
      const raw = await git(
        root,
        [
          'grep',
          '--no-textconv',
          '--no-recurse-submodules',
          '--threads=2',
          '-I',
          '-l',
          '-z',
          '-F',
          '-w',
          ...source,
          ...[...names].flatMap((n) => ['-e', n]),
          ...tree,
          '--',
          ...batch,
        ],
        { allow: [1], literal: true, timeout: 2500, maxBytes: 256 * 1024 }
      );
      for (const file of raw.split('\0')) {
        if (file && file.startsWith(prefix)) matched.add(file.slice(prefix.length));
      }
    } catch {
      // Keep useful local and explicitly imported results even on a slow filesystem.
      return { matched, truncated: true };
    }
  }
  return { matched, truncated: cursor < files.length };
}

export async function definitions(root, { path, name, line }, { list, read, rev = '' }) {
  if (
    typeof name !== 'string' ||
    name.length > 180 ||
    !identifier.test(name) ||
    !Number.isSafeInteger(line) ||
    line < 1
  )
    throw Error('请选择函数或方法名。');
  if (rev !== '' && rev !== 'index' && !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(rev))
    throw Error('无效的版本。');
  const paths = await list();
  if (!paths.includes(path)) throw Error('当前版本未包含此文件。');
  const local = analyze(path, await read(path));
  const { imports, object } = bindings(path, local.tokens, name, line);
  const owner = local.found.findLast((entry) => entry.symbol.kind === 'class' && entry.symbol.line <= line);
  const rank = (entry) =>
    ['self', 'cls', 'this'].includes(object) && owner?.symbol.line === entry.owner ? -1 : 0;
  const matches = local.found
    .filter((entry) => entry.symbol.name === name)
    .sort((a, b) => rank(a) - rank(b) || Math.abs(a.symbol.line - line) - Math.abs(b.symbol.line - line))
    .map((entry) => ({ path, ...entry.symbol }));
  if (matches.length >= MAX_MATCHES) return { matches: matches.slice(0, MAX_MATCHES), truncated: true };
  let truncated = local.truncated;
  const family = languageOf(path),
    dir = posix.dirname(path);
  if (!family) return { matches: [], truncated: false };
  const names = new Set([name, ...imports.map((i) => i.original).filter((n) => n !== 'default')]);
  const direct = new Map(),
    sameName = [],
    nearby = [],
    rest = [];
  for (const file of paths) {
    if (file === path || languageOf(file) !== family) continue;
    const base = stem(file);
    const info = imports.find((i) => base === i.module || (!i.relative && base.endsWith('/' + i.module)));
    if (info && direct.size < 12) {
      direct.set(file, info.original);
      continue;
    }
    const group = names.has(posix.basename(base)) ? sameName : posix.dirname(file) === dir ? nearby : rest;
    if (group.length < 1024) group.push(file);
    else truncated = true;
  }
  const other = [...sameName, ...nearby, ...rest];
  const shortlistResult = await shortlist(root, rev, other.slice(0, 1024), names);
  truncated ||= other.length > 1024 || shortlistResult.truncated;
  const candidates = [...direct.keys(), ...other.filter((file) => shortlistResult.matched.has(file))];
  let bytes = 0;
  const maxFiles = rev ? 16 : 40;
  for (const [n, file] of candidates.entries()) {
    if (matches.length >= MAX_MATCHES || n >= maxFiles || bytes >= 8 * 1024 * 1024) {
      truncated = true;
      break;
    }
    let text;
    try {
      text = await read(file);
    } catch {
      truncated = true;
      continue;
    }
    bytes += Buffer.byteLength(text);
    const parsed = analyze(file, text);
    truncated ||= parsed.truncated;
    const accepted =
      family === 'js' && direct.has(file)
        ? exportedNames(parsed.tokens, direct.get(file), name)
        : direct.has(file)
          ? new Set([direct.get(file)])
          : names;
    for (const { symbol } of parsed.found) {
      if (accepted.has(symbol.name)) matches.push({ path: file, ...symbol });
    }
  }
  return { matches: matches.slice(0, MAX_MATCHES), truncated: truncated || matches.length > MAX_MATCHES };
}
