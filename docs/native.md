# React Native 接入与原生验收

`better-drag/react-native` 使用 React Native 的响应系统、`Animated` 和宿主帧时钟。示例工程通过本地源码构建，运行时无需连接 Metro。发布状态与开发包获取方式见仓库首页。

## 拖动一个元素

```tsx
import { NativeDragView } from 'better-drag/react-native'

export function Handle() {
  return (
    <NativeDragView
      accessibilityLabel="Timeline position"
      options={{
        axis: 'x',
        bounds: { left: 0, right: 240, top: 0, bottom: 0 },
        snap: 12,
        accessibilityStep: 12,
      }}
      style={{ height: 44, width: 44, backgroundColor: '#397dea' }}
    />
  )
}
```

`NativeDragView` 提供可调整的无障碍角色与增减操作。应用负责提供标签。使用 `useNativeDrag(options)` 时，将返回的 `bind` 展开到 `Animated.View`，并把 `style` 放在样式数组末尾。自动模式更新平移，已有旋转或缩放放在子视图。受控模式与纯事件模式交由应用绘制，使用 `onChange` 获取候选位置。不要覆盖已经使用的响应回调。位置与边界均使用 React Native 逻辑单位。

单指优先。第二指默认忽略，`secondPointer: 'cancel'` 会取消当前操作，`'transform'` 改为跟踪前两个触点的中心，并通过 `onTransform` 返回屏幕空间的缩放、旋转和焦点变换。增减触点时重建抓取偏移。独立的 `NativeGestureView` 和 `useNativeGestures` 支持同一套识别器与组合规则，见[手势说明](gestures.md)。规则变更在下一组触点生效。

响应被终止、应用进入后台及卸载都会取消。默认在激活前允许父级接管，可用 `allowTermination` 改变策略。原生滚动视图能否在同一次触摸里交接取决于宿主，系统取消不代表成功交接。应用可根据 `onDragMove` 的 `remaining` 显式传递未消费输入。通过 hook 的 `pause()` 和 `resume()` 暂停或恢复帧调度。自动读取系统减少动画偏好，显式 `reducedMotion` 优先。

自定义原生宿主可调用 `createNativeDrag`，向 `start`、`move`、`end` 传入本次变化的触点数组及单调递增的毫秒时间，动画期间使用同一时基调用 `session.tick`。宿主负责在退出时调用 `destroy()`。响应事件在 JavaScript 线程处理，自动模式使用 Animated 数值更新，不要求每帧重新渲染 React。此路径未使用原生线程物理求解器。

## 从源码重现

示例源文件位于 [examples/native/App.tsx](../examples/native/App.tsx)。固定 Node 版本见根目录。首次运行脚本需要网络访问。它使用 Community CLI 21.1.2 生成 React Native 0.89.1 工程，保留模板的 React 19.3.0 与渲染器组合，并复制示例和当前库源文件。生成物与独立 npm 依赖保存在忽略的 `.local/native`，请在源码目录编辑。每次运行会同步源码。

```sh
node --test tests/native-*.test.ts
./tools/dev exec tsc -p tests/native/tsconfig.json
node tools/native.mjs test
```

最后一条命令会用模板的 TypeScript 配置检查示例和渲染测试，然后通过 React Native Jest preset 运行组件测试。

### iOS Simulator

需要 Xcode、CocoaPods 和可加载 `xcodeproj` 的 Ruby。传入专用模拟器标识，脚本只使用模拟器 SDK，关闭签名并运行 XCUITest。示例采用本次检查使用的模拟器型号和运行时，其他环境按本机安装情况调整。

```sh
sim=$(xcrun simctl create BetterDrag-QC com.apple.CoreSimulator.SimDeviceType.iPhone-17 com.apple.CoreSimulator.SimRuntime.iOS-27-0)
xcrun simctl boot "$sim"
node tools/native.mjs ios "$sim"
xcrun simctl shutdown "$sim"
```

使用 Homebrew 的 CocoaPods 时，可给测试命令设置 `GEM_HOME="$(brew --prefix cocoapods)/libexec"` 与 `BETTER_DRAG_RUBY="$(brew --prefix ruby)/bin/ruby"`。UI 测试构建在示例之外提供 Probe 入口。XCUITest 分别检查拖动及复位、独立手势区的缩放及旋转，以及 `NativeDragView` 的双指事件。结果包位于 `.local/native/DerivedData/Logs/Test`，包含拖动与变换阶段截图。

### Android Emulator

需要 JDK 17、Android SDK 37、Build Tools 37.0.0、NDK 28.2.13676358、CMake 3.22.1、ADB 和一台空闲的专用 AVD。默认构建 arm64，其他架构可指定 `BETTER_DRAG_ABI`。模板使用开发测试签名配置，生成的 APK 仅用于本地验收。测试脚本只接受名称以 `BetterDrag_` 或 `BetterDrag-` 开头的模拟器，操作范围限于指定模拟器上的示例应用。

```sh
node tools/native.mjs android
node tools/native-android.mjs emulator-5586
```

替换上面的端口号以匹配专用 AVD。脚本安装 APK、启动应用、读取无障碍节点、拖动并核对坐标，再点击复位并检查位置。截图保存在 `.local/native/android-drag.png`。

要在专用模拟器上同时验证双指接管，使用测试入口构建。普通 `android` 构建只包含示例。以下命令需要竖屏、原始显示尺寸、支持多点触控的 Android Emulator 和支持 `event send` 的模拟器控制台。

```sh
node tools/native.mjs android-probe
node tools/native-android.mjs emulator-5586 --probe
```

脚本按屏幕尺寸和触摸坐标范围换算位置，向模拟器的两个触点槽位发送按下、移动和抬起事件。先在独立手势区同时缩放和旋转，再打开测试专用的 Probe 页面，单指拖动后保持按下并加入第二指。页面记录 `onDragStart` 是否先于变换以及 `onTransform` 的实际阶段，只合并连续的 `update`。脚本从无障碍节点读回顺序、触点数、缩放比例及角度，并保存 `.local/native/android-transform.png` 与 `.local/native/android-transfer.png`。

## 验证范围

2026-12-26 在本机运行了无需连接开发服务器的应用。两端的 Probe 页面都使用原生触点的起止距离比和方向差独立核对变换结果，要求缩放倍率误差小于 0.01、角度误差小于 1°。XCUITest 中请求的捏合倍率可能与系统实际送达的轨迹不同，测试以应用收到的坐标为准。

- iPhone 17 模拟器、iOS 27.0 通过拖动与复位、缩放与旋转，以及双指捏合的 `start → update → end` 顺序检查。本次原生轨迹与组件输出均为 3.13 倍、顺时针 34°。XCUITest 同时放下两指，未验证 iOS 模拟器上先单指激活再加指的时序。
- Android 34 Google APIs arm64 模拟器通过拖动、坐标回读与复位。独立手势区及单指拖动后加入第二指的接管测试均得到 1.70 倍缩放和顺时针旋转 28°。接管测试记录到两个触点，且拖动先激活，随后按 `start → update → end` 触发变换。
- JavaScript 测试覆盖触点身份、第二指取消、换指、增减操作、运行时开关、组件渲染、卸载、变换取消及识别规则切换。

尚未验证物理设备、屏幕阅读器实际朗读、系统级连续滚动交接或真机性能。
