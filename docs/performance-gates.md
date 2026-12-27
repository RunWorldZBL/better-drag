# 性能回归检查

[PR 工作流](../.github/workflows/verify.yml) 调用 `./tools/dev check:all`，其中包含 `./tools/dev test:performance`。GitHub 执行无头短测并复核已提交的正式样本。工作流读取仓库历史以确认受测提交，在隔离目录按独立锁文件安装比较依赖并检查故障用例。它不切换显示器。正式性能数据在固定的本机环境采集。

## 两类预警

1. **实时快检。** 在新浏览器中覆盖 15 组规模与工作负载，逐点核对位置、投放目标和清理。每项测 12 步，用中位数筛查持续的慢路径。万绑定普通拖动和千绑定平移上限各 1 毫秒，万绑定平移 1.5 毫秒，千行列表 3 毫秒。小样本不适合比较长尾或展示优化比例。
2. **正式样本。** 复算[基础基准](performance.md)的九项预算，要求三个浏览器均完成兼容性检查。另从每个版本每项 384 次移动中重新计算最近秩的 P50、P95 和 P99。普通负载 P95 上限为 1 毫秒，全量渲染 10,000 行的压力项只做同任务比较。每项不得高于基线 P95 × 1.1 加 0.2 毫秒，给 0.1 毫秒级计时粒度留出余量。针对这次优化，千和万绑定手势的 P95 均应比 dev.2 至少降低 25%。

屏幕报告中，每档的原生显示节奏、空白、原生处理和候选单元素拖动的平均回调频率应与设置相差不超过 5%。普通拖动在 60 Hz 下同步处理 P95 不超过 1 毫秒，120 与 144 Hz 下不超过 0.5 毫秒。长间隔占比不超过 2%。千行排序、千手势和第三方库的结果供对照，保留真实波动，不用其相对名次决定发布。

## 复验与更新

- 从[规模测试](performance-scale.md)指定的已验证检出构建对照，配对执行四轮，保留 `reports/scale.json`。按[复杂负载说明](../tests/comparisons/README.md)隔离安装测试依赖。正式报告用带 Git 历史的同一份检出，执行 `./tools/dev exec node tests/comparisons/run.mjs --baseline ../bd-baseline --output reports/comparison.json`。从压缩包解出的目录无法记录基线提交号，只用于试跑方法。每次更改对照版本时都要核实基线提交、源码摘要和许可。
- 在同一块屏幕上按[显示测试](performance-display.md)完成三个模式的独立试验。把三个 JSON 对象按 60、120、144 Hz 的顺序保存为 `reports/display.json` 数组。保留全部原始间隔和输入读数。确保整个过程的电源、浏览器版本、分辨率与负载可比较，结束后恢复原模式。
- 单独测量松手。每种规模每个版本保留 80 次同步松手的样本。高绑定数量下的成本单独披露，移动的通过结果不能替代它。脚本拒绝覆盖现有输出文件。
  - 复验已收录的样本时，用 `git worktree add --detach ../bd-current 12e05682ac2450d8e26a466b1be5f9b45cdb3558` 准备当时的候选。执行 `./tools/dev exec node tools/performance/release-run.mjs ../bd-baseline ../bd-current releases-local.json` 并与存档比较。
  - 整套重测时，四份对照都以同一干净候选提交为准。当前目录为候选时，用 `./tools/dev exec node tools/performance/release-run.mjs ../bd-baseline . releases-local.json`。确认两侧提交与新规模报告一致，保留上一轮结果，再将本轮的 `releases-local.json` 存为 `reports/release-cost.json`。最终校验直接读取 `reports`，不会自动选取临时文件。
- 四个文件使用相同的两份源代码。测量提交固定运行时，报告与说明可随后提交。核对代码摘要，避免为更新文案重复测量未改变的程序。测试还会检查版本、工作负载、锁文件、环境、实际事件数、松手和每步结果。另按[连续驻留](../tests/performance/soak.md)核验长测。
- 在库仓执行 `./tools/dev exec node tools/performance/evidence.mjs ../bd-baseline`，再运行 `./tools/dev check:all`。如果检查失败，先查错误的工作负载、输入轨迹、行为与同轮空白对照。保留失败和原始分布，明确原因后重新测试，避免混用不同轮次的百分位。
