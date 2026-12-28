import { git } from './git.mjs';

// Only ask Git for paths. Matching text is always obtained through the same
// bounded, non-symlink reader as the editor. Patterns are literals sent on stdin.
export async function grepPaths(root, rev, terms, { sensitive = true, signal } = {}) {
  const tree = rev && rev !== 'index' ? [rev] : [];
  const source = !rev ? ['--untracked', '--exclude-standard'] : rev === 'index' ? ['--cached'] : [];
  const result = await git(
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
      ...(sensitive ? [] : ['-i']),
      ...source,
      '-f',
      '-',
      ...tree,
      '--',
    ],
    { allow: [1], input: [...terms].join('\n') + '\n', signal, timeout: 12000 }
  );
  const prefix = tree.length ? rev + ':' : '';
  const paths = new Set();
  for (const entry of result.split('\0')) {
    if (entry && entry.startsWith(prefix)) paths.add(entry.slice(prefix.length));
  }
  return paths;
}

// Frequently called names can occur in thousands of files. Promote probable
// declarations before the read budget is spent on calls. Never discard a file
// on the strength of this hint: multiline signatures and unusual spacing exist.
export async function prioritizeDeclarations(root, rev, files, terms, options) {
  const prefixes = [
    'def ',
    'function ',
    'class ',
    'const ',
    'let ',
    'interface ',
    'type ',
    'enum ',
    'func ',
    'fn ',
    'struct ',
    'fun ',
    'void ',
    'static ',
    'public ',
    'private ',
    'async ',
  ];
  const patterns = [...terms].flatMap((name) => [
    ...prefixes.map((p) => p + name),
    name + ' = lambda',
    name + ' = function',
  ]);
  try {
    const probable = await grepPaths(root, rev, patterns, options);
    files.sort((left, right) => Number(probable.has(right)) - Number(probable.has(left)));
  } catch {
    options?.signal?.throwIfAborted();
  }
}
