<p align="center"><img src="public/leaf.svg" width="72" height="72" alt="GitLeaf"></p>
<h1 align="center">GitLeaf</h1>
<p align="center"><strong>在真实仓库里学 Git，从一行差异追到函数定义。</strong></p>
<p align="center">
  <a href="https://gojerry.github.io/GitLeaf/?lang=zh">项目官网</a> ·
  <a href="https://gojerry.github.io/GitLeaf/?lang=zh#demo">在线体验</a> ·
  <a href="#企业服务">企业服务</a> ·
  <a href="https://github.com/GoJerry/GitLeaf/releases/tag/v1.3.1">下载 v1.3.1</a> ·
  <a href="docs/guide.zh-CN.md">跟做第一次提交</a> ·
  <a href="README.md">English</a> ·
  <a href="#参与社区">参与社区</a>
</p>
<p align="center">
  <a href="https://github.com/GoJerry/GitLeaf/actions/workflows/ci.yml"><img src="https://github.com/GoJerry/GitLeaf/actions/workflows/ci.yml/badge.svg?branch=main" alt="Build and test"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3463ed" alt="MIT"></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20macOS-24292f" alt="Windows and macOS">
</p>

GitLeaf 是按 [MIT 许可](LICENSE)开源的轻量中文 Git 客户端，个人和企业都可免费使用。左侧列出这次改动，右侧对照新旧代码。按块暂存，沿着调用读源码，再回到刚才的差异行。首次打开就有练习项目，提交和推送都能在本机完成。

<p align="center">
  <a href="https://gojerry.github.io/GitLeaf/?lang=zh#video"><img src="docs/images/demo-zh.png" width="840" alt="观看 27 秒演示，看看提交时漏掉文件后怎么补救"></a>
</p>
<p align="center">
  <a href="https://gojerry.github.io/GitLeaf/?lang=zh#video"><strong>▶ 中文演示 · 27 秒</strong></a> ·
  <a href="https://gojerry.github.io/GitLeaf/?lang=en#video">English video</a> ·
  <a href="https://gojerry.github.io/GitLeaf/media/GitLeaf-zh.mp4">直接打开 MP4</a>
</p>

如果 GitLeaf 帮你读懂了改动，欢迎在 [GitHub 仓库](https://github.com/GoJerry/GitLeaf) 右上角点 **Star**，方便下次找到它。

## 下载与运行

**[GitLeaf v1.3.1](https://github.com/GoJerry/GitLeaf/releases/tag/v1.3.1)** 使用独立桌面窗口和私有管道。启动时不监听本地 HTTP 端口，不打开浏览器，也不会自动弹出 CMD 或终端。需要时，点击「更多操作」即可打开当前项目文件夹或在项目根目录启动终端。

所有版本都需要 [Git 2.38 或更新版本](https://git-scm.com/downloads)。**第一次用建议选完整版**，已内置 Node.js。已有 [Node.js 22+](https://nodejs.org/) 的电脑可以选轻量版。

| 系统 | 完整版 · 内置 Node.js | 轻量版 · 使用系统 Node.js |
| --- | --- | --- |
| Windows x64 | [Windows ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf-Windows-x64.zip) | [GitLeaf.exe](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf.exe) |
| macOS · Apple Silicon | [Mac ARM64 ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf-macOS-arm64.zip) | [Universal ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf-macOS-universal.zip) |
| macOS · Intel | [Mac x64 ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf-macOS-x64.zip) | [Universal ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf-macOS-universal.zip) |

完整解压 ZIP。Windows 需要 WebView2 运行时。双击 `GitLeaf.exe`，请保留旁边的 `runtime` 目录。Mac 完整版需要 macOS 13.5 或更新版本，轻量版需要 macOS 12 或更新版本。打开 `GitLeaf.app`。Windows 版未签名，macOS 版使用临时签名，尚未经过 Apple 公证。系统可能提示或阻止启动，可核对 [SHA-256 校验值](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/SHA256SUMS.txt)，或审阅源码后在本机运行。

### 从源码构建独立桌面应用

构建桌面应用需要 Git、Node.js 22+ 以及[对应平台的构建工具](CONTRIBUTING.md)，无需安装 npm 依赖。

```sh
git clone https://github.com/GoJerry/GitLeaf.git
cd GitLeaf
npm start
```

## 两分钟试一次代码审查

先在[在线体验](https://gojerry.github.io/GitLeaf/?lang=zh#demo)里试试对照差异、跳转函数、暂存、提交和撤销。浏览器只操作示例文件。也可以下载源码后打开 [`docs/index.html`](docs/index.html) 离线体验。以下步骤在桌面版的真实练习仓库中操作。

1. 打开练习项目 `aurora-web` 中的 `Dashboard.tsx`，点「查看源码」。
2. 按住 Ctrl（Mac 用 ⌘）依次单击 `useStats`、`getStats`，沿调用找到请求实现。按两次 Alt+←（Mac 用 ⌥+←）回到出发点。
3. 回到「工作区」。练习项目已有两个文件暂存，核对内容后填写说明并点「提交」。打开「提交历史」，查看刚创建的本地记录。

![全部文件、函数大纲与源码跳转](docs/images/code.png)

## 日常协作

![练习仓库中的变更列表、双栏差异和暂存区](docs/images/diff.png)

- **审查改动**　按文件查看新增、删除、修改和重命名。支持双栏、单栏、展开全文和分块暂存。
- **阅读源码**　在工作区、暂存区和历史快照之间切换。轻量定义查找支持跨文件跳转和回退，动态调用或生成代码可能找不到定义或出现多个候选。
- **团队协作**　获取、快进拉取、推送、合并、变基、解决冲突、拣选、储藏和标签管理。
- **撤销与学习**　使用撤销提交、重置和备份分支处理回退。按 F1 打开 10 节互动课，每节包含图解、测验和对应的 Git 命令。

## 数据在何处

1.3 桌面版通过系统 WebView2 或 WKWebView 渲染内置界面，使用私有管道连接 Git 工作进程。启动不打开终端或外部浏览器，不监听 HTTP 端口。关闭窗口时会等待已提交的操作完成并释放进程。无需注册 GitLeaf 账号，无使用统计。获取、拉取和推送等操作会使用现有 Git 凭据连接相应远端。只打开可信仓库，Git 钩子和过滤器可以用你的权限运行。详见[安全说明](SECURITY.md)。

## 企业服务

个人和企业都可以按 [MIT 许可](LICENSE)免费商用 GitLeaf。需要我们协助落地时，可以单独购买以下服务。

- **部署协助**　核对 Windows 和 macOS 环境，试点安装，整理验证与回退步骤。
- **团队实训**　用本地练习仓库演练按块暂存、推送前检查和撤销误提交。
- **技术支持**　复现问题，评估版本升级，事先约定支持范围、费用和响应时间。

[了解服务与分发要求](docs/commercial.md) · [公开咨询企业服务](https://github.com/GoJerry/GitLeaf/issues/new?template=services.yml)

咨询内容会公开显示。请使用虚构示例，避免填写联系方式、凭据和内部代码。

## 参与社区

想带同事练习一次提交？打开[在线体验](https://gojerry.github.io/GitLeaf/?lang=zh#demo)，点击**复制练习链接**。对方会从相同语言的初始示例开始，链接里没有你的提交说明或本地路径。

- [说说卡在哪一步](https://github.com/GoJerry/GitLeaf/issues/new?template=practice.yml)。用练习项目举一个例子就行。
- [建议下一节课](https://github.com/GoJerry/GitLeaf/issues/new?template=feature.yml)。哪项 Git 操作是你想学又担心做错的？
- [第一次参与贡献](CONTRIBUTING.md)。核对一个快捷键，或把指南里的一步写得更清楚。

中英文反馈都欢迎。GitHub 议题公开可见，请勿提交敏感信息。

## 商用与参与

[MIT 许可](LICENSE)允许商业使用、修改和分发，需保留版权和许可声明。图标使用 [Lucide 许可](LICENSE-lucide)，完整版中的 Node.js 保留独立许可。详见[商业集成说明](docs/commercial.md)。

[桌面问题反馈](https://github.com/GoJerry/GitLeaf/issues/new?template=bug.yml) · [安全说明](SECURITY.md) · [版本记录](CHANGELOG.md)
