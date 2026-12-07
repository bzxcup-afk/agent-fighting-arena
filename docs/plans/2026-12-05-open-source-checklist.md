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
- [x] `apps/arena/public/bgm/` 的 4 首曲子：本机音乐模型生成，无第三方版权；已进仓库（4.8M），并在中英文 README 写明"本机音乐模型生成，随作品许可（CC BY 4.0）发布"。`public/campaigns/`、`public/fighters/` 保持忽略。
- [x] 代码中的本机路径：`packages/bake/src/blender.ts` 已改为 `ARENA_BLENDER` / `PATH` / 标准安装目录探测；`packages/eval/src/campaign.ts` 错误提示已去本机盘符。（注：`eval/campaigns/*.json` 里的 `root` 暂保留以不中断本机评测，历史过程文档中的路径可保留。）
- [x] 根 `README.md`（及 `README.en.md`）：已重写为现行 Babylon + `agent-kit` + 17 模型 S2 赛季介绍，附在线试玩地址 `https://agent-fighting-arena.pages.dev`、本地运行、部署指南与许可声明。
- [x] 清理根目录历史文档：`Agent_Fighting_Arena_Design.md`、`docs/architecture_proposal.md`、`docs/implementation_plan.md` 已移至 `docs/archive/` 并在顶部标注"已归档 / 已过时"。
- [x] `CLAUDE.md` / `AGENTS.md`：保留（协作约定对贡献者也有用），评测工作区本来就要求在仓库之外，不受影响。
- [x] 加 `CONTRIBUTING.md`（环境要求 Node 24 / pnpm 11 / Blender 4.5 或 Docker、测试命令、不收外部 PR 的目录边界）。
- [x] 加 `SECURITY.md`（说明 `build.py` 断网 Docker 容器、`brain.js` QuickJS 沙箱及私下漏洞报告方式）。
- [ ] GitHub 设置：开 secret scanning 与 push protection；`main` 设分支保护（必须过 CI；注：免费个人账号私有库受 403 限制，仓库改 Public 后再开启）。
- [x] Actions：已合入 `.github/workflows/ci.yml`（`pnpm typecheck` + `pnpm test` + `pnpm --filter @arena/app build`）。

## C. 降低参赛门槛（开源后第一批）

- [ ] 把构建镜像 `arena-build:4.5.10` 推到 GHCR，造角色赛道的参赛者 `docker pull` 即可构建，不必装 Blender。
- [x] 网站静态部署：前端已部署至 Cloudflare Pages（`https://agent-fighting-arena.pages.dev`），`campaigns/` 已拆至 Cloudflare R2 并通过 `VITE_DATA_BASE` 读取，配套零依赖同步脚本 `sync-r2` 与 [部署指南](../guides/deploy-cloudflare.md)。
- [ ] 写一份面向人类的 `brain.js` 接口文档（目前接口说明只在 `arena_get_spec` 的 `ai` 分节里，由 `packages/agent-kit/src/spec-sections.ts` 生成），可以直接从同一来源导出成 Markdown，避免两处漂移。
