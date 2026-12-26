# 商业集成 · Commercial use

GitLeaf 采用 [MIT 许可](../LICENSE)。个人和企业可以在内部使用、修改、集成或销售副本，也可以围绕它提供收费的部署、培训和技术支持。其他人同样享有这些权利。公开版本不附带服务等级协议。

GitLeaf is available under the [MIT license](../LICENSE). Individuals and companies can use, modify, integrate and sell copies, and offer paid deployment, training or support. Other recipients have the same rights. This repository does not include a support contract.

## 分发清单 · Distribution checklist

| Component | What to include | 分发时保留 |
| --- | --- | --- |
| GitLeaf | [Copyright and MIT notice](../LICENSE) in copies or substantial portions | 版权及完整 MIT 许可声明 |
| Lucide icon paths | [Lucide notice](../LICENSE-lucide) | 图标授权声明 |
| Bundled Node.js | Matching Node.js license and dependency notices in `runtime/LICENSE-node` on Windows or `Contents/Resources/LICENSE-node` on Mac | 随包提供的运行时及其依赖授权文件 |

Git and the browser are supplied by the user’s system. If you add other components to a distribution, review their own terms. If you ship a modified product, identify your distributor, explain your changes and sign your own binaries.

Git 和浏览器由用户的系统提供。另行打包其他软件时，请独立核对其授权条件。发布定制版时，建议注明发行方和变更内容，并自行完成二进制签名。

## 团队部署 · Team deployment

1. Start with a practice repository and test a typical review, push and recovery task. 用练习仓库验证审查、推送和恢复流程。
2. Decide who will update Node.js. Managed desktops can choose the lightweight version. 管理员统一维护 Node.js 的环境可用轻量版，完整版请随应用更新运行时。
3. Review [local data and trust boundaries](../SECURITY.md). Check your Git identity, hooks, credentials and approved remotes before opening company code. 导入公司项目之前先核对身份、钩子、凭据和远端。
4. For public integration requests, [describe the workflow](https://github.com/GoJerry/GitLeaf/issues/new/choose) with a synthetic example. 请使用虚构示例提出公开需求，避免披露客户资料、合同、内部地址或代码。
