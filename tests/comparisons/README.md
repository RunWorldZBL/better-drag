# 同一拖动任务的浏览器对照

[库 #57](https://github.com/RunWorldZBL/better-drag/issues/57) 的离线测试。只比较单个元素、单一手势的二维自由拖动。双指缩放是独立的 Better Drag 压力测试。测量不涉及 React、排序、惯性、网络、移动设备或实体屏幕，不能据此给各库排名。

## 复跑

在库仓根目录使用项目指定的 Node、根工作区依赖和已安装的 Chrome。可设置 `CHROME_PATH` 指向本地可执行文件。联网准备阶段只在本目录安装测试包，精确版本、传递依赖、完整性值及 MIT 许可见 [独立锁文件](package-lock.json)。

```sh
./tools/dev exec npm ci --prefix tests/comparisons --ignore-scripts --no-audit --no-fund
./tools/dev exec node --test tests/comparisons/comparison.test.mjs
```

候选始终读取当前工作树。下面从已核验的 [dev.2 私有预览](https://github.com/RunWorldZBL/better-drag/commit/70fe998110c56749c3f7ea56e57d14ad4f3e3f13) 提取对照源码。也可传入独立工作树根目录。只比较当前源码与两个外部库时省略 `--baseline`。添加 `--quick` 可用每组一轮、每轮 12 次移动检查环境。

```sh
trial=$(mktemp -d)
mkdir "$trial/dev2"
git archive 70fe998110c56749c3f7ea56e57d14ad4f3e3f13 publish.json packages/core/src packages/web/src packages/gestures/src | tar -x -C "$trial/dev2"
./tools/dev exec node tests/comparisons/run.mjs --baseline "$trial/dev2" --output "$trial/measurements.json"
./tools/dev exec node tests/comparisons/run.mjs --baseline "$trial/dev2" --verify "$trial/measurements.json"
```

`--output` 写入指定文件，再回读验证。行为检查失败时保留原始数据，进程以非零状态退出。先按 `runs` 的场景、实现和轮号定位，检查异常、输入点、回调输出及松手终点。浏览器无法启动或构建失败时没有完整报告。单独使用 `--verify` 无需启动 Chrome，会按当前工作树复核候选源码、测试脚本、锁文件、预期轨迹、轮换顺序与全部分位数。附上 `--baseline` 时还核对基线源码。源码摘要覆盖 core、web 和 gestures 的 TypeScript 文件。Git 工作树另记 HEAD 作为定位信息，解包目录的 revision 为空。源码摘要相同的两组可用于检查运行波动。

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

`summary` 按场景和实现汇总所有轮次的事件，P50/P95/P99 用升序第 ⌈样本数 × 分位比例⌉ 项，单位毫秒。微小读数受计时器精度、JIT、垃圾回收和其他系统活动影响。校验要求轨迹完整、每个移动点对应一次绘制、松手一次、无页面异常、终点正确。最大逐点误差 `maxError` 以 CSS 像素或缩放倍数计，须小于 10⁻⁶。时长只作观察，不设跨机器阈值。
