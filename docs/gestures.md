# 手势与变换

使用 `better-drag/gestures` 的公开接口。仓库内纯输入与几何函数从 `packages/gestures/src/model.ts` 导出，浏览器绑定从 `index.ts` 导出。两者均无运行时依赖。以下路径说明按包导出接入的方法，发布状态以仓库首页为准。

## 在容器内移动、旋转与缩放

```ts
import { gestures, composeTransforms, type GestureTransform } from 'better-drag/gestures'

const surface = document.querySelector<HTMLElement>('#surface')!
const content = document.querySelector<HTMLElement>('#content')!
surface.style.touchAction = 'none'
content.style.transformOrigin = '0 0'
let initial: GestureTransform = { x: 0, y: 0, scale: 1, rotation: 0 }

const binding = gestures(surface, {
  local: true,
  recognizers: ['transform'],
  onGesture(event) {
    const next = event.phase === 'cancel'
      ? initial
      : composeTransforms(initial, event.transform)
    const { x, y, scale, rotation } = next
    content.style.transform = `translate(${x}px, ${y}px) rotate(${rotation}deg) scale(${scale})`
    if (event.phase === 'end') initial = next
  }
})

// 离开页面时调用 binding.destroy()
```

示例假设内容原点与容器左上角重合。绑定在静止容器上，移动子内容。浏览器默认以 client 坐标计算，`local: true` 减去首次按下时容器包围盒的左上角。存在父级旋转、缩放等布局变换时，由应用先把输入转换到同一坐标系再使用纯接口。库不设置样式，不拦截普通点击。需要关闭浏览器平移缩放时仅在操作面设置合适的 `touch-action`，给缩放和移动提供键盘或按钮替代操作。

## 输入与时间

```ts
import { createGestures, gesturePreset } from 'better-drag/gestures'

const model = createGestures({
  ...gesturePreset('holdThenPan'),
  onGesture(e) { console.log(e.name, e.phase, e.translation) }
})
model.input({type:'down', id:1, x:20, y:30, time:0})
model.advance(500)
model.input({type:'move', id:1, x:40, y:38, time:520})
model.input({type:'up', id:1, x:40, y:38, time:540})
model.destroy()
```

- React Native 或其他宿主按变化的触点逐一传入 `down/move/up`，使用逻辑像素与同一单调毫秒时钟，`pointerType` 默认 `touch`。抬起要传最终坐标。忽略重复按下、未知触点移动和重复抬起。坐标须有限，时钟允许同值，倒退会抛出 RangeError。
- 每次输入先处理到期计时。无移动时由宿主在 `nextDeadline()` 返回的绝对时间调用 `advance(now)`。返回 undefined 时停止调度。纯模块不持有系统定时器，DOM 绑定自动调度。
- `cancel(reason?)` 中断所有触点并放弃待识别的双击，默认原因 `cancelled`。随后可以重新开始。`destroy()` 以 `destroyed` 取消并停止接收输入，可重复调用。卸载时宿主需停止自己的定时器。抛出异常的回调会中断当前输入，异常向调用方传播。
- Web 通过 `accept(event)` 筛选新触点，默认只接受主按钮。自动处理指针捕获、`pointercancel`、`lostcapture`、`blur`、`hidden`、`pagehide` 和 `escape`。宿主主动卸载时调用 `destroy()` 释放捕获、计时器和监听器。React 中可于 effect 创建绑定，在 cleanup 调用其 `destroy`。

### Web 事件顺序

每次 `pointermove` 只通知已接受该触点的 `gestures()` 绑定，按创建顺序分别通过原生监听器调用。嵌套时，即使子元素先收到按下事件，先创建的父绑定也会先处理移动。浏览器可以在原生回调之间执行微任务。回调中取消或销毁的触点随即退出分发。重新按下即使复用原编号，也只接收之后的移动。

同一文档只预留少量窗口和文档监听器。多个绑定同时活动时，库按需补充监听，活动结束后释放额外监听。等待双击或延迟单击的绑定仍可被 Escape、失焦、页面隐藏等事件打断。应用穿插注册的同阶段监听器与各绑定之间的相对顺序可能改变。需要在所有手势之前拦截输入时，请在首个绑定之前注册监听器。只需筛选按下事件时可用 `accept`。

松手或打断回调若同步激活了其他已注册的绑定，排在后面的绑定仍可收到当前事件。分发期间新建的绑定不接收该事件。若同步激活的绑定数超过当前事件剩余的原生监听位置，超出的回调在最后一个监听器中依次执行，彼此之间没有微任务间隔。

## 识别与组合

`recognizers` 默认 `['pan']`。每项可写名称或 `{ name, key, priority, when, ... }`。同名规则可用 `key` 区分。`when(frame)` 每次采样判断，已激活时返回 false 发出 `cancel`，原因 `condition`。除优先级外数值选项要求非负有限数。默认阈值是起点参数，需在目标设备验证。

| 名称 | 行为与默认参数 |
| --- | --- |
| pan | 平移。threshold 为鼠标 3、触控笔 2、其余 6 像素。可设 direction 为 left、right、up、down。 |
| transform | 单指平移与双指变换连续切换，移动达到平移阈值、比例改变 0.01 或转过 1° 激活。 |
| pinch / rotate | 最早两个触点的比例和旋转。threshold 分别为 0.01、1°，不足两指时结束。触点重合时冻结当前比例和角度。 |
| multi | 每个触点一条独立轨迹，默认按下即激活，threshold 为 0。按事件 id 区分归属。 |
| swipe / flick | 在最后一个触点离开时识别。轻扫默认 threshold 40 像素、maxDuration 400 毫秒。甩动默认 threshold 6 像素、minSpeed 500 像素/秒。direction 分别约束总位移和尾速方向。 |
| edge | 从 edge 指定边缘向内移动，默认 left，另有 right、top、bottom。inset 默认 24 像素。Web 默认取绑定面边界，纯输入用 bounds 指定矩形或取矩形的函数，缺省仅支持以零为起点的左边及上边。 |
| tap / doubleTap | 单次 maxDuration 250 毫秒，未达到移动阈值且保持单触点。双击需同类设备，两次抬起间隔小于 interval 300 毫秒，距离不超过 radius 24 像素。 |
| longPress | 单触点保持在移动阈值内到 delay 500 毫秒后激活。 |
| wheel | 纯输入传入 type、x、y、time、deltaX、deltaY、ctrlKey，可省略 ctrlKey。Web 自动换算行和页，lineHeight 默认 16，默认保留原生滚动，preventWheel 可关闭。Ctrl + 滚轮以光标为中心缩放，比例为 exp(-deltaY × sensitivity)，指数限制在 ±10，sensitivity 默认 0.002。 |
| custom | 必须提供 recognize(frame) 激活谓词，激活后持续到释放或 when 失效。 |

`mode` 可选以下四种。多指独立轨迹和滚轮各自单独仲裁，可以和聚合触点流并存。除顺序模式，优先级 `priority` 数字越大越靠前，同值按声明顺序。

- `simultaneous` 默认同时响应所有合格规则。
- `race` 第一个激活者锁定本轮，直到所有触点离开。
- `exclusive` 每帧选择优先级最高的合格者，接管时原处理者收到 `preempted` 取消。单击与双击同时配置时暂存第一次单击，命中双击则不发单击。
- `sequence` 同一次按下中按声明顺序逐步激活，后一个激活时前一个结束。最后一个触点离开即重置，适合长按后拖动。跨次点击用 doubleTap。

`gesturePreset(name)` 返回一组新选项。viewport 同时支持 transform 和 wheel，holdThenPan 先长按后移动，tapOrDoubleTap 互斥响应单双击，panOrHold 让平移、长按和点击竞争。

## 事件与几何

连续事件的 `phase` 为 start、update、end 或 cancel。离散的点击、双击、轻扫、甩动、滚轮只发送 end。松手首次达到阈值可在同一帧先开始后结束。事件按只读快照使用。

- `contacts` 为当前触点，抬起事件保留即将移除的那个。`id` 是变化的触点，滚轮为 -1。`source` 标识采样类型，计时触发为 timer。`time`、`duration` 为毫秒。
- `origin` 记录初始位置，`center` 为当前前两个触点的中点或单指位置。换指时中点可能改变，`translation` 和增量 `delta` 排除成员变化。方向为主轴，静止时可能为 null。`velocity` 取最近 80 毫秒窗口内的首末样本差（像素/秒），`speed` 为模长。另有 `maxDistance` 和 `maxContacts`。
- `transform` 是相对本次首次按下的整体变换，包含焦点补偿。先绕零点等比缩放和顺时针旋转，再平移。累计量 `scale` 与 `rotation` 保留跨换指结果，`pairScale` 与 `pairRotation` 在再次形成双指时重算。
- `rotatePoint(point, degrees, pivot?)`、`transformPoint(point, transform)`、`composeTransforms(first, next)`、`inverseTransform(transform)` 处理角度与坐标转换。逆变换要求比例非零。`transformGroup(rects, transform)` 更新成员的中心、大小和自身角度，保留标识等附加字段。
- `resizeRect(rect, handle, delta, options)` 使用初始矩形与总位移。handle 支持 n、ne、e、se、s、sw、w、nw。fromCenter 默认 false，aspectRatio 为 true 保持初始比例，也可传正数指定宽高比。minWidth、minHeight 默认为零，maxWidth、maxHeight 默认不限。角点锁比例时沿对角线投影。
- `alignRect(rect, targets, { threshold: 6, gap: 0 })` 在两个轴独立吸附到最近边、中心或间隔。并列时优先先给出的参考矩形。`resizeSplit(sizes, index, delta, { min, max })` 拖动第 index 项之后的分隔线，保持两侧总尺寸，min 和 max 可传统一值或按面板排列的数组。约束冲突时抛出 RangeError。

## 验证

运行 `node --test tests/gesture-*.test.ts` 与 `node tools/test-gestures.mjs`。后者编译本地测试页，在 Chrome 内用 Playwright 鼠标和 CDP 触点测试，未覆盖真实触控板、手机系统手势、辅助设备或原生手势冲突。
