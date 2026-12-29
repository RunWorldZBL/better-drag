# 库与官网交付约定

## 精简主包与独立浏览器下载

在干净的源码提交上执行 `./tools/dev check`。用同一构建的主包、Vue 起步 ZIP 与官网同步。1.1.0-dev.1 起，npm 仅发布模块、类型、说明和许可。对照上一版检查 13 个入口的构建结果及声明、浏览器单文件和 SHA-256。官网从绑定的库提交生成 [GitHub 下载链接](../browser/README.md)。分别记录主包及独立入口的体积。Vue 适配代码在 `adapters/vue` 单独编译。原始性能报告只适用于其中测量过的代码，未测 Vue。

[库源码](https://github.com/RunWorldZBL/better-drag)与[官网源码](https://github.com/RunWorldZBL/better-drag-docs)均按 MIT 许可开放。[GitHub Pages](https://runworldzbl.github.io/better-drag-site/)由[独立静态仓库](https://github.com/RunWorldZBL/better-drag-site)提供，官网的 [Pages 构建与验收流程](https://github.com/RunWorldZBL/better-drag-docs/blob/main/docs/integration.md#github-pages-公开预览)记录了部署边界。源码公开、站点部署和 npm 正式发版分别记录。

dev.4 的官网仍使用[原始发布候选](https://github.com/RunWorldZBL/better-drag/commit/bbc750a49a5e5b1abfa0b5c9f56e50921c086c50)生成的压缩包。包内的 README 保留开源前的历史措辞。重新构建会把当前提交写入包内文档，摘要会随之变化。复核原件请使用[官网工件清单](https://github.com/RunWorldZBL/better-drag-docs/blob/af3ff83daf217d8944dbb7f00aad2f0eb01d08da/vendor/artifact.json)。

[库](https://github.com/RunWorldZBL/better-drag) 负责运行时、类型、公共导出和变更记录。[官网](https://github.com/RunWorldZBL/better-drag-docs) 负责版本化内容、翻译、示例和下载。每个仓库可以独立安装和自检，不要求 sibling 目录存在。

## 1.0.0 首发

使用 `publish.json` 中的公共包名和版本。根目录是私有工作区，发布对象只能是干净构建产生并经检查的 `.artifacts/better-drag-1.0.0.tgz`。先在空项目验证安装、导出、类型、脚本和 MIT。把 JavaScript、声明、浏览器文件和许可与 dev.4 归档逐字节核对，只允许中英文 README、版本号与项目主页变化。

[实测证据检查](../tools/performance/evidence.ts)要求源包、依赖锁和编译配置与测量提交一致，首发清单只调整版本和主页。后续源码重建还精确核验框架接入说明与检索词（`description`、`keywords`），不改变已发布的 1.0.0 工件。先核实 dev.4 原始标签与提交，再在内存中给同任务校验器提供当前清单版本，校验其余身份和每个样本。原件和摘要不做修改。使用 `./tools/dev exec node tools/performance/evidence.ts` 复核全部六份报告。

在 npm 官方注册表预检 tarball 后发布同一文件。随后核对 `latest`、版本、下载字节及完整性，复验空项目安装，保留发行标签和验收记录。官网从对应的发布检出同步，完整站继续提供 dev.4 和更早版本。

## 第一次发布前

1. 库的公共接口确定后，生成可安装工件、声明和导出清单。记录源提交、版本、入口及工件校验值。用空白消费者验证安装与导入，不依赖开发机的绝对路径。
2. 官网按同一版本验证实际导出、签名、默认值、事件、平台差异和示例。开发预览使用精确的库提交和对应测试工件，不回退到同名的未知 npm 包。
3. 每个公开导出有唯一参考条目，反向检查孤立条目。可复制示例通过类型检查与运行验证。检查语言覆盖、互链及旧地址。原生示例的运行记录需区分模拟器、真机和网页。
4. 两仓交接记录双方提交、受影响的 API、需重建的内容、版本、验收环境及未测项。改动公共行为的工单相互链接。只在用户授权后对外发布、部署或更改仓库可见性。

## 后续版本

正式版本以发布标签与工件为准。根据导出、类型、正文、示例与翻译的依赖关系增量更新。保留旧版依赖和地址，变更 URL 或章节锚点时提供明确重定向。遇到异常先恢复上一份已验证的站点和版本索引，修复后重新验证。旧版文档不能静默指向最新运行时。

本地运行 `./tools/dev check:all`，检查工作树和 `git rev-parse HEAD` 后重新执行 `./tools/dev build`。`.artifacts/artifact.json` 记录版本、源提交、工件哈希和每个入口的独立体积。官网同步时须确认 `dirty` 为假，执行对应版本的接口和下载复验。

构建不发布、不打标签、不部署。`docs/ci/verify.yml` 保留模板。[PR 工作流](../.github/workflows/verify.yml)运行自动检查。远程结果以对应提交的 Actions 运行记录为准。
