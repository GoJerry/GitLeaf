# Contributing to GitLeaf

欢迎中文和英文反馈。请先用练习项目复现问题，隐藏真实路径、身份、远端和私有代码。涉及安全问题请阅读 [SECURITY.md](SECURITY.md)。

Start from a clean clone with Node.js 22+ and Git 2.38+. There are no npm dependencies to install.

```sh
npm run check
npm test
npm run dev
```

Open the loopback URL printed by the server. For an independent practice profile set `GITLEAF_HOME` to a new absolute directory and `GITLEAF_PORT` to `0` before starting. Tests create their own disposable Git repositories.

### Optional browser checks

Browser tooling is isolated from application dependencies and release packages. To test the dialogs and code navigation in WebKit run these commands from the project root.

```sh
npm ci --prefix tests/ui --ignore-scripts
node tests/ui/node_modules/playwright-core/cli.js install webkit
node tests/ui/check.cjs webkit
```

With Chrome already installed you can run `node tests/ui/check.cjs chrome` after the same `npm ci` step.

### Where things live

| Directory | Responsibility |
| --- | --- |
| `server/` | Git process wrapper, repository boundaries, operations, diff and symbol lookup |
| `public/` | Browser UI, split diff, source reader and lessons |
| `tests/` | Node test runner and real Git fixtures |
| `windows/`, `macos/` | Native launchers, icons, package verification |
| `scripts/` | Bundling a tested Node distribution with its notices |

### A good first pull request

1. Reproduce one issue or identify one confusing step in a lesson. Show the expected and actual result.
2. Make a focused change on a branch. Keep the application small. Explain the cost and license of any new dependency.
3. For a Git operation, cover both success and failure with a temporary local repository. Exercise stale state or unexpected paths when relevant. Pass Git arguments separately with no shell interpolation.
4. Run the checks above. For UI changes, attach screenshots using **only** the practice repository. Check both wide and narrow layouts and the keyboard path.
5. Update the relevant guide. Chinese and English PR descriptions are welcome. Contributions are submitted under the [MIT license](LICENSE).

### Desktop builds

On Windows use .NET Framework 4.8 and Windows PowerShell. On macOS use the Xcode Command Line Tools. Use an official Node.js distribution for portable builds.

```powershell
powershell.exe -NoProfile -File .\windows\build.ps1 -BundleNode
```

```sh
bash macos/build.sh
bash macos/build.sh --bundle-node
```

On macOS the first command makes a universal launcher. The second packages the running Node architecture. Both scripts place output in `release/`. The [workflow](.github/workflows/ci.yml) shows how to check the archives. A push of a stable version tag matching `package.json` publishes only after all jobs pass.
