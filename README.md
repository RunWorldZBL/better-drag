[![Better Drag · 按下，甩开。让界面飞起来。](docs/brand/readme-zh.png)](https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/)

<p align="center">
  <a href="https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/examples/">🚀 <strong>在线试玩</strong></a> &nbsp; · &nbsp;
  <a href="#快速开始">快速开始</a> &nbsp; · &nbsp;
  <a href="https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/api/">API 参考</a> &nbsp; · &nbsp;
  <a href="https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/performance/">性能实测</a> &nbsp; · &nbsp;
  <a href="README.en.md">English</a>
</p>

**谁说网页里的东西就得乖乖待在原地？** 把方块一把甩出去，趁它还在滑行，半路截住。换到海报，双指一捏、一转，缩放和角度就跟着手指走。

Better Drag 是无样式、框架无关的拖拽与手势库。JavaScript 和 TypeScript 都能直接用 `drag(tile)`。**核心仅 5,310 B gzip，零运行时依赖，零遥测**。[MIT 许可](LICENSE)。

[![惯性滑行、网格吸附、双指缩放与旋转。点击试玩。](docs/brand/showcase-zh.gif)](https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/examples/)

<p align="center">
  <a href="https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/lab/inertia/">01　惯性滑行</a> &nbsp; · &nbsp;
  <a href="https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/lab/snap/">02　网格吸附</a> &nbsp; · &nbsp;
  <a href="https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/lab/transform/">03　双指变换</a>
</p>

## 一万个把手，一次松手，P95 仅 0.2 毫秒

[![一万个绑定中仅一个活动，松手 P95 从 11.1 ms 降至 0.2 ms。](docs/brand/release-zh.png)](https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/performance/#compare)

**1.0.0 沿用 dev.4 的运行时。** 同一台 Mac、Chrome 159，绑定 10,000 个平移手势，每次拖一个。dev.3 和 dev.4 各测 80 次。`pointerup` 同步处理 P95 从 **11.1 ms 降至 0.2 ms**，减少 **98.2%**。单绑定均为 0.2 ms。计时到冒泡结束，排队、惯性和显示另计。

[切换规模和百分位](https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/performance/#compare) · [看完整报告和取舍](docs/performance.md) · [复算原始样本](reports/release-cost.json)

## 快速开始

[框架接入与实测版本](docs/frameworks.md) · Vue 3、React、Angular、Svelte、SolidJS 和 React Native

[TypeScript](https://github.com/RunWorldZBL/better-drag/tree/main/examples/starters/typescript) · [React](https://github.com/RunWorldZBL/better-drag/tree/main/examples/starters/react) · [下载这两个项目](https://github.com/RunWorldZBL/better-drag/releases/tag/v1.0.0)

面板到顶后，对比[连续交接](https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/lab/nested/?distance=90&handoff=continuous)和[松手再拖](https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/lab/nested/?distance=90&handoff=discrete)。

```sh
npm install better-drag
```

[npm 1.0.0](https://www.npmjs.com/package/better-drag/v/1.0.0) · 需要离线安装时，在联网环境运行 `npm pack better-drag@1.0.0`，将压缩包复制到应用目录，再运行 `npm install ./better-drag-1.0.0.tgz`。

**Vue 3 预览** · 在源码仓运行 `./tools/dev build`，从 `.artifacts` 复制主包到项目中，执行 `npm install ./better-drag-1.1.0-dev.1.tgz`。此预览为 Vue 3.5 及以上的 3.x 版本提供 `better-drag/vue`。上方 npm 稳定版仍可在 Vue 中直接使用 Web API。

```ts
import { drag } from 'better-drag'

const tile = document.createElement('button')
tile.textContent = '拖动我'
document.body.append(tile)
const control = drag(tile)

// 移除元素前调用 control.destroy()
```

默认支持横向、纵向、斜向和任意转向，松手即停。聚焦后可以用方向键移动，按住 Shift 加大步长，Escape 取消。轻微移动仍可点击。激活拖动后即使回到原点，也会抑制随后的点击。

### 给它一点物理感

```ts
control.updateOptions({
  bounds: 'parent',
  inertia: { friction: 6, maxSpeed: 2400 },
  snap: { grid: 16, threshold: 8 },
  bounce: true,
  onSettled(event) {
    if (event.commit) console.log(event.position)
  },
})
```

用 `onRelease` 响应松手，用 `onSettled` 收取最终位置。取消事件单独给出原因，恢复策略可改。面板和列表之间可以显式开启连续交接，也可以用 `handoff.mode` 要求用户松开再拖。详见 [Web 与 React 接入](docs/web.md)。

## 长列表里同时保留滑动和拖动

```ts
import { sortable } from 'better-drag/dnd'

export function bindTasks(list: HTMLElement) {
  return sortable(list, { touchHandle: '.grip' })
}
```

在每一行放置一个 `.grip`。手指在文字上滑动可以滚动列表，按住把手才会排序。鼠标和键盘仍能操作整行。详见[排序和投放](docs/dnd.md)。

可选的预览队列支持松手时只放行当前控件的任务，其他控件保留自己的等待时间。见[异步示例](docs/tools.md)与[变更记录](docs/changes.md)。

## 还想玩得更野一点？

| 试试这个 | 你可以亲手验证 |
| --- | --- |
| [接力滚动](https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/lab/nested/) | 面板到顶就把剩余位移交给列表，或者松手后再拖第二段。 |
| [跨列看板](https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/lab/board/?gripOnly=true&capacity=6) | 勾选三张卡，拖动六点把手，一次把它们送进另一列。 |
| [照片编辑](https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/lab/photo/) | 拖动照片上的光斑，再滑动两把标尺，分别调整曝光和色温。 |
| [虚拟列表](https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/lab/virtual/) | 让屏幕只画出一小段列表，拖动时位置仍按整个列表计算。 |
| [异步预览](https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/lab/preview/?compareKeys=true&flushOnRelease=true&debounce=500&latency=120) | 松开滑块，A 立即开始处理，B 继续等待防抖计时结束。 |

**[全部 27 个交互示例 →](https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/examples/)**　用手机试手感，改参数，看曲线，把喜欢的那一版代码带走。

<details>
<summary><strong>按需导入 · 预览版 13 个入口，一张表看懂</strong></summary>

| 导入路径 | 用途 |
| --- | --- |
| `better-drag` | Web 绑定和通用拖动核心 |
| `better-drag/core` | 会话、速度、几何、物理预设、约束 |
| `better-drag/web` | 单元素、批量与动态绑定、交接、插件 |
| `better-drag/react` | `useDrag` 和无样式组件 `Draggable` |
| `better-drag/vue` | Vue 3 · `useDrag`, `vDrag`, `useDragEffect` (1.1.0-dev.1) |
| `better-drag/react-native` | [iOS 与 Android 接入](docs/native.md)、触点适配、钩子和组件 |
| `better-drag/gestures` | [手势识别与组合、变换、尺寸和对齐](docs/gestures.md) |
| `better-drag/dnd` | [列表、网格、树、虚拟列表、投放区和文件](docs/dnd.md) |
| `better-drag/gestures/model`、`better-drag/dnd/model` | 不带浏览器绑定的算法 |
| `better-drag/async` | 任务取消、限制并发、仅应用最新预览 |
| `better-drag/devtools` | 本地观察、录制和回放 |
| `better-drag/full` | 浏览器全量入口，框架适配单独导入 |

React、Vue、React Native 由应用按需提供。普通 Web 项目可以直接导入主包。

**直接使用浏览器脚本**　从 [GitHub 浏览器下载](browser/README.md)选择基础或完整版的全局脚本或 ES 模块。保存文件并用同目录的 `SHA256SUMS` 核对后，放入网站静态目录。自 1.1.0-dev.1 起，npm 包不再提供 `dist/` 和默认 CDN 脚本。已发布的 1.0.0 保持原样。

</details>

## 构建与验证

使用 Node.js 24.21.0、pnpm 10.33.1 和 Chrome。参阅[本地环境](docs/environment.md)与[两仓交付](docs/integration.md)。

```sh
./tools/dev install --frozen-lockfile
./tools/dev exec npm ci --prefix tests/comparisons --ignore-scripts --no-audit --no-fund
./tools/dev check:all
```

`.artifacts/` 包含开发安装包、各入口体积、提交号和 SHA-256。检查涵盖类型、算法、浏览器输入、手势、拖放、空白项目安装和按需打包。原生工程、多引擎基准和[两小时驻留测试](tests/performance/soak.md)单独运行。触摸模拟及逻辑采样无法代替真机验证。

## 参与社区

[提问](https://github.com/RunWorldZBL/better-drag/discussions/categories/q-a) · [报告问题](https://github.com/RunWorldZBL/better-drag/issues/new?template=bug.yml) · [推荐作品](https://github.com/RunWorldZBL/better-drag/issues/new?template=showcase.yml) · [贡献指南](https://github.com/RunWorldZBL/better-drag/blob/main/CONTRIBUTING.zh-CN.md)

贡献前请读[词汇表](GLOSSARY.md)、[架构](docs/architecture.md)和[工作流](docs/agents/workflow.md)。在[本仓 Issues](https://github.com/RunWorldZBL/better-drag/issues)跟踪工作。

[发布记录](docs/changes.md) · [产品决定](docs/project/README.md) · [验收索引](docs/project/traceability.md) · [官网源码](https://github.com/RunWorldZBL/better-drag-docs) · [MIT](LICENSE)
