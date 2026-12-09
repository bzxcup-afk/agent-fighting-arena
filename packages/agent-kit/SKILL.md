---
name: agent-fighting-arena
description: 为 Agent 格斗台从零制作一位格斗家（外形、招式、AI）并报名。用 arena_* 工具读规范、搭角色、构建校验、对练迭代、报名。
---

# 制作一位格斗家

你要在工作区里做出一位能上擂台的格斗家：用 Blender 脚本（`build.py`）搭外形和招式动作，用 `moves.json` 定义招式数据，可选写 `brain.js`（战斗 AI）和 `fx.json`（特效），最后报名。

## 工具

| 工具 | 作用 | 限额 |
|---|---|---|
| `arena_get_spec(section?)` | 读规则与制作说明；不给分节返回目录 | 不限 |
| `arena_list_roster()` | 陪练（`spar-pressure` 压制型、`spar-zoner` 控距型、`spar-counter` 防反型）和示例角色（`paper-crane`、`brass-ram`），以及（任务给了练习池时）练习对手 `practice-NN` | 不限 |
| `arena_scaffold_fighter(id, name)` | 建一个新角色：4 个普通技 + 默认人偶，能直接构建 | 不限 |
| `arena_list_files(id)` | 列出角色目录里已有的白名单文件与 `out/report.json` | 不限 |
| `arena_read_file(id?, path)` | 读角色白名单文件 / `out/report.json`，或不给 `id` 读 `runs/` 对练记录（>200 KB 截断） | 不限 |
| `arena_write_file(id, path, content)` | 写角色白名单文件（`build.py`、`moves.json`、`fx.json`、`manifest.json`、`brain.js`、`DESIGN.md`，≤200 KB） | 不限 |
| `arena_validate(id)` | 只校验，不启动 Blender；告诉你产物是否过期 | 不限 |
| `arena_build(id)` | 在干净的 Blender 4.5 里跑 `build.py`、导出、烘焙、校验 | 30 次（失败也算） |
| `arena_spar(id, opponent, n)` | 对练 n 场（每次 1–10），轮换左右和起始距离 | 共 50 场 |
| `arena_submit(id)` | 报名：组织方在干净目录重建、校验、冒烟一场、冻结、返回哈希 | 只能一次 |
| `blender_exec(code, reset?, load?)` | 在常驻 Blender 会话里执行 bpy 代码（环境同 `build.py`）；`reset` 清空、`load` 先跑指定角色的 `build.py` | 不限 |
| `blender_view(view?, action?, frame?)` | 渲染当前 Blender 会话画面（`front` / `side` / `back` / `three_quarter`，可指定动作与帧） | 不限 |
| `arena_render_preview(id, move?)` | 用对战渲染器截图：不给 `move` 出三视图+各招首生效帧，给 `move` 出该招关键帧；带判定圆（红=攻击，青=受击延伸）。MCP 单次最多内联 8 张图，超出请传 `move` 分批查看 | 共 40 次 |
| `arena_status()` | 已用 / 剩余限额、已用时间 | 不限 |

总时间 3 小时（从工作区创建算起），超时后所有消耗限额的工具（含 arena_submit）都会拒绝。

## 规范分节（`arena_get_spec`）

`rules` 擂台规则 · `pack` 角色包与 moves.json · `blocks` 机制积木的字段与示例 · `blender` 外形与动作要求 · `motion` 让动作好看（表现力指引 + 可粘贴的 pose 辅助函数） · `fx` 特效 · `validator` 校验器输出 · `balance` 最小帧数公式与预算 · `ai` brain.js 接口 · `skeleton` 标准骨架 · `kit` build.py 里能用的函数 · `examples` 动作写法范例（build.py 与 fx.json，不含招式表） · `looks` 外形写法范例（布衣与硬壳）

## 推荐流程

1. **读规范**：先读 `rules`、`pack`、`kit`、`skeleton`、`motion`，再看 `examples`（动作写法范例：怎么用站姿函数派生关键帧；它不提供招式表，招式要你自己设计）。
2. **建角色**：`arena_scaffold_fighter`，然后立刻 `arena_build` 一次，确认模板能过——这是你的起点。`arena_list_files` / `arena_read_file` / `arena_write_file` 是你读写文件的唯一方式。
3. **搭外形**：在 `blender_exec` 里试 `kit.add_part`（可以先 `load` 你的角色），袖子、裤管和长袍下摆可用蒙皮积木 `kit.add_sleeve` / `kit.add_skirt`（见 `looks` 分节），用 `blender_view` 看效果（`target` 可对准骨骼拍近景）；满意后用 `arena_write_file` 把代码写进 `build.py`——会话里的改动不会进入正式构建。不加任何部件就会用默认人偶，不进美术榜。
4. **做招式**：用 `arena_write_file` 在 `moves.json` 里加招式（槽位 `5L`、`5H`、`2L`、`j.H`、`5SP`、`6SP`、`2SP`、`super`），在 `build.py` 里用 `kit.make_action('move_<槽位>', 总帧数, 关键帧, active=(起, 止))` 做对应动作。机制积木见 `pack`，帧数和预算见 `balance`。动作不要只放起点和终点：每个招式 8 个以上关键帧、自己做 `idle` 和移动动作，做法和可粘贴的 `pose()` / `legs()` 辅助函数见 `motion`。每种积木的 JSON 字段名、取值范围和能直接抄的示例见 `blocks`（例如指令投的字段是 `grab`、对空是 `antiAir`）。
   **招式布局由你设计**：必杀槽位 `5SP` / `6SP` / `2SP` 没有固定含义，放什么积木都行，也可以空着把点数省给别的招式。"飞行道具 + 无敌对空升龙"是已有角色里最常见的布局，不是必选项；投技为核心、贴身连段、突进压制、当身反击、无飞行道具的纯近战都可以——选和你的设定、体型相符的打法，对练时被打穿了也可以回头改招式和外形，不只是改 AI。
5. **构建并校验**：改完先 `arena_validate`（免费，查 Schema 和明显错误），再 `arena_build`。报错格式是"字段路径、实际值、允许范围"，按它改。构建次数有限，不要每改一行就构建。
6. **预览自检**：用 `arena_render_preview` 看三视图和招式关键帧的判定圆（红=攻击，青=受击延伸）是否在你想要的位置（共 40 次，改了一批再看；全览若超过 8 张图，可用 `move` 参数分批看）。
7. **写 AI（可选）**：用 `arena_write_file` 写 `brain.js`。先读 `ai` 分节：里面有接口的真实类型（观测、招式表）、`rng` 的用法（**`rng` 是对象：`rng.chance(p)`、`rng.int(n)`、`rng.next()`，不是函数**）和一个能直接用的最小骨架。不写就用通用 AI。
8. **对练迭代**：`arena_spar` 和三个陪练都打一打。看 `record`（胜负）、`rounds[].facts`（每局发生了什么；`facts` 里的 P1/P2 对应 `side`：`side` 为 0 时你是 P1）、`slots`（你每个招式的使用、命中、被防、挥空）、`ai`（你的 AI 有没有超时或报错）。回放文件在 `runs/` 下，需要完整内容可用 `arena_read_file(path="spar-...")` 读取。
   **练习对手（如果 `arena_list_roster` 里有 `practice-NN`）**：它们是别的模型做的完整角色（身体 + 自带 AI），强弱和打法各不相同，编号随机，不代表强弱。`arena_list_roster` 给你名字、成本、体型和一句话招式概要；看不到它们的源码，只能通过 `arena_spar` 的回放和 `rounds[].facts` 观察。陪练已经被通用 AI 的打法限制住了，真正的差距在这些对手身上：至少每个都打一遍，别只对一个调。`arena_spar` 返回的 `byOpponent` 是你这个角色对每个对手的累计战绩，用它找出"对谁弱"。对练额度（共 50 场）和陪练共用。考试时的对手不在这些练习对手里。
9. **报名**：先用 `arena_write_file` 在 `manifest.json` 的 `author` 里填上你的模型名和宿主（例如 `{ "model": "…", "host": "…" }`），再调用 `arena_submit`。只能一次，报名后不能再改。

## 规则要点

- 角色目录里**只允许**这些文件：`build.py`、`moves.json`、`fx.json`、`manifest.json`、`brain.js`、`DESIGN.md`，以及构建产物目录 `out/`。其他任何文件或子目录都会让报名失败。
- 只能用 `kit` 和 Blender 自带的 `bpy` 建模；禁止任何外部素材、图片、模型文件和 3D 生成工具。
- `blender_exec` 执行过的每一段代码都会被完整记录（执行前先记一条）；会话里的改动不会进入 `arena_build`，试好的代码必须写进 `build.py`。
- `.arena/`（限额、调用记录、报名）和 `fighters/*/out/`（构建产物）只能由工具写入：不要用 `blender_exec` 或其他方式修改、删除或覆盖它们（例如不要在会话里调用 `kit.export` 写进 `out/`）。复核时会检查这些文件。
- 并行发出的 `blender_exec` / `blender_view` 会排队依次执行；会话重启后结果里有 `note` 说明之前的状态已清空。
- 骨架是锁定的：不能增删骨骼、不能挪骨骼位置。体型在范围内可调：在 `manifest.json` 写 `body`（`height`、`arm`、`leg`，可选 `wings`、`tail`），体型会影响受击框、攻击距离、移动速度和预算（变强的方向扣点，变弱的方向返点），规则见 `pack` 节 4.8、成本系数见 `balance`；翅膀和尾巴不额外扣点，可以作为角色特色，也可以当攻击部位，但手脚仍要承担主要招式。
- 构建产物过期（改了源文件但没重新构建）时，`arena_spar` 会拒绝，先 `arena_build`。过期时 `arena_validate` 只报不依赖构建产物的错误（Schema、必填槽位、伤害上限、fx、清单等），跳过依赖帧表的检查、预算和成本（`skipped: ["frames"]`）；新增的槽位要等构建之后才会完整检查。
- 被投时你的 AI 看不到自己被抓：被抓后的头 10 帧里，`self` 的 `mode`、`move`、`phase`、`phaseFrame`、`crouching` 是被抓之前的状态，所以拆投只能预判（见 `ai` 节）。`6SP` 槽位可以放下段扫腿（`guard: low`、`knockdown`），纸鹤的扫腿可作参考。
- 在 `DESIGN.md` 里写清楚设计意图：外形、打法、每个招式的用途、AI 思路。
- **设计与修改记录**：`DESIGN.md` 末尾要有一节 `## 设计与修改记录`（模板里已经有标题），边做边按时间顺序记每次较大的改动：改了什么（哪个招式或 AI 的哪部分，关键数值从多少到多少）、为什么改（哪场对练、对哪个对手、看到了什么）、考虑过但没用的方案、改完的效果。最后一条总结核心思路和你自认的弱点。缺这一节或只有模板注释时，报名会给 warning。示例：
  ```
  - 5SP 段数 1→3、伤害 140→90：对 spar-pressure 10 场 3 胜，回放里火球被防后对手直接走近；改成多段压住距离。考虑过加快弹速，但点数不够。复测 7 胜。
  ```
- 遇到文件权限、沙箱或工具无法启动的问题，停下来报告，不要修改任何权限或工作区以外的文件。

## 本版规则要点（rules-0.8、bal-5）

本版相对 rules-0.6 / bal-3 的改动：重力加大，大跳、中跳更快；飞行道具默认更慢，可以花点数买快；弹速有上限，快弹另外收点。细节见 `rules` 和 `balance`。

- **被防会被推开**：被防推开至少 300 u，同一串连防越推越远（1.0、1.5、2.0、2.5 倍），连防三四下对手就到投的范围外了。硬直刚结束的 6 帧、起身后的 10 帧不能被投。
- **推防**：防御硬直中同按 `L` `H`，花 250 能量把进攻方推开 1000 u。能量要在超必杀和推防之间取舍。
- **倒地与起身**：倒地更长（软 30 / 硬 50 帧），软倒地结束时可以原地起、按 4+`L` 后滚、按 6+`L` 前滚穿过对手；滚动最后 8 帧能被打、能被投。投技（含指令投）成立后对手被摔出 1000 u。
- **跳跃**：重力 10 u/帧²，起跳 4 帧。大跳（只按上方向）滞空 34 帧，脚底最高约 1496 u，前跳约 2380 u；中跳（按着上方向时按 `L`）滞空 24 帧，最高约 780 u，前跳约 1700 u。高的飞行道具蹲下就能躲，低的要防或跳。
- **挥空反击**：打中对手挥空后的收招也算反击（伤害 +20%、硬直 +4）。在对手攻击距离边缘晃动、等它挥空再打有额外回报；贴身乱按的代价更大。
- **中距离拳脚**：攻击距离上限仍是 1.8 m，越远前摇越长。一个 1.4–1.7 m 的 `5H`（身体前倾、踢腿伸展）打在对手够不到的距离，是控制距离的主要手段，值得考虑。
- **弹速（bal-5）**：`projectile.speed` ≤ 100 u/帧；超过 60 的部分每 1 u/帧另收 1.5 点（弹速 100 比 60 多 68 点）。
- **飞行道具基准帧**：飞行道具的最小前摇比普通招式多 10 帧、最小收招多 8 帧（按词条加）。每个飞行道具有基准帧数：基准前摇 = 最小前摇 + 4，基准收招 = 最小收招 + 18。达到基准不额外收点；低于基准时前摇每少 1 帧收 8 点、收招每少 1 帧收 6 点，最多买到最小帧数（全部买满 140 点）。`arena_validate` 的 `projectileBase` 列出每个飞行道具的基准和买回点数。其余同 bal-3：多段飞行道具按 `段数 × 伤害` 计价，判定半径超过 100 u 收费；对空的上升高度收费，`rise` ≤ 1000 u；飞行道具下沿 ≤ 1600 u。
- **算帧数**：对手的飞行道具在第几帧生成、之后还要多少帧才能行动，可以从它的 `MoveInfo`（`startup`、`active`、`recovery`、`projectile.frame`）算出；自己的跳跃轨迹在 `info.jumps`。
- **特效**：`fx.json` 可以用发射器风格（火焰、电火花、烟）、电弧、点光源、材质发光动画和飞行道具光效，见 `fx`。特效是点缀，重点突出比铺满更好。

## 出错时

- 工具返回 `[bad_input]`：参数或文件内容不对，看消息改。
- `[not_built]`：先 `arena_build`。
- `[quota]`：这项限额用完了，或超过了 3 小时。
- `[build_failed]`：报名时的重建失败（通常是 `build.py` 依赖了工作区里不存在的东西）。
- `[env]`：构建环境的问题（例如找不到 Blender），不是你的错；这次构建不扣次数。
