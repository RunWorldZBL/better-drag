# 观察、回放与异步预览

## 插件与录制

```ts
import { drag } from 'better-drag'
import { createDevTools, replay } from 'better-drag/devtools'

export function inspect(tile: HTMLElement) {
  const tools = createDevTools({ limit: 4000 })
  const control = drag(tile, { axis: 'x', plugins: [tools.plugin('tile')] })
  tools.record()
  return {
    finish() {
      const recording = tools.stop()
      if (recording.truncated) throw new Error('Incomplete recording')
      const result = replay(recording, { axis: 'x' }, 'tile')
      return { recording, result, actual: control.position }
    },
    dispose() {
      control.destroy()
      tools.destroy()
    },
  }
}
```

在按下之前开始录制，稳定或取消后结束。一次录制中每个目标使用唯一名称。录制时只允许接入空闲会话，解绑后重用同名或中途接入活动会话会抛出错误。若需复用名称，先结束本次录制。松手回调执行时仍可能有后续运动，此时不能开始录制。按下、复位或主动移动打断动画时，取消回调中也不能开始录制。拖动或运动未完成时停止或解绑，包括中途暂停的情况，记录会标记 `truncated: true`。请先检查这个标志，再判断回放能否覆盖最终状态。旧解绑函数不会删除后来建立的新绑定。

导出的是规范化输入和命令，含坐标、时间、触点与取消信息。`initial` 是开始录制时的位置，`origins` 是 `reset()` 使用的构造坐标。录制内容只在内存中保留。调用方决定是否保存并管理读写权限。只回放可信的应用记录，函数不会写入 JSON，回放要提供相同的初始配置、约束和求解器。回放不会合成 DOM 事件。可用 `applyAction` 把单个命令送入测试会话。

`snapshot()` 返回有界事件、冲突、录制状态和帧率。帧率由宿主在活跃期间用 `frame(time)` 逐帧采样。`latency` 要求输入与观察时钟同源。共享触点也可能来自有意交接。可在官网调试页单独打开第二个控制器对照。

自定义 Web 插件实现 `{ name, priority, install }`。创建时的插件按优先级从高到低安装。同名插件只安装一次。`install(controller)` 可以订阅公开事件并返回释放函数。运行时调用 `controller.use(plugin)` 单独安装和卸载。卸载按逆序执行，某个清理抛错也会尝试释放其余资源。

## 保留最新结果

```ts
import { createPreviewQueue } from 'better-drag/async'

export function previews(
  render: (strength: number, signal: AbortSignal) => Promise<ImageBitmap>,
  paint: (frame: ImageBitmap) => void,
) {
  return createPreviewQueue<number, ImageBitmap>(
    (strength, { signal }) => render(strength, signal),
    {
      concurrency: 2,
      throttle: 32,
      debounce: 12,
      apply: (frame) => {
        try { paint(frame) } finally { frame.close() }
      },
      discard: (frame) => frame.close(),
    },
  )
}
```

同一把手或参数使用同一 `key`。例如启动 `queue.schedule(0.8, 'exposure')`，再次提交会使旧修订失效并发送中止信号。忽略中止的计算结束前仍占一个并发槽，旧结果只进入 `discard`。`merge` 只合并尚未启动的同键输入。`apply` 通过最终修订检查后同步执行，耗时异步处理放在 worker 内。

`flush()` 立即放行等待项并等到空闲。`cancel(key)` 只撤销该键，省略参数撤销全部。`whenIdle()` 等待仍占用的工作真正完成。`destroy()` 永久停止队列。应用负责预览资源、持久化与历史提交，按需检查返回的 `applied`、`cancelled`、`superseded` 或 `failed` 状态。

### 松手时只处理一个对象

```ts
import { createPreviewQueue } from 'better-drag/async'

export async function releaseHue() {
  const queue = createPreviewQueue<number, string>(
    value => value.toFixed(1),
    { debounce: 200, concurrency: 2 },
  )
  const exposure = queue.schedule(0.8, 'exposure')
  const hue = queue.schedule(160, 'hue')
  await queue.flush('hue')
  const result = await hue
  await queue.whenIdle('exposure')
  return [result, await exposure]
}
```

松开色调把手时调用 `flush('hue')`，只跳过该键当前等待项的防抖和节流。并发上限仍然有效。排队的多个放行请求保持请求顺序。后续新输入重新计算等待时间。其他键仍按各自的防抖与全队共享的启动间隔运行。

`whenIdle('hue')` 不提前执行任务。该键没有等待项，并且所有占用槽位的旧任务已经退出时，才会完成等待。它与 `flush('hue')` 均不等待其他键清空。两者的返回值只表示结束，调用者从 `schedule` 的结果判断是否已应用。省略参数作用于整个队列，空字符串可以作为独立的键。
