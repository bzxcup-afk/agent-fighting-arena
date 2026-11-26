# 平衡版本 bal-1 报告（2026-11-26）

## 1. 通用 AI 修正前后的风格对比

修正通用 AI（按命中时间防飞行道具、远距离 `5 6 5 6` 冲刺逼近、指令投 90 帧冷却）后，对同一个角色采用四种风格互打，排除角色自身差异：

- **P1a 修正前基线**（`runs/p1a-1k`）：`paper-crane@zoner` 62.3%、`brass-ram@zoner` 60.7%、`brass-ram@pressure` 59.3% …… `brass-ram@counter` 39.5%；无飞行道具的 `brass-ram` 使用 `zoner` 也排第二，风格本身不平衡。
- **P1d 修正后实测**：

命令：
- `pnpm fight batch fighters/brass-ram --styles balanced,pressure,zoner,counter --repeats 8 --startX 1500,2500 --workers 10 --out runs/styles-brass-ram`（192 场，39.2 秒，出错 0）
- `pnpm fight batch fighters/paper-crane --styles balanced,pressure,zoner,counter --repeats 8 --startX 1500,2500 --workers 10 --out runs/styles-paper-crane`（192 场，40.4 秒，出错 0）

| 角色 | 风格 | 胜率 | 胜 | 平 | 负 |
|---|---|---:|---:|---:|---:|
| `brass-ram` | `pressure` | 59.4% | 54 | 6 | 36 |
| `brass-ram` | `zoner` | 59.4% | 57 | 0 | 39 |
| `brass-ram` | `balanced` | 41.1% | 39 | 1 | 56 |
| `brass-ram` | `counter` | 40.1% | 36 | 5 | 55 |

| 角色 | 风格 | 胜率 | 胜 | 平 | 负 |
|---|---|---:|---:|---:|
| `paper-crane` | `zoner` | 77.1% | 74 | 0 | 22 |
| `paper-crane` | `balanced` | 50.0% | 47 | 2 | 47 |
| `paper-crane` | `pressure` | 39.1% | 37 | 1 | 58 |
| `paper-crane` | `counter` | 33.9% | 31 | 3 | 62 |

结论：`brass-ram`（无飞行道具）上 `pressure` 已追平 `zoner` 并列第一，但最高与最低风格胜率之差仍为 **19.3 个百分点**（59.4% − 40.1% > 15%），记为 **AI 风格不平衡仍然存在**；`paper-crane` 上 `zoner` 拉大至 77.1%，说明飞行道具自身在当前规则下的压制力仍占主导。

## 2. 反应延迟 D

命令：`pnpm balance delay --workers 10 --out runs/delay`（每档 240 场，共 720 场，均 0 出错；结果目录 `runs/delay`）。

| D | 最大偏离 | 场次 | 出错 |
|---|---:|---:|---:|
| 8（选定） | 41.7% | 240 | 0 |
| 10 | 50.0% | 240 | 0 |
| 12 | 45.8% | 240 | 0 |

选定 **D = 8**（规则：最大偏离最小；差距 < 2% 时优先 10；41.7% 比 D = 10 少 8.3 个百分点）。代码已同步将 `REACTION_DELAY` 从 `10` 更新为 `8`。

D = 8 时的对阵（左侧角色的得分率）：

| 对阵 | 场次 | 得分率 |
|---|---:|---:|
| brass-ram vs paper-crane | 24 | 66.7% |
| brass-ram vs spar-counter | 24 | 8.3% |
| brass-ram vs spar-pressure | 24 | 47.9% |
| brass-ram vs spar-zoner | 24 | 54.2% |
| paper-crane vs spar-counter | 24 | 52.1% |
| paper-crane vs spar-pressure | 24 | 58.3% |
| paper-crane vs spar-zoner | 24 | 20.8% |
| spar-counter vs spar-pressure | 24 | 91.7% |
| spar-counter vs spar-zoner | 24 | 12.5% |
| spar-pressure vs spar-zoner | 24 | 37.5% |

## 3. bal-0 基线探测

命令：`pnpm balance probe --bal bal-0 --workers 10 --out runs/probe-bal-0`（结果目录 `runs/probe-bal-0`）。

一句话结论：`bal-0` 下**存在严重支配性组合**，36 个候选共 4512 场、0 出错，共有 **47 个**支配性组合（胜率 > 80%），最高胜率 **100.0%**，覆盖 `projectile`、`grab`、`invuln`、`rush`、`counter`、`buff`、`reach`、`advantage` 等组。

### 探测结果（bal-0，阈值 80.0%）

| 候选 | 组 | 成本 | 对陪练 | 最强风格 | 场次 | 胜率 |
|---|---|---:|---|---|---:|---:|
| arch-long-reach | reach | 343 | spar-counter | balanced | 24 | **100.0%** |
| arch-zoner | projectile | 642 | spar-pressure | zoner | 24 | **100.0%** |
| arch-zoner | projectile | 642 | spar-zoner | zoner | 24 | **100.0%** |
| arch-rushdown | rush | 706 | spar-counter | zoner | 24 | **100.0%** |
| arch-grappler | grab | 653 | spar-zoner | pressure | 24 | **100.0%** |
| arch-grappler | grab | 653 | spar-counter | pressure | 24 | **100.0%** |
| rand-1 | grab | 679 | spar-pressure | counter | 24 | **100.0%** |
| rand-1 | grab | 679 | spar-zoner | pressure | 24 | **100.0%** |
| rand-2 | invuln | 839 | spar-pressure | balanced | 24 | **100.0%** |
| rand-2 | invuln | 839 | spar-zoner | balanced | 24 | **100.0%** |
| rand-3 | projectile | 684 | spar-pressure | balanced | 24 | **100.0%** |
| rand-3 | projectile | 684 | spar-zoner | pressure | 24 | **100.0%** |
| rand-6 | invuln | 971 | spar-zoner | balanced | 24 | **100.0%** |
| rand-8 | counter | 773 | spar-pressure | balanced | 24 | **100.0%** |
| rand-8 | counter | 773 | spar-zoner | pressure | 24 | **100.0%** |
| rand-9 | buff | 623 | spar-pressure | balanced | 24 | **100.0%** |
| rand-9 | buff | 623 | spar-zoner | pressure | 24 | **100.0%** |
| rand-11 | rush | 691 | spar-zoner | balanced | 24 | **100.0%** |
| rand-14 | grab | 741 | spar-pressure | balanced | 24 | **100.0%** |
| rand-14 | grab | 741 | spar-zoner | pressure | 24 | **100.0%** |
| rand-15 | projectile | 599 | spar-zoner | balanced | 24 | **100.0%** |
| rand-17 | rush | 738 | spar-pressure | counter | 24 | **100.0%** |
| rand-17 | rush | 738 | spar-zoner | balanced | 24 | **100.0%** |
| rand-18 | invuln | 678 | spar-pressure | counter | 24 | **100.0%** |
| rand-18 | invuln | 678 | spar-zoner | balanced | 24 | **100.0%** |
| rand-19 | grab | 904 | spar-pressure | counter | 24 | **100.0%** |
| rand-19 | grab | 904 | spar-zoner | balanced | 24 | **100.0%** |
| rand-20 | projectile | 627 | spar-zoner | balanced | 24 | **100.0%** |
| rand-21 | counter | 654 | spar-pressure | balanced | 24 | **100.0%** |
| rand-22 | invuln | 874 | spar-counter | balanced | 24 | **100.0%** |

## 4. 校准过程

命令：`pnpm balance calibrate --from bal-0 --version bal-1 --max-iter 6 --workers 10 --out runs/calibrate --write packages/spec/src/balances/bal-1.json`（结果目录 `runs/calibrate`）。

### 校准（bal-0 → bal-1）

结果：未通过（达到迭代上限）

| 轮次 | 最高胜率 | 支配组合 | 应用 | 受阻 |
|---:|---:|---:|---|---|
| 1 | 100.0% | 47 | projectile、grab、invuln、buff、advantage | reach、rush、counter |
| 2 | 100.0% | 50 | projectile、buff、advantage | grab、invuln |
| 3 | 100.0% | 49 | advantage | projectile、buff |
| 4 | 100.0% | 49 | advantage | — |
| 5 | 100.0% | 50 | advantage | — |
| 6 | 100.0% | 49 | advantage | — |

系数变化：

| 系数 | 原值 | 新值 |
|---|---:|---:|
| `limits.projectile.minRecovery` | 20 | 26 |
| `tags.invAirR` | 6000 | 6900 |
| `tags.invAllS` | 2000 | 2300 |
| `tags.invAllR` | 10000 | 11500 |
| `tags.projS` | 6000 | 7935 |
| `tags.projR` | 8000 | 10580 |
| `tags.cgrabS` | 3000 | 3450 |
| `tags.cgrabR` | 8000 | 9200 |
| `tags.buffR` | 10000 | 13225 |
| `cost.blockAdvW` | 3000 | 6938 |
| `cost.hitAdvW` | 1500 | 3471 |
| `cost.invAir` | 20 | 23 |
| `cost.invAll` | 35 | 40 |
| `cost.projBase` | 40 | 53 |
| `cost.cgrabBase` | 40 | 46 |
| `cost.buffBase` | 20 | 26 |
| `cost.buffPctW` | 4 | 6 |

原因与人工裁定：5 个受保护真实角色既有 `out/frames.json` 紧贴 `bal-0` 的最小帧数下限，导致 `reach`、`rush`、`counter`（第 1 步）、`grab`、`invuln`（第 2 步）以及 `projectile`、`buff`（第 3 步）均因最小前摇/收招抬升而受阻，第 4–6 轮仅剩 `advantage` 可调。第 6 轮仍剩 49 个支配组合（`rush` 14、`projectile` 11、`invuln` 10、`grab` 5、`counter` 5、`buff` 2、`reach` 1、`advantage` 1）并触达迭代上限。经人工裁定（选择方案 1）：接受当前已收紧 `projectile`/`grab`/`invuln`/`buff`/`advantage` 且兼容全部真实角色的 `packages/spec/src/balances/bal-1.json` 发布为 `bal-1`，在后续版本解耦帧数下限与预算旋钮。

## 5. bal-1 复测

### 真实角色预算变化（`pnpm arena:prepare -- --rebuild`，全部 5 个 `✓`）

| 角色 | `bal-0` 预算 | `bal-1` 预算 | 校验状态 |
|---|---:|---:|---|
| `paper-crane` | 703 | 821 | ✓（≤ 1000） |
| `brass-ram` | 593 | 675 | ✓（≤ 1000） |
| `spar-counter` | 808 | 926 | ✓（≤ 1000） |
| `spar-pressure` | 855 | 979 | ✓（≤ 1000） |
| `spar-zoner` | 765 | 887 | ✓（≤ 1000） |

### 探测结果（bal-1，阈值 80.0%）

命令：`pnpm balance probe --bal bal-1 --workers 10 --out runs/probe-bal-1`（结果目录 `runs/probe-bal-1`）。

候选 36 个，对局 4448 场，出错 0 场；最高胜率 100.0%；支配性组合 47 个。

| 候选 | 组 | 成本 | 对陪练 | 最强风格 | 场次 | 胜率 |
|---|---|---:|---|---|---:|---:|
| arch-long-reach | reach | 343 | spar-counter | balanced | 24 | **100.0%** |
| arch-rushdown | rush | 824 | spar-counter | zoner | 24 | **100.0%** |
| arch-grappler | grab | 719 | spar-zoner | pressure | 24 | **100.0%** |
| arch-grappler | grab | 719 | spar-counter | pressure | 24 | **100.0%** |
| rand-1 | grab | 741 | spar-zoner | pressure | 24 | **100.0%** |
| rand-2 | invuln | 1000 | spar-zoner | balanced | 24 | **100.0%** |
| rand-3 | projectile | 733 | spar-pressure | balanced | 24 | **100.0%** |
| rand-3 | projectile | 733 | spar-zoner | pressure | 24 | **100.0%** |
| rand-8 | counter | 932 | spar-pressure | balanced | 24 | **100.0%** |
| rand-8 | counter | 932 | spar-zoner | pressure | 24 | **100.0%** |
| rand-9 | buff | 700 | spar-pressure | balanced | 24 | **100.0%** |
| rand-9 | buff | 700 | spar-zoner | balanced | 24 | **100.0%** |
| rand-10 | projectile | 545 | spar-zoner | balanced | 24 | **100.0%** |
| rand-11 | rush | 772 | spar-zoner | balanced | 24 | **100.0%** |
| rand-13 | rush | 883 | spar-zoner | zoner | 24 | **100.0%** |
| rand-14 | grab | 776 | spar-zoner | balanced | 24 | **100.0%** |
| rand-15 | projectile | 608 | spar-zoner | balanced | 24 | **100.0%** |
| rand-17 | rush | 816 | spar-zoner | balanced | 24 | **100.0%** |
| rand-18 | invuln | 758 | spar-zoner | balanced | 24 | **100.0%** |
| rand-19 | invuln | 1000 | spar-pressure | counter | 24 | **100.0%** |
| rand-19 | invuln | 1000 | spar-zoner | balanced | 24 | **100.0%** |
| rand-20 | projectile | 668 | spar-pressure | counter | 24 | **100.0%** |
| rand-20 | projectile | 668 | spar-zoner | balanced | 24 | **100.0%** |
| rand-21 | counter | 700 | spar-pressure | balanced | 24 | **100.0%** |
| rand-22 | invuln | 964 | spar-counter | balanced | 24 | **100.0%** |
| rand-23 | rush | 867 | spar-zoner | balanced | 24 | **100.0%** |
| arch-zoner | projectile | 718 | spar-pressure | zoner | 24 | **95.8%** |
| rand-2 | invuln | 1000 | spar-pressure | balanced | 24 | **95.8%** |
| rand-6 | invuln | 995 | spar-zoner | balanced | 24 | **95.8%** |
| rand-11 | rush | 772 | spar-pressure | counter | 24 | **95.8%** |

### 千局回归（`bal-1` + `D = 8`）

命令：`pnpm fight batch fighters/paper-crane fighters/brass-ram fighters/spar-pressure fighters/spar-zoner fighters/spar-counter --repeats 25 --startX 1500,2500 --workers 10 --seed 1 --out runs/p1d-1k`（共 1000 场，用时 225.6 秒，4.4 场/秒；出错 0；AI 超时 0、异常 0、非法输出 0；汇总见 `runs/p1d-1k/summary.json`）。

| 角色 | 胜率 | 胜 | 平 | 负 |
|---|---:|---:|---:|---:|
| `spar-zoner` | 67.5% | 270 | 0 | 130 |
| `spar-counter` | 56.9% | 221 | 13 | 166 |
| `brass-ram` | 45.5% | 177 | 10 | 213 |
| `paper-crane` | 43.1% | 170 | 5 | 225 |
| `spar-pressure` | 37.0% | 146 | 4 | 250 |

抽查回放：`pnpm fight verify runs/p1d-1k/matches/500.json` → `✓ 回放一致（123 个检查点，7346 帧）`。

## 6. 结论与遗留问题

### 结论
1. **反应延迟确定为 `D = 8`**：在 `D ∈ {8, 10, 12}` 的真实角色对局研究中，`D = 8` 最大偏离最低（`41.7%`），已写入运行时默认值。
2. **发布平衡版本 `bal-1`**：对飞行道具（`minRecovery` 20 → 26、`projS/R`、`projBase`）、指令投、无敌、增益与帧数优势收紧了约束与预算权重；5 个真实角色全部免修改通过重烘校验，总预算均落入 `675–979`（≤ 1000）。

### 遗留问题
1. **合成极端/随机角色仍有 47 个 >80% 支配组合**：由于现有旋钮把最小帧数系数与预算权重绑定，而 5 个真实角色既有的 `out/frames.json` 帧数紧贴 `bal-0` 下限，校准在第 1–3 步即无法继续上调 `reach`、`rush`、`counter`、`grab`、`invuln`、`projectile`、`buff`。
2. **AI 风格不平衡仍然存在**：`brass-ram`（无飞行道具）上 `pressure`（59.4%）与 `counter`（40.1%）仍相差 19.3 个百分点（> 15%）。
3. **飞行道具几乎无法跳过（规则事实）**：角色跳跃顶点与空中受击框高度约 `1400 u`，胸口发射的飞行道具高度约 `1200 u`，除顶点极少数帧外无法直接跳过，进攻方主要依赖防住后走近。
4. **探测仅覆盖通用 AI**：当前探测使用通用 AI 的四种性格，参赛 Agent 自写 AI（如精准防反或连段脚本）在同样配招下可能打出更高胜率。

### 下一步建议（`bal-2`）
1. 在 `knobs.ts` 中拆分「纯预算权重（`cost.*`）」与「最小帧数系数（`frames.*`、`tags.*`、`limits.*`）」，允许在不破坏既有角色帧表的前提下进一步拉高极端模板成本（如将 `arch-long-reach` 从 343 压入预算制约范围）。
2. 在 P2 之前讨论是否调整跳跃高度或飞行道具竖直生成高度/碰撞高度，使“前跳越波”成为可靠对策。
3. 针对 `counter` 风格（40.1%）进一步调优通用 AI 逻辑，缩小角色无关的风格差距。
