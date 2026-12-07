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
- **开源的前提**：仓库暂不公开。先在私有仓库用组织方自己的测试作品跑完一个完整赛季，从公告一直到发布，再决定开源（用户，2026-12-05）。在此之前只做不依赖公开的准备。
- **BGM 版权**：`apps/arena/public/bgm/` 的曲子由用户用本机音乐模型生成，用户确认没有第三方版权问题，可以进仓库。新加的 BGM 如果来源不同，要另外确认。
- **仓库现状**（2026-12-05）：全部历史扫描没有发现密钥；提交者身份是 `fightinggame-dev@local`。`.gitignore` 已加上 `videos/`。

## GitHub Actions

2026-12-07 首次在 Ubuntu 跑 CI 时，Windows 的 `.cmd` 解析测试把反斜杠交给了运行系统的 `path.resolve`，Linux 因此把路径解析错。解析器和断言改用 `path.win32.resolve`，Windows 与 Linux 上得到相同的 Windows 路径。

同一次运行里，`publish.test.ts` 准备循环赛测试数据时触发了 180 秒超时。CI 将 Vitest 并发从 6 降到 3 后，148 个测试文件和 1194 个测试通过。本地保留默认并发。相关配置和验证见 [CI 工作流](../../.github/workflows/ci.yml)与 [Ubuntu 验证](https://github.com/bzxcup-afk/agent-fighting-arena/actions/runs/47739673068)。

当前私有仓库查询分支保护和 Rulesets 均返回 HTTP 403。GitHub 要求升级至 Pro 或将仓库公开。待仓库具备条件后，再将 `Typecheck, Test & Web Build` 配为 `main` 的必需检查。
