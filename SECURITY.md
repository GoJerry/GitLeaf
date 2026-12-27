# Security

The 1.3 desktop app loads its bundled files in an embedded Windows WebView2 or macOS WKWebView. Only the top-level app document can send native commands. The window and its child Git worker communicate over redirected standard streams. No HTTP service, socket, session URL or browser extension is needed. The Windows origin `https://gitleaf.invalid` is mapped to packaged files inside WebView2. Never expose the private pipes to web content or start the worker on a network listener.

Opening a repository can cause Git to use its configuration, hooks, filters and credential helpers with your account's permissions. Work with repositories you trust. GitLeaf shares the working tree, staging area and Git configuration with other clients. Review the actual staged files and push destination before confirming. Keep an independent backup of important work, particularly before resetting or discarding changes.

The project list, settings, progress and practice repositories live in `%LOCALAPPDATA%\GitLeaf` or `~/.gitleaf` by default. The app does not include analytics. Git and its helpers can contact configured services during network operations. A bundled runtime is updated by installing a new package. Use the lightweight version to manage Node.js updates yourself.

## Report a vulnerability privately

Use [GitHub's private reporting form](https://github.com/GoJerry/GitLeaf/security/advisories/new) if available. If it is unavailable, open a [minimal issue](https://github.com/GoJerry/GitLeaf/issues/new) asking the maintainer to enable private reporting. Leave out details until a private channel is available.

Please include the affected version, platform, impact and steps using a disposable test repository. Never include private source, credentials, tokens, actual project paths or unredacted logs.

请勿在公开 Issue 里披露漏洞细节、真实仓库地址或凭据。请优先使用上面的私密报告入口，提供版本号、系统、影响范围和练习仓库里的复现步骤。

The latest published version is the target for fixes. No response time or long-term support period is guaranteed.
