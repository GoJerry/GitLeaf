## GitLeaf v1.3.1 · Windows 与 macOS 桌面版

GitLeaf 在独立桌面窗口中运行，通过私有管道调用本机 Git。启动时不监听本地 HTTP 端口，不打开浏览器，也不会弹出 CMD 或终端。升级后可继续使用原来的项目列表和偏好设置。

- 修复「打开项目文件夹」和「在终端打开项目」点击后没有反应的问题。只有主动选择打开终端时，才会在当前项目根目录开启交互式终端。
- 如果目录失效或系统拒绝打开，应用会显示错误信息。
- 从旧版升级时，请先退出 GitLeaf，完整解压新版到新目录，并让原有快捷方式指向新版应用。

GitLeaf opens in its own desktop window and communicates with the local Git worker through private pipes. Startup uses no local HTTP listener and opens no browser, Command Prompt or terminal. Your project list and preferences carry over.

**Open project folder** and **Open in terminal** now use the system file manager and terminal. A terminal opens in the selected repository only when you request it. GitLeaf reports errors if the directory is unavailable or the system rejects a request.

## 下载 · Downloads

| 平台 / Platform | 完整版 / Includes Node.js | 轻量版 / Requires Node.js 22+ |
| --- | --- | --- |
| Windows 10 / 11 x64 | [Windows ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf-Windows-x64.zip) | [GitLeaf.exe](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf.exe) |
| Mac · Apple Silicon | [ARM64 ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf-macOS-arm64.zip) | [Universal ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf-macOS-universal.zip) |
| Mac · Intel | [Intel ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf-macOS-x64.zip) | [Universal ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf-macOS-universal.zip) |

请先安装 [Git 2.38+](https://git-scm.com/downloads)。Windows 需要 WebView2 运行时，使用完整版时请保留 `GitLeaf.exe` 旁的 `runtime` 文件夹。Mac 完整版需要 macOS 13.5 或更高版本，轻量版需要 macOS 12 或更高版本。打开 `GitLeaf.app` 即可使用。

Install [Git 2.38+](https://git-scm.com/downloads) and extract the entire ZIP. Windows requires WebView2. Keep the bundled `runtime` folder next to `GitLeaf.exe`. Mac users can open `GitLeaf.app` on macOS 13.5+ for the full package or macOS 12+ for the lightweight build. When upgrading, quit GitLeaf first and update any shortcuts to point to the new app.

[SHA-256 校验值 / Checksums](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/SHA256SUMS.txt) · [中文指南](https://github.com/GoJerry/GitLeaf/blob/v1.3.1/docs/guide.zh-CN.md) · [English guide](https://github.com/GoJerry/GitLeaf/blob/v1.3.1/docs/guide.en.md) · [Changelog](https://github.com/GoJerry/GitLeaf/blob/v1.3.1/CHANGELOG.md)

Windows 版未签名，Mac 版使用临时签名，尚未通过 Apple 公证。系统可能提示或阻止启动。

Windows binaries are unsigned. Mac builds are ad hoc signed without Apple notarization. Your OS may warn or block launch. The app interface is in Simplified Chinese.
