# Better Drag 项目索引

**当前阶段**　首个稳定版本为 [better-drag@1.0.0](https://www.npmjs.com/package/better-drag/v/1.0.0)。库和官网源码以 MIT 许可开放。查看[安装与快速开始](../../README.zh-CN.md#快速开始)、[版本记录](../changes.md)和[验证范围](../verification.md)。

| 要解决的问题 | 入口 |
| --- | --- |
| 按需求查实现、工单和验收结果 | [需求索引](traceability.md) · [本仓主规格](https://github.com/RunWorldZBL/better-drag/issues/1) · [维护者看板（需权限）](https://github.com/users/RunWorldZBL/projects/4/views/2) |
| 为什么是通用库，哪些场景必须覆盖 | [Q1–Q43 产品决定](decisions.md) |
| 有哪些先例，哪些早期建议已修订 | [调研和场景](research.md) |
| 模块如何协作，哪些选择尚待实测 | [架构设计](../architecture.md) 与 [决策记录](../adr/) |
| 开发顺序和验收证据 | [工程计划](plan.md) |
| 两仓如何核对版本和示例 | [跨仓约定](../integration.md) 与 [官网仓](https://github.com/RunWorldZBL/better-drag-docs) |
| 如何运行工具、接单和复验 | [环境](../environment.md) 与 [工作流](../agents/workflow.md) |

## 不要丢失的决定

- 库提供行为。官网自建 UI、托管无样式能力的实例。具体旋钮与游戏摇杆归示例。
- 默认自由移动，松手即停。交接显式开启，连续和分段都要可选。按方向锁定的默认行为不可覆盖自由模式。
- 使用者在自己的 IDE 编辑示例。网站提供可调参数、代码复制、示例下载及版本切换。
- 核心和官网零遥测。正式发布以完整范围和可复现验证为条件。预览期按版本安装已核对的本地包。

新增决定写明时间、原因、替代的旧决定和对应测试。新开发者从此页即可开工。
