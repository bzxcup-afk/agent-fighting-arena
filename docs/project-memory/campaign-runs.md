# 跑付费战役前的检查（构建镜像、额度）

## 改了工具就要重建构建镜像

战役里模型调用的 `arena_build` / `arena_render_preview`，Blender 跑在 Docker 镜像 `arena-build:4.5.10` 里。镜像打包时把 `packages/` 整个拷进去（见 `docker/build/Dockerfile`），之后不会自动更新。

- **只要改了 `packages/`（blender-kit、bake、agent-kit 等），开跑战役前必须运行 `pnpm docker:image` 重建。** Blender 安装包缓存在 `docker/cache/`，但源码变化会让后面的依赖安装层失效，Corepack 和 pnpm 可能仍需联网。
- Docker Desktop 装在 `E:/Docker`，平时不开；用前先启动 `E:/Docker/Docker Desktop.exe`。
- 战役开跑时会核对镜像标签里的 `packages/` 指纹，和当前代码不一致就拒绝开跑（2026-12-04 加入）。

**为什么：** 2026-12-03 的 ab2 战役用的是 12-02 打的旧镜像，而表现力第一、二批已合入 main。模型拿到的说明文档是新的（提示里有 `kit.legs`、`lock=`、`smooth`），实际构建环境却是旧的，grok 连续报 `has no attribute 'legs'` / `'pose_from'`、`unexpected keyword argument 'smooth'`，只好自己写降级代码。这批 6 次 fighter 尝试（约 $16）因此不能当“新工具”对照组。

## Docker 构建下载 pnpm 报 EAI_AGAIN（2026-12-15）

宿主机和容器直接解析 `registry.npmjs.org` 均超时，容器能连公网 IP。Docker Desktop 下即使本机代理只监听回环，也可先实测 `host.docker.internal:7897`。本机只传代理参数时 Corepack 仍直接解析域名，已在 Dockerfile 安装步骤启用 `NODE_USE_ENV_PROXY=1`。PowerShell 中运行 `$env:ARENA_BUILD_PROXY='http://host.docker.internal:7897'; pnpm docker:image`，脚本仅向构建传递 HTTP 和 HTTPS 代理。端口按实际配置调整。验证时确认 Corepack 下载成功、冻结锁文件安装完成，再核对镜像标签和战役实际启动。此方法只解决构建联网，不改变系统 DNS 或造角容器的网络隔离。

## 战役跑在会变动的目录上

战役每次尝试都读启动目录的现行代码。跑的过程中往该目录合并代码，后面的尝试就会拿到不同的工具（ab2 的 deepseek 就跨了第一批的两次合并）。对照实验应在固定提交的独立工作树里跑；跑的期间不要往启动目录合并。

**在独立工作树里跑要先补齐被忽略的产物（2026-12-09）。** s4-trial 在 `git worktree` 新建的目录里开跑，deepseek 调 `arena_render_preview` 报「找不到前端构建产物 …apps/arena/dist/index.html」。原因：`apps/arena/dist/`、内置陪练和纸鹤等的 `fighters/*/out/`、`apps/arena/public/fighters/` 都在 `.gitignore` 里，新工作树没有。开跑前在工作树里：`pnpm install`、`pnpm --filter @arena/app build`，从主目录拷 `fighters/*/out/` 和 `apps/arena/public/fighters/`（或在 Docker 里重建），再用 `loadPack` 按 `ROSTER_BALANCE` 逐个加载确认。用 `git status --short --ignored` 对照主目录查漏。

## OpenCode Go 周额度耗尽时，正式运行可能没有输出

2026-12-07 跑 S2 的 GLM 5.4 时，OpenCode 进程已创建会话，`.arena/state.json` 的工具调用仍全为零，`host-transcript.jsonl` 没有生成。在仓库外另开目录，用同一个模型和推理档位跑短提示并加 `--pure --print-logs --log-level INFO`，可在诊断日志中看到 `OpenCode Go usage limit reached (weekly, resets in …)`。当次等待周额度重置后，原会话自动继续，`host-transcript.jsonl` 出现成功的 `arena_get_spec` 调用。墙钟限额允许时，可以先等服务端给出的重置时间，并以正式工作区出现首个工具事件为准确认恢复。

同一次运行在生成「雷牙」后触发月额度限制，短提示报 `OpenCode Go usage limit reached (monthly, resets in 10d 11h)`。此时正式日志也可能停更；角色即使已构建并完成陪练，仍以 `state.json` 的 `submitted` 或最终 `attempt.json` 为准确认报名。

2026-12-13 跑 S6 时又遇到同样的情况。glm-5.3-flash 第 1 次刚建好角色就碰上周额度上限，之后 38 分钟没有任何事件。opencode 进程没有已建立的 TCP 连接，CPU 几乎不动。不用另跑短提示，直接查 `~/.local/share/opencode/log/opencode.log` 末尾的 `usage limit reached` 就能确认。额度不恢复时，opencode 不会退出，会一直挂到墙钟上限，后面所有走 `opencode-go/*` 的选手（包括 `-free` 模型）也会一个接一个挂住。处理办法：停掉战役主进程树（`taskkill //T`），用 `--only` 先跑其他宿主的选手，额度重置后再补跑。续跑只会跑 `pending` 的尝试，`host_error` 或中断的工作区要先删掉才会重跑。

**战役运行期间不要往 `packages/` 提交（2026-12-14）。** 战役每开一次新尝试都会检查构建镜像指纹，`packages/` 一变就会报“构建镜像 … 不是用当前 packages/ 打的”并退出，新尝试也会直接用改过的代码跑。S6 跑到一半时进了 `c913964`，只好重建镜像续跑。

**S6 不跑正赛（2026-12-14 用户决定）。** `s6-trial` 小样本的 12 件作品直接作为 S6 正式作品，以 v1 发布到网页。天梯同日切换到 rules-0.9，S6 作品经 `sync` 和 `debut` 加入后又跑了 3 轮 sweep。详见 [S6 小样本报告](../balance/2026-12-14-s6-trial.md)。顺序上要先 `ladder rules` 再发布新战役、`sync`。反过来做的话，`reseedLadder` 会把新作品排到锚点之后。

**S6 循环赛按 rules-0.9.1 重跑（2026-12-14）。** 起身保护上线后，不重做作品，只给 `eval/campaigns/s6-trial.json` 加 `"tournamentRules": "rules-0.9.1"` 重跑循环赛并重新发布；rules-0.9 的旧结果在运行目录改名为 `tournament-own-rules-0.9/`、`score-rules-0.9.json`、`report-rules-0.9.md`。天梯先 `pnpm ladder rules rules-0.9.1`（封存 `state-rules-0.9.json`）再发布、`sync`、`sweep`。详见 [起身保护记录](../balance/2026-12-14-s6-wakeup.md)。

**升级平衡版本前，确认进行中的战役不会再追加尝试（2026-12-14 踩坑，已修）。** 现象：`ACTIVE_BALANCE` 切到 bal-7 后，`s6-trial` 追加的 `gpt-6.2-sol-xhigh@codex` 作品 tide-warden 在工作区里合法（`2SP` 前摇 15、无敌 12 帧），增量循环赛按战役声明的 bal-6 校验，216 场全部报错。根因：战役只把 `rules` 写进工作区，校验、构建、报名一律用 `ACTIVE_BALANCE`。修复：工作区状态记下 `balance`（`initWorkspace({ balance })`、`Workspace.balance()`），`runCampaign` 传入战役的 `balance`；`arena_validate`、`arena_build`（容器构建加 `--balance`）、报名重建、对练加载自身、`balance` 与 `blocks` 分节都按它；`SKILL.md` 里用 `{{BALANCE}}`、`{{V5}}` 占位，写工作区时由 `renderSkill` 填。验证：`packages/agent-kit/test/workspace-balance.test.ts`、`packages/eval/test/campaign.test.ts`。仍未解决：`SKILL.md` 和规范的规则说明不分版本，旧战役追加尝试会看到最新规则的说明。处理（用户选 A′）：tide-warden 工作区移到运行目录的 `_withdrawn/`，同一尝试按 bal-6 重跑。

**只为复算发布时，记得删掉结果记录。** `pnpm eval publish --out <临时目录>` 即使输出到临时目录，也会往仓库的 `eval/results/<战役>.json` 追加一个版本。只为跑 `season-baseline.py` 而发布的话，算完要删掉这条记录，否则正式发布的版本号会跳号。

## 省 grok 额度

grok 用量按尝试计（`attempt.json` 的 `usage`）。参考：fighter 题每次约 90–115 轮、$2.2–2.9；mirror 题约 30 轮、$0.7–1.1。花费主要随轮数涨（每轮重读整个上下文）。

- 开跑前先用便宜模型（deepseek）跑 1 次确认环境（镜像、公共角色构建产物、练习池），再跑 grok。ab1 的 grok 6 次（约 $7）全部没提交、ab2 首轮 12 次因 402 失败，都是环境问题。
- 只跑实验需要的组：表现力实验不需要 mirror 题，也不需要“带练习池”组。
- 已有的同版本数据直接复用（如 r05-fighter 当旧工具对照），不重跑。
- 不测 AI 时把 `spar` 上限调低（如 50 → 15）；陪练次数多，轮数就多。
