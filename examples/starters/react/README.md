# Better Drag · React

A standalone Web starter for `better-drag@1.0.0`. Use Node.js 24 and npm in this folder. You can also [try it online](https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/lab/nested/?distance=90&handoff=continuous) before installing.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Run `npm run build` for a strict type check and production build.

1. Drag the white panel up by about 130 px. It stops at 90 px. In **Continuous** mode the remaining 40 px move the list.
2. Select **Lift and drag again** and repeat. The first drag leaves the list at zero. Lift, then drag upward again.
3. Press **Reset** or change modes to start over. Focus the panel and use the arrow keys for a keyboard alternative.

Edit [`main.tsx`](main.tsx) to change `panelTravel` and the `handoff` options. The list receives only the distance the panel could not use. This uses two drag controllers. Native browser scrolling has separate ownership rules. Each `useDrag` binding cleans up when its ref detaches. The layout effect connects the panel to the list after both refs are ready. Reset mounts a fresh panel.

## 简体中文

在此目录执行上面的两条命令，打开终端中的本地地址。也可以先[在线体验](https://runworldzbl.github.io/better-drag-site/v/1.0.0/zh-CN/lab/nested/?distance=90&handoff=continuous)。将白色面板向上拖约 130 像素。连续模式下，面板先走 90 像素，剩余约 40 像素传给列表。切换到第二种模式后，再次越过边界，松手后向上拖第二次才会移动列表。聚焦面板可用方向键操作。

在 `main.tsx` 修改边界 `panelTravel` 与交接模式。这里通过两个拖动控制器实现，浏览器接管原生滚动的情形需单独验证。两个 `useDrag` 绑定都在 ref 分离时清理。布局效果在两处引用就绪后连接手柄。重置会重新挂载面板。 运行 `npm run build` 检查类型并构建。

[Gesture handoff](https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/guide/nesting/) · [Source](https://github.com/RunWorldZBL/better-drag/tree/main/examples/starters/react) · [MIT](LICENSE)
