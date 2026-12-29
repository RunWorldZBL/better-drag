# Better Drag · Vue 3

解压起步项目 ZIP 后，在含有 `package.json` 和 `better-drag-vue-1.0.0-dev.0.tgz` 的目录中使用 Node.js 24 和 npm。适配包随 ZIP 提供，尚未发布到 npm。首次安装需要联网获取 Vue、Better Drag 1.0.0 和构建工具。

From the extracted starter ZIP, keep the local adapter tarball beside `package.json`. Use Node.js 24 and npm. The preview adapter is bundled in the ZIP. The first install downloads Vue, Better Drag 1.0.0 and build tools.

```sh
npm ci
npm run dev
```

打开终端输出的地址，拖动上方方块自由移动，下方方块只沿水平方向移动。聚焦方块后按方向键，将步长从 10 px 改为 25 px，再按一次。点击 Reset first tile 重置上方方块。编辑 [App.vue](App.vue) 调整选项。执行 `npm run build` 检查模板、类型并构建。

Open the URL printed by Vite. Drag the first tile freely or move the second horizontally. Focus either tile and use the arrow keys, then switch from 10 px to 25 px and try again. Reset the first tile with the button. Edit [App.vue](App.vue) to experiment. Run `npm run build` for strict template checks and a production build.

从仓库源码运行时，先在仓库根目录执行以下命令，再解压生成的 ZIP。The source checkout omits the local tarball. Build the ZIP at the repository root first.

```sh
./tools/dev install --frozen-lockfile
./tools/dev build
./tools/dev build:vue
# .artifacts/better-drag-vue-starter-1.0.0-dev.0.zip
```

[Source](https://github.com/RunWorldZBL/better-drag/tree/main/examples/starters/vue) · [MIT](LICENSE)
