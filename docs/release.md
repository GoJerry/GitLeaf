## GitLeaf v1.3.6 · 多标签与全局搜索 · Tabs and project search

- 同时打开多个文件和版本，每个标签保留阅读位置和查找条件。
- 全项目搜索文件、符号和代码。从差异行沿导入别名跳到定义，再回到原处。
- 推送前预览文件，分叉时先核对双方提交再合并或变基。合并时由 Git 检查未跟踪文件是否会被覆盖。
- 按项目选择提交身份，支持深色模式，加快分支列表和推送预览加载。

升级前请退出旧版，将完整 ZIP 解压到新目录，再更新快捷方式。桌面版继续使用私有管道，启动时无需本地 HTTP 端口或终端。

- Open multiple files and revisions in tabs. Each tab remembers its scroll position and search.
- Find files, symbols and text across a project. Follow imported aliases from a diff to a definition, then return to the original line.
- Preview outgoing files before pushing. Inspect divergent branches before merging or rebasing, and keep unrelated untracked files when Git can merge safely.
- Choose a commit identity per repository, switch to dark mode and reopen branch lists faster.

GitLeaf runs in a desktop window using private pipes. Startup opens no local HTTP port or terminal.

## 下载 · Downloads

| 平台 / Platform | 完整版 / Includes Node.js | 轻量版 / Requires Node.js 22+ |
| --- | --- | --- |
| Windows 10 / 11 x64 | [Windows ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.6/GitLeaf-Windows-x64.zip) | [GitLeaf.exe](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.6/GitLeaf.exe) |
| Mac · Apple Silicon | [ARM64 ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.6/GitLeaf-macOS-arm64.zip) | [Universal ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.6/GitLeaf-macOS-universal.zip) |
| Mac · Intel | [Intel ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.6/GitLeaf-macOS-x64.zip) | [Universal ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.6/GitLeaf-macOS-universal.zip) |

请先安装 [Git 2.38+](https://git-scm.com/downloads)。Windows 需要 WebView2 运行时，使用完整版时请保留 `GitLeaf.exe` 旁的 `runtime` 文件夹。Mac 完整版需要 macOS 13.5 或更高版本，轻量版需要 macOS 12 或更高版本。打开 `GitLeaf.app` 即可使用。

Install [Git 2.38+](https://git-scm.com/downloads) and extract the entire ZIP. Windows requires WebView2. Keep the bundled `runtime` folder next to `GitLeaf.exe`. Mac users can open `GitLeaf.app` on macOS 13.5+ for the full package or macOS 12+ for the lightweight build. When upgrading, quit GitLeaf first and update any shortcuts to point to the new app.

[SHA-256 校验值 / Checksums](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.6/SHA256SUMS.txt) · [中文指南](https://github.com/GoJerry/GitLeaf/blob/v1.3.6/docs/guide.zh-CN.md) · [English guide](https://github.com/GoJerry/GitLeaf/blob/v1.3.6/docs/guide.en.md) · [Changelog](https://github.com/GoJerry/GitLeaf/blob/v1.3.6/CHANGELOG.md)

Windows 版未签名，Mac 版使用临时签名，尚未通过 Apple 公证。系统可能提示或阻止启动。

Windows binaries are unsigned. Mac builds are ad hoc signed without Apple notarization. Your OS may warn or block launch. The app interface is in Simplified Chinese.
