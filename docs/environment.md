# 本地开发环境

在仓库根目录执行命令。基础检查需要 Git、Node.js 24.21.0（含 npm）和 pnpm 10.33.1。版本分别由 `.nvmrc`、`package.json` 的 `packageManager` 指定。首次使用 Corepack 下载指定的 pnpm、首次安装依赖时通常需要联网。

## macOS 和 Linux

已安装 nvm 的开发者可在交互式终端运行一次 `nvm install`，它会读取 `.nvmrc`。也可以自行安装指定版本的 Node.js 并加入 PATH。随后运行：

```sh
./tools/dev doctor
./tools/dev install --frozen-lockfile
./tools/dev exec npm ci --prefix tests/comparisons --ignore-scripts --no-audit --no-fund
./tools/dev check
```

`tools/dev` 优先使用 `$NVM_DIR` 或 `$HOME/.nvm` 中的指定 Node.js，再检查 PATH。它通过 Corepack 调用 pnpm，缺少 Corepack 时可使用 PATH 中的同版本 pnpm。所有路径调整只作用于当前命令及其子进程，脚本不会修改 shell 配置。

对比测试在独立目录安装锁定版本，类型检查使用实际安装的声明。仅 [interact.ts 的检查](../tests/comparisons/tsconfig.json) 因第三方声明内部冲突跳过声明文件本身的校验，适配代码仍继承全部严格选项。库和其余工具不受这一例外影响。

新增源码、工具及测试默认使用 `.ts` 或 `.tsx`。`./tools/dev typecheck` 继承严格配置，覆盖浏览器、性能与对比测试。Node 直接执行的脚本使用可擦除类型和显式 `.ts` 导入。React Native 渲染用例由 `./tools/dev test:native` 在独立原生项目中检查和执行。

## 构建 npm 包和浏览器文件

首次打包时自动按 [独立锁文件](../tools/compression/package-lock.json) 安装构建期 Zopfli。首次安装需要网络或预热的 npm 缓存，依赖不会进入用户应用。`./tools/dev build` 生成主包和 `.artifacts/browser-builds/`。脚本或版本变化时，核对生成目录与 [browser](../browser/README.md) 下的同版文件。将四份 JS 和校验清单一起存入新版本目录，复跑检查，保留已交付版本。

## 手势的跨浏览器复验

运行 `./tools/dev test:browser` 时，Chrome 负责多点触控注入和 DOM 回收检查。重按、松手、打断与原生事件顺序还会在已安装的 Firefox、WebKit 中执行。缺少可选引擎时输出跳过原因。要复验全部引擎，可以复用 `PLAYWRIGHT_BROWSERS_PATH` 指定的浏览器缓存，或按[性能测量说明](performance.md#怎样复跑)在测试目录安装所需版本。

```sh
REQUIRE_ALL_BROWSERS=1 ./tools/dev exec node tools/test-gestures.ts
```

设置 `REQUIRE_ALL_BROWSERS=1` 后，任一引擎缺失都会导致检查失败。额外浏览器使用独立的临时用户目录，关闭后清理。WebKit 的结果只代表该引擎，不等同于实体 iPhone 上的 Safari。

## Windows PowerShell

安装 Git 和指定版本的 Node.js，重新打开终端。如果 `corepack.cmd` 不可用，请把同版本的 pnpm 加入 PATH，并将以下命令中的 `corepack.cmd pnpm` 替换为 `pnpm.cmd`。在 WSL 内使用上面的 Linux 步骤。

```powershell
node --version
npm.cmd --version
corepack.cmd pnpm --silent run doctor
corepack.cmd pnpm install --frozen-lockfile
npm.cmd ci --prefix tests/comparisons --ignore-scripts --no-audit --no-fund
corepack.cmd pnpm check
```

pnpm 自带同名的 `doctor` 命令。直接使用 pnpm 时请写 `pnpm run doctor`，以运行仓库的环境检查。

## 验证非登录环境

在 macOS 或 Linux 上，已使用 nvm 默认安装目录且 Corepack 已缓存对应 pnpm 时，可以用最小环境复查。首条命令应输出 `10.33.1`，第二条应报告四项基础检查通过。

```sh
env -i HOME="$HOME" PATH=/usr/bin:/bin COREPACK_ENABLE_NETWORK=0 ./tools/dev --version
env -i HOME="$HOME" PATH=/usr/bin:/bin COREPACK_ENABLE_NETWORK=0 ./tools/dev doctor
```

`doctor` 仅使用 Node.js 标准库。基础检查失败会返回非零退出码。GitHub CLI、浏览器、原生开发工具均为可选项。检查只识别常见安装位置和版本，不验证 GitHub 登录、浏览器自动化、设备连接或原生构建。

## 原生平台排查

- **Android** 需要时准备 JDK 17 和 Android SDK。脚本保留已有的 `JAVA_HOME` 和 `ANDROID_HOME`。未设置时会查找 Homebrew 或 Linux 常见目录中的 JDK 17，并依次检查 `ANDROID_SDK_ROOT`、`$HOME/Library/Android/sdk` 和 `$HOME/Android/Sdk`。自定义安装或 Windows 环境请手动设置这两个主目录，并将 JDK 的 `bin`、SDK 的 `platform-tools` 和 `emulator` 加入 PATH。
- **macOS** 上 Homebrew 安装的 JDK 可能未注册到系统。若 `/usr/libexec/java_home -V` 查不到 Java，先查看 `./tools/dev doctor` 报告的 Java 和 javac 版本。另装的 `sdkmanager` 也可能指向不同的 SDK，查看组件时请显式指定 SDK 根目录。
- **iOS** 需要 macOS、完整 Xcode 和对应模拟器运行时。模拟器 SDK 版本与已安装运行时版本可以不同。

以下查询命令只列出组件和设备，不启动模拟器。

```sh
# 在已设置 ANDROID_HOME 的 macOS 或 Linux 终端中
sdkmanager --sdk_root="$ANDROID_HOME" --list_installed
"$ANDROID_HOME/emulator/emulator" -list-avds

# 仅 macOS
xcrun simctl list runtimes
xcrun simctl list devices available
```

## Continuous integration

[PR 工作流](../.github/workflows/verify.yml) 与[模板](ci/verify.yml)先安装两份锁定的依赖，再运行整仓检查和对比测试。工作流只申请读取权限，不发布工件。

### 独立框架示例

安装仓库依赖后，用 `./tools/dev exec node tools/test-web-starters.ts` 复验 Angular、Svelte、SolidJS。需要能从 npm 公共源安装依赖，并已安装 Chrome，或用 `CHROME_PATH` 指定 Chromium 可执行文件。

脚本分别将示例复制到临时目录，按各自的锁文件运行 `npm ci` 和 `npm run build`，再用浏览器检查拖动边界、键盘、卸载和重新挂载。三个示例的严格类型检查在各自的构建中执行，CI 在整仓检查的 `test:browser` 阶段自动运行此命令。
