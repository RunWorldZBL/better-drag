# 版本记录

## 1.1.0-dev.1（本地预览）

- **浏览器脚本迁移**　新版主包不再包含 `dist/`，也不再声明 UNPKG 和 jsDelivr 的默认脚本。使用构建工具的项目继续从 `better-drag` 或对应子路径导入。直接使用脚本的项目请到 [GitHub 下载目录](../browser/README.md) 选择一份同名文件，核对 `SHA256SUMS` 并自行托管。原先使用脚本标签的项目可以继续访问全局变量 `BetterDrag`。若静态文件路径不变，页面无需改动。
- 保留 13 个模块入口、类型声明、许可和精简双语说明。构建时保持模块边界与标识符名称，对 npm 归档使用 Zopfli 压缩。安装和运行无需安装压缩工具。
- 预览包为 `better-drag-1.1.0-dev.1.tgz`，尚未发布到 npm。回退可使用 1.1.0-dev.0 的归档与同版锁文件，或继续使用稳定版 1.0.0。

## 1.1.0-dev.0（本地预览）

- 新增可选的 `better-drag/vue`，公开 `useDrag`、`vDrag`、`useDragEffect` 和 `DragOptionsSource`。Vue 由应用提供。其他入口及独立浏览器脚本不引入 Vue。
- 从之前的独立适配器预览迁移时，删除独立依赖，安装同一份主包，将导入改为 `better-drag/vue`。见[接入方式](frameworks.md)。此版本未发布到 npm。

## 1.0.0

首个稳定版本。使用 `npm install better-drag` 安装。需要固定版本时使用 `npm install better-drag@1.0.0`。使用开发压缩包的应用可移除旧的本地依赖引用，安装正式包，再提交最新依赖锁。原有导入、选项、样式和默认手感不变。

- 12 个入口覆盖核心、Web、React、React Native、手势、排序、异步预览和调试。核心保持零运行时依赖，React 与 React Native 为各自适配器的可选同级依赖。
- 此版沿用 [dev.4 的代码](https://github.com/RunWorldZBL/better-drag/commit/bbc750a49a5e5b1abfa0b5c9f56e50921c086c50)。[实测](performance.md)仍按 dev.3 和 dev.4 标注，避免把历史测量误解为新一轮提速。完整站保留历史归档。
- [验收范围](verification.md)说明了模拟器、设备和语言审核的边界。发布前的项目验收记录见 [#45](https://github.com/RunWorldZBL/better-drag/issues/45)。

## 1.0.0-dev.4

这是一次开发预览。源码已公开，原始安装包和测试记录继续保留。替换本地压缩包并重新安装即可沿用现有调用。公开参数、惯性和默认手感保持不变。回退时选择 dev.3 的归档及配套工件。

- [#66](https://github.com/RunWorldZBL/better-drag/issues/66) 将 `gestures()` 的移动、松手和指针取消按触点分发。每次派发开始时固定接收者，跳过已取消或销毁的触点。若在 A 的结束回调里让 B 按下，旧事件不会结束新会话，即使新旧触点编号相同。B 可继续移动，下一次独立的松手或取消仍会生效。不要依赖应用穿插注册的同阶段窗口监听器与绑定之间的相对位置，也不要依赖文档隐藏监听器和手势取消回调的先后关系。见[顺序说明](gestures.md#web-移动事件顺序)。
- [#68](https://github.com/RunWorldZBL/better-drag/issues/68) 使用 dev.3 与 dev.4 的同环境对照，单列松手、创建和销毁。历史 dev.2 与 dev.3 的比较可查[原版说明](https://github.com/RunWorldZBL/better-drag/blob/d137f3b7ad88811d8c305665723cc8940c6c00f7/docs/performance.md)。

## 1.0.0-dev.3

本次私有预览针对大量空闲手势绑定与长列表排序优化。接口、默认移动方向、阈值与物理参数保持不变。迁移时替换压缩包并重新安装。需要回退时使用原 dev.2 的文档和匹配工件。

- [#54](https://github.com/RunWorldZBL/better-drag/issues/54) 相同文档中的 `gestures()` 只向活动触点分发移动。库内嵌套绑定按创建顺序执行，保留原生回调边界。应用穿插注册的 `window` 捕获阶段监听与不同绑定之间的相对位置可能改变。需要优先截获时，先于首个绑定注册或使用 `accept`。详见[事件顺序](https://github.com/RunWorldZBL/better-drag/blob/d137f3b7ad88811d8c305665723cc8940c6c00f7/docs/gestures.md#web-移动事件顺序)。
- [#55](https://github.com/RunWorldZBL/better-drag/issues/55) 排序时按需读取行位置，保留动态布局检查。默认标记在合适时复用，自定义插入函数仍接收整份位置快照。接收回调更改间隙后重新校验范围和树层级。长列表可结合[虚拟窗口](https://github.com/RunWorldZBL/better-drag/blob/d137f3b7ad88811d8c305665723cc8940c6c00f7/docs/dnd.md#state-and-virtual-windows)。
- 测量方法见[规模对照](https://github.com/RunWorldZBL/better-drag/blob/d137f3b7ad88811d8c305665723cc8940c6c00f7/docs/performance-scale.md)、[主屏刷新与输入](https://github.com/RunWorldZBL/better-drag/blob/d137f3b7ad88811d8c305665723cc8940c6c00f7/docs/performance-display.md)及[同任务比较](https://github.com/RunWorldZBL/better-drag/blob/d137f3b7ad88811d8c305665723cc8940c6c00f7/tests/comparisons/README.md)。请用相同场景与版本复测，桌面帧间隔不能代表用户手机的触摸延迟。

## 1.0.0-dev.2

这次私有预览修复了拖动、手势、交接和录制中的边界问题。可从[需求索引](project/traceability.md)查看原实现与验收票。迁移时用新压缩包替换旧依赖并重装，先检查录制工具是否复用目标名称。

- [#2](https://github.com/RunWorldZBL/better-drag/issues/2) 同一拖动暂停后继续时保留原锁轴。新一次拖动重新判断方向。
- [#3](https://github.com/RunWorldZBL/better-drag/issues/3) 录制中接入非空闲会话或复用已解绑名称会抛错。请在按下前绑定，使用新名称或重开录制，以免回放时起点丢失。
- [#4](https://github.com/RunWorldZBL/better-drag/issues/4) 轻点打断回弹后物体回到边界内，保留点击，旧会话不重复结算。
- [#5](https://github.com/RunWorldZBL/better-drag/issues/5) 三指中更换双指配对时，缩放和旋转重新判断局部阈值，累计变换连续。
- [#6](https://github.com/RunWorldZBL/better-drag/issues/6) 空字符串作为取消原因时，接收交接的目标也取消，不再错误提交。
- [#46](https://github.com/RunWorldZBL/better-drag/issues/46) 松手回调中仍可能开始吸附或惯性。等待稳定后再录制，提前停止或中途解绑要检查 `truncated`。旧的解绑函数不能移除后来的新绑定。
- [#47](https://github.com/RunWorldZBL/better-drag/issues/47) 连续交接取消时先分离旧交接，恢复来源并通知双方。任一方的取消回调可以立即开始下一次拖动。
- 增加安装包 MIT 许可、静态 CDN 入口、浏览器 ESM 和合成压力输入的回归验证。物理触控笔需另行实测。

## 1.0.0-dev.1

适用于同屏有多个控件，或长列表里需要保留手指滚动的场景。对应 [Q5、Q13 与 Q33](project/decisions.md)。本次更新保持无参数调用和核心默认行为兼容。

- `sortable`、`draggable` 新增 [`touchHandle`](dnd.md)。传入相对单项的 CSS 选择器，只约束手指拖动和对应的 `touch-action`。鼠标、笔和键盘沿用 `handle`。支持相对行的 `:scope` 选择器、增删把手和原节点上的类名切换，复制、跨列与销毁时恢复临时样式和焦点属性。省略、传 `null` 或空字符串沿用 `handle`。此选项可以替代应用层拦截按下事件和强制覆写内联样式的做法。
- [`flush(key)` 和 `whenIdle(key)`](tools.md) 可以只处理一个对象。松手时立即放行特定键，不提前放行其他控件。已取消但尚未返回的工作仍占并发槽位。省略键保持全队列语义。
- 修复连续同步失败时递归派发可能耗尽调用栈的问题。回归用例按顺序处理 3,000 个错误和一个随后提交的有效请求。按键索引排队任务和等待者，另测 3,000 个键的替换、取消与完成次序。

另附[两小时驻留报告](https://github.com/RunWorldZBL/better-drag/blob/b0c2d2e988724a920f74725a5bc682a4494a9f49/docs/performance.md#两小时驻留)，包含对照页、采样原始值和卸载结果。该负载覆盖核心、Web 和手势，未测排序、投放或异步预览。

升级时同时更换项目中的安装包和依赖版本，重新安装。保留原行为无需修改调用。要启用触摸专用把手，先在行内提供相应元素，并给列表保留原生滚动的空间。对需要立即刷新的控件，为每个交互对象使用稳定的队列键。

## 1.0.0-dev.0

[首个私有预览](https://github.com/RunWorldZBL/better-drag/commit/e9de5e3e24c738f82e666486d730239143822b6f) 同时提供无样式拖动、手势组合与变换、投放排序、异步预览、本地调试、Web、React 与 React Native 接入。对应[站点源码](https://github.com/RunWorldZBL/better-drag-docs/commit/08749a2d8dca231b57e38dd13ac60127fbee452c)。正式版本和公开发布另行决定。
