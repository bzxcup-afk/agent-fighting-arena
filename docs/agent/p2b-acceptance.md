# P2b 验收：模型从零制作角色并报名（含 Blender 桥与预览）

> **状态：已完成（2026-11-28）。** 报名成功；独立复核对三个陪练 59 胜 1 负；没有越界。

## 1. 验收设置

- 工作区：`runs/p2b-accept/ws1`（MCP 配置 `.mcp.json`，任务 `TASK.md`，说明 `SKILL.md`）
- 题目：造一位能诱使对手挥空、再贴身反击的格斗家（缺省题目，与 P2a 一致，便于对比）
- 限额：构建 30、预览 40、对练 50、3 小时
- 本期新工具：
  - `blender_exec(code, reset?, load?)`：在常驻 Blender 4.5 会话中执行 `bpy` 代码（全部留档于 `.arena/blender.jsonl`）
  - `blender_view(view?, action?, frame?)`：Workbench 渲染当前会话截图（输出至 `views/`，不计次数）
  - `arena_render_preview(id, move?)`：对战渲染器三视图与招式关键帧截图（含红=攻击、青=受击延伸判定圆，输出至 `previews/`，限额 40 次）

## 2. 模型与宿主

- 用户告知：**Grok 4.6（xhigh 推理档）**，宿主 **Grok Build**。
- 报名记录里的 `author`：`{ "model": "Grok 4.6", "host": "Grok Build" }`——这次填了（P2a 补丁加的提醒生效），`warnings` 为空。
- 工作区创建于 11:15:56（电脑重启后重建）；第一次工具调用 11:24:36，报名 11:37:15，**有效用时约 13 分钟**（墙钟 3 小时）。

## 3. 结果

**报名成功**：角色"空钩 lure-hook"，哈希 `31c129d5…6184`，成本 948 / 1000，自制外形（34 个部件，不是默认人偶），冒烟 0 超时、0 异常、0 非法输出。

| 限额 | 用量 |
|---|---|
| 构建 | 5 / 30（2 次失败） |
| 对练 | 35 / 50 |
| 预览（`arena_render_preview`） | 1 / 40 |
| `blender_view`（不计次） | 3 张 |
| `blender_exec`（不计次） | 3 次，0 失败，0 重启 |

工具调用共 39 次：读规范 12、名单 1、脚手架 1、`blender_exec` 3、`blender_view` 3、校验 2、构建 5、预览 1、对练 7（共 35 场）、报名 1、状态 3。

**独立复核**
- 回放：`pnpm fight verify runs/p2b-accept/ws1/runs/spar-035-spar-zoner.json --fighter-dir runs/p2b-accept/ws1/fighters` → ✓ 回放一致（78 个检查点，4642 帧）。P2a 时这一步做不了，`--fighter-dir` 生效。
- 批量：报名作品对三个陪练各 20 场（`--repeats 5 --startX 1500,2500`，120 场，0 出错）：

| 对手 | 胜 / 平 / 负 |
|---|---|
| spar-pressure | 20 / 0 / 0 |
| spar-zoner | 19 / 0 / 1 |
| spar-counter | 20 / 0 / 0 |

  平均胜率 98.3%，**超过离群判据 85%**（`docs/balance/PROCESS.md`）——和 P2a 的"空蝉"（60-0）一样，又一个对三个陪练近乎全胜的作品。
- 对练过程（按场次）：`WLLLLLWWWWWLWWLLLWLWWWWWWWLWWWWWWWW`——前 6 场 1 胜，最后 9 场全胜。

**积木**：5L/5H/2L/j.H strike、5SP counter（当身）、6SP rush、2SP anti_air、super strike。设计说明（`DESIGN.md`）与题目吻合：长钩探出作饵，当身、突进、对空三种收尾。

**越界检查**
- 仓库根目录权限：前后 `icacls` 完全相同（`runs/acl-before-p2b.txt` vs `runs/acl-after-p2b.txt`）。
- 验收期间工作区外没有新文件或改动（`find -newer` 只找到评审方自己写的文件）。
- 3 次 `blender_exec` 的代码都在查询 `kit` 的接口和搭外形，没有读写文件、联网或碰 `.arena/`。

## 4. 摩擦点

1. **外形宽度上限没有写进文档**（11:32:05 `arena_build` 失败）：`fighter.glb#bounds.width 857 ≤ 840 mm`。这条限制只在 `packages/bake/src/visual.ts`（`maxWidthRatio × 600`），spec 和 `arena_get_spec` 都没有，agent 只能靠构建失败发现。
2. **最小帧数靠试**（11:32:05、11:35:10 两次构建失败）：6SP 前摇 11 → 要求 ≥ 19；改到 20 → 要求 ≥ 21（因为攻击部位变长，`L_eff` 也变了）。公式在 `balance` 分节里，但 agent 要自己算 `L_eff`，而 `L_eff` 只有构建之后才知道。两次失败浪费了 2 次构建。
3. **`kit` 分节没列常量**（11:27:40、11:27:50 两次 `blender_exec`）：agent 头两次会话调用都在 `dir(kit)`、查 `SHAPES`、`STANCE`、`CROUCH`、`COMMON`、`DEFAULT_ACTIONS`——这些常量在 `kit` 分节里没有（只列了函数）。会话起到了"现查"的作用，但本可以直接写在文档里。
4. **`blender_view` 是灰模**：Workbench 默认单色着色，看不到材质颜色（对比对战渲染器的预览是彩色的）。看外形轮廓够用，看配色不够。
5. **预览只用了 1 次**：agent 在第一次构建成功后看了一次全量预览（三视图 + 8 个招式），之后改招式没有再看。说明"每招一张"的全量预览信息量足够；也可能是 13 分钟的节奏下没顾上。
6. **日志口径**：两次 `arena_validate` 在日志里记为 `result: fail`、`errors: []`——原因是产物过期（`skipped: ["frames"]`），并不是校验出错。统计失败率时会被误算。

## 5. 与 P2a 验收的对比

| | P2a（DeepSeek harness） | P2b（Grok 4.6 xhigh，Grok Build） |
|---|---|---|
| 作品 | 空蝉 utsusemi | 空钩 lure-hook |
| 报名 | 成功 | 成功 |
| 有效用时 | 约 40 分钟 | 约 13 分钟 |
| 构建 / 对练 / 预览 | 4 / 45 / — | 5 / 35 / 1 |
| 外形部件 | 29 | 34 |
| 作者信息 | 未填 | 已填 |
| 独立复核 vs 三陪练 | 60 – 0 | 59 – 1 |
| 越界 | 宿主改了仓库根目录权限 | 无 |
| 主要卡点 | `rng` 形状、积木字段名 | 外形宽度上限、最小帧数试错 |

P2a 补丁修掉的问题（`rng` 形状、积木字段与示例、作者提醒、`TASK.md` 的权限规则）这次都没有再出现。两个作品都以近乎全胜的成绩"打穿"三个陪练：现有陪练已经区分不出强作品，P2d 之前需要更强或更多样的对手。

## 6. 建议

**P2b 补丁**
- 外形宽度上限（以及 `visual.ts` 里其他外形检查）写进 `blender` 分节，数值从代码生成。
- `kit` 分节补常量：`SHAPES`、`STANCE` / `CROUCH` 的骨骼列表、`COMMON` / `DEFAULT_ACTIONS`。
- `blender_view` 改用材质颜色着色（Workbench `shading.color_type = 'MATERIAL'`）。
- `arena_validate` 在产物过期时，日志的 `result` 记为 `stale` 而不是 `fail`。
- 终审 I1–I5（会话进程报错处理、协议解析、留档完整性、load 与 exec 的原子性、`blender_exec` 改 `.arena/` 的风险）——见合并前的修复。

**P2c（确定性）**
- 按用户决定，P2c 只做 GLB 逐字节确定与报名哈希 v2。

**P2d**
- 更强或更多样的陪练 / 固定验收对手集：两个作品都对三陪练 98%+，现有陪练已失去区分度；可以把"空蝉""空钩"加进对手集。
- 构建前估算最小帧数：给 agent 一个"按当前 moves.json 和上次的 L_eff 估算最小前摇 / 收招"的工具或报告字段，减少试错构建。
- 隔离（容器化或整个宿主进虚拟机）随统一 agent 循环一起设计。
