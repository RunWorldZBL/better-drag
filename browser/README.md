# 浏览器下载 · Browser downloads

[1.1.0-dev.1](1.1.0-dev.1/) · [SHA256SUMS](1.1.0-dev.1/SHA256SUMS) · [MIT](../LICENSE)

无需 npm。选择一份文件，在 GitHub 文件页点击 **Download raw file**。保存到网站的 `/assets/`，由自己的网站或静态服务器提供。GitHub 文件页用于下载，请勿将其地址填到 `src`。基础版提供核心与 Web 拖动。完整版另含多点手势、拖放排序、异步预览和调试工具。

Choose **one** file. Click **Download raw file** on GitHub and serve it from your own site under `/assets/`. The basic build includes core and web drag. Full adds gestures, drag and drop, async previews and developer tools. No npm install or framework is required.

| 使用方式 · Format | 基础版 · Basic | 完整版 · Full |
| --- | --- | --- |
| 普通脚本 · Global `BetterDrag` | [better-drag.min.js](1.1.0-dev.1/better-drag.min.js) | [better-drag.full.min.js](1.1.0-dev.1/better-drag.full.min.js) |
| 浏览器模块 · ES module | [better-drag.esm.js](1.1.0-dev.1/better-drag.esm.js) | [better-drag.full.esm.js](1.1.0-dev.1/better-drag.full.esm.js) |

```html
<button id="tile">Drag me</button>
<script src="/assets/better-drag.min.js"></script>
<script>BetterDrag.drag(document.querySelector('#tile'))</script>
```

或者选择 ES 模块，使用本地 HTTP 服务打开页面。For an ES module, serve the page over HTTP.

```html
<button id="tile">Drag me</button>
<script type="module">
  import { drag } from '/assets/better-drag.esm.js'
  drag(document.querySelector('#tile'))
</script>
```

下载后请对照同目录的 SHA256SUMS 校验文件。Compare the output with the matching line in SHA256SUMS.

```sh
shasum -a 256 better-drag.min.js
```

从 1.1.0-dev.1 起，npm 包仅提供模块、声明、说明和许可。原先从 `node_modules/better-drag/dist` 复制文件的构建，请改为保存上表中的同名文件。1.0.0 和 1.1.0-dev.0 的工件保持原样。

Starting with 1.1.0-dev.1, replace any copy step from `node_modules/better-drag/dist` with a local copy of the matching file above. The existing 1.0.0 and 1.1.0-dev.0 archives are unchanged.
