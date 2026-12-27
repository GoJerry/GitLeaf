# 商业集成 · Commercial use

GitLeaf 采用 [MIT 许可](../LICENSE)。个人和企业可以在内部使用、修改、集成或销售副本，也可以围绕它提供收费的部署、培训和技术支持。其他人同样享有这些权利。公开版本不附带服务等级协议。

GitLeaf is available under the [MIT license](../LICENSE). Individuals and companies can use, modify, integrate and sell copies, and offer paid deployment, training or support. Other recipients have the same rights. This repository does not include a support contract.

## 官方付费服务 · Optional paid services

是否购买服务不影响 MIT 许可授予的商用、修改和分发权利。我们会在开始工作前与团队约定交付内容、支持版本、响应时间和费用。

Buying services is optional. Your MIT rights stay the same. We agree on deliverables, supported versions, response times and fees before starting work.

| 服务 · Service | Example deliverables | 交付示例 |
| --- | --- | --- |
| 部署协助 · Deployment | Pilot on Windows or macOS, installation checks and rollback steps | Windows 或 macOS 试点安装、验收清单和回退步骤 |
| 团队实训 · Training | A guided review, push and recovery exercise in a local repository | 在本地练习仓库演练审查、推送与恢复 |
| 技术支持 · Technical support | Reproduction steps using sample data and an upgrade plan | 使用示例数据复现问题，制定升级方案 |

[公开咨询企业服务 · Ask about team services](https://github.com/GoJerry/GitLeaf/issues/new?template=services.yml)

GitHub Issues are public. Use a fictional scenario without contact details, credentials, private code or customer data. 咨询内容公开可见，请用虚构示例描述需求，不要填写联系方式、凭据、内部代码或客户资料。

## 分发清单 · Distribution checklist

| Component | What to include | 分发时保留 |
| --- | --- | --- |
| GitLeaf | [Copyright and MIT notice](../LICENSE) in copies or substantial portions | 版权及完整 MIT 许可声明 |
| Lucide icon paths | [Lucide notice](../LICENSE-lucide) | 图标授权声明 |
| Bundled Node.js | Matching Node.js license and dependency notices in `runtime/LICENSE-node` on Windows or `Contents/Resources/LICENSE-node` on Mac | 随包提供的运行时及其依赖授权文件 |

The 1.3 Windows package includes the WebView2 SDK notices in the executable payload and the portable archive. Retain `LICENSE-WebView2.txt` and `NOTICE-WebView2.txt`. Git and the WebView runtime are installed on the user’s system. If you add other components to a distribution, review their own terms. If you ship a modified product, identify your distributor, explain your changes and sign your own binaries.

1.3 Windows 版分发时保留内嵌的 WebView2 声明以及压缩包中的 `LICENSE-WebView2.txt` 和 `NOTICE-WebView2.txt`。Git 和网页渲染组件由系统环境提供。另行打包其他软件时，请独立核对其授权条件。发布定制版时，建议注明发行方和变更内容，并自行完成二进制签名。

## 团队部署 · Team deployment

1. Start with a practice repository and test a typical review, push and recovery task. 用练习仓库验证审查、推送和恢复流程。
2. Decide who will update Node.js. Managed desktops can choose the lightweight version. 管理员统一维护 Node.js 的环境可用轻量版，完整版请随应用更新运行时。
3. Review [local data and trust boundaries](../SECURITY.md). Check your Git identity, hooks, credentials and approved remotes before opening company code. 导入公司项目之前先核对身份、钩子、凭据和远端。
4. For public integration requests, [describe the workflow](https://github.com/GoJerry/GitLeaf/issues/new/choose) with a synthetic example. 请使用虚构示例提出公开需求，避免披露客户资料、合同、内部地址或代码。
