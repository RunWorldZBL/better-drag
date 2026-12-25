# Web、React 与自绘表面

[首页](../README.zh-CN.md) · [手势与变换](gestures.md) · [拖放与排序](dnd.md) · [React Native](native.md) · [调试与预览](tools.md)

## 从一次输入到提交

```ts
import { drag } from 'better-drag'

export function attach(tile: HTMLElement, save: (x: number, y: number) => void) {
  const control = drag(tile, {
    axis: 'free',
    threshold: { mouse: 3, touch: 6, pen: 2 },
    bounds: 'parent',
    onSettled(event) {
      if (event.commit) save(event.x, event.y)
    },
    onCancel(event) {
      if (event.commit) save(event.x, event.y)
    },
  })
  return () => control.destroy()
}
```

按下产生 `down`。未越过阈值就松手产生 `tap`。激活后依次报告 `dragStart`、`dragMove` 和有位移时的 `change`。拖回起点仍然属于已激活的拖动，但 `changed` 为假。松手报告 `release`，如果需要，接着进入惯性、回弹或吸附。无后续运动时当次调用就会产生 `settled`。每段运动的开始都有独立通知。

取消单独报告 `cancel`，包括 `initial`、`position` 和 `reason`。默认恢复起点并应用当前约束。`cancelBehavior: 'keep'` 停在当前值，`'commit'` 允许调用者提交已改变的值。动画被新按下打断时保留眼前位置。`commit` 表示适合提交的最终变化，写入业务历史由应用负责。

Web 输入使用逻辑 CSS 像素、单调毫秒时间和每秒像素速度。屏幕向右、向下为正。`axis: 45` 是顺时针 45 度。`'lock'` 选第一段的主方向，`'dynamic'` 根据 `switchThreshold` 切换。默认 `'free'` 同时保留 X、Y。`mapInput` 可以把宿主坐标变换到画布空间，需让边界、速度和吸附使用同一套单位。

## 配置与实例

| 操作 | 静止、拖动或运动期间的结果 |
| --- | --- |
| `enable()`、`disable()` | 禁用时取消进行中的交互并拒绝新输入。启用恢复接收。 |
| `pause()`、`resume()` | 暂停期间新输入不激活。已按住的指针变化只调整抓取偏移，暂停时松手会取消。恢复动画时忽略暂停时间。 |
| `cancel(reason)` | 取消已按下的交互或松手后的运动。静止时无操作。 |
| `moveTo(point)`、`moveBy(delta)` | 更新受约束的位置。拖动中重建抓取偏移。真正改变位置时中止旧动画。 |
| `reset()` | 取消当前工作，返回创建时的原点并应用当前限制。 |
| `updateOptions(patch)` | 浅合并。嵌套对象要传完整配置。可在运行中修改边界、灵敏度、运动参数、事件和绘制方式。 |
| `refresh()` | 重新测量父元素或函数边界。布局位置改变但尺寸相同时可手动调用。 |
| `on(name, handler)`、`use(plugin)` | 订阅或安装，返回清理函数。`'*'` 可订阅全部事件。 |
| `destroy()` | 最终取消、停止帧与观察器、释放指针和插件、还原库拥有的样式。重复调用安全。 |

用 `drag('.tile', { live: true })` 跟踪加入或移出的元素，`root` 可限制查询范围。字符串或可迭代对象返回组，`group.at(0)` 取单个控制器。`group.instances` 是当前快照。组操作遍历现有实例，组级监听与插件会跟随新增实例。销毁前应用仍要保留宿主需要的数据。

## 面板到列表的交接

```ts
import { drag } from 'better-drag'

export function attachPanel(sheet: HTMLElement, content: HTMLElement) {
  const list = drag(content, {
    axis: 'y',
    bounds: { left: 0, right: 0, top: -640, bottom: 0 },
    inertia: true,
  })
  const panel = drag(sheet, {
    handle: '[data-grip]',
    axis: 'y',
    bounds: { left: 0, right: 0, top: -160, bottom: 0 },
    handoff: { target: list, axis: 'y', mode: 'continuous' },
  })
  return () => {
    panel.destroy()
    list.destroy()
  }
}
```

让 `[data-grip]` 成为面板里的把手，`content` 是你要平移的内容。连续模式把源没有消费的增量和相邻样本时间交给目标，目标按自己的灵敏度和运动规则计算速度。激活后剩余 2 像素也能传递。`'discrete'` 会先记录越界方向，等用户松手再向同一方向拖动才交接。可加 `when` 过滤方向或业务状态。默认不开启交接。此例平移内容元素。浏览器已接管的原生滚动不保证能在中途交还给脚本。

## 渲染与辅助操作

- `'auto'` 使用 CSS `translate`，保留已有 `transform`。`'controlled'` 报告位置，由你绘制。`'events'` 不代管样式和焦点，输入策略与可访问替代由宿主提供。
- 自动与受控模式默认会为不可聚焦的宿主补焦点入口。方向键默认步长 10，Shift 步长 50，可配 `keyboard`。给元素可读名称，提供单击按钮或输入框完成同一操作。
- 自由拖动默认占用两个触摸方向，水平拖动保留垂直原生滚动，反之亦然。`touchAction: false` 保留应用样式。缩小把手面积，给普通页面留下滚动空间。
- 同一元素默认忽略第二触点，`secondPointer: 'cancel'` 取消，`'takeover'` 将当前双触点和位置交给 `onTakeover`。两个独立元素可由两指分开操作。多指缩放和旋转可直接使用 `gestures`。
- `motionPresets.precise`、`glide`、`elastic` 可展开为初始配置。弹性需要边界。Web 默认跟随系统减少动画偏好。只有明确需要时才覆盖 `reducedMotion`。

## React

```tsx
import { useDrag } from 'better-drag/react'

export function Tile() {
  const handle = useDrag<HTMLButtonElement>({ axis: 'x', snap: 12 })
  return (
    <>
      <button type="button" ref={handle.ref}>Move</button>
      <button type="button" onClick={() => handle.current?.reset()}>Reset</button>
    </>
  )
}
```

挂载后可以读取 `handle.current`，卸载自动销毁。`Draggable` 提供不带样式的 div。回传 `position` 时仅将应用确认的位置写入。无需每帧重新渲染时，用订阅直接更新宿主。只在客户端执行 DOM 绑定。

## Canvas 和其他宿主

从 `better-drag/core` 导入 `createDragSession`。按顺序传递 `down`、`move`、`up`，取消时传入具体原因。宿主处理捕获、坐标、第二触点和无障碍。当 `session.animating` 为真，按显示帧调用 `tick(time)`，使用与输入相同的毫秒时间基准。销毁时停止宿主调度。`constrain`、`velocity`、惯性求解器、吸附目标与碰撞检测可换成应用算法。自定义求解器必须返回有限数值。
