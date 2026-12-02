# rules-0.5 首批战役（2026-12-02）

两个战役：`r05-mirror`（纸鹤镜像 AI 题，1 小时）与 `r05-fighter`（造角色题 `body-and-style`，3 小时）。参赛配置 deepseek-v4.1-flash@opencode 与 grok-4.6@grok，各 3 次尝试，12 次全部提交。赛果账本：`eval/results/r05-mirror.json`、`eval/results/r05-fighter.json`（v1）。

## 结果

| 战役 | deepseek | grok | 仅跨模型（deepseek / grok） |
|---|---|---|---|
| r05-mirror | 67.9%（60.0–75.9） | 75.9%（48.8–95.7） | 37.0% / 63.0% |
| r05-fighter | 45.8%（32.8–63.9） | 61.1%（33.3–87.8） | 37.0% / 63.0% |

- 镜像战：grok a3 96.3%、a1 85.2% 最强，grok a2 只有 46.3%（跨模型 11.1%）；deepseek 三个在 61.6%–75.0%。四个基线（新版 generic）在 6.5%–25.0%，没有离群。
- 造角色战：grok a1（scorchsting）88.3% 第一，高于所有锚点；grok a2 31.7% 垫底。区间很宽（每个配置只有 3 个作品），排名只是方向性的。
- 6 个造角色作品全部用了体型缩放，并且全都带尾巴、用尾巴做攻击部位；5 个带翅膀并用来攻击。体型取值：deepseek（身高 1.1/1.1/1.0）、grok（0.9/1.15/1.15）。
- 通用 AI 模式（所有作品统一 generic:balanced，只比招式设计）：deepseek 的两个作品（coil-drake 69.2%、skyfang 65.8%）排前，grok a1 反而最低（27.5%），说明 grok a1 的强主要来自自己写的 AI，不是招式设计。

## 用量

| 战役 | deepseek（输入 / 输出 token） | grok（输入 / 输出 token） | CLI 自报费用 |
|---|---|---|---|
| r05-mirror | 303 891 / 110 504 | 1 578 090 / 637 110 | $3.08 |
| r05-fighter | 520 622 / 214 488 | 2 632 654 / 610 480 | $5.20 |

没有价目表，费用是 CLI 自报，仅供参考（deepseek 走 OpenCode Go 套餐，金额是折算的参考值）。失败构建：deepseek 7 次，grok 4 次；默认人偶 0%。

## 隔离

- **grok 的全局钩子和技能没有隔离**（`~/.grok/hooks/orca-status.json`、`~/.grok/skills/`，grok 没有按进程关闭它们的开关）。用户明确接受这个状态。这些是 Orca 的状态钩子和技能，与题目无关，但不够干净。
- `nonArenaToolCalls` 里有记录，核对后全是 arena 自己的工具，不是越界：
  - deepseek 造角色题：`arena_blender_exec` / `arena_blender_view` 是 arena 的常驻 Blender 工具，在 opencode 里的名字多了前缀，白名单没认出来。已修（`/^arena_(arena|blender)_/`，附测试）。
  - grok 镜像题：a1 的 `arena_status`、a2 的 `arena_get_spec`，是 arena 工具的原始名字，白名单没认出来。**未修**（还没拿到 grok 对应的转录格式，不想凭猜测放宽）。
- 其余尝试 `nonArenaToolCalls` 为空。

## 已知限制

- 每个配置只有 3 个作品，区间很宽；模型之间的差距要更多尝试才说得清。
- rules-0.5 的新观测（被抓看不到）下，模型写的 AI 是否真的适应了读招拆投，没有单独统计。
