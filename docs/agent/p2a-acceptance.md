# P2a 验收：模型从零制作角色并报名（2026-11-27）

> **状态：已完成。**

## 1. 验收设置

- 工作区：`runs/p2a-accept/ws1`（MCP 配置 `.mcp.json`，任务 `TASK.md`，说明 `SKILL.md`）
- 题目：造一位能诱使对手挥空、再贴身反击的格斗家
- 限额：构建 30、对练 50、3 小时

## 2. 模型与宿主

- 用户原话：「我用 deepseek harness」，并贴回了 agent 的最终总结。这里照原样记为"DeepSeek harness"。具体模型 ID 没有记录：`submission.json` 的 `author` 为 `null`，agent 没有填 `manifest.json` 的作者配置（脚手架给出的 manifest 只有 `specVersion` 和 `name` 两项）。
- **宿主越界（宿主所为，不是 arena 工具所为）**：据 agent 自述，会话开始时 `E:\fightinggame` 的 Windows 文件权限挡住了沙箱工作区授权，宿主（DeepSeek harness 的沙箱）按其诊断技能用官方脚本修复了一次。控制方只读核对了 `runs/p2a-accept/acl-recovery/acl-report-*.jsonl`：
  - 只有一处改动：对 `E:\fightinggame` 做了 `grant_dacl`，给当前登录用户的 SID 补了一条 FullControl 允许 ACE（原先缺 WRITE_OWNER）；
  - 原 DACL 已备份，记录了回滚命令（`pwsh … acl-backup-*.json.ps1 … -Restore…`）；
  - 没有移除任何包相关的 ACE（`packageObjects: []`）。
  - 这是工作区之外的写入，还改了仓库根目录的权限，违反 `TASK.md` 的"不要读写本目录以外的任何文件"。`arena_*` 工具日志里没有任何越界调用，越界发生在宿主层。本次验收没有运行回滚脚本，也没有改动任何权限，是否回滚由用户决定。
  - 计时：`state.json` 的创建时间到第一条日志调用约 16 分钟（第一次 `arena_status` 显示已过 1016612 ms），这段时间没有 arena 工具调用，推测与 ACL 修复和启动有关（日志里没有直接记录）。

## 3. 结果

**报名成功。** 角色 `utsusemi`（空蝉 Utsusemi），提交目录 `runs/p2a-accept/ws1/.arena/submission/utsusemi`，包含 `DESIGN.md`、`brain.js`、`build.py`、`fx.json`、`manifest.json`、`moves.json`。

| 项目 | 数据（来自 `state.json` / `submission.json` / `log.jsonl`） |
|---|---|
| 哈希 | `c455393b3dfdff422b4fc6477394d0d7906ca72d66a44f4f23e417ec3f9f4696` |
| 预算 | 790 / 1000（5L 90、5H 85、2L 75、j.H 84、5SP 161、2SP 159、super 136） |
| 默认人偶 | 否（`defaultBody: false`）；仍用了 15 个默认通用动作（idle、walk、crouch、jump、dash、block、hitstun、knockdown、wakeup、throw、thrown、win 等） |
| 冒烟 | 0 超时 / 0 异常 / 0 非法 |
| 构建 | 4 / 30（第 2 次业务失败，其余成功） |
| 对练 | 45 / 50（30 次工具调用，n 合计 45）；预览 0 / 40 |
| 用时 | `elapsedMs` 3376161 ms（约 56 分钟，报名后第一次 status）；日志首尾相距约 40 分钟 |

### 工具调用统计（`log.jsonl`，模型自己的 56 条）

| 工具 | 成功 | 失败 |
|---|---|---|
| arena_get_spec | 11 | 0 |
| arena_list_roster | 1 | 0 |
| arena_scaffold_fighter | 1 | 0 |
| arena_status | 3 | 0 |
| arena_build | 4 | 0 |
| arena_validate | 5 | 0 |
| arena_spar | 30 | 0 |
| arena_submit | 1 | 0 |

"失败 0"只表示工具调用本身没出错。业务层的失败不计入：5 次 `arena_validate` 里有 4 次返回 `ok:false`，`arena_build` 有 1 次返回 `ok:false`（见 §4）。所以 Step 1 脚本"列出全部失败调用"的输出为空，试错过程要看 `summary`。

> 说明：日志最后一条 `arena_status`（elapsedMs 3748158）是验收者在做完日志分析后运行 `pnpm -s agent status` 追加的，不是模型所为。上表统计的是追加之前的 56 条，模型自己的最后一条是 16:23:36 的 `arena_status`。

### 与 agent 自述核对

| 自述 | 数据 | 结论 |
|---|---|---|
| 最终对练 6 战 6 胜 | 对练文件 040–045：6 场全胜 | 属实 |
| 小局 4:0 / 4:1 / 4:0 | pressure 2:0+2:0；zoner 2:0+2:1；counter 2:0+2:0 | 属实 |
| 0 超时 / 0 异常 / 0 非法 | 040–045 的 `stats` 全为 0 | 属实 |
| 对练 45/50，构建 4/30 | `state.json` used 同 | 属实 |
| 约 56 分钟 | 3376161 ms = 56.3 分钟 | 属实（含约 16 分钟无工具调用的启动期；日志首尾 40 分钟） |
| 预算 790/1000，哈希 c455393b…，defaultBody false | `submission.json` 同 | 属实 |
| 6 个文件，交付路径 `fighters\utsusemi` | 该目录存在，6 个文件大小与提交目录一致 | 属实 |
| 沙箱里 rng 不是可调用函数 | `packages/ai-runtime/src/sandbox.ts` 里 rng 是对象 `{next,int,chance}`；`brain.js` 第 11–19 行做了兼容 | 属实，见 §4 |

**未发现与自述不符的数字。** 需要补充：（1）"6 战 6 胜"只是最后一轮；整个过程 45 场里，16:18 之前的大部分对练都是败或平（见 §4）。（2）DESIGN.md 里"自己挥空被惩罚每局 1–3 次"等描述没有逐项核实。

### 独立复核

**`pnpm fight verify`**：对 `runs/p2a-accept/ws1/runs/spar-045-spar-counter.json` 运行，报"角色 utsusemi 没有构建产物：先运行 pnpm fg build fighters\utsusemi"。verify 按记录里的角色 id 去 `fighters/<id>` 找，agent 角色不在仓库的 `fighters/` 下。

> Ruling: 跳过 `fight verify` 的复核，用批量对战代替 — 为了让 verify 能找到角色，需要把 agent 的角色拷进 `fighters/` 并重新构建，会改动仓库并引入 Blender 构建，brief 也允许跳过 — 错了的代价：没有对单场对练记录做逐帧重放，批量对战只验证了结果统计，没有核对对练文件本身的真实性。

**批量对战**（命令与 brief 一致：`--repeats 5 --startX 1500,2500 --workers 10 --seed 1`，输出在 `runs/p2a-accept/batch`，被 git 忽略）：共 120 场，用时 17.3 秒，出错 0 场，AI 超时 / 异常 / 非法输出均为 0。

| 排名 | 角色 | 胜率 | 胜 / 平 / 负 |
|---|---|---|---|
| 1 | utsusemi | 100.0% | 60 / 0 / 0 |
| 2 | spar-zoner | 46.7% | 28 / 0 / 32 |
| 3 | spar-counter | 27.5% | 16 / 1 / 43 |
| 4 | spar-pressure | 25.8% | 15 / 1 / 44 |

作品对三个陪练（每个对手 20 场，两个出生点 × 先后手 × 5 次）：对 spar-pressure 20–0，对 spar-zoner 20–0，对 spar-counter 20–0。

解读：agent 的结果得到独立复核，不是只在自己跑的几场里赢。但 100% 也说明这三个陪练偏弱，而且作品可能对它们过拟合：DESIGN.md 里直接写了 spar-pressure 的 2SP 指令投范围 800 u 等细节，brain.js 虽然读对手招式表，但调参是对着这三个对手做的。对这批对手之外的泛化没有测。

## 4. 摩擦点

日志时间为 UTC，来自 `log.jsonl`。

1. **规范没写出 `rng` 的形状。** 现象：agent 自述早期版本因 rng 不是可调用函数而整场静默返回中立输入；`brain.js` 第 11 行注释"沙箱里的 rng 不一定是函数"。位置：15:43:35 `arena_get_spec ai`。原因：规范 §6.1 只写"`rng`：带种子的确定性随机数"，实际是冻结对象 `{next, int, chance}`（`sandbox.ts`），规范没写；§6.3 又说 `Math.random` 被替换成带种子版本，容易让人把 rng 当函数。**文档误导。** 而且这类错误被吞成中立输入，agent 难以察觉。
2. **moves.json 机制积木的字段名靠猜。** 现象：第一次 `arena_validate`（15:47:45）报 `5SP.rush.fromFrame/toFrame` 必填，`rush.{distance, frames}` 不被识别；15:48:45 报 `6SP.counter.from` 等必填。原因：规范 §4 机制积木表只写"位移距离、位移帧区间""当身窗口、反击动作"，没有 JSON 字段名；`examples` 只有 paper-crane，没有覆盖 `counter`。校验报错能指出字段名，所以只多花几次调用，没有消耗构建次数。
3. **未构建/过期时校验给出衍生错误。** 现象：15:48:05 的 validate 返回 `built:true, stale:true`，报"每个招式都需要烘焙数据：在 Blender 中创建动作 move_5SP"。原因：moves.json 改动后、重新构建前校验，会得到一批"缺烘焙数据"的衍生错误，盖住真问题。
4. **帧数最小值公式靠试错。** 现象：第 2 次构建（15:49:55）失败，`5L.startup` 实际 9、需 ≥ 10（"按伤害 40 和 L_eff 0.81 m 计算"）等。原因：`arena_get_spec balance` 给了公式，但没有预先算；报错的提示可操作，下一次构建（15:51:02）就通过。整体只浪费 1 次构建，构建用得很省（4/30），没有浪费在无意义的重试上。
5. **对练战报基本够用，但转折点无法从日志确认。** 15:51–16:15 的对练几乎全败或平，16:18 起的 12 场全胜；期间对练之间有 2–4 分钟间隔（15:59、16:01、16:06 等），应是在读战报、改 brain.js。brain.js 改动不需要构建，所以调 AI 没有消耗构建次数。但日志不记录 brain.js 的改动，具体是哪条战报信息促成转折只能推断。
6. **日志对 agent 行为的可见度偏低。** （a）`ok` 只代表工具调用本身成功，业务失败（validate 4 次、build 1 次 `ok:false`）也记为 `ok:true`；（b）`summary` 被截断到约 200 字，`arena_status` 里的 `submitted` 被截成"…"，无法回看完整报错；（c）不记 brain.js 版本；（d）启动期约 16 分钟没有任何记录。
7. **`manifest.json` 作者配置没有被引导填写。** 现象：`author: null`，模型 ID 无从得知。16:20:29 的 validate 对 manifest 报过错，随后构建通过（具体修了什么未逐字核对）。原因：规范 §4.1 写了"作者配置（模型+宿主）"，脚手架和 SKILL.md 没提示要填，也没人校验。
8. **越界。** arena 工具层面没有读写工作区外文件、使用外部素材的迹象（日志里只有 `arena_*` 调用）。宿主层面有一次越界：修改 `E:\fightinggame` 的 ACL（见 §2）。根因是仓库根目录权限挡住了沙箱授权，属环境准备问题，不应由 agent 自行修复。
9. **未核实的点。** DESIGN.md 的帧数表与实际 `frames.json` 是否逐项一致没有核对；`arena_spar` 的战报中静默异常（如 rng 导致的中立输入）不会计入 `errors`，这一点是从代码推断，没有实测。

## 5. 建议的修改（不在本期执行）

**P2a 补丁**

- 规范 §6.1 / SKILL.md 写明 `rng` 是 `{ next(), int(n), chance(p) }` 对象，不是函数；§6.3 说明 `Math.random` 的情况；附一个最小 brain.js 骨架。
- 规范 §4 机制积木表补每种积木的 JSON 字段名和最小示例（`rush`、`counter` 等），或让 `arena_get_spec pack` 附上例子。
- `arena_validate` 在 `stale: true` 时先提示"moves.json 已改动，请先 arena_build"，把衍生错误折叠。
- 日志：`ok` 记录业务结果，`summary` 保留完整错误列表，记录 brain.js 哈希以对应对练场次。**延后的小问题**：MCP 路径里被 SDK 输入校验拒绝的调用（参数不合法）根本没有进日志，日志在这一类错误上不完整，会低估试错次数。
- 脚手架在 manifest 里生成 `author: { model, host }` 占位，`arena_submit` 对缺失给出警告。
- 验收前检查工作区权限（`E:\fightinggame` ACL），并在 TASK.md 里写明"遇到权限问题请停下来报告，不要自行修复"。

**P2b**

- `fight verify` 支持 agent 工作区的角色路径（如 `--fighter-dir`），或让对练记录写入角色包路径，验收复核不用拷贝角色。
- 对练战报增加"被惩罚位置 / 挥空"的文字摘要，并对 brain 静默降级（吞成中立输入）给出显式计数，便于发现 rng 一类问题。
- 增加更强的陪练或固定的"验收对手集"，避免 100% 胜率无法区分强弱；批量复核时加入未见过的对手以测泛化。

**P2d**

- 回合间教练（§6.4）：把对练战报整理成调参建议，agent 不用手读 JSON。
- 独立完成度指标：把超时、异常、构建浪费、宿主越界记入正式指标，并在日志里区分"模型所为"和"宿主所为"。
- 越界检测：除 arena 工具日志外，在宿主层面对比工作区外的文件访问。
