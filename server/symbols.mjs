import { posix } from 'node:path';
import { grepPaths, prioritizeDeclarations } from './grep.mjs';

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

// Resolve simple local bindings only at the cursor. These are intentionally kept
// out of the outline. A sibling function's locals must not mask a real import.
function variable(path, tokens, name, line, column, object = '') {
  const lang = languageOf(path);
  if ((lang !== 'python' && lang !== 'js') || object) return;
  const python = lang === 'python';
  const where = line
    ? tokens.findIndex((t) => t.line === line && t.value === name && (!column || t.column === column))
    : tokens.length;
  if (where < 0) return;
  const word = (i) => tokens[i]?.value || '';
  const scopes = [];
  let global,
    nesting = 0;
  const declaration = (t, kind) => ({
    name,
    line: t.line,
    column: t.column,
    kind,
    signature: (kind === 'parameter' ? '参数 ' : '变量 ') + name,
  });
  function parameter(scope, start, end) {
    for (let k = start + 1; k < end; k++) {
      if (word(k) === name && ['(', ',', '*'].includes(word(k - 1))) {
        scope.binding = declaration(tokens[k], 'parameter');
        return;
      }
      k = tokens[k].end ?? k;
    }
  }
  for (let i = 0; i < where; i++) {
    const token = tokens[i],
      value = token.value;
    const prev = word(i - 1),
      next = word(i + 1);
    const newLine = tokens[i - 1]?.line !== token.line;
    if (python) {
      if (newLine && !nesting) {
        while (scopes.length && token.column <= scopes.at(-1).indent) scopes.pop();
      }
      if (value === 'class' || value === 'def') {
        const scope = { indent: prev === 'async' ? tokens[i - 1].column : token.column };
        if (value === 'def' && word(i + 2) === '(') parameter(scope, i + 2, tokens[i + 2].end);
        scopes.push(scope);
      }
    } else {
      while (scopes.length && scopes.at(-1).end < i) scopes.pop();
      if (value === '{' && token.end != null) {
        const scope = { end: token.end };
        const close = prev === '=>' ? i - 2 : i - 1;
        const start = tokens[close]?.open;
        if (word(close) === ')' && start != null && !control.has(word(start - 1)))
          parameter(scope, start, close);
        if (prev === '=>' && word(i - 2) === name) scope.binding = declaration(tokens[i - 2], 'parameter');
        scopes.push(scope);
      }
    }
    if (value === name) {
      const declared = python
        ? !nesting && (newLine || prev === ';') && (next === ':' || (next === '=' && word(i + 2) !== '='))
        : ['const', 'var', 'let'].includes(prev);
      if (declared) {
        const binding = declaration(token, 'variable');
        if (scopes.length) scopes.at(-1).binding = binding;
        else global = binding;
      }
    }
    if ('([{'.includes(value)) nesting++;
    if (')]}'.includes(value)) nesting = Math.max(0, nesting - 1);
  }
  if (!line) return global;
  if (python && !nesting && tokens[where - 1]?.line !== line) {
    while (scopes.length && tokens[where].column <= scopes.at(-1).indent) scopes.pop();
  }
  if (!python) while (scopes.length && scopes.at(-1).end < where) scopes.pop();
  return scopes.findLast((s) => s.binding)?.binding || global;
}

function bindings(path, tokens, name, line, column, moduleLink = false) {
  const lang = languageOf(path),
    directory = posix.dirname(path);
  const word = (i) => tokens[i]?.value || '';
  const at = tokens.findIndex((t) => t.value === name && t.line === line && (!column || t.column === column));
  const object = ['.', '::', '->'].includes(word(at - 1)) ? word(at - 2) : '';
  // Recognize a straightforward local constructor assignment or type annotation.
  // Use the clicked column so left.run() and right.run() on one line stay distinct.
  let receiver = object;
  if (object && !['self', 'cls', 'this'].includes(object)) {
    for (let i = at - 3; i >= 0; i--) {
      if (word(i) !== object) continue;
      let j = i + 2;
      if (word(i + 1) === '=') {
        if (word(j) === 'new') j++;
        if (word(j + 1) !== '(') continue;
      } else if (word(i + 1) !== ':') continue;
      if (identifier.test(word(j))) receiver = word(j);
      break;
    }
  }
  const imports = [];
  function bind(specifier, original = name, owner) {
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
    if (module && !module.startsWith('../')) imports.push({ module, relative, original, owner });
  }
  // Resolve a clicked module specifier exclusively from the parsed source.
  // An IPC caller cannot supply an arbitrary file to load.
  if (moduleLink) {
    const i = tokens.findIndex((t) => t.line === line && t.column === column && t.literal);
    if (
      i > 0 &&
      lang === 'js' &&
      (['from', 'import'].includes(word(i - 1)) ||
        (word(i - 1) === '(' && ['require', 'import'].includes(word(i - 2))))
    ) {
      bind(tokens[i].literal, '@module');
    }
    return { imports, object: '', receiver: '' };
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
      if (local === name || (original === '*' && lang === 'python'))
        bind(specifier, original === '*' && lang === 'js' ? '@module' : original === '*' ? name : original);
      if (lang === 'python' && !object && local === name && word(at + 1) === '.')
        bind(specifier + (specifier.endsWith('.') ? '' : '.') + original, '@module');
      if (object && local === receiver) {
        bind(specifier, name, original);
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
      if (i < at && at < j) bind(spec, '@module');
      const start = ++j;
      if (word(j) === '(' && tokens[j].end) j = tokens[j].end + 1;
      else while (tokens[j]?.line === row || word(j - 1) === '\\') j++;
      names(start, j, spec);
      i = j - 1;
    } else if (lang === 'python' && w === 'import' && (object || line > 0)) {
      let j = i + 1;
      while (tokens[j]?.line === row) {
        let spec = '';
        while (tokens[j]?.line === row && ![',', 'as', ';'].includes(word(j))) spec += word(j++);
        const local = word(j) === 'as' ? word(j + 1) : spec.split('.').at(-1);
        if (receiver === local) bind(spec);
        if (!object && local === name) bind(spec, '@module');
        j += word(j) === 'as' ? 3 : 1;
      }
    } else if (lang === 'js' && (w === 'import' || (line === -1 && w === 'export')) && word(i + 1) !== '(') {
      let j = i + 1;
      while (tokens[j] && j < i + 256 && !['from', ';', 'import'].includes(word(j))) j++;
      const spec = tokens[j + 1]?.literal;
      if (word(j) !== 'from' || !spec) continue;
      let start = i + (word(i + 1) === 'type' ? 2 : 1);
      if (identifier.test(word(start))) {
        if (word(start) === name) bind(spec, 'default');
        if (word(start) === receiver) bind(spec, name, receiver);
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
  return { imports, object, receiver };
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

// A clear receiver or import can resolve without a repository search. The
// complete lookup (used by callers requesting alternatives) still ranks namesakes.
export async function definitions(
  root,
  { path, name, line, column, quick = false, moduleLink = false },
  helpers
) {
  const { list, read, rev = '', localOnly = false } = helpers;
  if (
    typeof name !== 'string' ||
    name.length > 180 ||
    !identifier.test(name) ||
    !Number.isSafeInteger(line) ||
    line < 1 ||
    (column != null && (!Number.isSafeInteger(column) || column < 1))
  )
    throw Error('请选择函数或方法名。');
  if (rev !== '' && rev !== 'index' && !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(rev))
    throw Error('无效的版本。');
  const paths = await list();
  if (!paths.includes(path)) throw Error('当前版本未包含此文件。');
  const family = languageOf(path);
  if (!family) return { matches: [], truncated: false };
  const local = analyze(path, await read(path));
  const { imports, object, receiver } = bindings(path, local.tokens, name, line, column, moduleLink);
  if (moduleLink && !imports.length) return { matches: [], truncated: false };
  const owner = local.found.findLast((entry) => entry.symbol.kind === 'class' && entry.symbol.line <= line);
  const own = ['self', 'cls', 'this'].includes(object);
  const ownerLine = own
    ? owner?.symbol.line
    : local.found.find((entry) => entry.symbol.kind === 'class' && entry.symbol.name === receiver)?.symbol
        .line;
  const belongs = (entry) => ownerLine != null && ownerLine === entry.owner;
  const named = local.found
    .filter((entry) => !moduleLink && entry.symbol.name === name)
    .sort(
      (a, b) =>
        Number(belongs(b)) - Number(belongs(a)) ||
        Math.abs(a.symbol.line - line) - Math.abs(b.symbol.line - line)
    );
  const matches = named.map((entry) => ({ path, ...entry.symbol }));
  let truncated = local.truncated;
  if (quick) {
    if (!named.length && !moduleLink) {
      const binding = variable(path, local.tokens, name, line, column, object);
      if (binding) return { matches: [{ path, ...binding }], truncated };
    }
    const specific = named.filter(belongs);
    if (specific.length)
      return {
        matches: specific.slice(0, MAX_MATCHES).map(({ symbol }) => ({ path, ...symbol })),
        truncated: truncated || specific.length > MAX_MATCHES,
      };
    const plain = named.filter((entry) => entry.owner == null && entry.symbol.kind !== 'method');
    if (!object && !imports.length && plain.length) {
      return {
        matches: plain.map(({ symbol }) => ({ path, ...symbol })).slice(0, MAX_MATCHES),
        truncated: truncated || plain.length > MAX_MATCHES,
      };
    }
  }
  if (matches.length >= MAX_MATCHES) return { matches: matches.slice(0, MAX_MATCHES), truncated: true };
  const names = new Set([
    name,
    ...imports.map((i) => i.original).filter((n) => n !== 'default' && n !== '@module'),
  ]);
  const direct = new Map();
  const visited = new Set([path]);
  function addImports(items, depth = 0) {
    if (!items.length || depth > 3) return;
    for (const file of paths) {
      if (visited.has(file) || languageOf(file) !== family) continue;
      const base = stem(file);
      const info = items.find((i) => base === i.module || (!i.relative && base.endsWith('/' + i.module)));
      if (!info) continue;
      if (direct.size >= 12) {
        truncated = true;
        break;
      }
      direct.set(file, { ...info, depth });
    }
  }
  addImports(imports);
  const preferred = [];
  let bytes = 0;
  const budget = 8 * 1024 * 1024;
  const maxFiles = rev ? 32 : 72;
  async function inspect(file, info, body) {
    visited.add(file);
    let text;
    try {
      text = body === undefined ? await read(file) : body;
      if (text == null) throw Error('文件不可读。');
    } catch {
      truncated = true;
      return;
    }
    bytes += Buffer.byteLength(text);
    const parsed = analyze(file, text);
    truncated ||= parsed.truncated;
    if (info?.original === '@module') {
      const match = {
        path: file,
        line: 1,
        column: 1,
        kind: 'module',
        name: '',
        signature: posix.basename(file),
      };
      preferred.push(match);
      matches.push(match);
      if (quick) helpers.capture?.(file, text, parsed.found);
      return;
    }
    const accepted = info
      ? family === 'js'
        ? exportedNames(parsed.tokens, info.original, name)
        : new Set([info.original])
      : names;
    let found = parsed.found.filter(({ symbol }) => accepted.has(symbol.name));
    if (info && !found.length) {
      for (const id of accepted) {
        const symbol = variable(file, parsed.tokens, id);
        if (symbol) found.push({ symbol });
      }
    }
    if (info?.owner) {
      const cls = parsed.found.find(({ symbol }) => symbol.kind === 'class' && symbol.name === info.owner);
      if (cls && found.some((e) => e.owner === cls.symbol.line))
        found = found.filter((e) => e.owner === cls.symbol.line);
    }
    if (info && !found.length && (family === 'python' || family === 'js')) {
      // Follow a small number of explicit package re-exports. Never load or execute the module.
      const next = bindings(file, parsed.tokens, info.original, -1).imports;
      addImports(next, info.depth + 1);
    }
    for (const { symbol } of found) {
      const match = { path: file, ...symbol };
      if (info) preferred.push(match);
      matches.push(match);
      if (matches.length > MAX_MATCHES) break;
    }
    if (found.length && quick) helpers.capture?.(file, text, parsed.found);
  }
  for (const [file, info] of direct) {
    if (bytes >= budget || matches.length > MAX_MATCHES) {
      truncated = true;
      break;
    }
    await inspect(file, info);
  }
  if (quick && preferred.length)
    return {
      matches: preferred.slice(0, MAX_MATCHES),
      truncated: truncated || preferred.length > MAX_MATCHES,
    };
  if (localOnly) return null;
  if (moduleLink) return { matches: [], truncated };
  if (paths.some((file) => !visited.has(file) && languageOf(file) === family)) {
    try {
      const files = await grepPaths(root, rev, names);
      const dir = posix.dirname(path);
      const rank = (file) =>
        names.has(posix.basename(stem(file))) ? 0 : posix.dirname(file) === dir ? 1 : 2;
      const candidates = paths
        .filter((file) => !visited.has(file) && files.has(file) && languageOf(file) === family)
        .sort((a, b) => rank(a) - rank(b));
      if (candidates.length > maxFiles) await prioritizeDeclarations(root, rev, candidates, names);
      // Constrain parsed bytes and documents, not the position of a file in the tree.
      const width = helpers.batch ? 8 : 1;
      for (let start = 0; start < candidates.length; start += width) {
        if (visited.size > maxFiles || matches.length >= MAX_MATCHES || bytes >= budget) {
          truncated = true;
          break;
        }
        const group = candidates.slice(start, start + width);
        const bodies = await helpers.batch?.(group);
        for (const file of group) {
          if (visited.size > maxFiles || matches.length >= MAX_MATCHES || bytes >= budget) {
            truncated = true;
            break;
          }
          await inspect(file, null, bodies ? (bodies.get(file) ?? null) : undefined);
        }
      }
    } catch {
      // Preserve local and direct results on a slow or unavailable Git installation.
      truncated = true;
    }
  }
  return { matches: matches.slice(0, MAX_MATCHES), truncated: truncated || matches.length > MAX_MATCHES };
}
