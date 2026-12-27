## 从练习项目开始 · Start with a practice repo

v1.3.0 在 Windows 和 Mac 上直接打开独立桌面窗口。应用使用私有管道调用 Git，不再启动本地 HTTP 服务、浏览器页面或命令窗口。旧版项目列表和偏好设置可继续使用。Windows 需要 WebView2 运行时。

GitLeaf v1.3.0 opens a native window on Windows and Mac. The Git worker connects over private pipes with no HTTP listener, external browser or startup terminal. The app reuses existing projects and preferences. Windows requires the WebView2 Runtime.

打开 GitLeaf 就能在真实的本地仓库里练习提交、推送和回退。差异页可按块暂存，查看源码时按 Ctrl（Mac 用 ⌘）单击函数名跳转到定义。默认练习远端也在本机。

The interface is in Simplified Chinese. An [English walkthrough](https://github.com/GoJerry/GitLeaf/blob/main/docs/guide.en.md) pairs each action with its on-screen label. Compare changes, stage individual hunks and follow calls across files in a disposable practice repository.

### 选择下载包 · Choose a download

所有版本都需要 [Git 2.38+](https://git-scm.com/downloads)。前三种已内置 Node.js，解压后打开应用。All packages use your existing Git installation. Extract the full archive before launching.

| Platform | Includes Node.js | Uses system Node.js 22+ |
| --- | --- | --- |
| Windows x64 | `GitLeaf-Windows-x64.zip` | `GitLeaf.exe` |
| Mac · Apple Silicon | `GitLeaf-macOS-arm64.zip` | `GitLeaf-macOS-universal.zip` |
| Mac · Intel | `GitLeaf-macOS-x64.zip` | `GitLeaf-macOS-universal.zip` |

**分发说明**　Windows 未签名，macOS 使用临时签名，未做 Apple 公证。系统可能提示或阻止启动。请核对 SHA256SUMS.txt，也可以从源码运行 `npm start`。

**Distribution**　Windows binaries are unsigned. Mac builds have ad hoc signatures and are not Apple-notarized. Your OS may warn or block launch. Compare your file with `SHA256SUMS.txt`, or review the source and run `npm start`.

[中文使用指南](https://github.com/GoJerry/GitLeaf/blob/main/docs/guide.zh-CN.md) · [Release history](https://github.com/GoJerry/GitLeaf/blob/main/CHANGELOG.md) · [Report a bug](https://github.com/GoJerry/GitLeaf/issues/new/choose)
