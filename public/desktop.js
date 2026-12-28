// Native hosts expose one private message channel to the bundled top-level page.
(() => {
  'use strict';
  if (window !== window.top) return;
  const win = window.chrome?.webview;
  const mac = window.webkit?.messageHandlers?.gitleaf;
  const channel = win || mac;
  const bundled = ['https://gitleaf.invalid/index.html', 'gitleaf://app/index.html'];
  if (!channel || !bundled.includes(location.href)) {
    // file: pages cannot always load ES modules. Show this even when app.js never starts.
    document.querySelector('#main .empty').textContent = '请从 GitLeaf 应用打开工作台。';
    return;
  }

  const pending = new Map();
  // A command finishing after a reload must not complete a new page's command.
  let nextId = crypto.getRandomValues(new Uint32Array(1))[0];
  let closed = false;
  const offline = 'GitLeaf 的 Git 引擎已退出。请重新打开应用，核对仓库状态后再继续。';

  function receive(message) {
    const entry = pending.get(message?.id);
    if (!entry) return;
    if (message.ok === true) entry.complete(message.data);
    else {
      const error = Error(typeof message.error === 'string' ? message.error : 'Git 引擎返回了无效结果。');
      if (message.reason === 'push-needs-update') error.reason = message.reason;
      entry.fail(error);
    }
  }

  function disconnect() {
    if (closed) return;
    closed = true;
    for (const entry of pending.values()) entry.fail(Error(offline));
    const alert = document.getElementById('engine-error');
    alert.textContent = offline;
    alert.hidden = false;
  }

  function invoke(name, data = {}, signal) {
    return new Promise((resolve, reject) => {
      if (closed) return reject(Error(offline));
      const cancelled = () => signal?.reason ?? new DOMException('操作已取消', 'AbortError');
      if (signal?.aborted) return reject(cancelled());
      const id = ++nextId;
      // Both WebViews receive the same plain JSON object. WKWebView cannot serialize undefined.
      const payload = JSON.stringify({ id, name, data });
      if (new TextEncoder().encode(payload).length > 2 * 1024 * 1024)
        return reject(Error('请求过大，请减少一次操作的文件数量。'));
      const request = JSON.parse(payload);
      const finish = (callback) => (value) => {
        pending.delete(id);
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        callback(value);
      };
      const entry = { complete: finish(resolve), fail: finish(reject) };
      // Discard late results of superseded read requests without retrying any Git operations.
      const abort = () => entry.fail(cancelled());
      const timer = setTimeout(
        () => entry.fail(Error('Git 引擎未及时响应。请先刷新并确认操作结果。')),
        name === 'boot' ? 90000 : 360000
      );
      pending.set(id, entry);
      signal?.addEventListener('abort', abort, { once: true });
      try {
        channel.postMessage(request);
      } catch {
        entry.fail(Error('无法发送操作，请检查本次操作的内容或重新打开 GitLeaf。'));
      }
    });
  }

  if (win) win.addEventListener('message', (event) => receive(event.data));
  Object.defineProperty(window, 'gitLeafDesktop', {
    value: Object.freeze({ invoke, receive, disconnect }),
  });
})();
