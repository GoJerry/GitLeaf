# macOS 启动与打包

解压 ZIP，将完整的 GitLeaf.app 拖到「应用程序」，然后双击。GitLeaf 直接打开独立的 macOS 窗口。应用使用系统 WebKit 渲染内置界面，通过私有管道调用随窗口启动的 Git 引擎。不会启动终端或监听网络端口。关闭最后一个窗口时，应用等待已提交的 Git 操作完成后退出。偏好和练习项目默认存放在 `~/.gitleaf`。所有版本均依赖本机 Git 2.38 或更高版本。

| 压缩包 | 适用设备 | Node.js |
| --- | --- | --- |
| `GitLeaf-macOS-arm64.zip` | Apple 芯片 | 已内置 |
| `GitLeaf-macOS-x64.zip` | Intel 芯片 | 已内置 |
| `GitLeaf-macOS-universal.zip` | Apple 芯片、Intel 芯片 | 需安装 Node.js 22 或更高版本 |

启动器支持 macOS 12 及以上。内置版也会根据打包的 Node.js 二进制文件确定最低系统版本。当前构建采用本机临时签名，未使用 Developer ID 或 Apple 公证。通过浏览器下载的应用可能被系统拦截，可改用可信源码在本机构建。

## 验证运行环境

如需排查启动问题，可用以下命令检查 Git、Node.js 和应用资源。检查完成即退出，不会打开工作台。

```sh
"/Applications/GitLeaf.app/Contents/MacOS/GitLeaf" --check
```

启动器检查绝对 PATH 目录、Homebrew、MacPorts、Volta、nvm 和常见版本管理工具目录。若 Git 或 Node.js 安装在自定义位置，可从终端指定完整路径。内置版始终优先使用包内的 Node.js。

```sh
GITLEAF_GIT="/path to/git" GITLEAF_NODE="/path to/node" \
  "/Applications/GitLeaf.app/Contents/MacOS/GitLeaf"
```

## 从项目根目录构建

构建机需安装 Xcode 命令行工具、Git 2.38+ 和 Node.js 22+。无需安装 npm 依赖。

```sh
bash macos/build.sh
bash macos/build.sh --bundle-node
```

首条命令生成 `release/GitLeaf.app` 和通用版 ZIP。第二条根据当前 Node.js 的 `process.arch` 额外生成一个内置版 ZIP，并保留通用版。要发布两种芯片的内置版，请分别使用对应架构的官方 Node.js。依赖额外动态库的发行版会被构建检查拒绝。

构建脚本使用 `package.json` 的版本号，从 ZIP 解压到带空格的目录，检查签名、架构、许可文件、依赖缺失提示与 `--check`。随后在临时用户目录执行 `--smoke`，使用隐藏的原生窗口验证 WebKit 模块、样式、私有管道和练习仓库载入。应用与图标的许可位于 `Contents/Resources/app`，内置版的 Node.js 授权说明位于 `Contents/Resources/LICENSE-node`。如果本地没有完整的 Node.js 许可，`scripts/runtime.mjs` 需联网读取与当前版本匹配的说明。
