import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

// Import before git.mjs snapshots its environment. Fixtures supply their own
// identity and must not inherit a developer's signing, hooks or URL rewrites.
process.env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';
for (const key of Object.keys(process.env)) {
  if (/^(EMAIL|GIT_CONFIG|GIT_TEMPLATE_DIR|GIT_(AUTHOR|COMMITTER)_(NAME|EMAIL|DATE))$/i.test(key))
    delete process.env[key];
}

export async function temporary(t, label) {
  // TMPDIR on macOS commonly starts with /var, a link to /private/var.
  // Use the same canonical roots as real projects instead of weakening link checks.
  const parent = await realpath(tmpdir());
  const prefix = 'gitleaf-' + label + '-';
  const dir = await mkdtemp(join(parent, prefix));
  t.after(async () => {
    assert.equal(dirname(dir), parent);
    assert.ok(basename(dir).startsWith(prefix));
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  return dir;
}
