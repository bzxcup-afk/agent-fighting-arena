# 评测（P2d-2）

`pnpm eval campaign|tournament|score <配置文件>`：批量运行尝试、循环赛、评分。代码在 `packages/eval/`。

`pnpm eval publish <配置文件> [--out <目录>]`：把已跑完循环赛的战役发布成一个**不可变的版本**（默认 `apps/arena/public`，不进 git）。发布前逐场核对回放里的帧表哈希、AI 哈希与当前作品一致，全部对局的规则、平衡版本、D 一致；有出错场次、作品集合不一致或哈希对不上时拒绝。输出：

- `campaigns/<名>/v<N>/board.json`：排名、作品（含溯源字段）、分项分、每场对局摘要（与 `score` 同口径），以及 `snapshot`（版本号、赛果 id、规则 / 平衡版本 / D、循环赛参数、引擎提交、回放摘要、自助法参数）；
- `campaigns/<名>/v<N>/fighters.json` 与 `fighters/<entryId>/`：每件作品的渲染产物；
- `campaigns/<名>/v<N>/own|generic/<index>.json`：每场回放（去掉了本机路径）；
- `campaigns/<名>/versions.json`、`campaigns/index.json`：版本列表与战役列表；
- **`eval/results/<名>.json`（进 git）**：账本，每个版本一条。

赛果 id 是 board 去掉发布时间、发布者和版本号后的 sha256：同一份赛果在任何机器上重新发布得到同一个 id，不会生成新版本；账本里已有、本机缺文件时按账本的版本号重新生成。新版本生成后要提交账本。版本目录先写到临时目录再整体改名，失败不留半成品，旧版本永不改动。

然后 `pnpm arena`，打开 `http://127.0.0.1:5190/?mode=board&campaign=<名>`。

## 锚点对手（`eval/anchors/`）

锚点是早先几次验收 / 试跑里模型做出的报名作品，**原样冻结**（源文件 + 当时报名时的构建产物 `out/`），每次循环赛都在场：

- 三个陪练已经被打穿（这几件作品对它们都在 95% 以上），不能再区分强弱；
- 不同战役都和同一组锚点打，分数才能跨战役比较。

`anchors.json` 记录每个锚点的来源、模型、宿主和 v2 报名哈希（源文件 + 完整 `out/frames.json`）。`ensureAnchorsBuilt` 每次循环赛前核对哈希，对不上就拒绝开打。

为什么连 `out/` 一起提交：容器构建的 GLB 目前不是逐字节可复现的（同一份源文件多次构建，`fighter.glb` 不同，帧表相同），重新构建会改变 v2 哈希。冻结原产物才能保证锚点就是当时报名、当时对练的那件作品。

### 加新锚点

由用户决定，不自动加入：把报名目录的源文件和 `out/`（`frames.json`、`fighter.glb`、`anim.json`）拷进 `eval/anchors/<id>/`，用 `submissionHash(源文件, 目录, 2)` 算哈希，连同来源、模型、宿主追加到 `anchors.json`。改动锚点会让新旧战役的分数不可比，报告里要写明。

## 练习池（`eval/practice/`）

开发期 `arena_spar` 只能打通用 AI 风格的陪练，对它们已经没有梯度；练习池是冻结的、匿名的 LLM 作品，让模型在开发期就能面对真实对手。设计见 `docs/specs/2026-12-02-practice-opponent-pool-design.md`。

    pnpm eval pool build r05-fighter,p2-first --kind fighter --out eval/practice/<池 id> [--size 8] [--seed N]

- 候选来自已发布战役（`apps/arena/public/campaigns/`）最新版本的**参赛作品**，不含锚点 / 基线。按当时的得分率分档：强 ≥ 0.6、弱 < 0.35、其余中；8 个 = 强 3 / 中 3 / 弱 2，档内先洗牌再在各战役间轮流取。固定种子，同样的输入得到同样的池。
- 输出 `pool.json` + `practice-01…` 条目目录（编号洗牌后匿名；fighter 池含 `moves.json`、`fx.json`、`manifest.json`（去掉 `author`）、`brain.js`、`out/`；brain 池只有 `brain.js` 与 `manifest.json`）。输出目录已存在则拒绝：池内容变动必须换新池 id。池进 git（冻结产物含 `out/`，理由同 `eval/anchors/`）。
- **不相交**：池条目与赛季锚点、本战役的参赛作品不能是同一件（造角色池比 `packHash`，只写 AI 池比 `brain.js` 哈希）。建池、战役开跑前（`pnpm eval campaign`）、发布时（`pnpm eval publish`）都检查，相交就拒绝。池条目只来自更早的战役；某个条目日后被选为锚点，必须换新池。
- 战役配置 `"practice": "<池 id>"` 启用；缺省或 `"none"` = 旧条件。每次尝试的 `attempt.json`、账本 `eval/results/<名>.json`、`board.json` 快照都记 `{id, hash, kind, entries}`（没用池时没有这个键，已发布赛果的 id 不变）；`pnpm eval score` 的报告写明"练习池是实验条件的一部分"。
- 清单的 `balance` 取来源战役比赛时的平衡版本（榜单快照），条目按它加载：冻结的对手按原平衡版本出场。一个池只能有一个平衡版本。
- S3 用 `fighter-pool-2`（来自 `s2-champion`，2026-12-08）；`fighter-pool-1` 留给旧战役复现。
- 池 id 会出现在 agent 能看到的错误信息和工作区状态里：用中性名（如 `fighter-pool-1`），不要用来源战役名。
- 分档：先用绝对阈值；阈值分不出强中弱三档时（例如只写 AI 的候选得分率都在 0.46–0.96）改按候选集合内的得分率排名三分位。
- **有池和无池的战役分数不能直接比较**，除非明确把"池"当作被比较的变量。池本身从不进循环赛得分。

## 题目

- `eval/tasks/public/`：公开题，提交进 git。
- `eval/tasks/private/`：不公开变体题，已加入 `.gitignore`，不提交。

## 美术盲评

1. `pnpm eval blind <配置文件>`：从战役最新发布的版本生成盲评集 `campaigns/<名>/blind/`。作品用由作品哈希派生的别名，只带渲染文件（不带名字、作者、设计说明、AI）；用了默认人偶的作品不参加（spec D9）。
2. 打开 `?mode=blind&campaign=<名>` 两两比较"外形更好看""招式更好读"。投票存在浏览器里，评完点"导出投票"，把文件放到 `eval/art/<名>.json` 并提交（它是可复核的原始记录）。
3. `pnpm eval art <配置文件> [--votes <文件>]`：按 Bradley–Terry 出分（平局各半胜；1000 = 虚拟平均对手），自助法给 95% 区间，按模型取平均（锚点不计）。结果写到 `campaigns/<名>/art.json`，排名页"美术盲评"一节显示。盲评不计入主分。

盲评集换了作品（例如新版本多了作品）后，旧投票里不认识的别名会让 `pnpm eval art` 报错：旧票需要重新评。

## AI 战役（只写 AI，镜像战）

题目配置里写 `"kind": "ai", "fighter": "<公共角色 id>"`（例如 `eval/campaigns/p3d-mirror.json`）。每次尝试的工作区预置公共角色（`fighters/mirror/`），模型只能写 `brain.js`、`manifest.json`、`DESIGN.md`，建角色、构建、Blender、预览工具关闭；报名时角色文件取组织方的原件，只带走模型写的 AI。循环赛作品 = 各次报名 + 4 个基线（通用 AI 的 balanced / pressure / zoner / counter 驾驶同一个角色）；只跑 `--mode own`。发布、版本、账本、排名页与造角色战役相同。

## 定制角色（`custom/`）

按需求单指定宿主和模型造一个角色，**不参加正式赛**。设计见 `docs/specs/2026-12-06-custom-fighters-design.md`。

    pnpm custom new <id> [--host <宿主>] [--model <模型>]   # 由 custom/orders/_template.md 生成需求单
    pnpm custom order custom/orders/<id>.md [--dry-run]     # 下单；--dry-run 只检查并打印 TASK.md

- 需求单：改 frontmatter（id、宿主、模型、推理强度、时长、对练次数、练习池），在「角色设定 / 外形 / 招式 / 打法 / 其他」各节下面写要求；HTML 注释是提示，会被去掉；空着的节 = 自由发挥。
- 需求单进 git；作品 `custom/<id>/`（源文件、冻结的 `out/`、`order.md`、`custom.json`）不进 git。
- 运行根在 `custom/config.json`，必须在仓库之外；工作区 `<root>/runs/custom/<id>/`。开跑前检查与战役相同（说明文件、宿主全局配置、Docker 镜像指纹）。
- `custom/<id>/` 或工作区已存在时拒绝；没报名时 `custom/` 不写任何东西。
- 锚点、参赛作品（`collectWorks`）、练习池（开跑前与 `pool build`）遇到定制作品（目录有 `custom.json` 或帧表哈希相同）一律拒收。
- `pnpm arena:prepare` 把作品拷到 `apps/arena/public/custom/`，对战台与角色列表里是「定制角色」分组，角色页显示「委托要求」。

## 宿主与隔离

参赛配置的 `host` 可选 `claude`、`grok`、`opencode`、`codex`、`antigravity`。opencode 宿主在工作区写 `opencode.json`，只开放 arena MCP 工具（内置工具全部关闭），并设 `OPENCODE_DISABLE_CLAUDE_CODE=1`；模型写法为 `<provider>/<model>`（例如 `opencode-go/deepseek-v4.1-flash`）。战役的 `root` 必须在任何仓库之外：开跑前（只在真的要启动宿主时）检查工作区各级父目录里有没有宿主会读的说明文件——`AGENTS.md`、`AGENT.md`、`CLAUDE.md`、`CLAUDE.local.md`、`GROK.md`、`CONTEXT.md`、`.claude/CLAUDE*.md`、`.claude` / `.cursor` / `.grok` 的 `rules/`——以及 `.git`、opencode 配置，有就拒绝运行。有 opencode 参赛者时还检查 opencode 全局配置（`~/.config/opencode/AGENTS.md`，全局配置里的 `instructions` / `agent` / `mode`），并去掉调用方的 `OPENCODE_*` 环境变量。

`antigravity` 是**手动宿主**：Antigravity 没有能接进评测的无头命令行，运行器不启动进程。`pnpm eval campaign … --only <id>` 照常建工作区（练习池、限额、墙钟、镜像检查都一样），在工作区写 `.agents/mcp_config.json`（arena 服务，node 用绝对路径，带 `ARENA_RUN_ID` 与容器模式），打印操作说明后等待：人在 Antigravity 里打开该文件夹、选模型、输入「按 TASK.md 完成任务」，中途只回复「继续」。模型报名后自动结束；墙钟用完记 `timeout`；中途放弃就在工作区建 `.arena/manual-stop`，记 `not_submitted`。`attempt.json` 带 `manual: true`：Antigravity 的内置工具（终端、读写文件、浏览器）关不掉，没有对话记录和用量，`nonArenaToolCalls` 无从核对，成绩要单独标注。开跑前还检查 Antigravity 全局规则 `~/.gemini/GEMINI.md`，父目录说明文件里加查 `GEMINI.md` 与 `.agents/rules`、`.agents/workflows`。

grok 宿主：grok 只在"已信任"的文件夹里启动工作区 `.grok/config.toml` 里的 MCP 服务器，而信任只在同一个 git 仓库内向下继承；仓库外的评测工作区默认不受信任，arena 工具一个都不会加载（p3d-mirror 首跑 grok 三次都因此空跑）。运行器给 grok 子进程设 `GROK_FOLDER_TRUST=0`（取消信任门，工作区里只有组织方写的文件），并设 `GROK_CLAUDE_*_ENABLED=false`、`GROK_CURSOR_*_ENABLED=false`（`AGENTS` / `HOOKS` / `MCPS` / `RULES` / `SKILLS`）关掉对 `~/.claude`、`~/.cursor` 的兼容扫描。这些只作用于子进程，不写 `~/.grok/trusted_folders.toml` 或任何全局配置。

已知未覆盖：grok 无头运行时总会把"你自己的"钩子当作已信任——实测关掉兼容扫描后，`~/.claude/settings.json` 里的钩子仍会加载，grok 用户插件（`~/.grok` 下启用的插件）的钩子、`~/.grok/skills`、`~/.agents/skills` 的技能也仍在（技能只作为可用命令列出，模型不调用就不进上下文）。`grok inspect`（在工作区里、带上述环境变量）可以列出实际加载的内容。彻底隔离需要换一个干净的 `GROK_HOME`，会牵涉登录凭据，暂不处理。

## 赛季

- **rules-0.3 / bal-0**：p2-first、p3d-mirror。
- **rules-0.4 / bal-2**（P4b 起）：角色可以在 manifest.json 里改体型（`body`）、带翅膀尾巴；受击框、推挤、走路冲刺、投技距离随体型推出，体型从预算里扣点或返点。标准体型下与 rules-0.3 逐帧相同：p2-first（1320 场）和 p3d-mirror（540 场）的全部历史回放在 rules-0.4 下逐检查点重放一致。
- 新回放标 `rules-0.4`；rules-0.3 的回放只能配标准体型的角色。跨赛季的分数不可比，排行榜按战役分开。
- 通用 AI 投技距离对非标准体型不准的问题，已在 rules-0.5 的基线更新里解决（见下）。
- **rules-0.5**（P4c 起）：模拟与 rules-0.4 相同；AI 观测变了——自己被投时前 10 帧看不到自己被抓，拆投变成读招（预判先按一次 `G`，被抓后窗口内再按一次）。公共角色纸鹤多了 `6SP` 扫腿（下段、硬倒地）。基线 AI（`generic:*`）随后更新：投技距离按体型、会用下段击倒技（`docs/eval/p4c-notes.md` 第 6 节），哈希因此改变，rules-0.5 的基线与 p3d-mirror 以前的基线不可比。旧回放（rules-0.3 / 0.4）照常重放。实测拆投率 67% → 23%（`docs/eval/p4c-notes.md`）。
- **重建纸鹤的代价**：公共角色纸鹤的构建产物（`fighters/paper-crane/out/`，不进 git）一旦重建成带扫腿的新版，`collectWorks` 就会拒绝 p3d-mirror 的报名（帧表哈希不同），所以**那台机器上不能重新发布或重新评分 p3d-mirror**。已发布的 v1 和账本不受影响。要重新发布，需要先用本分支之前的 `moves.json`、`build.py`、`fx.json` 重建一份旧版纸鹤到单独目录，再用发布接口的 `fightersRoot` 指向它。
- **rules-0.5 的首批战役**：`eval/campaigns/r05-fighter.json`（造角色题 `body-and-style`，3 小时 × 3 次 × 2 个参赛配置）与 `r05-mirror.json`（纸鹤镜像 AI 题，1 小时 × 3 次 × 2 个参赛配置）。同一个战役里不能混合两类题，所以分成两个战役；运行根 `E:/arena-runs`。锚点不变（都是标准体型，rules-0.5 下照常可用）。付费运行需要先估算并征得同意。
