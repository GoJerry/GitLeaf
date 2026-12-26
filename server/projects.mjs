import { realpath, stat, readFile, writeFile, rename, mkdir, readdir, lstat } from 'node:fs/promises';
import { join, basename, isAbsolute, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { git } from './git.mjs';
import { validateRemoteUrl } from './operations.mjs';
import { practice } from './practice.mjs';

function directory(input) {
  if (typeof input !== 'string' || !isAbsolute(input.trim()) || /[\x00-\x1F]/.test(input))
    throw Error('请输入文件夹的完整绝对路径。');
  return resolve(input.trim());
}
async function repository(path, knownRoot = false) {
  const absolute = await realpath(path).catch(() => {
    throw Error('目录不存在，请确认路径或重新导入项目。');
  });
  // Recheck a saved root before running any Git command in a replaced directory.
  if (knownRoot && relative(path, absolute)) throw Error('仓库位置已变化，请重新导入。');
  const output = await git(absolute, ['rev-parse', '--show-toplevel']).catch(() => {
    throw Error('这不是可用的 Git 工作目录。新项目可选择「初始化」。');
  });
  const root = await realpath(output.replace(/\r?\n$/, ''));
  const inside = relative(root, absolute);
  if (inside === '..' || inside.startsWith('..' + sep) || isAbsolute(inside))
    throw Error('Git 工作区指向所选文件夹之外，请直接导入实际的工作区。');
  if (knownRoot && inside) throw Error('仓库位置已变化，请重新导入。');
  return root;
}
export class Library {
  constructor(dir) {
    this.dir = dir;
    this.config = join(dir, 'projects.json');
    this.state = { projects: [], active: '', progress: [], settings: {} };
  }
  async load() {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    try {
      this.state = JSON.parse(await readFile(this.config, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') throw Error('读取项目列表失败，请检查 ' + this.config);
    }
    if (!this.state.projects.length && !this.state.initialized) await this.practice();
    return this;
  }
  async save(updates = {}) {
    const state = { ...this.state, ...updates, initialized: true };
    const tmp = this.config + '.' + randomUUID() + '.tmp';
    await writeFile(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
    await rename(tmp, this.config);
    this.state = state;
    return state;
  }
  async add(path, demo = false) {
    const root = await repository(path);
    const existing = this.state.projects.find((p) => !relative(p.root, root));
    const item = existing || { id: randomUUID(), root, name: basename(root) || root, demo };
    return this.save({
      projects: [item, ...this.state.projects.filter((p) => p.id !== item.id)],
      active: item.id,
    });
  }
  async open({ path, type, url }) {
    const root = directory(path);
    if (type === 'clone') {
      const address = validateRemoteUrl(url);
      await mkdir(root, { recursive: true });
      if ((await readdir(root)).length) throw Error('克隆目标必须是空目录，请指定一个新的子目录。');
      await git(root, ['clone', '--', address, '.'], {
        timeout: 300000,
        env: { GIT_ALLOW_PROTOCOL: 'http:https:ssh:git:file' },
      });
    } else if (type === 'init') {
      await mkdir(root, { recursive: true });
      const metadata = await lstat(join(root, '.git')).catch((e) => {
        if (e.code !== 'ENOENT') throw e;
      });
      if (metadata) throw Error('目录中已存在 .git，请检查仓库后使用「本地导入」。');
      try {
        await git(root, ['rev-parse', '--git-dir']);
      } catch (e) {
        if (e.code !== 128 || !/^fatal: not a git repository\b/.test(e.message)) throw e;
        await git(root, ['init', '-b', 'main']);
        return this.add(root);
      }
      throw Error('目录已在 Git 仓库中，请使用「本地导入」。');
    } else if (type !== 'open') throw Error('请选择导入方式。');
    return this.add(root);
  }
  async practice(fresh = false) {
    const existing = this.state.projects.find((p) => p.demo);
    if (existing && !fresh && (await stat(existing.root).catch(() => null))) return this.select(existing.id);
    return this.add(await practice(this.dir), true);
  }
  find(id) {
    const project = this.state.projects.find((p) => p.id === id);
    if (!project) throw Error('请先选择项目。');
    return project;
  }
  async root(id) {
    const { root } = this.find(id);
    return repository(root, true);
  }
  async select(id) {
    const p = this.find(id);
    await this.root(id);
    return this.save({ active: id, projects: [p, ...this.state.projects.filter((row) => row.id !== id)] });
  }
  async forget(id) {
    const projects = this.state.projects.filter((p) => p.id !== this.find(id).id);
    return this.save({
      active: this.state.active === id ? projects[0]?.id || '' : this.state.active,
      projects,
    });
  }
  async prefs({ lesson, layout, wrap, ignoreSpace, fontSize }) {
    const settings = { ...this.state.settings };
    const progress = new Set(this.state.progress);
    if (typeof lesson === 'string' && /^[a-z-]{1,32}$/.test(lesson)) progress.add(lesson);
    if (['unified', 'split'].includes(layout)) settings.layout = layout;
    if (typeof wrap === 'boolean') settings.wrap = wrap;
    if (typeof ignoreSpace === 'boolean') settings.ignoreSpace = ignoreSpace;
    if ([12, 13, 14, 15, 16].includes(fontSize)) settings.fontSize = fontSize;
    return this.save({ settings, progress: [...progress] });
  }
}

export async function pickFolder() {
  let exec,
    args,
    encoding = 'utf8';
  if (process.platform === 'win32') {
    exec = 'powershell.exe';
    const script = `Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.Application]::EnableVisualStyles()
    $f = New-Object System.Windows.Forms.FolderBrowserDialog
    $f.Description = 'GitLeaf'
    $owner=New-Object System.Windows.Forms.Form
    $owner.TopMost=$true
    if ($f.ShowDialog($owner) -eq 'OK') { [Console]::Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($f.SelectedPath))) }
    $f.Dispose()
    $owner.Dispose()`;
    args = [
      '-NoProfile',
      '-STA',
      '-NonInteractive',
      '-EncodedCommand',
      Buffer.from(script, 'utf16le').toString('base64'),
    ];
    encoding = 'base64';
  } else if (process.platform === 'darwin') {
    exec = 'osascript';
    args = ['-e', 'POSIX path of (choose folder)'];
  } else {
    exec = 'zenity';
    args = ['--file-selection', '--directory'];
  }
  try {
    const { stdout } = await promisify(execFile)(exec, args, { windowsHide: true, timeout: 240000 });
    return { path: Buffer.from(stdout.trim(), encoding).toString('utf8') };
  } catch {
    throw Error('系统选择器不可用或已关闭，可直接粘贴目录的完整路径。');
  }
}
export function launch(program, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { cwd, detached: true, stdio: 'ignore', shell: false });
    child.once('error', () => reject(Error('打开失败，请检查是否已安装对应应用。')));
    child.once('spawn', () => {
      child.unref();
      resolve({});
    });
  });
}
export function openTool(root, tool) {
  if (tool === 'folder')
    return launch({ win32: 'explorer.exe', darwin: 'open' }[process.platform] || 'xdg-open', [root]);
  if (tool === 'terminal') {
    if (process.platform === 'win32') return launch(process.env.ComSpec || 'cmd.exe', ['/d', '/k'], root);
    if (process.platform === 'darwin') return launch('open', ['-a', 'Terminal', root]);
    return launch('x-terminal-emulator', [], root);
  }
  throw Error('不支持该操作。');
}
