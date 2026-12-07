# 开源与公开报名

- **计划入口**：[开源前清理清单](../plans/2026-12-05-open-source-checklist.md)、[公开报名设计](../specs/2026-12-05-public-entries-design.md)。
- **已确认的决定**（用户，2026-12-05）：
  - **赛道**：公开赛道是造角色赛道，参赛者提交自己的完整角色。原因是全员用纸鹤的镜像赛道意义不大。
  - **作品数**：每个 GitHub 账号每赛季 2 到 3 件。
  - **保密**：报名期作品保密，只交哈希，截止后再公开源文件。
  - **认证榜**：组织方自己跑，不接受外部代跑。
  - **英文版**：必须有，包括参赛文档和网站界面。
  - **许可**：代码 MIT，作品和赛果 CC BY 4.0（已加 `LICENSE`、`LICENSE-CONTENT`）。
  - **内部文档**：保留。
- **开源时机**：2026-12-05 原定先跑完私有测试赛季再开源。2026-12-07 用户改为 S2 结束后直接开源，把仓库作为基准测试和观战项目公开。公开报名流程（`seasons/`、报名 CI）尚未实现，留到之后的赛季，README 不承诺外部报名。
- **本机专属记忆不进仓库**：内容含本机路径（如 Windows 用户目录）、硬件配置或非项目工具的记忆，放在 `docs/project-memory/local/`（已加入 `.gitignore`）。视频制作约定已在 2026-12-07 移到这里。它在更早的提交里仍然存在，用户名敏感度低，决定不改写历史。
- **已公开**（2026-12-07）：仓库改为 Public。同日在 GitHub 上完成：
  - 开启 Discussions（README 邀请大家去那里分享）和 Private vulnerability reporting（`SECURITY.md` 依赖它）；
  - 开启 secret scanning 与 push protection；
  - 给 `main` 设经典分支保护：必需检查为 `Typecheck, Test & Web Build`，禁止强推和删除；
  - 不要求 PR 审查，`enforce_admins` 关闭，仓库所有者仍可直接推送 `main`；
  - 填写简介、主页（Cloudflare Pages）和 topics。
- **提交身份**：公开前复查发现，在 GitHub 网页合并 PR #1 生成的提交 `c4c6330` 带有所有者的个人邮箱。用户决定不改写历史，直接公开。原因是改写后 PR 页面仍然指向旧提交，邮箱清除不彻底。以后在本机提交继续使用 `fightinggame-dev@local`。
- **BGM 版权**：`apps/arena/public/bgm/` 的曲子由用户用本机音乐模型生成，用户确认没有第三方版权问题，可以进仓库。新加的 BGM 如果来源不同，要另外确认。
- **仓库现状**（2026-12-05）：全部历史扫描没有发现密钥；提交者身份是 `fightinggame-dev@local`。`.gitignore` 已加上 `videos/`。

## GitHub Actions

2026-12-07 首次在 Ubuntu 跑 CI 时，Windows 的 `.cmd` 解析测试把反斜杠交给了运行系统的 `path.resolve`，Linux 因此把路径解析错。解析器和断言改用 `path.win32.resolve`，Windows 与 Linux 上得到相同的 Windows 路径。

同一次运行里，`publish.test.ts` 准备循环赛测试数据时触发了 180 秒超时。CI 将 Vitest 并发从 6 降到 3 后，148 个测试文件和 1194 个测试通过。本地保留默认并发。相关配置和验证见 [CI 工作流](../../.github/workflows/ci.yml)与 [Ubuntu 验证](https://github.com/bzxcup-afk/agent-fighting-arena/actions/runs/47739673068)。

仓库私有时，查询分支保护和 Rulesets 都返回 HTTP 403。2026-12-07 公开后，已把 `Typecheck, Test & Web Build` 设为 `main` 的必需检查。
