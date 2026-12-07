# GitHub Actions 基础 CI 实施计划

日期：2026-12-07  
目标：为仓库补齐面向开源与分支保护的基础 GitHub Actions CI（`typecheck` + 非 Blender 单元测试 + Web 生产构建校验），并完成真实触发验收。  
关联清单：[开源前清理清单](2026-12-05-open-source-checklist.md)

---

## 1. 范围与边界

### 包含
1. 新增 `.github/workflows/ci.yml`，在 `push`（`main` 分支）与 `pull_request` 时自动运行：
   - `pnpm typecheck`（`tsc -p tsconfig.json`）
   - `pnpm test`（`vitest run`，[vitest.config.ts](../../vitest.config.ts) 已自动排除 `**/integration/**`）
   - `pnpm --filter @arena/app build`（验证 Web 端 Vite 生产构建不破坏）
2. 如在 Linux（`ubuntu-latest`）CI 实跑中暴露跨平台测试/构建问题，一并修复并验证全绿。
3. 完成后更新 [2026-12-05-open-source-checklist.md](2026-12-05-open-source-checklist.md) 中 Actions 对应条目的勾选状态。

### 不包含
- 不在 CI 中跑 Blender 集成测试（`pnpm test:blender`）。
- 不做 Cloudflare Pages / R2 自动部署（后续单独建 workflow）。
- 不修改与 CI 无关的业务代码；注意当前工作区可能存在其他未提交改动，**切勿把无关改动混入本次 CI 提交**。

---

## 2. 仓库环境基准

核实自根 [package.json](../../package.json)、[pnpm-workspace.yaml](../../pnpm-workspace.yaml)、[vitest.config.ts](../../vitest.config.ts)：
- Node.js：`>=24`（CI 使用 `24`）
- 包管理器：`pnpm@11.1.1`（已在 `package.json` 的 `packageManager` 字段声明，`pnpm/action-setup@v4` 会自动读取，不要在 workflow 里重复硬编码版本号以免冲突）
- 安装命令：`pnpm install --frozen-lockfile`
- `pnpm-workspace.yaml` 已声明 `allowBuilds: { esbuild: true }`
- 当前仓库尚无 `.github/` 目录

---

## 3. 实施步骤

### 步骤 1：创建 `.github/workflows/ci.yml`

采用最小权限、同分支自动取消旧运行、带 pnpm 缓存的配置：

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

concurrency:
  group: ci-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  check:
    name: Typecheck, Test & Web Build
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Setup pnpm
        uses: pnpm/action-setup@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: pnpm

      - name: Install dependencies
        run: pnpm install --frozen-lockfile

      - name: Typecheck
        run: pnpm typecheck

      - name: Unit tests (non-Blender)
        run: pnpm test

      - name: Build web app
        run: pnpm --filter @arena/app build
```

> 说明：
> - 保持单 job 顺序执行即可（避免多个 job 重复安装依赖拖慢总耗时）；若后续测试耗时增长再拆并行 job。
> - `apps/arena/public/campaigns/`、`public/fighters/` 等在 `.gitignore` 中被忽略，`pnpm --filter @arena/app build` 在干净仓库里应能独立通过（静态构建不依赖这些运行期产物）。

### 步骤 2：本地预检

在提交前先在本地执行与 CI 一致的三条命令，确认全通过：

```bash
pnpm typecheck
pnpm test
pnpm --filter @arena/app build
```

### 步骤 3：推送并实测 GitHub Actions（关键）

将改动单独提交（不要混入工作区其他未提交文件），推送到远端分支/PR 或 `main`（按用户指定分支策略），观察 GitHub Actions 实际运行结果。

**常见 Linux CI 排查点（仅在实跑失败时按需处理）：**
1. **Worker 并发导致偶发超时**：[vitest.config.ts](../../vitest.config.ts) 设了 `maxWorkers: 6`，而 `ubuntu-latest` runner 为 4 vCPU。如果 `agent-kit` 对局测试在 CI 出现超时，在 workflow 的测试步改为 `pnpm test -- --maxWorkers=3`（或 `2`）验证。
2. **路径分隔符 / 大小写差异**：仓库长期在 Windows 开发，若某些测试断言写死了反斜杠 `\` 或忽略文件名大小写导致 Linux 失败，修复对应源码/测试的跨平台兼容性（**禁止通过跳过测试来凑绿**）。
3. **行尾符（LF/CRLF）**：若测试按字符串精确比对含 `\r\n` 的内容，统一兼容 LF。

### 步骤 4：更新清单与文档

CI 在 GitHub 上实测全绿后：
- 在 [2026-12-05-open-source-checklist.md](2026-12-05-open-source-checklist.md) 中勾选：
  `- [x] Actions：先加最基本的 pnpm typecheck + pnpm test（不含 Blender 测试）。`（可补充已包含 Web build）
- 如修复了值得复用的跨平台 CI 排错经验，按 [AGENTS.md](../../AGENTS.md) 约定简要记入项目记忆。

---

## 4. 验收标准

- [ ] `.github/workflows/ci.yml` 已合入，配置使用 `permissions: contents: read`、`concurrency`、`--frozen-lockfile`、Node 24 与自动读取 `packageManager` 的 pnpm。
- [ ] 本地与 GitHub Actions `ubuntu-latest` 上 `pnpm typecheck`、`pnpm test`、`pnpm --filter @arena/app build` 三步**全部真实通过**（附 run 链接或输出摘要）。
- [ ] 提交干净，未混入工作区无关改动。
- [ ] [2026-12-05-open-source-checklist.md](2026-12-05-open-source-checklist.md) 已同步勾选。

---

## 5. 仓库管理员收尾项（CI 跑通后手动配置）

CI 至少成功运行一次后，在 GitHub 仓库 `Settings -> Branches / Rulesets` 中：
1. 为 `main` 启用分支保护 / Ruleset；
2. 勾选 `Require status checks to pass`，添加 `Typecheck, Test & Web Build`。
