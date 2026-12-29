# Better Drag · SolidJS

独立示例使用 SolidJS 1.9.21 和 `better-drag@1.0.0` 的 Web 接口。在本目录用 Node.js 24.21.0 和 npm 运行。

```sh
npm ci
npm run dev
```

打开终端中的本地地址，拖动卡片到网格边缘。用 Tab 聚焦卡片，方向键每次移动 10 像素，按住 Shift 时移动 50 像素。点击 **Unmount** 再点击 **Mount**，新卡片从左上角开始。运行 `npm run build` 做严格类型检查并构建。

## 接入已有项目

运行 `npm install better-drag@1.0.0`，按 [`main.tsx`](main.tsx) 中的写法从 `better-drag` 导入 `drag`。

用 `ref` 取得卡片的 DOM 节点，在 `onMount` 中创建控制器。用 `onChange` 更新 signal，并在同一组件中注册 `onCleanup(() => controller.destroy())`。`<Show>` 移除卡片时，Solid 会执行清理函数。

`bounds: 'parent'` 把移动范围限制在父元素内。控制器默认更新 CSS `translate`，示例只用状态显示坐标。保留可见的焦点样式，见 [style.css](style.css)。

## English

Run the commands above in this folder using Node.js 24.21.0 and npm. Open the local URL, drag to the grid edge, then focus the card with Tab. Arrow keys move 10 px and Shift + arrow moves 50 px. Choose **Unmount**, then **Mount** to start at the top left. Run `npm run build` for strict checking and a production build.

To use the Web API in an existing SolidJS project, run `npm install better-drag@1.0.0` and import `drag` from `better-drag` as in [`main.tsx`](main.tsx).

Capture the element with `ref` and create a controller in `onMount`. Update a signal from `onChange`. Register `onCleanup(() => controller.destroy())` in the card component so Solid removes the binding when `<Show>` removes the card.

With `bounds: 'parent'`, the card stays within its parent. Let the controller manage CSS `translate` while the framework renders the coordinates. Keep a visible focus indicator as in [style.css](style.css).

[Source](https://github.com/RunWorldZBL/better-drag/tree/main/examples/starters/solid) · [MIT](LICENSE)
