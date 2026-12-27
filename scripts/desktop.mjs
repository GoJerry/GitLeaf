// For source checkouts only. Installed apps run the native executable directly.
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const win = process.platform === 'win32';
if (!win && process.platform !== 'darwin') {
  console.error('The desktop app supports Windows and macOS. Use npm test for the Git engine.');
  process.exit(1);
}

const build = win
  ? [join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'), '-NoProfile', '-File', 'windows/build.ps1']
  : ['/bin/bash', 'macos/build.sh'];
const result = spawnSync(build[0], build.slice(1), { cwd: root, stdio: 'inherit', windowsHide: true });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
if (!process.argv.includes('--build-only')) {
  const app = win ? join(root, 'release/GitLeaf.exe') : '/usr/bin/open';
  const child = spawn(app, win ? [] : [join(root, 'release/GitLeaf.app')], {
    cwd: root,
    stdio: 'ignore',
    detached: true,
  });
  child.unref();
}
