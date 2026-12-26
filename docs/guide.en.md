# GitLeaf v1.2 user guide

[简体中文](guide.zh-CN.md) · [Installation and startup](../README.md)

GitLeaf runs on your computer with Git 2.38 or newer. The portable packages include Node.js. The lightweight packages and source checkout require Node.js 22 or newer on your PATH. The interface is currently in Chinese. This guide pairs English descriptions with the labels you’ll see on screen. On macOS, use Command for Ctrl and Option for Alt.

## Make your first commit in the practice project

On first launch GitLeaf opens `aurora-web`, a real Git repository with a separate local repository as its default remote, `origin`. You can practice pushing without contacting a team server. You don’t need to install dependencies or run the example code.

To return later, click the project name at the top left and choose **打开练习项目** (Open practice project). To start fresh, choose **练习项目 → 新建一份练习** (Practice project → Create a new copy). Your previous copy stays on disk.

The **working tree** (工作区) holds the files you edit. The **staging area** (暂存区) holds the changes you’ve selected for the next commit. **Commit history** (提交历史) lists saved versions. A commit saves your work locally. A push sends commits to a remote.

1. Check that the top bar shows `aurora-web` on `feature/dashboard`. A fresh copy has seven changed files. Two are already staged, `TrendCard.tsx` and `useStats.ts`.
2. In **工作区** (Working tree), select `dashboard.css` on the left. The diff on the right shows removals in red and additions in green. The gap between cards changes from `12px` to `16px` and the layout gains three columns.
3. In this practice copy, click **…** next to **本次变更** (Current changes) and choose **取消全部暂存** (Unstage all). Your edits stay in place. Now check only `dashboard.css`.
4. Click **已暂存** (Staged) at the bottom left and confirm that only this file appears. Enter a message such as “Adjust dashboard card spacing and columns” in **提交说明**. Click **提交** (Commit) or press `Ctrl+Enter`.
5. Find your message under **提交历史** (Commit history). Back in **工作区**, six other files should still have changes.
6. To practice sharing, click **推送** (Push) and verify that the destination is the practice repository’s `origin/feature/dashboard`. The sample starts with one unpublished commit, “补充看板使用说明”. Your first push will send **two commits**. The six uncommitted changes stay local.

Press `F1` or click **学习中心** (Learning center) for ten interactive lessons in Chinese. Each includes an illustration, command examples, a quiz with immediate feedback, and a shortcut to the relevant view. GitLeaf saves your progress locally when you answer correctly.

## Add your own project

Click **导入项目** (Import project) at the top. On narrow screens you can also find it under the project name at the top left.

| What you have | Choose | What to do |
| --- | --- | --- |
| An existing Git repository on this computer | 本地导入 · Open local repository | Select the root folder or a folder inside it. Your files stay where they are. |
| A folder you want to start tracking | 初始化 · Initialize | Select the folder. GitLeaf starts a `main` branch. Make the first commit before creating branches or stashes. |
| A repository address from your team | 克隆 · Clone | Enter an HTTPS, SSH or Git URL, or an absolute local path. Choose an empty or new folder, then click **开始克隆** (Start cloning). |

- Switch projects from the project name menu. **从列表移除** (Remove from list) keeps the repository and files on disk.
- Open only repositories you trust. System Git can run repository hooks and filters. Use your Git credential manager or SSH keys for authentication. Keep passwords and tokens out of the URL.
- In **设置** (Settings), check **用户名** (Name) and **邮箱** (Email). Editing your author identity here affects only this repository.
- Before your first commit, check for credentials, personal settings and build output. Right-click an untracked file and choose **加入 .gitignore** (Add to .gitignore) to append a rule to the root `.gitignore`. The file stays local. Commit and share the rule if it should apply to your teammates as well.

## Choose exactly what to commit

**Checking a file immediately changes Git’s staging area.** GitLeaf, your IDE and your terminal share it. Search, filters and collapsed groups only affect what you see. A commit includes everything staged, so use **已暂存** at the bottom left to review the full selection.

| Goal | In the working tree |
| --- | --- |
| Find a change | Press `Ctrl+F` and search by file name or path. Groups include 已修改 `M` (modified), 新增 `A` (added), 已删除 `D` (deleted), 已重命名 `R` (renamed) and 有冲突 `U` (conflicted). |
| Review one change at a time | Use the arrows or `Alt+↑` and `Alt+↓`. Choose **双栏** (Side by side) or **单栏** (Unified). **全文** (Full text) expands or collapses unchanged lines. |
| Stage part of a tracked text file | Select a block of changes in the diff and click **暂存此块** (Stage this block). A dash in the checkbox marks a partially staged file. Choose **未暂存** (Unstaged) to pick more blocks. |
| Check a partially staged file | **全部** (All) compares the last commit with the working tree. **已暂存** shows what will be committed. **未暂存** shows the remaining edits relative to the staging area. |
| Include edits made after staging | Click **暂存剩余修改** (Stage remaining changes) to include the later edits. Otherwise only the previously staged version goes into the commit. |

If **暂存此块** is missing, open **…** in the diff toolbar and turn off **忽略空白字符** (Ignore whitespace). Stage additions, deletions, renames, binary files and submodule changes as whole entries.

## Read source and follow definitions

**全部文件** (All files) opens a read-only browser. The working tree lists existing tracked files and new files that Git hasn’t ignored. Click the revision label in the path bar to switch between **工作区** (Working tree), **暂存区** (Staging area) and **最近一次提交** (Latest commit). From a commit’s diff, **查看源码** (View source) opens that revision’s tree. Deleted files open at the preceding version.

In a fresh practice project, open `src/pages/Dashboard.tsx`. Hold `Ctrl` and click `useStats`, then follow `getStats`. Press `Alt+←` twice to return to the original call. Going back or forward changes your reading position and leaves Git history intact.

| Goal | Shortcut or control |
| --- | --- |
| Find a file | In **全部文件**, press `Ctrl+P`, type part of a path and press Enter to open the first match. |
| Go to a definition | `Ctrl`-click a name, or click it and press `F12`. Each side of a diff searches its own revision. |
| Go back or forward | `Alt+←` or `Alt+→`, or use the navigation arrows. |
| Find a function or type | Click **大纲** (Outline). Press `Ctrl+Shift+O` to filter the list. |
| Find text in the source viewer | `Ctrl+F`, then `Enter` for the next match or `Shift+Enter` for the previous one. |
| Go to a line | Press `Ctrl+G` and enter a line number. |
| Refresh repository state | `Ctrl+R` or `F5`. |

On macOS, you can use `⌘` for `Ctrl` and `Option` for `Alt`. If the system or browser intercepts a shortcut, use the on-screen controls.

GitLeaf uses local syntax and import paths to locate definitions. When names overlap, choose a candidate by path and line number. Dynamic code, external dependencies, custom aliases and search limits in large repositories can affect results.

## Work with a team

A remote is a named connection to another repository, often called `origin`. An upstream is the remote branch your local branch tracks. Open **… → 远程管理** (Remote management) to see that relationship and to add, edit or remove local remote settings.

1. **See what changed.** Click **获取** (Fetch) or **… → 获取远端**. Fetch updates remote-tracking information and leaves your working files alone. In the status bar, `↓` counts commits behind the upstream and `↑` counts commits ahead.
2. **Update your starting branch.** Commit or stash pending changes before switching to the branch you’ll start from, such as `main`. Click **拉取** (Pull). GitLeaf allows only fast-forward updates, where the local branch can advance directly to the remote version. If both sides have new commits, fetch first and follow your team’s merge or rebase policy.
3. **Develop on a separate branch.** Click the branch name at the top and choose **新建分支** (New branch). Enter a name such as `feature/date-filter`. By default GitLeaf starts at `HEAD`, the current commit, and switches to the new branch. To work on a teammate’s branch, open **分支** (Branches), find the remote branch and choose **检出** (Check out).
4. **Share the work.** Commit, then click **推送** (Push) and verify both ends of the arrow. If the branch has no upstream, the first push links it to a branch of the same name on the remote. If the push step of **提交并推送** (Commit and push) fails, your local commit remains. Resolve the problem and retry just the push. For review, open a pull or merge request on your team’s hosting service.

**Check the address before pushing.** A remote may use different fetch and push addresses. The confirmation shows the push destination. GitLeaf blocks a push to multiple addresses so you can review the configuration with your team.

### Put unfinished work aside

Choose **储藏 → 储藏当前修改** (Stashes → Stash current changes) and enter a description. New untracked files are included by default. Ignored files stay in place. When you return to your original branch, choose **恢复并保留储藏** (Apply and keep stash). Review the restored files and check the staging area again. **恢复并移除储藏** (Pop) removes the entry after a successful restore.

### Merge branches and resolve conflicts

The current branch receives the merge. In the practice project, commit or stash remaining edits, switch to `main`, then open **分支** and click **合并** (Merge) on the `feature/dashboard` row. Verify the source before confirming. **变基** (Rebase) replays the current branch’s commits on a new base. Use it only for commits you haven’t shared.

1. In **工作区**, open a conflicted file and select **解决冲突 → 逐段选择并编辑合并结果** (Resolve conflict → Edit the merge block by block).
2. For each block, pick **采用此段** (Use this block) or **同时保留** (Keep both). Edit the result as needed, then click **保存并暂存** (Save and stage). If you use an external editor, remove conflict markers and save first, then choose **已在编辑器中处理，标记为已解决** (Mark as resolved).
3. **Choosing one side for the entire file replaces the other side’s content.** During a rebase, `ours` refers to the new base side and `theirs` to the commit being replayed. Check the preview.
4. Once all files are resolved, review the staging area, run your project’s tests and use the banner’s continue button, such as **继续合并** (Continue merge). **中止** (Abort) may discard conflict resolution edits. Where available, **跳过** (Skip) drops the current commit’s changes.

## Inspect history and undo mistakes

Use **提交历史** to search commit messages. Select a commit to see changes relative to its first parent. Right-click a file and choose **查看文件历史** (File history) to focus on that path. **版本对比** (Compare versions) compares two committed snapshots by branch, tag or commit ID.

| Situation | Action and effect |
| --- | --- |
| You checked the wrong file | Uncheck it. Your working files keep their edits. |
| You want to discard local edits to one file | Right-click a tracked file and choose **放弃未暂存的修改** (Discard unstaged changes). This replaces it with the staged version. Git usually can’t recover the lost edits. |
| You need to change the most recent local commit | Open the dropdown by **提交** and choose **修改上一次提交** (Amend last commit). This also includes staged changes and creates a new commit ID. |
| The team already has a bad commit | In history, choose **the commit that caused the problem** and click **撤销这次提交** (Revert). Review and push the new commit that reverses its changes. |
| You need to redo unpublished commits | In history, choose **the version you want to return to** and click **回退到此版本** (Reset to this version). Choose the mode below. |

Reset moves the current branch. GitLeaf first creates a `gitleaf-backup/…` branch to preserve the previous commit history. Save uncommitted work separately.

| Reset mode | What happens |
| --- | --- |
| `soft` · 保留修改并暂存 | Keeps the staging area and working tree. Useful for redoing the last few commits. |
| `mixed` · 保留修改，取消暂存 | Resets the staging area to the target version and keeps working files. Unstage or stash any staged changes first. |
| `hard` · 工作区也恢复到目标版本 | Resets both the staging area and working tree to the target version. Requires a clean working tree and typing `RESET` to confirm. |

To recover an earlier commit, look for the backup in **分支**. Another option is **… → 操作记录与恢复** (Recent actions and recovery). Find the desired commit among recent `HEAD` movements. Open its details and choose **… → 从此版本新建分支** (Create branch from this version). Review that branch before merging anything.

### Other useful actions

- The commit details menu **…** offers **拣选到当前分支** (Cherry-pick onto current branch) and **新建标签** (New tag). Cherry-picking applies the selected changes as a new commit on the current branch.
- The **分支** page lets you rename local branches, delete other local branches already merged into the current branch, and push individual tags. Deleting a local branch or tag leaves the remote copy intact.
- For submodule management, interactive rebase or `git bisect`, choose **… → 在终端打开项目** (Open project in terminal) and use system Git. Refresh GitLeaf when you return.

## Troubleshooting

- **Preview unavailable.** Source browsing supports regular UTF-8 text files up to 2 MiB and doesn’t follow symbolic links. Diffs allow up to 1 MiB per side, 20,000 lines in total and 32,768 characters per line. The conflict editor accepts regular UTF-8 text up to 512 KiB. Use an external editor for larger files.
- **Repository state changed.** Pause any Git operations in other tools. Refresh, then verify the files, branch and staging area before trying again.
- **Authentication failed.** Check the remote URL, repository permissions and credentials used by system Git. If a prompt requires input, authenticate in a terminal before returning to GitLeaf.
