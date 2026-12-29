# Better Drag · Angular

独立示例使用 Angular 22.3.4 和 `better-drag@1.0.0` 的 Web 接口。在本目录用 Node.js 24.21.0 和 npm 运行。

```sh
npm ci
npm run dev
```

打开终端中的本地地址，拖动卡片到网格边缘。用 Tab 聚焦卡片，方向键每次移动 10 像素，按住 Shift 时移动 50 像素。点击 **Unmount** 再点击 **Mount**，新卡片从左上角开始。运行 `npm run build` 做严格类型检查并构建。

## 接入已有项目

运行 `npm install better-drag@1.0.0`，按 [`main.ts`](main.ts) 中的写法从 `better-drag` 导入 `drag`。

将 `#card` 放在拖动区域内。在 `afterNextRender` 里从 `viewChild.required` 取得元素，调用一次 `drag()`。把 `onChange` 的坐标写到 signal，在同一组件的 `DestroyRef.onDestroy` 里调用 `controller.destroy()`。这样，`@if` 删除卡片时就会解绑。

`bounds: 'parent'` 把移动范围限制在父元素内。控制器默认更新 CSS `translate`，示例只用状态显示坐标。保留可见的焦点样式，见 [style.css](style.css)。

## English

Run the commands above in this folder using Node.js 24.21.0 and npm. Open the local URL, drag to the grid edge, then focus the card with Tab. Arrow keys move 10 px and Shift + arrow moves 50 px. Choose **Unmount**, then **Mount** to start at the top left. Run `npm run build` for strict checking and a production build.

To use the Web API in an existing Angular project, run `npm install better-drag@1.0.0` and import `drag` from `better-drag` as in [`main.ts`](main.ts).

Place `#card` inside the grid. In `afterNextRender`, read the element from `viewChild.required` and call `drag()` once. Update a signal in `onChange`. Register `controller.destroy()` with the card’s `DestroyRef.onDestroy` so removing it with `@if` releases the binding.

With `bounds: 'parent'`, the card stays within its parent. Let the controller manage CSS `translate` while the framework renders the coordinates. Keep a visible focus indicator as in [style.css](style.css).

[Source](https://github.com/RunWorldZBL/better-drag/tree/main/examples/starters/angular) · [MIT](LICENSE)
