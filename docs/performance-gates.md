# 性能回归检查

[PR 工作流](../.github/workflows/verify.yml) 调用 `./tools/dev check:all`，其中包含 `./tools/dev test:performance`。GitHub 执行无头短测并复核已提交的正式样本。工作流读取仓库历史以确认受测提交，在隔离目录按独立锁文件安装比较依赖并检查故障用例。它不切换显示器。正式性能数据在固定的本机环境采集。

## 两类预警

1. **实时快检。** 在新浏览器中覆盖 15 组规模与工作负载，逐点核对位置、投放目标和清理。每项测 12 步，用中位数筛查持续的慢路径。万绑定普通拖动和千绑定平移上限各 1 毫秒，万绑定平移 1.5 毫秒，千行列表 3 毫秒。小样本不适合比较长尾或展示优化比例。
2. **正式样本。** 复算[基础基准](performance.md)的九项预算，要求三个浏览器均完成兼容性检查。另从每个版本每项 384 次移动中重新计算最近秩的 P50、P95 和 P99。普通负载 P95 上限为 1 毫秒，全量渲染 10,000 行的压力项只做同任务比较。每项不得高于基线 P95 × 1.1 加 0.2 毫秒，给 0.1 毫秒级计时粒度留出余量。对于 1,000 和 10,000 个平移绑定，移动 P95 还不得超过已交付 dev.3 的 0.2 × 1.1 + 0.2，即 0.42 毫秒。

另对 [#66](https://github.com/RunWorldZBL/better-drag/issues/66) 发现的成本逐项核验。各档门槛在采样前固定，按同一窗口、轨迹及版本对照判定。首轮销毁未通过的[数据与原因](performance-evidence/README.md)独立保留。

| 项目 | 基准和样本 | dev.4 上限 |
| --- | --- | --- |
| 1 或 100 个绑定的松手 | 每版每档 4 × 20 次 | 取 1 毫秒和同轮 dev.3 P95 × 1.1 + 0.2 毫秒中较低者 |
| 1,000 或 10,000 个绑定的松手 | 每版每档 4 × 20 次 | 至少比同轮 dev.3 降低 25%，同时分别不超过 dev.2 的 1.0、4.6 毫秒 |
| 1,000 或 10,000 个绑定的整组创建和销毁 | 各取四轮中间两值的平均 | 同轮 dev.3 与存档 dev.3 中较低者的 75%。千绑定历史值 11.10、12.35 毫秒，万绑定历史值 864.70、1,256.45 毫秒 |

可信主鼠标在原目标按下、移动四步并松手。校验触点编号和按键，确认唯一结束发生在对应的可信松手分发中，同时核对每步位移及终点。缺样本、混入合成事件、过早或重复结束都会导致采样失败。每个版本每档有 80 个有效样本才重新计算百分位。采样命令保留行为正确但偏慢的样本，验收命令单独判断预算。

屏幕报告中，每档的原生显示节奏、空白、原生处理和候选单元素拖动的平均回调频率应与设置相差不超过 5%。普通拖动在 60 Hz 下同步处理 P95 不超过 1 毫秒，120 与 144 Hz 下不超过 0.5 毫秒。长间隔占比不超过 2%。千行排序、千手势和第三方库的结果供对照，保留真实波动，不用其相对名次决定发布。

## dev.4 追加测量的核对方法

[三轮复测](performance-evidence/README.md)按记录的时间依次为 C、D、E。三轮都按基础、规模、松手和同任务对照的顺序采集。完整校验按此顺序连接每轮四个原始 JSON 的文件字节，核对各轮 SHA-256，要求采样时间严格递增。C 必须只在千绑定销毁上超过原门槛，D 和 E 必须分别通过，正式数据必须取千绑定销毁耗时居中的完整一轮。实屏与长期驻留单独验证。

运行 `./tools/dev exec node --test tests/performance/replications.test.ts` 可以独立复验。若更换受测版本或重新采样，原有报告及其摘要属于历史证据。用新版本的方案重新核验，避免用新的摘要覆盖原始记录或为达到预算而选取不同轮次的单项结果。

## 复验与更新

[工具迁移](https://github.com/RunWorldZBL/better-drag/issues/74) 后，新测量按当前 TypeScript 脚本的路径和字节计算摘要。核验 1.0.0 的存档时，[校验器](../tools/performance/archive.ts) 从测量提交 `26f545c` 读取当时的 JavaScript 脚本，不执行历史代码。库、未迁移的夹具与依赖锁仍按当前检出核对。复验需要保留受测提交的 Git 历史。复核已有报告时直接在原检出运行 `./tools/dev exec node tools/performance/evidence.ts`。该入口只接受原始测量脚本的摘要。

重新采样会写入下列 `reports/` 路径。先创建独立工作树，在该目录运行测量命令，保留原检出中的记录。新样本只用于对照，不能直接替换 1.0.0 的发布证据。

```sh
git worktree add --detach ../bd-measure HEAD
cd ../bd-measure
./tools/dev install --frozen-lockfile
./tools/dev exec npm ci --prefix tests/comparisons --ignore-scripts --no-audit --no-fund
```

- 以已发布到私有仓的 dev.3 为直接基线。从[规模测试](performance-scale.md)指定的已验证检出构建对照，配对执行四轮，保留 `reports/scale.json`。按[复杂负载说明](../tests/comparisons/README.md)隔离安装测试依赖。正式报告用带 Git 历史的同一份检出，执行 `./tools/dev exec node tests/comparisons/run.ts --baseline ../bd-baseline --output reports/comparison.json`。从压缩包解出的目录无法记录基线提交号，只用于试跑方法。每次更改对照版本时都要核实基线提交、源码摘要和许可。
- 在同一块屏幕上按[显示测试](performance-display.md)完成三个模式的独立试验。把三个 JSON 对象按 60、120、144 Hz 的顺序保存为 `reports/display.json` 数组。保留全部原始间隔和输入读数。确保整个过程的电源、浏览器版本、分辨率与负载可比较，结束后恢复原模式。
- 单独测量松手。每种规模每个版本保留 80 次同步松手的样本。高绑定数量下的成本单独披露，移动的通过结果不能替代它。脚本拒绝覆盖现有输出文件。
  - 复验已收录的样本时，用 `git worktree add --detach ../bd-current 26f545c4ae2a96da646c486cb78a448e5ad3a916` 准备当时的候选。执行 `./tools/dev exec node tools/performance/release-run.ts ../bd-baseline ../bd-current releases-local.json` 并与存档比较。
  - 整套重测时，四份对照都以同一干净候选提交为准。当前目录为候选时，用 `./tools/dev exec node tools/performance/release-run.ts ../bd-baseline . releases-local.json`。确认两侧提交与新规模报告一致，保留上一轮结果，再将本轮的 `releases-local.json` 存为 `reports/release-cost.json`。最终校验直接读取 `reports`，不会自动选取临时文件。
- 四个文件使用相同的两份源代码。测量提交固定运行时，报告与说明可随后提交。核对代码摘要，避免为更新文案重复测量未改变的程序。测试还会检查版本、工作负载、锁文件、环境、实际事件数、松手和每步结果。另按[连续驻留](../tests/performance/soak.md)核验长测。
- 回到保留原始报告的工作树执行 `./tools/dev exec node tools/performance/evidence.ts ../bd-baseline`，该命令复核六份报告，包含基础测量与驻留的实际源码、打包内容和时间一致性。驻留进行时可给命令加 `--comparisons-only` 预查四份对照，但不能代替正式验收。最后运行 `./tools/dev check:all`。如果检查失败，先查错误的工作负载、输入轨迹、行为与同轮空白对照。保留失败和原始分布，明确原因后重新测试，避免混用不同轮次的百分位。
