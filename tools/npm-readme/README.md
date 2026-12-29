# Better Drag

[English](README.en.md) · MIT · 无样式拖动、手势和排序。核心零运行时依赖。

## 安装

本地预览 {{version}} 尚未发布到 npm。将压缩包放在项目根目录，运行 `npm install ./better-drag-{{version}}.tgz`。如需正式版，运行 `npm install better-drag@1.0.0`。正式版不含 `better-drag/vue`。

## 快速开始

```ts
import { drag } from 'better-drag'

const tile = document.createElement('button')
tile.textContent = '拖动我'
document.body.append(tile)
const control = drag(tile)
// 移除元素前调用 control.destroy()
```

按方向键或拖动按钮。可按需导入 `better-drag/gestures` 和 `better-drag/dnd`。React、Vue 3.5+ 和 React Native 项目从各自的 `/react`、`/vue`、`/react-native` 入口导入，框架由应用提供。

## 浏览器脚本与迁移

本版将独立脚本移出 npm 包。原先使用 `dist/` 或 CDN 默认文件的项目，请从[同版浏览器目录](https://github.com/RunWorldZBL/better-drag/tree/{{revision}}/browser/{{version}})下载所需文件，按 `SHA256SUMS` 校验后自行托管。`better-drag.min.js` 提供全局 `BetterDrag`，模块脚本使用 `better-drag.esm.js`。两种格式均有全量版。

[API 与示例](https://github.com/RunWorldZBL/better-drag/blob/{{revision}}/README.md) · [迁移说明](https://github.com/RunWorldZBL/better-drag/blob/{{revision}}/docs/changes.md)
