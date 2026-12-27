# 多实例与排序性能

[Q34 · 验收范围](https://github.com/RunWorldZBL/better-drag/issues/44) · [基线与测量任务](https://github.com/RunWorldZBL/better-drag/issues/53) · [基础基准](performance.md)

## 复跑

在待测库仓的干净检出中安装固定依赖。两侧使用同一套测量代码、Vite 版本和 Chrome 进程。基线取自官网实际安装的 dev.3 包所指的源码。只传入自己信任的本地库检出路径。

```sh
./tools/dev install --frozen-lockfile
git worktree add --detach ../bd-baseline d137f3b7ad88811d8c305665723cc8940c6c00f7
./tools/dev exec node tools/performance/scale-run.mjs --baseline ../bd-baseline --output scale-local.json
```

省略 `--baseline` 时只测当前检出。省略 `--output` 时向标准输出写入 JSON。加上 `--quick` 每场测一轮、每轮 12 次移动，适合先检查浏览器输入与功能。正式测量每场四轮，每轮 96 次移动，按旧新、新旧、旧新、新旧交替，减少运行顺序的影响。每轮使用独立的离线页面。浏览器默认选本机 Chrome，也可指定 `CHROME_PATH`。

## 阅读结果

- `drag` 为一个通过 CSS translate 移动的元素，`pan` 通过 `gestures()` 识别位移；其余元素空闲。各测 1、100、1,000、10,000 个已绑定元素。只比较同一任务、同一规模的两侧结果。
- `list` 全量渲染 100、1,000 或 10,000 行。另测 1,000 项四列网格、左右各 1,000 行的跨列投放、1,000 和 10,000 行的虚拟列表。虚拟窗口固定挂载前 20 行，覆盖相同可见区域。排序采用受控模式，关闭自动滚动。轨迹落在可见部分，不测滚动回收和宿主重新渲染。
- Playwright 发出鼠标输入。按下后先移动 8 步激活，再从 y=183 到 663 并返回。时间从 window 捕获到冒泡，只计主键按下且带浏览器可信标志的移动。每一步独立检查位移或插入间隙，松手核对终点、目标容器和遗留浮层。缺少事件、位置错误、异常或者源摘要变化均中止本次结果。
- `work` 保存每步同步处理毫秒数。合并所有轮次并按最近秩计算 P50、P95、P99。0 可能表示低于计时器精度。另存绑定、首次按下、销毁时间，分别观察成本是否转移。该时间不包含设备输入、最终绘制或呈现，不能用它推算屏幕帧率。
- 核对 `sources` 中的版本、提交、核心与各适配器源码摘要，以及 `workloadSha256` 中的测量代码和锁文件摘要。系统负载、热状态和浏览器会影响结果。保留各轮数字，不混用快测、不同机器或不同工作负载的百分位。
