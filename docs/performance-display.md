# 主屏刷新与输入检查

[Q34](https://github.com/RunWorldZBL/better-drag/issues/44) 的[实屏任务](https://github.com/RunWorldZBL/better-drag/issues/56)区分三个信号。模式是 macOS 当前设置，原生节奏来自主屏显示回调，浏览器节奏来自前台 Chrome 的帧回调。它们都不测量物理触摸到屏幕发光的时间。

## 在 macOS 复验

使用配备 Xcode 工具链、支持屏幕显示链接的 Mac 与本机 Chrome。只用同一块主屏，关闭镜像，保持供电、窗口位置和显示分辨率一致。在库仓按[规模对照步骤](performance-scale.md)准备原版检出和当前依赖。

```sh
mkdir -p .artifacts
xcrun swiftc -O tools/performance/Screen.swift -o .artifacts/display-probe
./.artifacts/display-probe
./tools/dev exec node tools/performance/panel-run.mjs --hz 120 --baseline ../bd-baseline --output .artifacts/panel-120.json
```

脚本只读取模式。先记下原设置，再在系统显示设置中选择待测刷新率，待画面稳定后运行。对 60、120 和 144 Hz 分别传入对应数字和不同的输出文件。脚本拒绝覆盖既有报告。测试时保持浏览器窗口完全位于主屏，避免拖动、遮挡、切换桌面或最小化。完成或中断后恢复原设置，再用探针复核。若设备不支持对应模式，照实记录未测。

- 原生探针在测量前后各调用一次，取主屏的像素尺寸、逻辑尺寸、系统模式和 180 个显示链接间隔。若平均节奏偏离预期超过 5%，拒绝把这轮当作稳定的显示环境。每帧和每次鼠标采样在同步处理计时之外复核窗口位置、尺寸、可见性与焦点，监听失焦和窗口变化。不能检测全部外部遮挡。不会截图、收集硬件标识或上传数据。
- 空白对照只观察事件，原生对照写入 CSS translate。另测各版的单个 `drag`、1,000 个 `gestures` 绑定中一个平移并更新 CSS、1,000 行受控列表前屏排序。每场独立页面，先顺序后逆序共两轮。两侧同浏览器，同一套脚本。同一场内分两次拖动，避免混用采样。
- 第一次每个动画帧回调同步派发一次合成移动，先热身 24 个间隔，接着每轮记录 120 个实际间隔。平均频率取总间隔数除以总时长。超出目标周期 1.5 倍计为长间隔。保留实测慢帧，模式与浏览器节奏不符时仍报告浏览器观测值。
- 第二次使用 Playwright 在前台窗口发送鼠标操作，每轮 60 步。两轮拖动均逐步验证坐标或插入间隙，另核对松手、投放和取消回调。`processing` 从窗口捕获到冒泡，`age` 从事件时间戳到冒泡，含排队。零可能低于计时分辨率。两者均按合并后的原始样本算 P50、P95、P99。
- `./tools/dev exec node --test tests/performance/display.test.mjs` 包含无头 Chrome 的短路径验收，不需要外接屏幕，也不能生成真机报告。原生测量使用 [NSScreen.displayLink](https://developer.apple.com/documentation/appkit/nsscreen/displaylink(target:selector:))；浏览器帧回调的含义见 [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)。
