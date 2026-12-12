# v0.9 战斗演出固定样本报告

生成命令：`pnpm exec tsx docs/balance/extract-v09-samples.ts apps/arena/public/campaigns/s5-trial/v13 docs/specs/2026-12-12-v09-sample-report.md`
数据根目录：`apps/arena/public/campaigns/s5-trial/v13`
规则：`rules-0.8`　平衡：`bal-5`
回放校验：3600 场、234910 组检查点全部一致；角色包哈希和终局哈希均已核对。

## 样本清单

| 编号 | 主题 | 回放路径 | 对局 | 角色 | 种子 | 版本 | 起止帧 | 焦点帧 | 触发事件 | 哈希 |
|---:|---|---|---:|---|---:|---|---:|---:|---|---|
| 1 | 长连 | `apps/arena/public/campaigns/s5-trial/v13/own/108.json` | 108 | obsidian-fist vs sunshrike | 3016934692 | rules-0.8 / bal-5 | 163–259 | 211 | hit 6SP 132d combo=5 | ✓ |
| 2 | 长连 | `apps/arena/public/campaigns/s5-trial/v13/own/108.json` | 108 | obsidian-fist vs sunshrike | 3016934692 | rules-0.8 / bal-5 | 223–319 | 271 | hit 5L 40d combo=6 | ✓ |
| 3 | 超杀终结 | `apps/arena/public/campaigns/s5-trial/v13/own/6.json` | 6 | obsidian-fist vs shiden-ran | 1833473734 | rules-0.8 / bal-5 | 690–786 | 738 | hit super 408d combo=1 [counter,whiff] | ✓ |
| 4 | 墙角投 | `apps/arena/public/campaigns/s5-trial/v13/own/41.json` | 41 | obsidian-fist vs breaker-vey | 4184109786 | rules-0.8 / bal-5 | 744–840 | 792 | hit throw 120d combo=1 | ✓ |
| 5 | 轻重短连 | `apps/arena/public/campaigns/s5-trial/v13/own/6.json` | 6 | obsidian-fist vs shiden-ran | 1833473734 | rules-0.8 / bal-5 | 889–985 | 937 | hit 6SP 90d combo=2 | ✓ |
| 6 | 飞弹对空 | `apps/arena/public/campaigns/s5-trial/v13/own/3.json` | 3 | obsidian-fist vs storm-monk | 1918689678 | rules-0.8 / bal-5 | 1070–1166 | 1118 | hit 5SP 60d combo=1 [projectile] | ✓ |
| 7 | 挥空反击 | `apps/arena/public/campaigns/s5-trial/v13/own/1.json` | 1 | obsidian-fist vs storm-monk | 2980047484 | rules-0.8 / bal-5 | 1632–1728 | 1680 | hit super 408d combo=1 [counter,whiff] | ✓ |
| 8 | 墙角投 | `apps/arena/public/campaigns/s5-trial/v13/own/1.json` | 1 | obsidian-fist vs storm-monk | 2980047484 | rules-0.8 / bal-5 | 1822–1918 | 1870 | hit throw 120d combo=1 | ✓ |
| 9 | 飞弹对空 | `apps/arena/public/campaigns/s5-trial/v13/own/3.json` | 3 | obsidian-fist vs storm-monk | 1918689678 | rules-0.8 / bal-5 | 2357–2453 | 2405 | hit 5SP 60d combo=1 [projectile] | ✓ |
| 10 | 挥空反击 | `apps/arena/public/campaigns/s5-trial/v13/own/1.json` | 1 | obsidian-fist vs storm-monk | 2980047484 | rules-0.8 / bal-5 | 2893–2989 | 2941 | hit 5H 174d combo=1 [counter,whiff] | ✓ |
| 11 | 轻重短连 | `apps/arena/public/campaigns/s5-trial/v13/own/3.json` | 3 | obsidian-fist vs storm-monk | 1918689678 | rules-0.8 / bal-5 | 3177–3273 | 3225 | hit 6SP 90d combo=2 | ✓ |
| 12 | 超杀终结 | `apps/arena/public/campaigns/s5-trial/v13/own/3.json` | 3 | obsidian-fist vs storm-monk | 1918689678 | rules-0.8 / bal-5 | 3990–4086 | 4038 | hit super 408d combo=1 [counter,whiff] | ✓ |

## 帧事件与哈希

### 1. 长连

- 回放：`apps/arena/public/campaigns/s5-trial/v13/own/108.json`
- 对局与角色：deepseek-v4.1-flash-max@opencode/champion/a1 vs gpt-6.3-astra-xhigh@codex/champion/a1，角色包 obsidian-fist / sunshrike
- 种子：3016934692　规则：rules-0.8　平衡：bal-5　回合：1
- 窗口：163–259，焦点帧：211
- 焦点状态：target mode=hitstun, y=0, air=no, targetWall=no, attackerWall=no, x=-4078, prevTarget mode=hitstun, y=0, air=no, prior=hit 5L 56d combo=4
- 终局哈希：`200a644c`（记录值 `200a644c`）
- 检查点差异：无
- 角色包哈希：一致

| 帧 | 事件 |
|---:|---|
| 211 | hit 6SP 132d combo=5 |

### 2. 长连

- 回放：`apps/arena/public/campaigns/s5-trial/v13/own/108.json`
- 对局与角色：deepseek-v4.1-flash-max@opencode/champion/a1 vs gpt-6.3-astra-xhigh@codex/champion/a1，角色包 obsidian-fist / sunshrike
- 种子：3016934692　规则：rules-0.8　平衡：bal-5　回合：1
- 窗口：223–319，焦点帧：271
- 焦点状态：target mode=hitstun, y=0, air=no, targetWall=no, attackerWall=no, x=-4265, prevTarget mode=hitstun, y=0, air=no, prior=hit 6SP 132d combo=5
- 终局哈希：`200a644c`（记录值 `200a644c`）
- 检查点差异：无
- 角色包哈希：一致

| 帧 | 事件 |
|---:|---|
| 271 | hit 5L 40d combo=6 |

### 3. 超杀终结

- 回放：`apps/arena/public/campaigns/s5-trial/v13/own/6.json`
- 对局与角色：deepseek-v4.1-flash-max@opencode/champion/a1 vs deepseek-v4.1-flash-max@opencode/champion/a3，角色包 obsidian-fist / shiden-ran
- 种子：1833473734　规则：rules-0.8　平衡：bal-5　回合：1
- 窗口：690–786，焦点帧：738
- 焦点状态：target mode=ko, y=0, air=no, targetWall=no, attackerWall=no, x=-419, prevTarget mode=attack, y=0, air=no
- 终局哈希：`fad45ebc`（记录值 `fad45ebc`）
- 检查点差异：无
- 角色包哈希：一致

| 帧 | 事件 |
|---:|---|
| 738 | hit super 408d combo=1 [counter,whiff] |
| 738 | round_end ko winner=0 |

### 4. 墙角投

- 回放：`apps/arena/public/campaigns/s5-trial/v13/own/41.json`
- 对局与角色：deepseek-v4.1-flash-max@opencode/champion/a1 vs gpt-6.2-sol-xhigh@codex/champion/a1，角色包 obsidian-fist / breaker-vey
- 种子：4184109786　规则：rules-0.8　平衡：bal-5　回合：1
- 窗口：744–840，焦点帧：792
- 焦点状态：target mode=knockdown, y=0, air=no, targetWall=no, attackerWall=yes, x=4134, prevTarget mode=thrown, y=0, air=no
- 终局哈希：`00b72f4d`（记录值 `00b72f4d`）
- 检查点差异：无
- 角色包哈希：一致

| 帧 | 事件 |
|---:|---|
| 792 | hit throw 120d combo=1 |

### 5. 轻重短连

- 回放：`apps/arena/public/campaigns/s5-trial/v13/own/6.json`
- 对局与角色：deepseek-v4.1-flash-max@opencode/champion/a1 vs deepseek-v4.1-flash-max@opencode/champion/a3，角色包 obsidian-fist / shiden-ran
- 种子：1833473734　规则：rules-0.8　平衡：bal-5　回合：2
- 窗口：889–985，焦点帧：937
- 焦点状态：target mode=knockdown, y=0, air=no, targetWall=no, attackerWall=no, x=-59, prevTarget mode=hitstun, y=0, air=no, prior=hit 2L 54d combo=1 [counter]
- 终局哈希：`fad45ebc`（记录值 `fad45ebc`）
- 检查点差异：无
- 角色包哈希：一致

| 帧 | 事件 |
|---:|---|
| 937 | hit 6SP 90d combo=2 |

### 6. 飞弹对空

- 回放：`apps/arena/public/campaigns/s5-trial/v13/own/3.json`
- 对局与角色：deepseek-v4.1-flash-max@opencode/champion/a1 vs deepseek-v4.1-flash-max@opencode/champion/a2，角色包 obsidian-fist / storm-monk
- 种子：1918689678　规则：rules-0.8　平衡：bal-5　回合：1
- 窗口：1070–1166，焦点帧：1118
- 焦点状态：target mode=launched, y=966, air=yes, targetWall=no, attackerWall=no, x=-3716, prevTarget mode=air, y=858, air=yes
- 终局哈希：`cd7456a3`（记录值 `cd7456a3`）
- 检查点差异：无
- 角色包哈希：一致

| 帧 | 事件 |
|---:|---|
| 1118 | hit 5SP 60d combo=1 [projectile] |

### 7. 挥空反击

- 回放：`apps/arena/public/campaigns/s5-trial/v13/own/1.json`
- 对局与角色：deepseek-v4.1-flash-max@opencode/champion/a1 vs deepseek-v4.1-flash-max@opencode/champion/a2，角色包 obsidian-fist / storm-monk
- 种子：2980047484　规则：rules-0.8　平衡：bal-5　回合：1
- 窗口：1632–1728，焦点帧：1680
- 焦点状态：target mode=knockdown, y=0, air=no, targetWall=no, attackerWall=no, x=2679, prevTarget mode=attack, y=0, air=no
- 终局哈希：`f1a76e68`（记录值 `f1a76e68`）
- 检查点差异：无
- 角色包哈希：一致

| 帧 | 事件 |
|---:|---|
| 1680 | hit super 408d combo=1 [counter,whiff] |

### 8. 墙角投

- 回放：`apps/arena/public/campaigns/s5-trial/v13/own/1.json`
- 对局与角色：deepseek-v4.1-flash-max@opencode/champion/a1 vs deepseek-v4.1-flash-max@opencode/champion/a2，角色包 obsidian-fist / storm-monk
- 种子：2980047484　规则：rules-0.8　平衡：bal-5　回合：1
- 窗口：1822–1918，焦点帧：1870
- 焦点状态：target mode=knockdown, y=0, air=no, targetWall=yes, attackerWall=no, x=4680, prevTarget mode=thrown, y=0, air=no
- 终局哈希：`f1a76e68`（记录值 `f1a76e68`）
- 检查点差异：无
- 角色包哈希：一致

| 帧 | 事件 |
|---:|---|
| 1870 | hit throw 120d combo=1 |

### 9. 飞弹对空

- 回放：`apps/arena/public/campaigns/s5-trial/v13/own/3.json`
- 对局与角色：deepseek-v4.1-flash-max@opencode/champion/a1 vs deepseek-v4.1-flash-max@opencode/champion/a2，角色包 obsidian-fist / storm-monk
- 种子：1918689678　规则：rules-0.8　平衡：bal-5　回合：2
- 窗口：2357–2453，焦点帧：2405
- 焦点状态：target mode=launched, y=1230, air=yes, targetWall=no, attackerWall=no, x=-840, prevTarget mode=air, y=1152, air=yes
- 终局哈希：`cd7456a3`（记录值 `cd7456a3`）
- 检查点差异：无
- 角色包哈希：一致

| 帧 | 事件 |
|---:|---|
| 2405 | hit 5SP 60d combo=1 [projectile] |

### 10. 挥空反击

- 回放：`apps/arena/public/campaigns/s5-trial/v13/own/1.json`
- 对局与角色：deepseek-v4.1-flash-max@opencode/champion/a1 vs deepseek-v4.1-flash-max@opencode/champion/a2，角色包 obsidian-fist / storm-monk
- 种子：2980047484　规则：rules-0.8　平衡：bal-5　回合：2
- 窗口：2893–2989，焦点帧：2941
- 焦点状态：target mode=hitstun, y=0, air=no, targetWall=no, attackerWall=yes, x=2885, prevTarget mode=attack, y=0, air=no
- 终局哈希：`f1a76e68`（记录值 `f1a76e68`）
- 检查点差异：无
- 角色包哈希：一致

| 帧 | 事件 |
|---:|---|
| 2941 | hit 5H 174d combo=1 [counter,whiff] |

### 11. 轻重短连

- 回放：`apps/arena/public/campaigns/s5-trial/v13/own/3.json`
- 对局与角色：deepseek-v4.1-flash-max@opencode/champion/a1 vs deepseek-v4.1-flash-max@opencode/champion/a2，角色包 obsidian-fist / storm-monk
- 种子：1918689678　规则：rules-0.8　平衡：bal-5　回合：2
- 窗口：3177–3273，焦点帧：3225
- 焦点状态：target mode=knockdown, y=0, air=no, targetWall=no, attackerWall=no, x=248, prevTarget mode=hitstun, y=0, air=no, prior=hit 2L 54d combo=1 [counter]
- 终局哈希：`cd7456a3`（记录值 `cd7456a3`）
- 检查点差异：无
- 角色包哈希：一致

| 帧 | 事件 |
|---:|---|
| 3225 | hit 6SP 90d combo=2 |

### 12. 超杀终结

- 回放：`apps/arena/public/campaigns/s5-trial/v13/own/3.json`
- 对局与角色：deepseek-v4.1-flash-max@opencode/champion/a1 vs deepseek-v4.1-flash-max@opencode/champion/a2，角色包 obsidian-fist / storm-monk
- 种子：1918689678　规则：rules-0.8　平衡：bal-5　回合：2
- 窗口：3990–4086，焦点帧：4038
- 焦点状态：target mode=ko, y=0, air=no, targetWall=no, attackerWall=no, x=-2553, prevTarget mode=attack, y=0, air=no
- 终局哈希：`cd7456a3`（记录值 `cd7456a3`）
- 检查点差异：无
- 角色包哈希：一致

| 帧 | 事件 |
|---:|---|
| 4038 | hit super 408d combo=1 [counter,whiff] |
| 4038 | round_end ko winner=0 |
