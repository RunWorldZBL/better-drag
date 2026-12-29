# 发布验收

## 1.1.0-dev.1 预览

用 `./tools/dev check:all` 复验[主包](../tools/test-package.ts)和[预算](../tools/size-budget.ts)。核对主包下载大小、模块和类型声明、零运行时依赖、React 和 Vue 按需打包、[浏览器下载文件](../browser/README.md)的摘要与脱网挂载。保留历史版本的原始性能报告。压缩包、开发者解压后的文件总大小和单个入口编译后的 gzip 各自衡量不同的成本。

## 1.1.0-dev.0 预览

运行 `./tools/dev check:all`。空项目安装仅包含主包。复验 Vue 的可选同级依赖、服务端渲染、手势挂载和清理，以及其他框架的安装与交互。已有报告保留 dev.4 实测版本和原始数据。

2026-12-27 · [产品决定](project/decisions.md) · [两仓约定](integration.md) · [独立评审](review.md)

## 1.0.0 首发

维护者已确认 Q1–Q43 的验收范围。设备、手势、可访问性和翻译方面的未覆盖项已在对应工单中说明。保留后文各版实际测量的时间、设备和结果。没有把未执行的硬件测试和人工语言审校计为实测通过。

正式版复用 dev.4 的运行时代码。版本包需逐文件核对 JavaScript、类型声明、浏览器构建与 LICENSE。允许的差异仅限中英文 README，以及 package.json 的 `version` 和 `homepage`。发布后从公共注册表取回 tarball，比对摘要，在隔离项目直接安装并验证导入。详细流程见[交付约定](integration.md)。

## 1.0.0 发布后的框架接入

首发包与历史测量仍按原始版本保留。框架接入更新只改主包内的两份 README 和发现元数据，见[交付约定](integration.md)与[实测矩阵](frameworks.md)。复验时比较两个工作树的 `.artifacts/package` 和 `.artifacts/artifact.json` 内的 `sizes`，确认脚本、声明、许可与每个入口体积一致。

## dev.4 松手和重新按下

[候选 26f545c](https://github.com/RunWorldZBL/better-drag/commit/26f545c4ae2a96da646c486cb78a448e5ad3a916) 与已经交付的 dev.3 比较。[复测结果](performance.md)包含松手、移动、创建、销毁、三档实体显示器、同任务对照、三引擎和连续驻留。复核[样本和源码](performance-gates.md)时还需查看[未通过的早期测量](performance-evidence/README.md)。

[浏览器回归](../tests/gesture-browser/reentry.ts)覆盖前一个手势结束时在回调里重新按下、同一编号独立结束、原生回调间的微任务、捕获转移、取消、销毁与传播截断。按[三引擎复验命令](environment.md#手势的跨浏览器复验)在 Chrome、Firefox 和 WebKit 各运行 14 组，全部通过。额外保留 500 个已派发的移动事件，移除绑定后检查脱离页面的目标。开发中的首个实现多留 500 个节点，原 dev.3 和本次最终实现均无增长。复核三轮各 10,000 个绑定的清理，监听器数量回到基线。这些特定试验不能排除其他内存问题。

### dev.4 原生模拟器

按[原生测试步骤](native.md)核对上述提交导出的源码。React Native 0.89.1、React 19.3.0、Node 24.21.0，工作区和模板类型检查、6 项控制器测试及 4 项组件测试通过。两端使用包含 JavaScript 的 Release 构建。

- iPhone 17 模拟器、iOS 27.0、arm64。3 项 XCUITest 通过，拖动、复位、独立捏合与旋转均有响应。两指同时按下时记录到 3.13 倍、顺时针 34°。
- Android API 34、arm64、1080 × 2400。普通版和探针版都验证了拖动、回读和复位。先单指拖动再加第二指时记录到 1.70 倍、顺时针 28°。
- 两端都记录了 start、update、end。没有用模拟器代替真机手感、iOS 单指先拖后加指、压感笔或实际读屏验收。

## dev.3 规模与刷新率

使用相同轨迹比较 dev.2 的 `70fe998` 与 dev.3 的 `12e0568`。见[当时的实测表与方法](https://github.com/RunWorldZBL/better-drag/blob/d137f3b7ad88811d8c305665723cc8940c6c00f7/docs/performance.md)和[回归检查](https://github.com/RunWorldZBL/better-drag/blob/d137f3b7ad88811d8c305665723cc8940c6c00f7/docs/performance-gates.md)。测试还核对了重入、嵌套微任务边界、动态顺序、样式过渡、自定义插入与异步取消。浏览器结果仅涵盖已执行的工作负载，绑定之间插入的同阶段窗口监听器请查看[当时的顺序说明](https://github.com/RunWorldZBL/better-drag/blob/d137f3b7ad88811d8c305665723cc8940c6c00f7/docs/gestures.md#web-移动事件顺序)。

### dev.3 原生模拟器

React Native 0.89.1 和 React 19.3.0。使用 [5b030b2](https://github.com/RunWorldZBL/better-drag/commit/5b030b27b08754dbd0fcc6fa9f3f63bd5e957ecd) 的源码副本，库模块、示例和原生测试与受测提交 12e0568 相同。按[操作步骤](native.md)执行两套类型检查、6 项控制器测试和 4 项 Jest 组件测试。两端都用自带 JavaScript 的 Release 构建。

- iPhone 17 模拟器、iOS 27.0、Xcode 27.3。3 个 XCUITest 通过，覆盖拖动复位、独立捏合与旋转。两个触点同时落下时，变换探针报告放大 3.13 倍、顺时针旋转 34°。
- Android API 34，arm64、1080 × 2400。常规版和探针版都能拖动、读回位置并复位。先单指平移再加第二指时，放大 1.70 倍、顺时针旋转 28°。
- 两端的变换事件均含 start、update 和 end。与输入触点对照，缩放差小于 0.01、角度差小于 1°。不从模拟器推断真实触摸手感、读屏或手机性能。

## dev.2 回归记录

[需求与工单](project/traceability.md)按原始需求定位证据。[dev.2 变更](changes.md)列出各项修复。Node 24.21.0 在 macOS arm64 上复核暂停恢复、越界轻点、交接取消、录制重名、松手回调重入、旧解绑函数、取消后立即再按下和三触点换指。测试中故意改坏许可、CDN 路径或浏览器模块，打包检查逐个拒绝错误副本。公开 npm 和 CDN 未访问。

dev.2 时在相同核心、手势和原生模块上运行原生模板类型检查、Jest 与模拟器。Android API 34 的测试输入先拖再加指，并更换指对。换指后的局部 1.60 倍和 180° 对应累计 2.24 倍和 270°。iOS 27 模拟器测试同时落下两指。Android 模拟器没有提供压力值，数值透传仅以合成 Web 与原生输入验证。

## 在干净检出中复验

```sh
./tools/dev install --frozen-lockfile
./tools/dev exec npm ci --prefix tests/comparisons --ignore-scripts --no-audit --no-fund
./tools/dev check:all
```

检查需要仓库固定的 Node、pnpm 和 Chrome。第一次安装需要访问依赖源。复验正式样本需有包含受测提交的 Git 历史。打包后空白项目从本地压缩包离线安装。`.artifacts/artifact.json` 给出构建对应的提交、工作树标记、压缩包摘要，以及按各入口独立打包后的字节数。`publish.json` 的版本和两个 README 中的安装命令必须一致。

| 范围 | 复验 | 观察结果 |
| --- | --- | --- |
| 逻辑与类型 | `./tools/dev typecheck`、`./tools/dev test` | 核心在无 DOM、无 Node 全局类型环境编译。覆盖阈值、轨迹、手势竞争、重入、受控回传、物理、树、虚拟索引、录制及预览过期。 |
| Web 与 React | `node --test --test-concurrency=1 tools/test-web.ts tools/test-react.ts` | Chrome 中验证连续和分段交接、按键、取消、动画、卸载、动态组、插件清理、Strict Mode 与重渲染。 |
| 多指、几何与投放 | `node tools/test-gestures.ts`、`node tools/test-dnd.ts` | 真实浏览器里的鼠标、键盘、模拟触摸和定向合成事件。覆盖独立触点中断、旋转、树和网格、复制、多选、虚拟窗口、文件及异步否决。 |
| 可安装包 | `./tools/dev build`、`./tools/dev test:package` | 在空项目中使用 npm 默认的 peer 解析，确认只安装 Better Drag。验证 SHA-256、13 个模块入口、四份独立浏览器文件（基础与完整版各提供全局脚本和 ES 模块）、NodeNext、框架类型、文档代码与 Tree Shaking。每个入口独立执行[体积预算](../tools/size-budget.ts)。 |
| 原生 | [原生操作手册](native.md) | iOS 27 与 Android API 34 专用模拟器运行离线应用，覆盖拖动、复位、双指缩放与旋转。Android 另测先单指再加指。 |
| 性能 | [环境与指标](performance.md)、[样本](../reports/performance.json) | 三引擎无头检查、60/120 Hz 逻辑回放和 60/120/144 Hz 前台实屏对照分开记录。短期 15,000 次创建销毁与[两小时驻留](../reports/soak.json)分开测量。长测 240 轮，逐项复算 25 个样本，监听器与节点净增均为 0。 |

每个入口单独压缩并计算 gzip 字节数。最初定预算时预留了约 15%–30% 的空间，小入口按 512 字节向上取档。各入口共享代码，体积不能相加。dev.4 的手势入口占 6,655 B，距原上限仅 1 B，后续变更应特别注意[体积检查](../tools/size-budget.ts)。

## 边界

[真机与辅助输入验收单](device-acceptance.md)列出固定版本的入口、操作和待采集证据。

- 触控板通过浏览器 Pointer、Wheel 等事件接入，触控笔保留设备类型和压力。桌面主屏已实测 60、120、144 Hz，结束后恢复至 144 Hz。手机刷新节奏、触控板与压感笔手感、VoiceOver 和 TalkBack 朗读仍需人工验收。
- Web 的两段式与连续交接在受控表面之间验证。浏览器和原生滚动容器保留接管权。iOS 的持续单指后加指仍需补实机验证。
- 模拟器和无头浏览器的通过只适用于各自环境。开发包、基准、模板和本地站点均不表示公共发布或远程 CI 通过。
