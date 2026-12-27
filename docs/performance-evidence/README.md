# 在版本定稿前发现的回退风险

[第一轮规模样本](416ceba-scale.json)配对比较 [dev.2](https://github.com/RunWorldZBL/better-drag/commit/70fe998110c56749c3f7ea56e57d14ad4f3e3f13) 和 [dev.3 早期候选](https://github.com/RunWorldZBL/better-drag/commit/416cebaadf3bcfd97dbc56961a7df31025655eb2)。这里保留了促成 [#64](https://github.com/RunWorldZBL/better-drag/issues/64) 的读数。最终报告另用定稿源码复跑，两轮数据不可混算。

条件为 macOS arm64、Chrome 159 无头、800 × 840，交替四轮各 96 次鼠标移动，完整轨迹都匹配。千项网格和跨列 P95 都从 1.9 降至 1.1 毫秒，仍超过设定的 1 毫秒上限。全量万行列表前部从 4.8 降至 4.1 毫秒。脚本和复跑步骤见[规模测量](../performance-scale.md)。

该结果只覆盖指定的受控排序、前部插入与同步事件处理。自动提交仍需完整结构校验。另用自动提交和包含 `:has()` 的复杂选择器跟踪千行场景，最初一组 P95 从 1.0 升至 1.4 毫秒，追加四轮后，合并样本的 P95 为 0.7 和 0.7 毫秒。无法确认这类条件下的稳定收益。研究排序性能时请保留不同位置、用户回调和样式的实测结果。

[自动提交的复杂选择器样本](selector.json)中，`candidate` 为 416ceba 的排序代码，`next` 是 #64 的分批读取方案。使用与规模基准相同的窗口、坐标和 96 步折返，前后版本交替测试。1,000 个 40 像素高的直接子元素均为 `article`，各含一个 `span.name`。传入 `items: ':scope:is(article):has(.name), [data-other]'`，关闭自动滚动，保持默认自动提交。首次各两轮，追加各四轮，均在间隙 5 完成投放。
