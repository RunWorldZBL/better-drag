# 私有开发预览验收

2026-12-27 · [产品决定](project/decisions.md) · [两仓约定](integration.md) · [独立评审](review.md)

## dev.3 规模与刷新率

使用相同轨迹比较 dev.2 的 `70fe998` 与 dev.3 的 `12e0568`。见[实测表与方法](performance.md)和[回归检查](performance-gates.md)。测试还核对了重入、嵌套微任务边界、动态顺序、样式过渡、自定义插入与异步取消。浏览器结果仅涵盖已执行的工作负载，绑定之间插入的同阶段窗口监听器请查看[顺序说明](gestures.md#web-移动事件顺序)。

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
./tools/dev check:all
```

检查需要仓库固定的 Node、pnpm 和 Chrome。第一次安装需要访问依赖源。复验正式样本需有包含受测提交的 Git 历史。打包后空白项目从本地压缩包离线安装。`.artifacts/artifact.json` 给出构建对应的提交、工作树标记、压缩包摘要，以及按各入口独立打包后的字节数。`publish.json` 的版本和两个 README 中的安装命令必须一致。

| 范围 | 复验 | 观察结果 |
| --- | --- | --- |
| 逻辑与类型 | `./tools/dev typecheck`、`./tools/dev test` | 核心在无 DOM、无 Node 全局类型环境编译。覆盖阈值、轨迹、手势竞争、重入、受控回传、物理、树、虚拟索引、录制及预览过期。 |
| Web 与 React | `node --test --test-concurrency=1 tools/test-web.mjs tools/test-react.mjs` | Chrome 中验证连续和分段交接、按键、取消、动画、卸载、动态组、插件清理、Strict Mode 与重渲染。 |
| 多指、几何与投放 | `node tools/test-gestures.mjs`、`node tools/test-dnd.mjs` | 真实浏览器里的鼠标、键盘、模拟触摸和定向合成事件。覆盖独立触点中断、旋转、树和网格、复制、多选、虚拟窗口、文件及异步否决。 |
| 可安装包 | `./tools/dev build`、`./tools/dev test:package` | 在空项目中使用 npm 默认的 peer 解析，确认只安装 Better Drag。验证 SHA-256、12 个模块入口、两份独立浏览器脚本、NodeNext、框架类型、文档代码与 Tree Shaking。每个入口独立执行[体积预算](../tools/size-budget.mjs)。 |
| 原生 | [原生操作手册](native.md) | iOS 27 与 Android API 34 专用模拟器运行离线应用，覆盖拖动、复位、双指缩放与旋转。Android 另测先单指再加指。 |
| 性能 | [环境与指标](performance.md)、[样本](../reports/performance.json) | 三引擎无头检查、60/120 Hz 逻辑回放和 60/120/144 Hz 前台实屏对照分开记录。短期 15,000 次创建销毁与[两小时驻留](../reports/soak.json)分开测量。长测 240 轮，逐项复算 25 个样本，监听器与节点净增均为 0。 |

体积上限使用独立的 minify + gzip 结果。开发预览基线留出约 15%–30% 的调整空间，小入口按 512 字节向上取档。各包共享代码，体积不能相加。

## 边界

[真机与辅助输入验收单](device-acceptance.md)列出固定版本的入口、操作和待采集证据。

- 触控板通过浏览器 Pointer、Wheel 等事件接入，触控笔保留设备类型和压力。桌面已单独实测 120 Hz。手机刷新节奏、触控板与压感笔手感、VoiceOver 和 TalkBack 朗读仍需人工验收。
- Web 的两段式与连续交接在受控表面之间验证。浏览器和原生滚动容器保留接管权。iOS 的持续单指后加指仍需补实机验证。
- 模拟器和无头浏览器的通过只适用于各自环境。开发包、基准、模板和本地站点均不表示公共发布或远程 CI 通过。
