# @better-drag/vue

提供 `useDrag` 和 `v-drag`，需要 Vue `^3.5.0` 和 Better Drag 1.x。这是本地开发包，尚未发布到 npm。使用官网 Vue 起步项目中附带的压缩包，或在 [Better Drag 源码仓](https://github.com/RunWorldZBL/better-drag) 运行 `./tools/dev install --frozen-lockfile`、`./tools/dev build` 和 `./tools/dev build:vue`，将 `.artifacts/better-drag-vue-1.0.0-dev.0.tgz` 复制到你的 Vue 项目根目录。

This preview is available as a local tarball. Copy it from the Vue starter ZIP or the build output into your project. It requires Vue `^3.5.0` and Better Drag 1.x.

```sh
npm install better-drag@1.0.0 ./better-drag-vue-1.0.0-dev.0.tgz
```

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { useDrag, vDrag } from '@better-drag/vue'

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
