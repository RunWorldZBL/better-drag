# better-drag/vue

Vue 3.5 起的 3.x 项目可使用主包预览版。复制 [Vue 起步项目](../../examples/starters/vue/README.md) ZIP 中的 `better-drag-1.1.0-dev.0.tgz` 到项目根目录，也可在库源码仓运行 `./tools/dev install --frozen-lockfile` 和 `./tools/dev build`，从 `.artifacts` 获取同一主包。此预览尚未发布到 npm。

For Vue `^3.5.0`, copy the preview tarball from the Vue starter ZIP or build it locally. The Vue bindings ship in the main package. Only importing `better-drag/vue` requires Vue.

```sh
npm install ./better-drag-1.1.0-dev.0.tgz
```

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { useDrag, vDrag } from 'better-drag/vue'

const card = ref<HTMLElement | null>(null)
const horizontal = ref(false)
const controller = useDrag(card, () => ({ axis: horizontal.value ? 'x' : 'free' }))
function reset() {
  controller.value?.reset()
}
</script>

<template>
  <label><input type="checkbox" v-model="horizontal"> Horizontal only</label>
  <div ref="card">Drag me</div>
  <div v-drag="{ axis: 'y' }">Vertical only</div>
  <button type="button" @click="reset">Reset first card</button>
</template>
```

Each element uses one binding. Use `useDrag(target, options?)` in setup with an HTML template ref. Pass WebDragOptions directly, as a ref, or as a getter. The returned shallow ref contains a DragController after mount and is null during SSR and after detach. Read coordinates in `onChange` when needed. Pointer movement alone does not trigger a Vue render. For a declarative binding, use `v-drag` or `v-drag="options"` on a native HTML element.

每个元素选一种绑定方式。需要调用 `reset()` 等控制器方法时，在 setup 里调用 `useDrag`，直接传入 WebDragOptions、响应式对象、ref 或取值函数。也可直接在 HTML 元素上写 `v-drag` 或 `v-drag="options"`。响应式选项通过 `updateOptions` 更新，移除的选项恢复默认值。与 Web 入口一致，插件列表只在初次绑定时安装。挂载前、服务端渲染时和卸载后，控制器引用为 null。换节点会销毁旧控制器。需要在模板显示坐标时，用 `onChange` 把坐标写入自己的 ref。

## useDragEffect

如果已有函数负责安装多种手势，在 setup 中调用 `useDragEffect(target, setupGestures)`。每次目标元素挂载后，`setupGestures(element)` 返回一个清理函数。目标更换或移除、组件卸载时会调用它。服务端渲染期间不会安装手势。这个函数只监听目标元素的变化，不创建拖动控制器。

Use `useDragEffect(target, setupGestures)` to mount existing gesture code on an HTML template ref. Return a cleanup function from `setupGestures(element)`. It runs before binding a replacement element, on removal or on unmount. Only the target is watched. The helper creates no drag controller and skips setup during SSR.
