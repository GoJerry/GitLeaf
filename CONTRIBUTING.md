# Contributing to GitLeaf

欢迎中文和英文反馈。安全问题请按[私密报告说明](SECURITY.md)处理。

English and Chinese contributions are welcome. For security issues, follow the [private reporting instructions](SECURITY.md).

## 第一次参与 · Your first contribution

打开[中文在线练习](https://gojerry.github.io/GitLeaf/?lang=zh#demo)，任选一项体验，无需安装。

Open the [English demo](https://gojerry.github.io/GitLeaf/?lang=en#demo) and pick one task. All three work in your browser.

| 试一试 · Try this | 怎样反馈 · What to send |
| --- | --- |
| 提交一个示例文件，再撤销。Commit a sample file, then undo. | [练习反馈 · Practice feedback](https://github.com/GoJerry/GitLeaf/issues/new?template=practice.yml) 写下你预期的结果和真正看到的内容。Compare the expected and actual results. |
| 对照[中文指南](docs/guide.zh-CN.md)和[英文指南](docs/guide.en.md)核对一个按钮或快捷键。Check a button or key in both guides. | 提交一个小改动，注明系统和实际操作。Open a small pull request with the platform and steps you checked. |
| 想想最近一次不敢执行的 Git 操作。Pick one Git task you hesitated to try. | [建议新课程 · Suggest a lesson](https://github.com/GoJerry/GitLeaf/issues/new?template=feature.yml) 用虚构的文件名说明目标。Use sample file names and explain the desired outcome. |

先[查看已有议题](https://github.com/GoJerry/GitLeaf/issues)，遇到相同的问题可补充复现步骤。请勿公开联系信息、客户资料或凭据。

Search existing issues first. If a report matches yours, add steps there. Keep contact details, customer data and credentials private.

## 开发环境 · Development setup

Start from a clean clone with Node.js 22+ and Git 2.38+. There are no npm dependencies to install.

```sh
npm run check
npm test
npm start
```

`npm start` builds and launches a desktop window on Windows x64 or macOS. Use `npm run build` to build only. For an independent practice profile set `GITLEAF_HOME` to a new absolute directory. Automated checks create disposable repositories. Linux supports the Git engine tests. The desktop app does not run a web server.

### Optional browser checks

Browser tooling is isolated from application dependencies and release packages. To test the dialogs and code navigation in WebKit run these commands from the project root.

```sh
npm ci --prefix tests/ui --ignore-scripts
node tests/ui/node_modules/playwright-core/cli.js install webkit
node tests/ui/check.cjs webkit
node tests/ui/site.cjs webkit
```

With Chrome installed, run `node tests/ui/check.cjs chrome` for the app and `node tests/ui/site.cjs chrome` for the website after the same `npm ci` step.

### Where things live

| Directory | Responsibility |
| --- | --- |
| `server/` | Private stdio worker, command dispatch, Git process wrapper, repository boundaries, operations, diff and symbol lookup |
| `public/` | Browser UI, split diff, source reader and lessons |
| `docs/` | Bilingual website, interactive demo and guides |
| `tests/` | Node test runner and real Git fixtures |
| `windows/`, `macos/` | Native windows, message bridges, icons, package verification |
| `scripts/` | Bundling a tested Node distribution with its notices |

### A good first pull request

1. Reproduce one issue or identify one confusing step in a lesson. Show the expected and actual result.
2. Make a focused change on a branch. Keep the application small. Explain the cost and license of any new dependency.
3. For a Git operation, cover both success and failure with a temporary local repository. Exercise stale state or unexpected paths when relevant. Pass Git arguments separately with no shell interpolation.
4. Run the checks above. For UI changes, attach screenshots using **only** the practice repository. Check both wide and narrow layouts and the keyboard path.
5. Update the relevant guide. Chinese and English PR descriptions are welcome. Contributions are submitted under the [MIT license](LICENSE).

### Desktop builds

On Windows x64 use .NET Framework 4.8, Windows PowerShell and the [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). The build verifies a pinned WebView2 SDK from NuGet and caches it under `node_modules/.webview2`. On macOS use the Xcode Command Line Tools. Use an official Node.js distribution for portable builds.

```powershell
powershell.exe -NoProfile -File .\windows\build.ps1 -BundleNode
```

```sh
bash macos/build.sh
bash macos/build.sh --bundle-node
```

On macOS the first command makes a universal launcher. The second packages the running Node architecture. Both scripts place output in `release/`. The [workflow](.github/workflows/ci.yml) shows how to check the archives. A push of a stable version tag matching `package.json` publishes only after all jobs pass.
