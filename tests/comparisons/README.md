# 同一拖动任务的浏览器对照

[库 #57](https://github.com/RunWorldZBL/better-drag/issues/57) 的离线测试。只比较单个元素、单一手势的二维自由拖动。双指缩放是独立的 Better Drag 压力测试。测量不涉及 React、排序、惯性、网络、移动设备或实体屏幕，不能据此给各库排名。

## 复跑

在库仓根目录使用项目指定的 Node、根工作区依赖和已安装的 Chrome。可设置 `CHROME_PATH` 指向本地可执行文件。联网准备阶段只在本目录安装测试包，精确版本、传递依赖、完整性值及 MIT 许可见 [独立锁文件](package-lock.json)。每次测量前按锁文件逐项核查实际安装的名称、版本和许可，包括 @use-gesture/core 和 @interactjs/types。

```sh
./tools/dev exec npm ci --prefix tests/comparisons --ignore-scripts --no-audit --no-fund
./tools/dev exec node --test tests/comparisons/*.test.ts
```

写入 `reports/comparison.json` 会覆盖原有数据。正式测量请先准备[独立工作树](../../docs/performance-gates.md#复验与更新)，按[基线说明](../../docs/performance-scale.md)执行 `./tools/dev exec node tests/comparisons/run.ts --baseline ../bd-baseline --output reports/comparison.json`。以下解包示例只验方法，基线提交号为 null，不能作为正式发布凭证。

候选始终读取当前工作树。下面从已核验的 [dev.3 私有预览](https://github.com/RunWorldZBL/better-drag/commit/d137f3b7ad88811d8c305665723cc8940c6c00f7) 提取对照源码。也可传入独立工作树根目录。只比较当前源码与两个外部库时省略 `--baseline`。添加 `--quick` 可用每组一轮、每轮 12 次移动检查环境。

```sh
trial=$(mktemp -d)
mkdir "$trial/dev3"
git archive d137f3b7ad88811d8c305665723cc8940c6c00f7 publish.json packages/core/src packages/web/src packages/gestures/src | tar -x -C "$trial/dev3"
./tools/dev exec node tests/comparisons/run.ts --baseline "$trial/dev3" --output "$trial/measurements.json"
./tools/dev exec node tests/comparisons/run.ts --baseline "$trial/dev3" --verify "$trial/measurements.json"
```

`--output` 先校验序列化数据，通过后替换指定文件并回读。单独使用 `--verify` 无需启动 Chrome，会按当前工作树复核候选源码、测试脚本、锁文件、预期轨迹、轮换顺序与全部分位数。附上 `--baseline` 时还核对基线源码。源码摘要覆盖 core、web 和 gestures 的 TypeScript 文件。Git 工作树另记 HEAD 作为定位信息，解包目录的 revision 为空。源码摘要相同的两组可用于检查运行波动。

## 失败样本

首个失败会停止后续轮次，进程以非零状态退出。失败报告包含 `status: "failed"`、阶段 `failure.stage` 和错误类型。已经完成的轮次与当前能读取的原始样本都保存在 `runs` 中，不记录异常消息、调用栈或机器路径。构建或启动失败时尚无移动样本。目标不存在时写入指定文件，已有文件时改写到同目录的 `<文件名>.failed-<随机编号>.json`。终端会打印附加后缀。只有 `status: "passed"` 且通过 `--verify` 的完整报告可用于对照。

[可复跑的失败用例](failure.test.ts) 通过临时基线触发两类故障，不修改受测源码。

- 在拖动激活时提前通知松手。即使松手次数为 1、终点为 (240, 120)，`releaseEvents[0].type` 是 `pointermove` 且移动不足 12 点，失败阶段为 `behavior`。
- 在销毁绑定后抛错。失败阶段为 `cleanup`，已完成的双指轮次和当前拖动的 12 点样本、终点均保留，原有输出文件不变。

## 公平性与边界

Vite 在内存中分别构建生产模式脚本。每轮每个实现单独打开无头 Chrome 页面，禁用网络与 Service Worker。页面内容由本地路由直接响应，跨源隔离使计时器精度更高。三种实现都将同样的绝对位移写入 `style.translate`，不启用惯性和轴锁定。起点在 (40, 40)，抬起时目标相对原位应移动 (240, 120) CSS 像素。

| 实现                                                                 | 如何取得位移与松手信号                                                                                                                        |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Better Drag Web                                                      | `drag` 的 events 模式，阈值 0，关闭键盘，读取 `onDragMove` 和 `onRelease`。                                                                   |
| [interactjs 1.10.29](https://github.com/taye/interact.js)            | 按[官方拖动示例](https://interactjs.io/docs/draggable/)累计 `dx/dy`，使用 `end`。保留内置激活判断，最短首步为 √5 像素。                       |
| [@use-gesture/vanilla 10.3.1](https://github.com/pmndrs/use-gesture) | 使用 [DragGesture](https://use-gesture.netlify.app/docs/options/) 的 `movement`，阈值 0，关闭键盘。忽略按下时的初次回调，用 `last` 记录松手。 |

Playwright 依次注入可信鼠标事件，首步和尾部样本均保留。正式测量按每组实现数轮换首个执行者，每种实现恰好占据每个顺位一次。事件坐标和顺序固定，浏览器调度导致实际间隔不同。每轮从新页面开始，没有额外预热。含基线时单指每组 4 轮 × 120 点，双指每组 2 轮 × 60 点。

| 场景       | 每次移动的负载                                                                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| continuous | 沿直线持续移动，目标随指针平移。                                                                                                                                               |
| reverse    | 水平位置在 250 与 60 间交替，末步回到统一终点。                                                                                                                                |
| grid       | 在 continuous 基础上按水平位移修改 1,200 个单元的网格宽度，读末单元矩形，触发同步布局。                                                                                        |
| throttled  | 与 grid 相同，另用 CDP 请求 4 倍 CPU 降速。结果包含应用布局成本，降速比不代表特定手机。                                                                                        |
| pinch      | 单独使用 `gestures` 的 pinch 识别器。CDP 模拟双指，一指固定在 (40, 40)，另一指从 (100, 40) 移至 (160, 40)。逐点检查缩放倍数并核对峰值触点数，松手后检查元素宽度为初始的 2 倍。 |

## 读数

`runs[].samples[]` 保留实际坐标、是否为浏览器可信事件、距首次按下的时间 `atMs`、绘制回调位移或缩放值 `output`、以及耗时 `ms`。计时从 window 捕获 pointermove 至其冒泡，包含同步事件处理、CSS 写入和指定的网格布局。浏览器输入排队、按下与松手开销、后续合成和像素显示均在计时之外。自动化生成的可信事件不证明真实触屏响应或刷新率。

`summary` 按场景和实现汇总所有轮次的事件，P50/P95/P99 用升序第 ⌈样本数 × 分位比例⌉ 项，单位毫秒。`releaseEvents` 保留松手时的事件类型、指针类型、可信状态及已采集的移动和绘制次数。微小读数受计时器精度、JIT、垃圾回收和其他系统活动影响。校验要求轨迹完整、每个移动点对应一次绘制、在全部移动和绘制完成后的可信 `pointerup` 回调内松手一次、无页面异常、终点正确。最大逐点误差 `maxError` 以 CSS 像素或缩放倍数计，须小于 10⁻⁶。时长只作观察，不设跨机器阈值。
