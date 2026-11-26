# P1d-2 平衡重做报告（2026-11-27）

> **状态：在 STOP-1 处停止，等待用户裁定。** 只调成本的校准 6 轮后未达标（最高胜率始终 100%，支配组合 43–46 个）。按计划，第 4 节的反应延迟研究**没有执行**，没有注册或发布任何平衡版本；`ACTIVE_BALANCE` 仍为 `bal-0`，`REACTION_DELAY` 仍为 10。

## 1. 陪练 AI 针对性调整前后

本轮给通用 AI 加了按对手招式表的针对性调整（Task 3）：射程被压制时贴近、对手有当身时多用投、远离指令投射程、对手有全身无敌技时不压起身、在够不着的距离连续挨打后主动贴近。

### 1.1 同一角色四种风格互打（`brass-ram`）

命令：`pnpm fight batch fighters/brass-ram --styles balanced,pressure,zoner,counter --repeats 8 --startX 1500,2500 --workers 10 --out runs/p1d2-styles-brass-ram`（192 场，50.5 秒，出错 0）

| 风格 | P1d（调整前，`runs/styles-brass-ram`） | P1d-2（调整后） | 胜 / 平 / 负 |
|---|---:|---:|---|
| `pressure` | 59.4% | 60.4% | 55 / 6 / 35 |
| `zoner` | 59.4% | 56.3% | 54 / 0 / 42 |
| `balanced` | 41.1% | 46.9% | 45 / 0 / 51 |
| `counter` | 40.1% | 36.5% | 32 / 6 / 58 |

最高与最低之差：19.3 → **23.9 个百分点**。针对性调整没有缩小风格之间的差距，`counter` 风格更弱了。

### 1.2 三个陪练互打

命令：`pnpm fight batch fighters/spar-pressure fighters/spar-zoner fighters/spar-counter --repeats 8 --startX 1500,2500 --workers 10 --out runs/p1d2-spar`（96 场，26.4 秒，出错 0）

| 对阵（左侧得分率） | P1b（`runs/p1b`，各 24 场） | P1d（D = 8，各 24 场） | P1d-2（各 32 场） |
|---|---:|---:|---:|
| spar-counter vs spar-pressure | 77.1% | 91.7% | 60.9% |
| spar-counter vs spar-zoner | 4.2% | 12.5% | 3.1% |
| spar-pressure vs spar-zoner | 25.0% | 37.5% | 34.4% |

排名：spar-zoner 81.3%，spar-pressure 36.7%，spar-counter 32.0%。`spar-counter` 对 `spar-pressure` 的压制明显减弱（77–92% → 61%）；`spar-zoner` 仍压制另外两个。

## 2. bal-0 探测（单风格口径）

命令：
- `pnpm balance probe --bal bal-0 --mode single --workers 10 --out runs/p1d2-probe-bal-0`（4272 场，出错 0）
- `pnpm balance probe --bal bal-0 --mode per-pair --workers 10 --out runs/p1d2-probe-bal-0-perpair`（4336 场，出错 0）

| 口径 | 支配组合 | 最高胜率 | 最高平均胜率 | 按被支配的陪练分：zoner / pressure / counter |
|---|---:|---:|---:|---|
| 上一轮逐对（`runs/probe-bal-0`，AI 调整前） | 47 | 100% | — | 23 / 17 / 7 |
| 本轮逐对 | 43 | 100% | 97.2% | 23 / 16 / 4 |
| **本轮单风格** | **45** | **100%** | **97.2%** | 22 / 18 / 5 |

单风格口径的平均胜率前 10：

| 候选 | 风格 | 场次 | 平均胜率 |
|---|---|---:|---:|
| arch-zoner | zoner | 72 | 97.2% |
| rand-13 | zoner | 72 | 94.4% |
| rand-3 | zoner | 56 | 89.3% |
| rand-2 | balanced | 56 | 87.5% |
| rand-17 | zoner | 56 | 87.5% |
| arch-grappler | pressure | 56 | 85.7% |
| rand-14 | pressure | 56 | 85.7% |
| rand-18 | balanced | 56 | 85.7% |
| rand-6 | balanced | 56 | 83.9% |
| rand-9 | balanced | 56 | 83.9% |

要点：
- 改成单风格口径、加入 AI 针对性调整后，支配组合仍有 45 个，与上一轮（47 个）几乎一样。"逐对挑风格"不是主要原因。
- 被支配最多的是 **spar-zoner**（22 个）：它在陪练互打里排第一（81.3%），却被大量合成候选 100% 击败，其中包括成本只有 343 的 `arch-long-reach`（用 `counter` 风格）。P1d 时 `arch-long-reach` 是 100% 击败 spar-counter；AI 调整后，被它利用的对象换成了 spar-zoner。
- `arch-zoner`（成本 642）用同一个 `zoner` 风格对三个陪练平均 97.2%，这是真正"全面支配"的候选，说明飞行道具相关的成本也确实偏低。

## 3. 只调成本的校准 ——【STOP-1 触发】

命令：`pnpm balance calibrate --from bal-0 --version bal-1 --max-iter 6 --workers 10 --out runs/p1d2-calibrate --write runs/p1d2-calibrate/bal-1.json`（退出码 1）

结果：**未通过（达到迭代上限）**

| 轮次 | 最高胜率 | 支配组合 | 应用 | 受阻 |
|---|---|---|---|---|
| 1 | 100.0% | 45 | reach、projectile、grab、invuln、counter、buff、rush | — |
| 2 | 100.0% | 45 | reach、projectile、grab、invuln、counter、buff、rush | — |
| 3 | 100.0% | 44 | projectile、grab、invuln、counter、rush | reach、buff |
| 4 | 100.0% | 46 | projectile、counter | grab、invuln、rush |
| 5 | 100.0% | 46 | projectile、counter | — |
| 6 | 100.0% | 43 | projectile、counter | — |

系数变化（仅作记录，**未发布**；参数文件在 `runs/p1d2-calibrate/bal-1.json`，不在 `packages/spec`）：

| 系数 | 原值 | 新值 |
|---|---:|---:|
| `cost.lEffW` | 30 | 40 |
| `cost.invAir` | 20 | 30 |
| `cost.invAll` | 35 | 53 |
| `cost.projBase` | 40 | 93 |
| `cost.projSpeedW` | 200 | 465 |
| `cost.projLifeW` | 100 | 231 |
| `cost.rushW` | 20 | 30 |
| `cost.counterWinW` | 3 | 9 |
| `cost.counterBase` | 15 | 35 |
| `cost.cgrabBase` | 40 | 61 |
| `cost.buffBase` | 20 | 26 |
| `cost.buffPctW` | 4 | 6 |

第 6 轮的支配组合前 10（全部 100%，各 24 场）：

| 候选 | 组 | 被支配的陪练 | 风格 |
|---|---|---|---|
| arch-long-reach | reach | spar-zoner | counter |
| arch-zoner | projectile | spar-counter | zoner |
| arch-grappler | grab | spar-zoner | pressure |
| arch-grappler | grab | spar-counter | pressure |
| rand-1 | grab | spar-zoner | counter |
| rand-2 | invuln | spar-pressure | balanced |
| rand-2 | invuln | spar-zoner | balanced |
| rand-3 | projectile | spar-pressure | zoner |
| rand-3 | projectile | spar-zoner | zoner |
| rand-6 | invuln | spar-zoner | counter |

结论：
- 飞行道具成本已经涨了一倍多（`projSpeedW` 200 → 465），支配组合数仍在 43–46 之间波动，最高胜率一直是 100%。**只调成本不能消除支配**，与 P1d 的判断一致。
- 按陪练分布几乎不变（第 6 轮 zoner 22、pressure 16、counter 5）。支配主要来自"某个候选 + 某种风格"在结构上克制某个陪练 AI，而不是招式定价。

## 4. 反应延迟研究

**未执行。** STOP-1 要求校准未达标时立即停止，不做 Step 5 之后的任何步骤。

（工具已就绪：`pnpm balance reaction --delays 6,8,10,12,14 --matches 40 --out runs/p1d2-reaction`。Task 4 开发时的小样本试跑（每档 4 场，仅供参考，不作结论）：对空成功率 D = 4 为 67%，D = 10 为 73%，D = 20 为 6%；确反成功率 D = 4 为 51%，D = 10 为 0.5%，D = 20 为 12%，不单调。）

## 5. 用户裁定

（待填写）

## 6. 发布与回归（Task 6 填写）

（待填写）
