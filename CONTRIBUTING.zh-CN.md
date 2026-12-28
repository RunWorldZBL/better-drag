# 参与 Better Drag

[English](CONTRIBUTING.md) · [试用示例](https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/examples/) · [社区问答](https://github.com/RunWorldZBL/better-drag/discussions/categories/q-a)

一次能让别人重现的手势，就是有价值的首次贡献。分享公开示例无需编译整个库。

## 选择入口

| 你想做什么 | 从哪里开始 |
| --- | --- |
| 反馈异常或性能退化 | [报告故障](https://github.com/RunWorldZBL/better-drag/issues/new?template=bug.yml) |
| 提议一种交互或一个缺失选项 | [描述场景](https://github.com/RunWorldZBL/better-drag/issues/new?template=use-case.yml) |
| 展示正在使用 Better Drag 的公开项目 | [推荐作品](https://github.com/RunWorldZBL/better-drag/issues/new?template=showcase.yml) |
| 改进文档、译文、场景指南或示例 | [官网工单](https://github.com/RunWorldZBL/better-drag-docs/issues/new/choose) |
| 咨询接入问题 | [社区问答](https://github.com/RunWorldZBL/better-drag/discussions/categories/q-a) |

**提交前请脱敏。** 移除凭据、内网地址、设备标识、客户信息及无关应用日志。尽量用模拟输入复现。不要在公开工单披露敏感漏洞细节。

### 复现一次手势

1. 打开最接近的[实验室示例](https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/lab/nested/)，调整参数，复制分享链接。在新标签中打开，确认参数能还原。
2. 写明版本、触摸或鼠标等输入方式、系统和浏览器或 React Native 版本。指出问题出现在边界、松手还是取消时。
3. 分开写观察结果和推测。注明真机、模拟器或合成事件，若遇到切换页面、系统中断或窗口重建，也请注明。

例如反馈面板交接时，写出面板高度限制、手指是否离开屏幕，以及拖动前后可见的第一行内容。

### 作品如何收录

请提供可公开访问的 HTTPS 地址、可试用的交互和 Better Drag 的具体用法。提交人应有权授权展示。维护者会先核验链接、版本、署名和许可，再单独提交官网变更。默认仅使用获准的文字、项目链接和可选署名，图片需另行授权。更正或撤下可在原工单提出。投稿会在 GitHub 公开，不会自动进入官网。

## 提交小改动

可以从[适合首次贡献的工单](https://github.com/RunWorldZBL/better-drag/labels/good%20first%20issue)开始，也可以先提议一个明确的小需求。例如补充触摸复现步骤、示例的键盘替代操作或取消拖动的回归测试。新增 API 前请讨论。业务样式由宿主决定，核心保持零运行时依赖和零遥测。

按[开发环境](docs/environment.md)准备 Node 24.21.0 和 pnpm 10.33.1，在仓库根目录运行以下命令。

```sh
./tools/dev install --frozen-lockfile
./tools/dev exec npm ci --prefix tests/comparisons --ignore-scripts --no-audit --no-fund
./tools/dev check
```

改动运行时或浏览器行为时参考[完整检查](README.md#构建与验证)，平台相关工作见[原生验收](docs/native.md)。为行为变化增加针对性测试，需要时覆盖清理、键盘操作与取消。

向 `main` 提交聚焦一个问题的 PR。关联工单，写清用户可观察到的变化、前后结果、验证命令与未测范围。可查[词汇表](GLOSSARY.md)、[架构](docs/architecture.md)和[工作流](docs/agents/workflow.md)。看板和发布步骤由维护者处理。
