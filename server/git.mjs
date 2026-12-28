import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

// Resolve Git independently of the selected working directory, including on Windows.
const gitProgram =
  process.env.GITLEAF_GIT ||
  (process.env.PATH || '')
    .split(delimiter)
    .map((path) => path.replace(/^"|"$/g, ''))
    .filter(isAbsolute)
    .map((path) => join(path, process.platform === 'win32' ? 'git.exe' : 'git'))
    .find(existsSync);

const cleanEnv = { ...process.env };
for (const name of Object.keys(cleanEnv)) {
  if (
    /^GIT_(DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|PREFIX|CEILING_DIRECTORIES|NAMESPACE|CONFIG_PARAMETERS|CONFIG_COUNT)$/i.test(
      name
    )
  )
    delete cleanEnv[name];
}

export function gitBuffer(
  root,
  args,
  { input, allow = [], env, signal, timeout = 30000, maxBytes = 12 * 1024 * 1024, literal = false } = {}
) {
  return new Promise((resolve, reject) => {
    if (!gitProgram) return reject(Error('未找到 Git，请安装 Git 并加入 PATH。'));
    if (signal?.aborted) return reject(signal.reason);
    const child = spawn(
      gitProgram,
      [
        '--no-pager',
        '-c',
        'color.ui=false',
        '-c',
        'core.quotepath=false',
        ...(literal ? ['--literal-pathspecs'] : []),
        ...args,
      ],
      {
        cwd: root,
        windowsHide: true,
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: {
          ...cleanEnv,
          LC_ALL: 'C',
          GIT_TERMINAL_PROMPT: '0',
          GIT_EDITOR: 'true',
          GIT_MERGE_AUTOEDIT: 'no',
          GIT_PAGER: 'cat',
          ...env,
        },
      }
    );
    const out = [],
      err = [];
    let bytes = 0,
      failure;
    function stop(reason) {
      if (failure) return;
      failure = reason;
      if (process.platform === 'win32' && child.pid) {
        spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on(
          'error',
          () => child.kill()
        );
      } else child.kill('SIGKILL');
    }
    // On Windows the Git executable can be a shim. Stop its complete process tree.
    const cancel = () => {
      if (child.exitCode === null && child.signalCode === null) stop('已取消搜索。');
    };
    signal?.addEventListener('abort', cancel, { once: true });
    child.once('close', () => signal?.removeEventListener('abort', cancel));
    const timer = setTimeout(() => stop('Git 操作超时，请检查网络或仓库状态后重试。'), timeout);
    const collect = (target) => (chunk) => {
      bytes += chunk.length;
      if (bytes > maxBytes) stop('Git 返回的内容过大，请缩小查询范围。');
      else target.push(chunk);
    };
    child.stdout.on('data', collect(out));
    child.stderr.on('data', collect(err));
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error.code === 'ENOENT' ? new Error('找不到 Git 或项目目录，请检查安装和目录路径。') : error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const buffer = Buffer.concat(out);
      if (!failure && (code === 0 || allow.includes(code))) return resolve(buffer);
      const stderr = Buffer.concat(err).toString('utf8').trim();
      const stdout = buffer.toString('utf8');
      reject(
        Object.assign(new Error(failure || stderr || stdout.trim() || 'Git 命令执行失败'), {
          code,
          stderr,
          stdout,
        })
      );
    });
    child.stdin.on('error', () => {}); // git may exit before consuming a supplied payload
    child.stdin.end(input);
  });
}
export async function git(...args) {
  return (await gitBuffer(...args)).toString('utf8');
}
