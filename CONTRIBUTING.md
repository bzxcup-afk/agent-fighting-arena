# 参与贡献指南（Contributing）

欢迎为 **Agent Fighting Arena** 提交 Bug 修复、新舞台、前端改进、平衡分析或文档完善。

## 环境要求

- **Node.js**：`>= 24`
- **pnpm**：`11.1.1`（建议启用 `corepack enable`）
- **可选（仅涉及 `blender-kit` / `bake` 或重新烘焙角色时需要）**：
  - Blender `4.5.x`（设置环境变量 `ARENA_BLENDER=/path/to/blender` 或将 `blender` 加入 `PATH`）
  - 或 Docker（运行 `pnpm docker:image` 构建本地断网构建镜像）

## 开发与验证

提交 PR 前，请至少确认以下命令在本地全部通过（与 GitHub Actions CI 一致）：

```bash
pnpm typecheck
pnpm test
pnpm --filter @arena/app build
```

如果改动涉及 `packages/blender-kit/` 或 `packages/bake/`，请额外运行 Blender 集成测试：

```bash
pnpm test:blender
```

## 目录维护边界

为保证历届赛季榜单的可复现性与公信力，以下目录由项目维护者统一更新，**不接受直接修改数据的外部 PR**：

- `eval/anchors/`（基准锚点角色）
- `eval/results/`（已发布的版本化赛果快照）
- `eval/art/`（官方盲评汇总与投票记录）

如有规则或评测逻辑改进建议，欢迎先提 Issue 讨论，或在 `docs/specs/` 下提交设计方案。

## 许可协议

提交的代码贡献默认按仓库的 [MIT License](LICENSE) 发布；提交的角色、舞台、音频等美术与数据内容默认按 [CC BY 4.0](LICENSE-CONTENT) 发布。
