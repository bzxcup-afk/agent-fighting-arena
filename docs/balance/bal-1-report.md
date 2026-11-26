# 平衡版本 bal-1 报告（2026-11-26）

> **撤回说明（2026-11-26 评审后）**：本报告第 4 节的校准**没有达标**（6 轮后仍"达到迭代上限"，最高胜率始终 100%，支配组合 47–50 个）。按 P1d 计划的规定，这种情况应当停下来请人裁定，而不是发布。复测也表明 bal-1 与 bal-0 的支配组合数相同（都是 47 个），却让 5 个真实角色的成本平均上涨约 120。因此：
> - **bal-1 不发布**：生效版本仍为 `bal-0`；校准得到的参数存档在 `docs/balance/bal-1-rejected.json`（版本名改为 `bal-1-rejected`，不在注册表里）；
> - **D 维持 10**：第 2 节的三档"最大偏离"（41.7% / 50.0% / 45.8%）主要由具体对阵的强弱决定，每个对阵只有 24 场，抽样误差约 ±10 个百分点，不足以区分 D；
> - 第 1–5 节的数据保留作为记录；第 5 节的千局回归是在 bal-1 + D = 8 下跑的，回滚后不再代表当前版本。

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

## 5. bal-1 复测（未发布，仅作记录）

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

## 6. 结论与遗留问题（评审后改写）

### 结论
1. **校准没有达标，bal-1 不发布**：bal-0 和 bal-1 下各有 47 个胜率超过 80% 的支配组合，上调成本和最小帧数系数没有起作用。
2. **支配主要来自 AI 的克制关系，而不是招式定价**：最便宜的支配者 `arch-long-reach`（4 个普通技，射程 1500，成本只有 343）对竹影 24 战全胜，对铁犀却是 0%。成本最低的角色能横扫某个陪练，说明陪练的固定风格 AI 可以被针对，调成本系数解决不了。"每个陪练单独挑最强风格"的口径放大了这一点。
3. **反应延迟 D 维持 10**：本次研究的指标对 D 不敏感，结论不成立。
4. **通用 AI 修正有效但不充分**：`brass-ram` 上压制风格已追平控距风格（都是 59.4%），但最强与最弱风格仍差 19.3 个百分点；`paper-crane` 用控距风格达到 77.1%。

### 遗留问题
1. **陪练 AI 可被针对**：需要先让陪练对不同打法更稳健，平衡探测的结论才有意义。
2. **AI 风格不平衡仍然存在**（见第 1 节）。
3. **飞行道具几乎无法跳过（规则事实）**：跳跃顶点与空中受击框高度都约 1400 u，胸口高度（约 1200 u）的飞行道具只在顶点附近几帧能跳过。
4. **探测只覆盖通用 AI**：参赛者自己写的 AI 可能更强。

### 重新设计 P1d 的建议
1. 先提升陪练 AI 的稳健性（例如按对手打法切换风格、对长射程牵制有对策），再做探测。
2. 支配口径改为"对 3 个陪练的平均胜率"，或者对一组更强的应对 AI 计算，不再逐个陪练挑最强风格。
3. 校准只调成本权重（`cost.*`），不动最小帧数系数，避免把现有角色卡死。
4. 研究 D 时用对它敏感的指标（对空成功率、确反成功率），并且加大样本量。
5. 在 P2 之前讨论跳跃高度、飞行道具高度这两条规则。
