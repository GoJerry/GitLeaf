<p align="center"><img src="public/leaf.svg" width="72" height="72" alt="GitLeaf"></p>
<h1 align="center">GitLeaf</h1>
<p align="center"><strong>在真实仓库里学 Git，从一行差异追到函数定义。</strong></p>
<p align="center">
  <a href="https://gojerry.github.io/GitLeaf/?lang=zh">项目官网</a> ·
  <a href="https://gojerry.github.io/GitLeaf/?lang=zh#demo">在线体验</a> ·
  <a href="#企业服务">企业服务</a> ·
  <a href="https://github.com/GoJerry/GitLeaf/releases/tag/v1.3.6">下载 v1.3.6</a> ·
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

**1.3.6 新功能**　按 Ctrl+Shift+F（Mac 用 ⌘⇧F）搜索整个项目，在多个标签间追踪函数调用。切换深色模式、为仓库选择提交身份，推送前核对将要发送的文件。

**[GitLeaf v1.3.6](https://github.com/GoJerry/GitLeaf/releases/tag/v1.3.6)** 使用独立桌面窗口和私有管道。启动时不监听本地 HTTP 端口，不打开浏览器，也不会自动弹出 CMD 或终端。需要时，点击「更多操作」即可打开当前项目文件夹或在项目根目录启动终端。

所有版本都需要 [Git 2.38 或更新版本](https://git-scm.com/downloads)。**第一次用建议选完整版**，已内置 Node.js。已有 [Node.js 22+](https://nodejs.org/) 的电脑可以选轻量版。

| 系统 | 完整版 · 内置 Node.js | 轻量版 · 使用系统 Node.js |
| --- | --- | --- |
| Windows x64 | [Windows ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.6/GitLeaf-Windows-x64.zip) | [GitLeaf.exe](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.6/GitLeaf.exe) |
| macOS · Apple Silicon | [Mac ARM64 ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.6/GitLeaf-macOS-arm64.zip) | [Universal ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.6/GitLeaf-macOS-universal.zip) |
| macOS · Intel | [Mac x64 ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.6/GitLeaf-macOS-x64.zip) | [Universal ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.6/GitLeaf-macOS-universal.zip) |

完整解压 ZIP。Windows 需要 WebView2 运行时。双击 `GitLeaf.exe`，请保留旁边的 `runtime` 目录。Mac 完整版需要 macOS 13.5 或更新版本，轻量版需要 macOS 12 或更新版本。打开 `GitLeaf.app`。Windows 版未签名，macOS 版使用临时签名，尚未经过 Apple 公证。系统可能提示或阻止启动，可核对 [SHA-256 校验值](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.6/SHA256SUMS.txt)，或审阅源码后在本机运行。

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

![深色模式下的多标签与全局搜索](docs/images/code.png)

## 日常协作

![练习仓库中的变更列表、双栏差异和暂存区](docs/images/diff.png)

- **审查改动**　按文件查看新增、删除、修改和重命名。支持双栏、单栏、展开全文和分块暂存。
- **阅读源码**　在工作区、暂存区和历史快照之间切换。轻量定义查找支持跨文件跳转和回退，动态调用或生成代码可能找不到定义或出现多个候选。
- **团队协作**　获取、快进拉取、推送、合并、变基、解决冲突、拣选、储藏和标签管理。
- **撤销与学习**　使用撤销提交、重置和备份分支处理回退。按 F1 打开 10 节互动课，每节包含图解、测验和对应的 Git 命令。

## 多标签、搜索与代码跳转

在「全部文件」里打开多个文件，或从差异视图追到定义。每个标签保留自己的滚动位置和查找条件。同一路径的工作区、暂存区和提交版本可以同时打开。右键标签可关闭其他标签，鼠标中键可关闭单个标签。

| 操作 | Windows | macOS |
| --- | --- | --- |
| 模糊查找文件，也可输入 `Dashboard.tsx:12` | Ctrl+P | ⌘P |
| 搜索当前版本的项目代码 | Ctrl+Shift+F | ⌘⇧F |
| 搜索项目中的函数或类型 | Ctrl+T | ⌘T |
| 跳转到定义 | Ctrl+单击、Ctrl+B 或 F12 | ⌘+单击、⌘B 或 F12 |
| 查找同名用法 | Shift+F12 | ⇧F12 |
| 后退、前进 | Alt+← / → | ⌥← / → |
| 切换标签、反向切换 | Ctrl+Tab、Ctrl+Shift+Tab | Control+Tab、Control+⇧Tab |
| 关闭、重新打开标签 | Ctrl+W、Ctrl+Shift+T | ⌘W、⌘⇧T |

搜索按字面匹配，支持区分大小写、全字匹配和文件筛选，例如 `src/` 或 `*.py,*.ts`。按 F4 或 Shift+F4 浏览结果。文件内查找用 Ctrl+F（Mac 用 ⌘F），按 F3 或 Shift+F3 切换命中项。外部工具修改文件后可按 F5 刷新。

定义查找根据源码中的导入、声明和调用位置判断。动态调用可能需要手动选择候选。同名用法是整词搜索，可能包含其他同名对象或注释。工作区包含未忽略的新文件。阅读器跳过链接、二进制、非 UTF-8 和超过 2 MiB 的文件，项目搜索最多列出 500 处命中，达到处理上限时会提示缩小范围。

## 外观与分支切换

点击右上角的外观按钮，在「浅色」「深色」和「跟随系统」之间切换。也可以打开「设置 → 外观模式」预览配色，取消即可恢复。选择会保存在本机，对所有项目生效。

分支下拉菜单、分支页和合并选项会复用当前项目的分支列表。若在其他工具中改了分支或远端，按 F5 立即刷新。存在待推送提交时，GitLeaf 会尝试提前从本机记录计算文件清单。后台预览不会连接远端。

## 推送前检查文件

选择「推送」后，先核对远端和分支。「变更文件」合并展示所有待推送提交的最终差异，支持搜索路径、按状态筛选、点击文件查看代码。若某次提交加入文件又在之后移除，仍可从「提交记录」查看这段历史。筛选只影响显示。Git 会发送整组提交。

普通推送不包含暂存区或工作区的修改。「提交并推送」会把已有提交和这次暂存的内容一起预览，部分暂存的文件只包含选中的改动。新建远端分支时，清单显示该分支创建后的全部文件。GitLeaf 优先读取本地远端记录，点击「核对远端」可以只读查询当前版本。推送前还会重新检查目标。

## 拉取与合并

只有远端有新提交时，拉取可以快进。双方都有新提交时，先核对两个版本和各自的提交数。选「合并」保留双方历史。团队要求线性历史且本地提交尚未共享时，也可以选「变基」。GitLeaf 会在拉取并变基前创建备份分支。若推送因远端有新提交被拒绝，点「获取并检查」，完成更新并检查结果后再单独推送。

未跟踪的新文件只要与合入内容互不影响，就会留在工作区，不会被加入合并提交。若目标路径可能覆盖本地文件，先按提示保存或移走受影响的文件，再重试。GitLeaf 不会自动储藏改动或强制推送。

## 多账号配置

在右上角点击人物图标，用「保存为账号」记下当前身份，再通过「新建账号」添加个人 GitHub 的提交姓名和邮箱。账号列表保存在本机 GitLeaf 用户目录的 `accounts.json` 中。添加、编辑、移除账号或切换项目都不会自动修改 Git 配置。

打开目标项目，点账号旁的「使用」，核对仓库路径和邮箱后点「应用到此仓库」。GitLeaf 只改该仓库的 `user.name` 和 `user.email`。关联工作树通常共享这份配置。「恢复默认」会移除仓库级的这两个值，再次继承 Git 的配置。提交历史保持原样。

远端认证沿用系统 Git 的 HTTPS 凭据或 SSH 密钥。切换提交账号不会登录 GitHub。账号列表不存储密码、令牌或私钥。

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
