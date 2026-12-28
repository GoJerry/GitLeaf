# Changelog

## 1.3.6 · Code navigation and push previews

- Open multiple files and revisions in tabs. Each tab remembers its scroll position and search.
- Find files, symbols and text across a project. Follow imported aliases from a diff to a definition, then return to the original line.
- Preview outgoing files before pushing. Inspect divergent branches before merging or rebasing, and keep unrelated untracked files when Git can merge safely.
- Choose a commit identity per repository, switch to dark mode and reopen branch lists faster.

## 1.3.1 · Project tools

- Open the selected repository through the desktop window, using Explorer or Finder and an interactive terminal. Only a manual terminal request starts a shell.
- Report launch errors in the workbench and check both menu items with an isolated repository.

## 1.3.0 · Native desktop windows

- Windows uses WinForms with WebView2. macOS uses AppKit with WKWebView.
- Replace the local HTTP listener, session token, browser launch, keepalive and idle timeout with private standard streams and window-owned lifetime.
- Keep the previous project directory, practice history and preferences. Terminal launch remains an explicit menu action.
- Add native rendering checks for each platform and tests for pipe framing, command validation and shutdown.

## 1.2.1 · First desktop release

- Fixed collapsed dialog forms on WebKit. Added browser checks for settings, lessons, push targets and cross-file navigation.
- Added a bilingual offline preview in `docs/index.html`, a Mac build guide and compatibility with older macOS SDKs.

## 1.2.0 · Initial source tag

- Explore a real local practice repository with seven file changes and a local remote. Ten interactive lessons connect UI actions with Git commands.
- Review split or unified diffs, expand the full file, stage or unstage individual hunks, and inspect staged changes before committing.
- Browse the working tree, index or a historical commit. Follow definitions across files, then go back to the original line. Modifier labels adapt to Mac keyboards.
- Manage branches, merges, conflicts, tags, stash, revert and reset. Review the destination before pushing. GitLeaf blocks a remote with multiple push destinations.
- Launch on Windows x64, Apple Silicon or Intel Macs. Choose the lightweight launcher or a portable build with Node.js included.
- Open-source distribution under MIT with bilingual guides and automated package checks.

### Limits

The interface is in Simplified Chinese. Definition search is heuristic. Binary and oversized files have limited previews. Desktop releases require system Git. Windows builds are unsigned and macOS builds use ad hoc signatures without Apple notarization.
