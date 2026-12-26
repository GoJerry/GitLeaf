# GitLeaf mirror maintenance

GitHub is the source of truth for [GitLeaf](https://github.com/GoJerry/GitLeaf). This optional job updates Git branches and tags on GitLab.com. Releases, installers, issues, pull requests and stars stay on GitHub. The desktop application never runs the job.

## GitLab.com setup

1. In a new project, [import a repository by URL](https://docs.gitlab.com/user/project/import/repo_by_url/) from `https://github.com/GoJerry/GitLeaf.git`. Confirm the public project belongs to your namespace and that `main` matches GitHub. Use a dedicated project with no other writers.
2. Under **Settings → CI/CD → General pipelines**, set the [CI/CD configuration file](https://docs.gitlab.com/ci/pipelines/settings/) to the raw URL of a reviewed commit, replacing `COMMIT` with its full GitHub SHA. Pinning the job keeps changes to the mirrored files from changing the executable configuration.

   `https://raw.githubusercontent.com/GoJerry/GitLeaf/COMMIT/.gitlab/mirror.yml`

3. Allow [Git pushes using job tokens](https://docs.gitlab.com/ci/jobs/ci_job_token/#allow-git-push-requests-to-your-project-repository) for this project only. Keep cross-project pushes disabled. Use the owner account for the schedule and confirm it can update protected `main`. The job uses the short-lived project job credential. No personal access token belongs in CI variables.
4. Create a [pipeline schedule](https://docs.gitlab.com/ci/pipelines/schedules/) for `main` at `17 * * * *` UTC. Run it once and check **Build → Pipelines**. A runner and available compute time are required. The job also supports a manual pipeline on `main`.
5. Verify the next GitHub update with `git ls-remote --refs <repository-url> 'refs/heads/*' 'refs/tags/*'` on each repository. Compare object IDs, including annotated tag IDs.

The job skips object transfer when refs already match. A divergent branch or rewritten tag blocks the whole push. Deletions are never propagated. Review those cases manually before changing any GitLab refs. To stop the job, pause the schedule and disable job-token pushes.

## 维护说明

GitHub 是主仓库。镜像只同步 Git 分支与标签，安装包、议题、拉取请求和 Star 保留在 GitHub。任务按上述设置每小时第 17 分钟检查一次，使用本项目短期凭据，占用 GitLab CI 运行额度。首次运行后应对比两端分支和标签的对象 ID。

脚本不会强推或删除引用。如果两端历史分叉或标签被改写，整次推送会停止，需要维护者核对。更新同步配置时，先审阅脚本，再把 GitLab 的 CI/CD 配置地址切换到新提交的完整 SHA。停用时暂停计划，并关闭任务令牌推送权限。
