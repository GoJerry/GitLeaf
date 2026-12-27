import { access } from 'node:fs/promises';
import { appVersion, checkRuntime, createDispatcher, requestError } from './dispatcher.mjs';

const requestLimit = 2 * 1024 * 1024;

// Only the owning desktop window has these private pipes. Stdout is reserved
// for one JSON reply per complete request, identified by its numeric id.
async function run() {
  const dispatch = createDispatcher();
  const pending = new Set();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let disconnected = false;
  process.stdout.on('error', () => {
    // The window may close while Git is still writing. Let the work finish.
    disconnected = true;
  });
  function reply(message) {
    if (!disconnected) process.stdout.write(JSON.stringify(message) + '\n');
  }

  async function handle(line) {
    let request;
    try {
      request = JSON.parse(decoder.decode(line));
    } catch {
      return reply({ id: null, ok: false, error: '请求内容不是有效的 JSON。' });
    }
    const id = request?.id;
    if (!Number.isSafeInteger(id) || id < 1) return reply({ id: null, ok: false, error: '无效的请求编号。' });
    try {
      const data = await dispatch(request.name, request.data);
      // Keep the native discriminator first so the Windows host can forward large
      // source/diff replies without deserializing them. The host acknowledges launch.
      if (request.name === 'tool') return reply({ openProject: data.tool, id, root: data.root });
      reply({ id, ok: true, data });
    } catch (e) {
      reply({ id, ok: false, error: requestError(e) });
    }
  }

  // A native pipe can split any UTF-8 character or combine many requests.
  // Bound memory before decoding. Skip oversized frames through the next LF.
  let chunks = [],
    size = 0;
  try {
    for await (const chunk of process.stdin) {
      let start = 0;
      while (start < chunk.length) {
        const end = chunk.indexOf(10, start);
        const part = chunk.subarray(start, end === -1 ? chunk.length : end);
        size += part.length;
        if (size <= requestLimit) chunks.push(part);
        if (end === -1) break;
        if (size > requestLimit) {
          reply({ id: null, ok: false, error: '请求过大，请减少一次操作的文件数量。' });
        } else {
          const task = handle(chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, size));
          pending.add(task);
          task.finally(() => pending.delete(task));
        }
        start = end + 1;
        chunks = [];
        size = 0;
      }
    }
  } finally {
    // An unterminated final frame was never submitted. Drain complete work.
    await Promise.all(pending);
  }
}

if (process.argv.includes('--check')) {
  const gitVersion = await checkRuntime();
  for (const file of ['index.html', 'desktop.js', 'app.js'])
    await access(new URL('../public/' + file, import.meta.url));
  console.log('GitLeaf ' + appVersion + ' · Git ' + gitVersion);
} else {
  await run();
}
