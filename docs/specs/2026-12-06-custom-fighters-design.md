# 定制角色：按需求单指定宿主和模型生成、不参加正式赛的角色

- 日期：2026-12-06
- 状态：已实现（实施计划 [docs/plans/2026-12-06-custom-fighters.md](../plans/2026-12-06-custom-fighters.md)）
- 范围：`packages/eval`（新命令 `pnpm custom order`、需求单解析、任务说明拼装、落盘、正式流程拒收）、`apps/arena`（`arena:prepare`、对战台分组、角色页）、`eval/tasks/public/`（通用模板）

## 1. 目标

让用户按自己的要求“下单”造角色。用户写一份需求单，包含角色设定、招式要求、宿主、模型和推理强度。模型必须做到需求单里写的内容，没写到的部分自由发挥。

定制角色**不参加正式赛**，只用来自己测试：手动操作、观战，以及和公共角色、陪练、正式作品对打。

## 2. 已确认的决定（用户，2026-12-06）

| 问题 | 决定 | 原因 |
|---|---|---|
| 下单入口 | 命令行加需求文件 | 网页是纯静态页面，表单下单需要新的本地后端 |
| 要求是否自动核对 | 不核对，只写进任务说明 | 用户自己看成品判断 |
| 平衡规则 | 照常约束，校验与正式作品完全相同 | 和正式作品对打的结果才有参考价值，引擎不用改 |
| 方案 | 独立的定制流程，作品放 `custom/` 目录，用 `kind: "custom"` 标记 | 和正式赛的边界写在数据上，不靠命名约定；放进战役机制要到处加过滤，容易漏 |
| 是否进 git | `custom/orders/` 进 git，作品目录不进 | 需求单方便复用和追溯；测试角色不随开源发布，GLB 也不撑大仓库 |

## 3. 需求单

位置：`custom/orders/<id>.md`，进 git。

```markdown
---
id: thunder-monk            # 作品 id = 目录名，格式同战役 id（小写字母、数字、. @ _ -）
host: claude                # claude / grok / opencode / codex / dsh / antigravity
model: claude-opus-5-5
effort: xhigh               # 可选
hours: 2                    # 可选，缺省 3，范围 0.1–3（同战役）
maxTurns: 300               # 可选，缺省 300
spar: 30                    # 可选，缺省 50，范围 1–200
practice: fighter-pool-1    # 可选，缺省不用练习池
---
## 角色
一个雷系武僧，瘦高，穿破旧袈裟……

## 招式
- 掌心雷：飞行道具，出手慢但飞得快
- 一个能把对手打浮空的上勾拳
```

- frontmatter 用 zod 严格校验，字段的含义和约束与战役参赛配置（`campaign-config.ts`）一致，最好复用同一份 schema 片段。有多余字段或值不合法，就报错退出，不启动宿主。
- 正文是自由文本，按模板分节（见 3.1），不做结构化解析，也不做自动核对。
- 需求单只是一个下单文件，`id` 不要求与文件名相同。

### 3.1 模板与 `pnpm custom new`

模板文件 `custom/orders/_template.md` 进 git。用户只需要改 frontmatter 的值，再在各节标题下面填内容。每节的写法提示放在 HTML 注释里：

```markdown
---
id: my-fighter              # 改成作品 id（小写字母、数字、. @ _ -）
host: claude                # claude / grok / opencode / codex / dsh / antigravity
model: claude-opus-5-5      # 宿主认的模型名；opencode 写 <provider>/<model>
effort: xhigh               # 可选，不需要就删掉这一行
hours: 3                    # 可选，0.1–3
spar: 50                    # 可选，1–200
# practice: fighter-pool-1  # 可选，去掉行首 # 启用练习池
---
## 角色设定
<!-- 身份、性格、题材。例：雷系武僧，沉默寡言。留空 = 自由发挥 -->

## 外形
<!-- 体型、服装、配色、标志性特征。例：瘦高，破旧袈裟，手臂缠电光绷带 -->

## 招式
<!-- 每行一招：名字 + 你想要的效果。例：- 掌心雷：飞行道具，出手慢但飞得快 -->

## 打法 / AI
<!-- 希望 AI 怎么打。例：远处放雷压制，对手跳过来就用上勾拳对空 -->

## 其他
<!-- 其余要求 -->
```

- `pnpm custom new <id> [--host <宿主>] [--model <模型>]`：把模板复制成 `custom/orders/<id>.md`，并填好 `id`；给了宿主或模型也一并填上。目标文件已存在时拒绝覆盖。命令结束时打印文件路径。
- 解析需求单时先去掉 HTML 注释。只剩标题、没有内容的节不写进 `TASK.md`（视为自由发挥）。所有节都为空时报错：「需求单没有写任何要求」。
- `id` 仍是模板里的 `my-fighter` 时报错，提醒改成作品 id。
- `pnpm custom order` 拒绝以 `_` 开头的文件名，防止误把模板本身拿去下单。

运行根目录 `root` 写在 `custom/config.json`（进 git），例如 `{"root": "E:/arena-runs"}`。这个目录必须在任何仓库之外，检查方式同战役。

## 4. 任务说明 `TASK.md`

由三部分拼成：

1. **通用造角色说明**：新文件 `eval/tasks/public/custom-base.md`。内容取自 `champion.md` 里与赛季无关的部分（题材、力量感、好读、要能赢），去掉“正式赛季、只有一次机会”这类话。
2. **委托人的要求（必须做到）**：需求单正文去掉注释和空节后原样放入。
3. **收尾说明**（固定文字）：
   - 以上没写到的部分，包括外形细节、其余招式和 AI 打法，都由你自由发挥。
   - 要求和招式预算或规则冲突时，在规则内尽量贴近原意，并在 `DESIGN.md` 写明怎么取舍。

## 5. 运行：`pnpm custom order <需求单> [--dry-run]`

1. 解析需求单，读取 `custom/config.json`。
2. 如果 `custom/<id>/` 已存在，就拒绝运行，避免覆盖旧作品；要重做就换 id。工作区 `<root>/runs/custom/<id>/` 已存在时同样拒绝。
3. 做开跑前检查，与 `runCampaign` 同一套，把检查函数抽出来共用：
   - 工作区各级父目录里不能有宿主说明文件，也不能有 `.git`（`instructionFilesAbove`）；
   - opencode 和 antigravity 的全局配置不能泄漏；
   - Docker 镜像指纹要与当前 `packages/` 一致；
   - 指定了练习池时，池要存在，且池内作品与 `custom/` 下的已有作品不相交。
4. `--dry-run`：做完以上检查后打印拼好的 `TASK.md` 就退出。不建工作区、不启动宿主，也不花钱。
5. 建工作区，写入 `TASK.md`，调用 `runAttempt` 跑一次。宿主隔离开关、antigravity 手动流程和墙钟限额都与战役相同。
6. 结束后读工作区状态：
   - **已报名**：按第 6 节落盘，打印作品目录和网页地址。
   - **未报名、超时或宿主出错**：`custom/` 里不写任何东西。工作区和 `attempt.json` 保留，终端打印原因和工作区路径。

## 6. 产物：`custom/<id>/`（加进 `.gitignore`）

- 源文件：`moves.json`、`fx.json`（如有）、`manifest.json`、`brain.js`、`build.py`、`DESIGN.md`（如有）。
- `out/`：`frames.json`、`fighter.glb`、`anim.json`，取报名时的构建产物原样，不重建。原因与锚点相同：GLB 不是逐字节可复现的。
- `order.md`：需求单原文的副本。
- `custom.json`，例如：

```jsonc
{
  "kind": "custom",
  "id": "thunder-monk",
  "host": "claude", "model": "claude-opus-5-5", "effort": "xhigh",
  "orderHash": "…",       // 需求单原文 sha256
  "packHash": "…",        // moves.json + frames.json，与回放 / 练习池同口径
  "submissionHash": "…",  // submissionHash(…, 2)
  "engineCommit": "…", "imageId": "…",
  "manual": false,        // antigravity 为 true
  "usage": { … },         // 宿主报告的用量，没有就省略
  "wallMs": 0, "finishedAt": "…"
}
```

## 7. 不让定制作品混入正式赛

定制作品本来就不在任何战役里，下面几处再加一道保险。判断依据是：目录里有 `custom.json`，或者 `packHash` 与 `custom/*/custom.json` 中任何一条相同。

- 锚点核对（`ensureAnchorsBuilt`）：锚点与定制作品相同就拒绝。
- 建练习池（`pnpm eval pool build`）、战役开跑前、发布时的相交检查：把 `custom/` 也算进去。
- `collectWorks` / 发布：作品目录里有 `custom.json` 就拒绝。

排名、盲评、赛季总评只读战役数据，不需要改。

## 8. 网页

- `arena:prepare` 额外扫描 `custom/*/custom.json`，直接用冻结的 `out/`，不构建。产物和源文件拷到 `public/custom/<id>/`，并写 `public/custom/index.json`。`custom/` 不存在或为空时跳过，不报错。
- 对战台（`duel-roster.ts`）新增分组「定制角色」，排在正式参赛作品之后、参考角色之前。标签为 `<名字> · <模型> · 定制`，对战台里的键是 `custom:<id>`。手动操作、观战和对打的流程与其他角色相同。
- 角色页：定制角色在设计说明旁加一栏「委托要求」，显示 `order.md` 的正文（去掉 frontmatter），沿用现有的 `md.ts` 渲染。

## 9. 测试

单元测试用注入的假 `run`，写法同战役测试，不调用真实宿主：

- 需求单：合法单、缺字段、多余字段、宿主不在枚举里、`hours` 越界、所有节都为空、`id` 未改、文件名以 `_` 开头；注释被去掉，空节不进 `TASK.md`。
- `pnpm custom new`：生成的文件能直接通过解析（只差填内容），目标已存在时拒绝。
- `TASK.md` 拼装：三部分齐全，正文原样保留。
- 运行：`custom/<id>/` 已存在时拒绝；`--dry-run` 不建工作区；未报名时 `custom/` 不写任何东西；报名成功后 `custom.json` 字段齐全，`packHash` 与产物一致。
- 拒收：锚点、练习池、发布遇到定制作品时都报错。
- 网页：`arena:prepare` 带进定制角色；对战台分组和标签正确；角色页显示委托要求。

实现完成后，用便宜模型（opencode + deepseek）真跑一单，验证全流程。花费单独征求用户同意后再跑。

## 10. 不做

- 网页表单下单（需要本地后端，以后有需要再加；需求单格式可以直接作为表单字段）。
- 要求的自动核对。
- 放开平衡规则。
- 在已有定制作品上续改（要改就换 id 重新下单；工作区里看不到旧作品，要保留的设定需要在新需求单里写明）。
