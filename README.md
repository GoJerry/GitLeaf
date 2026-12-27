<p align="center"><img src="public/leaf.svg" width="72" height="72" alt="GitLeaf"></p>
<h1 align="center">GitLeaf</h1>
<p align="center"><strong>Learn Git in a real practice repo. Follow a diff all the way to a function definition.</strong></p>
<p align="center">
  <a href="https://gojerry.github.io/GitLeaf/?lang=en">Website</a> ·
  <a href="https://gojerry.github.io/GitLeaf/?lang=en#demo">Try online</a> ·
  <a href="#team-services">Team services</a> ·
  <a href="https://github.com/GoJerry/GitLeaf/releases/tag/v1.3.1">Download v1.3.1</a> ·
  <a href="docs/guide.en.md">Make your first commit</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="#community">Community</a>
</p>
<p align="center">
  <a href="https://github.com/GoJerry/GitLeaf/actions/workflows/ci.yml"><img src="https://github.com/GoJerry/GitLeaf/actions/workflows/ci.yml/badge.svg?branch=main" alt="Build and test"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3463ed" alt="MIT"></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20macOS-24292f" alt="Windows and macOS">
</p>

GitLeaf is a lightweight, [MIT-licensed](LICENSE) Git GUI for Windows and macOS. Stage one hunk, follow a call across files and return to the exact diff you were reviewing. The first launch gives you a real repository and a local remote to practice on. **The UI is in Simplified Chinese.** The [English guide](docs/guide.en.md) maps the controls to English.

<p align="center">
  <a href="https://gojerry.github.io/GitLeaf/?lang=en#video"><img src="docs/images/demo-en.png" width="840" alt="Watch the 27-second demo of how to fix a commit with a missing file"></a>
</p>
<p align="center">
  <a href="https://gojerry.github.io/GitLeaf/?lang=en#video"><strong>▶ Watch in English · 27s</strong></a> ·
  <a href="https://gojerry.github.io/GitLeaf/?lang=zh#video">中文演示</a> ·
  <a href="https://gojerry.github.io/GitLeaf/media/GitLeaf-en.mp4">Open MP4</a>
</p>

If GitLeaf helped you review a change, click **Star** at the top of the [GitHub repository](https://github.com/GoJerry/GitLeaf) to find it again.

## Get GitLeaf

**[GitLeaf v1.3.1](https://github.com/GoJerry/GitLeaf/releases/tag/v1.3.1)** opens in its own desktop window. It uses private pipes for Git operations, with no local HTTP listener, browser or terminal on startup. Open the project folder or start a terminal in the current repository from the **More** menu.

Install [Git 2.38+](https://git-scm.com/downloads) first. **Choose the portable package** to get Node.js included, or use the lightweight app with your existing [Node.js 22+](https://nodejs.org/).

| System | Portable · Node.js included | Lightweight · system Node.js |
| --- | --- | --- |
| Windows x64 | [Windows ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf-Windows-x64.zip) | [GitLeaf.exe](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf.exe) |
| macOS · Apple Silicon | [Mac ARM64 ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf-macOS-arm64.zip) | [Universal ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf-macOS-universal.zip) |
| macOS · Intel | [Mac x64 ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf-macOS-x64.zip) | [Universal ZIP](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/GitLeaf-macOS-universal.zip) |

Extract the entire ZIP. Windows requires the WebView2 Runtime. Keep the `runtime` folder next to `GitLeaf.exe`. On macOS 13.5+ (12+ for the lightweight build) open `GitLeaf.app`. Windows builds are unsigned. Mac builds are ad hoc signed and have no Apple notarization. Your OS may warn or block launch. Check the [SHA-256 sums](https://github.com/GoJerry/GitLeaf/releases/download/v1.3.1/SHA256SUMS.txt) or review and run the source locally.

### Build the native desktop app from source

Install Git, Node.js 22+ and the platform tools listed in [Contributing](CONTRIBUTING.md). No npm dependencies are required.

```sh
git clone https://github.com/GoJerry/GitLeaf.git
cd GitLeaf
npm start
```

## A two-minute code review

[Try the interactive demo](https://gojerry.github.io/GitLeaf/?lang=en#demo) to review changes, follow a function, stage files, commit and undo. It runs entirely in your browser with sample data. For offline use, open [`docs/index.html`](docs/index.html) in a local checkout. To practice on a real repository, launch the desktop app and follow these steps.

1. Open `Dashboard.tsx` in the built-in `aurora-web` repository. Click **查看源码** to open the full file.
2. Ctrl-click `useStats` (⌘-click on Mac), then `getStats`. Use Alt+← (⌥+← on Mac) twice to find your way back.
3. Return to **工作区**. Two files are already staged. Review them, type a message and choose **提交**. Open **提交历史** to see the new local commit.

![File tree, full source and function outline in GitLeaf](docs/images/code.png)

## Daily work

![Practice project with grouped changes, a split diff and staged files](docs/images/diff.png)

- **Review** changes by file, expand unchanged lines, switch to a unified diff and stage individual hunks.
- **Trace** a change through the working tree, index or a historical snapshot. Definition lookup uses lightweight heuristics. Dynamic calls and generated code may have no result or several candidates.
- **Collaborate** with fetch, fast-forward pull, push, merge, rebase, conflict resolution, cherry-pick, stash and tags.
- **Recover** with revert, reset and backup branches. Open the learning center with F1 for ten guided lessons, diagrams, quizzes and Git equivalents.

## Local by design

The 1.3 desktop window renders bundled files in Windows WebView2 or macOS WKWebView. A private pipe connects the window to its Git worker. There is no local HTTP listener, browser tab or startup terminal. Closing the app finishes accepted operations and releases the worker. There is no GitLeaf account, telemetry or bundled browser. Git network operations use the configured remote and your existing credentials. Only open trusted repositories. Hooks and filters run with your permissions. Read the [security notes](SECURITY.md) before working with sensitive projects.

## Team services

Companies and individuals can use GitLeaf commercially under the [MIT license](LICENSE) at no charge. Our team offers optional paid services.

- **Deployment assistance** covers Windows and macOS checks, a pilot installation and rollback instructions.
- **Hands-on training** lets your team stage individual changes, check a push and undo a commit in a practice repository.
- **Technical support** helps reproduce bugs and plan upgrades. We agree on scope, fees and response times in advance.

[Services and distribution details](docs/commercial.md) · [Ask about services on GitHub](https://github.com/GoJerry/GitLeaf/issues/new?template=services.yml)

Inquiries are public. Use fictional examples and omit contact details, credentials and private code.

## Community

[Try the practice project](https://gojerry.github.io/GitLeaf/?lang=en#demo) with a friend. Click **Copy demo link** to share a fresh exercise in your language. The link contains no commit messages or local paths.

- [Tell us where you got stuck](https://github.com/GoJerry/GitLeaf/issues/new?template=practice.yml). One example from the practice project is enough.
- [Suggest the next lesson](https://github.com/GoJerry/GitLeaf/issues/new?template=feature.yml). What Git operation would you like to try safely?
- [Make a first contribution](CONTRIBUTING.md). Test a shortcut or clarify a step in either guide.

Feedback and contributions are welcome in English and Chinese. Please keep sensitive information out of public issues.

## License and community

[MIT](LICENSE) permits commercial use, modification and redistribution with the required notices. [Lucide icons](LICENSE-lucide) and the Node.js runtime in portable packages retain their own license notices. See [commercial use](docs/commercial.md) for distribution details.

[Report a desktop bug](https://github.com/GoJerry/GitLeaf/issues/new?template=bug.yml) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)
