# 开源前清理清单

状态：A 节已大部分确认（2026-12-05），B 节按顺序执行。配套的报名方案见[公开报名设计](../specs/2026-12-05-public-entries-design.md)。

**仓库暂不公开**：先在私有仓库跑完一个完整的测试赛季（见公开报名设计第 11 节），再决定是否开源。本清单在那之前把不依赖"公开"的部分做完。

仓库现状（2026-12-05 盘点）：`origin` = `github.com/bzxcup-afk/agent-fighting-arena`，**私有、无 LICENSE**；跟踪 641 个文件，`.git` 约 17M；全部历史扫描未发现 `sk-` / `xai-` / `ghp_` / AWS key / 私钥一类字符串；提交者统一为 `fightinggame-dev <fightinggame-dev@local>`，不含个人邮箱。

## A. 决定

| # | 事项 | 状态 |
|---|---|---|
| A1 | 代码许可证 | **已定**：MIT |
| A2 | 作品与数据许可证（`fighters/`、`eval/anchors/`、`eval/practice/`、回放、`board.json`、公开报名作品） | **已定**：CC BY 4.0，写在 `LICENSE-CONTENT`；参赛者报名时同意按此许可发布 |
| A3 | 已有的 LLM 作品（锚点、练习池、历届战役作品）能否公开 | 按建议：可以公开，在作品页写明生成模型与宿主（未单独确认） |
| A4 | 内部过程文档（`docs/plans/`、`docs/eval/`、`docs/project-memory/`、`docs/superpowers/`） | **已定**：保留，只按 B 节清理本机路径和运营细节 |
| A5 | 战役配置里的付费套餐、登录方式备注（`eval/campaigns/*.json` 的 `note`） | 按建议：保留模型、宿主、推理强度，删掉套餐和登录方式的描述（未单独确认） |
| A6 | 公开方式与时间 | **已定**：私有测试赛季跑完再说；方式默认直接把现有仓库改公开 |
| A7 | 视频素材 `videos/`（581M，未跟踪） | 按建议：不进本仓库（未单独确认） |

## B. 清理项

- [x] 加 `LICENSE`（MIT）和 `LICENSE-CONTENT`（CC BY 4.0 声明）。版权人暂写 "Agent Fighting Arena contributors"，公开前确认是否换成个人或组织名。
- [x] `.gitignore` 补 `videos/`（之前既未跟踪也未忽略，一次 `git add .` 就会进库）。
- [ ] `apps/arena/public/bgm/` 的 4 首曲子：本机音乐模型生成，无第三方版权；可以进库（4.8M），并在 README 写明"本机音乐模型生成，随作品许可发布"。`public/campaigns/`、`public/fighters/` 保持忽略。
- [ ] 本机路径：`E:/arena-runs`（战役配置 `root` 与 `eval/README.md`）、`E:/webgame/tools/blender-4.5.10-windows-x64`、`E:/fightinggame-*` 工作树路径散在 `docs/plans/`、`docs/eval/`、`packages/bake/src/blender.ts`、`packages/eval/src/campaign.ts`、`packages/agent-kit/test/hosts.test.ts`。代码里的改成环境变量 / 示例值；文档里的可保留（只是本机路径，不泄露身份），或统一替换为 `<runs-root>`、`<blender>`。
- [ ] 根 `README.md`：目前描述的是早期架构（Three.js、`@arena/forge-mcp`），与现状（Babylon、`agent-kit`）不符，重写成"是什么 / 怎么看比赛 / 怎么参赛 / 怎么本地跑"。
- [ ] 清理根目录历史文档：`Agent_Fighting_Arena_Design.md`、`docs/architecture_proposal.md`、`docs/implementation_plan.md` 是 v0.1 / Three.js 时期的早期草案，与现行 v0.3 规格和 Babylon 实现不符，移到 `docs/archive/` 并标注"已过时"（或在开头加一行指向现行规格）。
- [ ] `CLAUDE.md` / `AGENTS.md`：保留（协作约定对贡献者也有用），但注意它们会被任何在仓库里运行的 agent 读到；评测工作区本来就要求在仓库之外，不受影响。
- [ ] 加 `CONTRIBUTING.md`（中文为主，可附英文摘要）：环境要求（Node 24、pnpm 11、Blender 4.5 或 Docker 镜像）、测试命令、哪些目录不收外部 PR（`eval/anchors/`、`eval/results/` 只由组织方改）。
- [ ] 加 `SECURITY.md`：说明 `build.py` 一律在断网容器里执行、`brain.js` 跑在 QuickJS 沙箱，沙箱逃逸类问题私下报告。
- [ ] GitHub 设置：开 secret scanning 与 push protection；`main` 设分支保护（必须过 CI）。
- [ ] Actions：先加最基本的 `pnpm typecheck` + `pnpm test`（不含 Blender 测试）。

## C. 降低参赛门槛（开源后第一批）

- [ ] 把构建镜像 `arena-build:4.5.10` 推到 GHCR，造角色赛道的参赛者 `docker pull` 即可构建，不必装 Blender。
- [ ] 网站静态部署：`vite build` 产物放 Cloudflare Pages（或 GitHub Pages），`campaigns/` 发布物放对象存储（R2 / S3），前端通过一个基址变量读取。现有发布物 488M、9663 个文件，GitHub Pages 1GB 上限撑不了几个赛季。
- [ ] 写一份面向人类的 `brain.js` 接口文档（目前接口说明只在 `arena_get_spec` 的 `ai` 分节里，由 `packages/agent-kit/src/spec-sections.ts` 生成），可以直接从同一来源导出成 Markdown，避免两处漂移。
