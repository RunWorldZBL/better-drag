# Better Drag · 参考实现与讨论沿革

[当前决定](decisions.md)优先。下列链接用于追溯早期选型，调研日期与实现状态需分开理解。

## Pure Admin 的参考价值与取舍

2026-12-24 的调研查阅了 [vue-pure-admin](https://github.com/pure-admin/vue-pure-admin) 与[独立文档仓库](https://github.com/pure-admin/pure-admin-doc) 的公开源码，未逐项实测线上站。Vue 3 与 Element Plus 是参考项目的实现背景。以下按用户的最新说明区分参考功能与本项目的实现建议。

- [设置面板](https://github.com/pure-admin/vue-pure-admin/blob/main/src/layout/components/lay-setting/index.vue#L331-L422)集中展示明暗模式、主题色、三类导航布局和内容宽度。[主题实现](https://github.com/pure-admin/vue-pure-admin/blob/main/src/layout/hooks/useDataThemeChange.ts#L15-L90)定义八套预设并派生色阶。建议 Better Drag 增加取色器和 HEX 输入，分开保存品牌、界面强调色和演示对象颜色，检查明暗两套状态的可读性。
- [响应式布局](https://github.com/pure-admin/vue-pure-admin/blob/main/src/layout/index.vue#L91-L121)随容器宽度展开、折叠或隐藏导航。[偏好存储](https://github.com/pure-admin/vue-pure-admin/blob/main/src/utils/responsive.ts)分离语言、布局和其他设置。建议官网按使用目的提供阅读、调参、全屏体验布局。手机切换时保留参数和阅读位置。
- [语言资源](https://github.com/pure-admin/vue-pure-admin/blob/main/src/plugins/i18n.ts#L26-L35)和[切换逻辑](https://github.com/pure-admin/vue-pure-admin/blob/main/src/layout/hooks/useTranslationLang.ts)内置中英文。Better Drag 需要覆盖正文、参数解释、图示、搜索和示例说明；语言切换保留版本、章节与调试参数。API 标识符保持原文。
- [菜单搜索](https://github.com/pure-admin/vue-pure-admin/blob/main/src/layout/components/lay-search/components/SearchModal.vue#L95-L134)支持中文拼音与标题匹配，[收藏列表](https://github.com/pure-admin/vue-pure-admin/blob/main/src/layout/components/lay-search/components/SearchHistory.vue#L109-L137)支持拖动排序。建议扩展到方法、参数、事件和示例全文，用 Better Drag 自己完成收藏排序、分栏缩放及手机面板交接。
- [文档配置](https://github.com/pure-admin/pure-admin-doc/blob/master/docs/.vuepress/config.js#L147-L221)包含示例展示、一键复制、阅读进度和统计插件。保留只读代码与复制。按 Q43 排除统计插件。

**可借鉴的组织方式**　把偏好集中到一处，阅读页控制密度和字号，实验页留出足够拖动空间。可比较左侧、顶部和混合导航，按屏幕与内容选择可用布局。多标签、面包屑、最近访问、收藏、命令式搜索、偏好导入导出和局部重置按文档用途取舍。保留高价值功能，不照搬管理后台的业务结构。

**官网也能验证库**　建议用 Better Drag 实现分栏宽度调节、标签和收藏拖排、实验滑杆、二维取色区域、移动端面板与内容交接。每个交互也要有不依赖拖拽的使用路径。

文档呈现参考 [Motion 拖动指南](https://motion.dev/docs/react-drag) 的行为讲解、[Swiper API](https://swiperjs.com/swiper-api) 的参数与事件分组、[Swiper Demos](https://swiperjs.com/demos) 的示例索引和 [use-gesture 配置](https://use-gesture.netlify.app/docs/options/) 的选项解释。

## 方案起源与 GitHub 调研

**起点**　2026-12-24 从修图应用画布、刻度尺、面板滑杆及鼠标左键拖动体验出发，提出独立拖拽库。初期建议先做 React Native / Expo 编辑器调参，后续 Q1 将范围明确为通用库。调研基于当时可读的公开仓库、文档和问题记录，不能推断市场规模或当前缺陷状态。

**差异化假设**　[Gesture Handler](https://docs.swmansion.com/react-native-gesture-handler/docs/gestures/gesture-detector/) 已有手势组合，[Awesome Slider](https://github.com/alantoa/react-native-awesome-slider) 已有步进、吸附和触感反馈。Better Drag 要验证的是同一套规则能否在控件、容器和应用间复用，且在交接和中断时保护最终结果。

| 方向 | 已有实现 | 对选题的影响 |
| --- | --- | --- |
| 手势识别与组合 | [Gesture Handler 3](https://docs.swmansion.com/react-native-gesture-handler/docs/guides/upgrading-to-3/) 有竞争、同时、互斥和取消信号。[use-gesture](https://use-gesture.netlify.app/docs/options/) 有锁轴、点击过滤、阻尼和滚动控制。 | 复用底层识别。重点规定哪次编辑能提交、何时让出手势。 |
| 精细调值 | [Awesome Slider 源码](https://github.com/alantoa/react-native-awesome-slider/blob/main/src/slider.tsx#L808-L856) 有吸附、完成和触摸结束回调。[Ruler Picker 源码](https://github.com/rnheroes/react-native-ruler-picker/blob/main/src/components/RulerPicker.tsx#L233-L257) 分开报告值变化和惯性结束。 | 跨控件的一致取消、恢复与历史写入更值得验证。 |
| 图片缩放及接力 | [Zoom Toolkit](https://github.com/Glazzes/react-native-zoom-toolkit) 有缩放、裁剪、图库及变换镜像。[Zoom Reanimated](https://github.com/kesha-antonov/react-native-zoom-reanimated) 可在拖到图像边界时继续滑向相邻图片。 | 已有专用接力方案。验证调参遇到双指缩放、侧滑返回时如何退出。 |
| 面板与拖放 | [Gorhom Bottom Sheet](https://github.com/gorhom/react-native-bottom-sheet) 有吸附与列表联动。[Drax](https://github.com/nuclearpasta/react-native-drax) 和 [Reanimated DnD](https://github.com/entropyconquers/react-native-reanimated-dnd) 覆盖拖放和排序。 | 初期曾建议先复用容器、暂缓排序与投放区。Q2、Q13、Q41 已将通用拖放纳入完整交付。 |
| 网页触控与鼠标 | [React Indiana Drag Scroll](https://github.com/Norserium/react-indiana-drag-scroll) 提供拖动阈值、鼠标按键和移动端原生滚动。[Embla 源码](https://github.com/davidjerleke/embla-carousel/blob/master/packages/embla-carousel/src/components/DragHandler.ts) 区分点击与拖动。 |修图应用的触屏与左键拖动可以共用行为验收用例，保留平台输入差异。 |
| 编辑历史 | [Theatre.js](https://www.theatrejs.com/docs/latest/manual/authoring-extensions) 的 scrub 可连续预览后提交或丢弃。[tldraw](https://tldraw.dev/sdk-features/history) 支持按标记回滚及合并。 | 单次撤销已有先例。机会在于无需迁移应用的状态库或编辑器，就能把移动手势、预览和提交接起来。 |
| 完整应用与媒体组件 | [PhotoLab](https://github.com/thedhruvhegde/photolab) 有预览和撤销，[Nitro Video](https://github.com/Mindinventory/react-native-nitro-video) 有时间轴和裁剪区间回调。 | 用修图和视频设置入点验证复用性，渲染、解码和历史存储仍归应用。 |

**开发者遇到的具体问题**

- [Software Mansion Bottom Sheet #64](https://github.com/software-mansion/react-native-bottom-sheet/issues/64) 报告 iOS 父面板中途接管子项拖动，查询时仍开放。它与 Gorhom 的同名项目不同。
- [Gesture Handler #4581](https://github.com/software-mansion/react-native-gesture-handler/issues/4581) 中 Android 父列表接手后子手势仍触发，已关闭并关联修复。[Zoom Toolkit #100](https://github.com/Glazzes/react-native-zoom-toolkit/issues/100) 记录未放大时图片阻挡纵向滚动，也已关闭。这些场景适合回归测试，不能由此推断当前版本普遍存在故障或市场规模。

**建议优先验证的行为**

1. 用画布、刻度尺、滑杆改同一参数。允许方向和灵敏度不同，统一范围、步进和默认值。一次有效松手只通知一次提交。回到原值、取消或被接管均不新增撤销步骤，中断恢复起始值。
2. 第二指落下时按配置取消调参并进入缩放。横拖标签松手不点选，纵拖滑杆所属列表不改参数。左缘返回失败也不改曝光。记录实际接管原因，便于定位平台差异。
3. 模拟慢预览和乱序返回。松手、取消、切换参数或照片后，旧结果不得覆盖当前画面。库只提供会话标识与结果有效性判断，调用方负责渲染和释放资源。
4. 与直接使用 Gesture Handler + Reanimated 的同功能实现比较。早期曾建议，若接入视频入点编辑仍要复制手势判断、回滚及过期预览处理，就留在项目内部。现已确定独立开发，仍用这个场景检验复用性。验证范围包括 iOS、Android 真机和 Web 触摸、鼠标，暂不承诺任意原生控件间的无缝接管。

**原型与真实应用的差别**　修图应用原型和主应用的取消路径仍需统一。网页触摸模拟不能替代 iOS、Android 真机的多指、触感与性能验证。真实应用还应检查用户从滑块上纵向滚动、切换画面、重新按住动画元素等场景。
