# 框架接入与实测版本

Better Drag 的 Web API 接受真实 DOM 元素。JavaScript 可以直接调用，TypeScript 还能检查参数类型。把 `drag(element)` 放在元素挂载之后，保留返回的控制器，在卸载前调用 `destroy()`。服务端渲染时，把 DOM 访问留给客户端。其他能提供这两个时机的 Web 框架也能接入，测试覆盖范围见下表。

| 环境 | 接入层级 | 版本与验证范围 |
| --- | --- | --- |
| JavaScript / TypeScript | [Web API](web.md) · `better-drag` | ES 模块、浏览器脚本、TypeScript 6.0.3 编译和浏览器交互 |
| React | [内置可选绑定](web.md) · `better-drag/react` | 19.3.1，挂载、拖动、更新与清理 |
| Vue 3 | [内置可选绑定](../adapters/vue/README.md) · `better-drag/vue`（1.1.0-dev.1） | 3.5.0、3.5.48，组合式函数、指令、服务端渲染、拖动和卸载 |
| Angular | [Web API 示例](../examples/starters/angular/README.md) · `afterNextRender` / `DestroyRef` | 22.3.4，构建、拖动、卸载和重新挂载 |
| Svelte | [Web API 示例](../examples/starters/svelte/README.md) · `{@attach}` | 5.63.0，构建、拖动、卸载和重新挂载 |
| SolidJS | [Web API 示例](../examples/starters/solid/README.md) · `onMount` / `onCleanup` | 1.9.21，构建、拖动、卸载和重新挂载 |
| React Native | [原生绑定](native.md) · `better-drag/react-native` | 0.89.1，类型检查。浏览器测试无法验证原生手势 |

## 如何选择

- 只需拖动一个元素，直接用 [Web 示例](web.md)。Vue、React、React Native 各自有单独入口。框架由应用提供，安装主包不会安装任何框架。
- Vue 3.5 项目可以在组件中直接使用 `import { useDrag, vDrag } from 'better-drag/vue'`。单个元素用 `useDrag` 或 `v-drag`，自定义手势与排序用 `useDragEffect` 注册挂载与清理逻辑。请使用 [Vue 起步项目](../examples/starters/vue/README.md) 中附带的本地主包。稳定版 1.0.0 仍可使用 Web API。
- npm 会为整个包解析同级依赖。因此主包把 Vue 声明为可选的 `*`，允许使用较早版本 Vue 的项目继续安装通用入口。专用组合函数和指令的支持范围为 Vue `^3.5.0`。
- Angular、Svelte 和 SolidJS 直接使用框架自己的生命周期。进入表中对应的示例目录，运行 `npm ci`、`npm run dev`，拖动元素，卸载后再次挂载，检查是否出现重复移动。

## 复验

安装仓库依赖后，`./tools/dev check:all` 检查主包和已有入口。`./tools/dev test:vue` 验证 Vue 绑定，`./tools/dev exec node tools/test-web-starters.ts` 在独立目录安装三个起步项目并运行浏览器测试。各行版本是实际测试点，其他版本需在目标应用复验。

持续集成使用 Vue 3.5.48。单独复验下限时，在解压的 Vue 工程运行 `npm ci`，再运行 `npm install --no-save vue@3.5.0` 和 `npm run build`。从 `npm run dev` 打开的页面拖动两块卡片，切换方向键步长并检查复位。该检查不改动仓库的依赖锁。
