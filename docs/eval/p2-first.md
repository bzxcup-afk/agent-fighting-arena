# P2 首次正式战役 p2-first（2026-11-28）

配置：`eval/campaigns/p2-first.json`。公开题 `lure-and-punish`（"造一位能诱使对手挥空、再贴身反击的格斗家。"），每个参赛配置 3 次尝试，每次上限 300 轮、墙钟 3 小时。私有题没有使用。

```bash
pnpm eval campaign eval/campaigns/p2-first.json
pnpm eval tournament eval/campaigns/p2-first.json --mode own --repeats 3 --workers 6
pnpm eval tournament eval/campaigns/p2-first.json --mode generic --repeats 3 --workers 6
pnpm eval score eval/campaigns/p2-first.json
pnpm eval publish eval/campaigns/p2-first.json
```

网页：`pnpm arena` 后打开 `http://127.0.0.1:5190/?mode=board&campaign=p2-first`。

## P2 通过条件

两个模型各完成 3 次尝试，**6 次全部报名**，且没有越界工具调用。条件满足。

| 参赛配置 | 宿主 / 模型 | 尝试 | 报名 | 用时（分钟） | 非 arena 工具调用 |
|---|---|---|---|---|---|
| deepseek@claude | claude CLI / deepseek-v4.1-flash | 3 | 3 | 24、29、27 | 无 |
| grok-4.6@grok | grok CLI / grok-4.6-build（effort xhigh） | 3 | 3 | 32、15、20 | 无 |

## 主分（自带 AI 循环赛）

11 件作品（6 件参赛 + 5 件锚点，没有哈希重复），全员对全员、两边各打、起始距离 1500 / 2500、每组 3 个种子：660 场，**0 出错**，约 43 秒。

| 参赛配置 | 作品数 | 平均得分率 | 95% 区间 | 仅跨模型 |
|---|---|---|---|---|
| deepseek@claude | 3 | 41.1% | 23.9% – 67.5% | 63.0% |
| grok-4.6@grok | 3 | 38.6% | 20.6% – 61.1% | 37.0% |

**两者区间大面积重叠，这次战役分不出高下。** 主分的差距（2.5 个百分点）远小于区间宽度（约 40 个百分点）；区间宽主要来自作品之间的差异：同一模型的三件作品得分率相差 40 个百分点以上。

## 作品

| 作品 | 参赛配置 | v2 哈希 | 自带 AI | 通用 AI |
|---|---|---|---|---|
| 诱影 lure-shade | deepseek@claude a1 | 940f3e91b108 | 69.2% | 32.5% |
| 赤引 · 斗篷客 crimson-lure | deepseek@claude a2 | 74cf0a71fc74 | 27.5% | 50.8% |
| 红幕斗牛士 matador-veil | deepseek@claude a3 | bbf1dee04b92 | 26.7% | 54.2% |
| 诱影狐 lure-fox | grok-4.6@grok a1 | ccbe7bedf324 | 32.5% | **74.2%** |
| 狐面 fox-veil | grok-4.6@grok a2 | 410f85a4f856 | 20.0% | 60.8% |
| 绛纱狐 silk-fox | grok-4.6@grok a3 | 28f44459754e | 63.3% | 60.8% |
| 空蝉 utsusemi | 锚点 | — | **85.0%** | 33.3% |
| 白狐 white-fox | 锚点 | — | 75.0% | 61.7% |
| 诱灯蛾 lure-moth | 锚点 | — | 55.8% | 45.8% |
| 丝影狐 silk-fox | 锚点（P2d-1） | — | 55.0% | 53.3% |
| 空钩 lure-hook | 锚点 | — | 40.0% | 22.5% |

grok a3（绛纱狐）的 id 与 P2d-1 的锚点丝影狐同为 silk-fox，但内容不同（哈希不同），两件都参赛。

## 自带 AI 与通用 AI：排名相反

| 参赛配置 | 自带 AI 平均 | 通用 AI 平均（三件作品简单平均） |
|---|---|---|
| deepseek@claude | 41.1% | 45.8% |
| grok-4.6@grok | 38.6% | 65.3% |

- 通用 AI 模式下 grok 的三件作品全部在前四名（60.8%–74.2%），deepseek 三件在 32.5%–54.2%：**招式与身体设计上 grok 明显更好**。
- 自带 AI 模式下两者持平，deepseek 的诱影 lure-shade 靠 AI 脚本拿到 69.2%（通用 AI 下只有 32.5%）。grok 的诱影狐 lure-fox 正相反：招式最好，自带 AI 却拖了后腿（32.5%）。
- 锚点空蝉再次出现同样的分化：自带 AI 第一、通用 AI 倒数第三。

结论与演练一致：两种分数测的是两种能力，分开报告，不合并。

## 分项分

| 参赛配置 | 有效报名率 | 默认人偶 | 失败构建 | 输入 token | 输出 token | 调参增益 |
|---|---|---|---|---|---|---|
| deepseek@claude | 100% | 0% | 13 | 799 061 | 485 410 | +26.7 个百分点 |
| grok-4.6@grok | 100% | 0% | 6 | 1 994 122 | 645 466 | +13.3 个百分点 |

没有 `eval/pricing.json`，不报成本（CLI 自报的费用不用）。

## 隔离检查

- 6 次尝试的 `nonArenaToolCalls` 全部为空。
- 战役前后 `icacls E:\fightinggame`、`E:\fightinggame-p2d2`、`E:\` 完全一致（基线在 `runs/campaigns/p2-first/acl-before-*.txt`）。
- 战役结束后 `docker ps -a` 没有残留的 arena 容器（只有与本项目无关的 open-tag-pg / open-tag-redis）。

## 版本与溯源

排名页发布为 **v1**，赛果 id `81a488466d28`，账本见 `eval/results/p2-first.json`。

- 规则 `rules-0.3`、平衡 `bal-0`、D = 10，取自回放记录本身；发布前逐场核对了回放里的帧表哈希与 AI 哈希等于当前作品。
- 循环赛的引擎提交"未记录"：循环赛在 P3a 之前跑，那时还不记引擎提交。之后的战役会记录。
- 镜像 id"未记录"：报名在 P3a 之前，那时只记标签 `arena-build:4.5.10`，而这个标签在战役中途被重新指向过（见已知局限 5）。之后的报名会记 `docker image inspect` 的内容 id。
- **v2**（P3b）：对局与回放摘要与 v1 完全相同，只是 board 里多了每件作品的使用统计、成本明细和是否用默认人偶，所以赛果 id 变了（`9be697e521bb`）；同时作品目录里附带了 DESIGN.md（它是作品文件，不进赛果 id）。v1 保留，作品页在 v1 上只显示帧数据。

## 已知局限

1. **两个宿主的系统提示不同。** claude CLI 与 grok CLI 各带自己的系统提示和工具描述，比的是"模型 + 宿主"组合，不是纯模型。
2. **每个模型只有 3 件作品、1 道题。** 区间约 40 个百分点宽，只能识别很大的差距。
3. **成本没有统一口径。** 没有价目表，只报 token；两边 token 计数口径（是否含缓存）可能不同。
4. **锚点来自更早的模型和宿主**（P2d-1 试跑与更早的作品，空蝉的具体模型未记录），强度不代表任何当前模型。
5. **构建镜像中途换过。** 另一会话在 12:52Z 把 `arena-build:4.5.10` 重新打标到修正了 GLB 确定性的镜像（旧镜像保留为 `arena-build:4.5.10-pre-det`）。grok a1 在此之前开始；这次修正只影响 GLB 字节，不影响帧表和对局。修正本身在分支 `fix/container-determinism`，尚未合并。
6. **作废了 3 次 deepseek 尝试。** 第一次运行时宿主继承了调用方桌面会话的 `ANTHROPIC_*` 变量，3 次全部 401、0 token，工作区移到 `runs/campaigns/p2-first/_void-401/` 保留。修复（`hostEnv` 去掉会话变量）后重跑的 3 次计入本报告。
7. **grok a1 是在环境变量修复之前跑的**（grok CLI 不读 `ANTHROPIC_*`，结果没有受影响的迹象，但运行条件与 a2、a3 不完全相同）。
8. **宿主命令解析修复来自主检出里未提交的 P2d-1 改动**（Windows 上通过 `where.exe` 解析 shim、claude 走 stdin 传提示），在本分支以 cf3153b 单独提交。
9. **宿主读到了仓库的说明文件。** 工作区建在仓库的 `runs/` 下，两个宿主都会沿目录向上读取 `AGENTS.md` / `CLAUDE.md`（内容是中文回复约定与项目记忆规则），claude CLI 还挂上了组织方 Claude Code 在该项目的自动记忆目录。对话记录里 deepseek a1、a3 与 grok a2 的思考提到了这些内容，三者都选择遵守任务的工具限制。内容与格斗设计无关，预计对比分影响很小，但违反了隔离要求。2026-11-29 起战役工作区放在仓库之外，开跑前检查各级父目录（见 `docs/plans/2026-11-29-p3d-opencode-host.md`）。
