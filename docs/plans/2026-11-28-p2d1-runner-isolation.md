# P2d-1 评测运行器与隔离 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> ## ⛔ 停止条件（执行方必须遵守）
>
> - **STOP-A（必停，Task 4 开头）**：任何下载之前停下，向用户列出要下载的东西（名称、来源、大小、校验和），并确认 Docker Desktop 已启动。用户明确同意之前不 `docker pull`、不下载 Blender、不 `docker build`。
> - **STOP-B（必停，Task 8 开头）**：任何会调用付费模型的运行（包括"试跑一次"）之前停下，向用户列出命令、模型、预计轮数与时长，等用户明确同意。**执行方不得自行启动付费模型。**
> - **STOP-C**：容器里构建出的产物与本机构建不逐字节一致——停下汇报差异，由用户决定以哪一边为准。
> - 任何时候都**不要**：合并到 `main`、推送；修改 `packages/sim`、`packages/spec/src/schema.ts`、`packages/spec/src/balance.ts`、`REACTION_DELAY`；改目录权限；读取或打印任何 API 密钥 / 令牌（只能由 CLI 自己从用户的配置读取）；提交 `docs/project-memory/` 下的文件；把下载的二进制提交进 git。

**Goal:** 让"一次评测尝试"变成一条可复现的命令：在全新工作区里，用指定宿主（`claude` 或 `grok` 的无头模式）驱动指定模型，只暴露 arena 工具（含新增的受限文件工具），构建与 Blender 会话跑在断网容器里，全程记录对话与用量，超时自动结束。

**Architecture:** 三层。(1) `agent-kit` 补齐"只用我们的工具也能完成任务"所需的文件工具，并把 P2b 验收里的文档缺口补上。(2) 隔离：固定版本的构建镜像（Node 24 + Blender 4.5.10 Linux），`containerBuilder` 与容器版 Blender 会话，二者都 `--network none`、只挂载需要的目录；用环境变量选择本机或容器。(3) 运行器 `pnpm agent run`：为每次尝试建工作区、生成宿主配置、以白名单方式启动宿主 CLI、采集结构化输出与用量、到墙钟就结束进程树，最后写出 `attempt.json`。

**Tech Stack:** TypeScript（tsx），Vitest 3，`@modelcontextprotocol/sdk` 1.32（已有），Docker Desktop（WSL2，Linux 容器），`node:24-bookworm-slim`，Blender 4.5.10 Linux x64，宿主 CLI：Claude Code（`claude`，用户的全局配置把它指向 DeepSeek）与 Grok Build（`grok`）。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§8.1 工具、§8.3 评测协议与限额、§8.5 防作弊、§10 P2）；验收报告 `docs/agent/p2a-acceptance.md`、`docs/agent/p2b-acceptance.md`；容器化原设计见 `docs/plans/2026-11-28-p2c-determinism.md` 附录。

## 用户裁定（2026-11-28）

1. **参评模型**：第一次正式评测比较 **DeepSeek** 与 **Grok（xAI）**。
2. **接入方式**：**复用各家 CLI 的无头模式**（DeepSeek 经 `claude` CLI——用户的全局配置把它指向 DeepSeek；Grok 经 `grok` CLI），不自建直连 API 的循环。这改变了 spec §8.3"主榜：所有模型使用同一个自建的 agent 循环"的写法——Task 9 修改 spec，写明：主榜的"相同条件"由"同一组 MCP 工具（无任何内置工具）、同一份任务说明、相同限额与墙钟、相同隔离"保证；两家 CLI 自带的系统提示不同，这一差异记入每次尝试的记录，作为已知局限。
3. **隔离**：构建与 Blender 会话进**断网 Docker**。

## 范围

- **本期（P2d-1）**：文件工具与文档补丁、容器隔离、宿主适配与运行器、每个宿主一次试跑（STOP-B）。
- **P2d-2**：题目集（公开题 + 不公开变体）、每模型每题 3 次、循环赛（全员对全员、换边、换起始距离）、评分与置信区间、更强的陪练 / 固定对手集。
- **P2d-3**：排名页（换边对局回放、作品卡、排名表）。

## Global Constraints

- 分支：从 `main` 拉 `feat/p2d1`。
- 限额（spec §8.3）："对练 50 场、预览 40 次、`arena_build` 30 次、墙钟时间 3 小时"。
- 面向 agent 和用户的文字一律简体中文；编辑已有文件保留原换行符，新文件用 LF。
- `pnpm test` 不依赖 Blender、Docker 或任何宿主 CLI；需要它们的测试放在 `packages/*/test/integration/`，不可用时 `skipIf` 并打印原因。
- 宿主进程只能拿到 arena MCP 服务的工具：内置的命令行、文件读写、网页、子代理一律关闭（以各 CLI 的 `--help` 为准写参数，Task 7 有测试核对参数）。
- 运行器从不读取、记录或传递 API 密钥；宿主用它自己的登录 / 配置。

## Review Focus

1. **文件工具越界**：`arena_write_file` 收到 `../x`、绝对路径、`out/fighter.glb`、`.arena/state.json`、`brain.js/../../x`、带 NUL 或反斜杠的名字、不在白名单里的文件名，一律拒绝；`arena_read_file` 只能读角色目录内白名单文件和 `out/report.json`、`runs/` 下的对练记录。Task 1 有测试。
2. **宿主绕过白名单**：宿主 CLI 的参数漏掉某个内置工具（例如新版本多了一个工具），模型就能直接动本机文件。运行器启动前用 `--help` 解析出的参数集合核对；试跑后从对话记录里统计"非 `mcp__arena__` 前缀的工具调用"，必须为 0。Task 7、Task 8 有测试 / 检查。
3. **墙钟到点进程没死**：Windows 上宿主 CLI 会再拉起子进程（MCP 服务、Blender、Docker 客户端）。到墙钟后要结束整棵进程树（`taskkill /T /F`），并 `docker rm -f` 本次尝试的容器；`attempt.json` 记为 `timeout`。Task 7 用假 CLI 测试。
4. **Docker 没启动 / 镜像不存在**：容器构建与容器会话给出明确的 `env` 错误（"启动 Docker Desktop" / "先运行 pnpm docker:image"），构建不扣次数，报名不标记已报名。Task 5、Task 6 有测试。
5. **容器路径泄露给 agent**：渲染输出、日志里的路径返回给 agent 时是工作区里的真实路径，不能是容器内的 `/ws/...`。Task 6 有测试。

---

### Task 1: 受限文件工具

**Files:**
- Create: `packages/agent-kit/src/files.ts`、`packages/agent-kit/test/files.test.ts`
- Modify: `packages/agent-kit/src/tools.ts`、`packages/agent-kit/test/tools.test.ts`、`packages/agent-kit/SKILL.md`、`packages/agent-kit/src/acceptance.ts`（TASK.md 措辞）

**Interfaces:**
- Consumes: `Workspace.fighterDir`、`ALLOWED_FILES`（`submit.ts`）、`KitError`
- Produces:
  - `READABLE_EXTRA = ['out/report.json']`
  - `listFiles(ws, id): { files: { name: string; bytes: number; modified: number }[] }`——角色目录里的白名单文件 + `out/report.json`（存在时）
  - `readFile(ws, a: { id?: string; path: string }): { path: string; content: string; truncated: boolean }`——给 `id` 时读 `fighters/<id>/<path>`（白名单 + `READABLE_EXTRA`）；不给 `id` 时只能读 `runs/<文件名>`（对练记录）；超过 200 KB 截断
  - `writeFile(ws, a: { id: string; path: string; content: string }): { path: string; bytes: number }`——只能写 `ALLOWED_FILES` 里的文件名（不含子目录）；单文件 ≤ 200 KB；写入后返回字节数
  - 工具：`arena_list_files(id)`、`arena_read_file(id?, path)`、`arena_write_file(id, path, content)`，排在 `arena_validate` 之前

- [ ] **Step 1: 写失败测试**

`packages/agent-kit/test/files.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { listFiles, readFile, writeFile } from '../src/files';
import { scaffold } from '../src/scaffold';
import { tmpWs, writeBuilt } from './fixtures';

const code = async (f: () => unknown) => { try { await f(); } catch (e) { return (e as { code?: string }).code; } return null; };

describe('受限文件工具', () => {
  it('写白名单文件、读回、列出', () => {
    const { ws } = tmpWs();
    scaffold(ws, 'aa', '甲');
    expect(writeFile(ws, { id: 'aa', path: 'brain.js', content: 'export function decide(){return{dir:5}}' }).bytes).toBeGreaterThan(10);
    expect(readFile(ws, { id: 'aa', path: 'brain.js' }).content).toContain('decide');
    expect(listFiles(ws, 'aa').files.map(f => f.name).sort()).toEqual(['DESIGN.md', 'brain.js', 'build.py', 'manifest.json', 'moves.json']);
  });
  it('越界或非白名单：bad_input，且不在工作区外留下文件', async () => {
    const { ws, root } = tmpWs();
    scaffold(ws, 'aa', '甲');
    for (const path of ['../x.py', '/etc/x', 'C:/x.py', 'out/fighter.glb', 'sub/build.py', 'notes.txt', 'brain.js/../../x', 'build.py\u0000', 'a\\b.py', '.arena/state.json', '']) {
      expect(await code(() => writeFile(ws, { id: 'aa', path, content: 'x' })), path).toBe('bad_input');
    }
    expect(existsSync(join(root, 'ws', 'fighters', 'x.py'))).toBe(false);
  });
  it('写入过大：bad_input', async () => {
    const { ws } = tmpWs();
    scaffold(ws, 'aa', '甲');
    expect(await code(() => writeFile(ws, { id: 'aa', path: 'build.py', content: 'x'.repeat(200_001) }))).toBe('bad_input');
  });
  it('读：out/report.json 可读，out/fighter.glb 不可读；runs 下的对练记录可读，其他不可读', async () => {
    const { ws } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    expect(readFile(ws, { id: 'aa', path: 'out/report.json' }).content).toContain('"ok"');
    expect(await code(() => readFile(ws, { id: 'aa', path: 'out/fighter.glb' }))).toBe('bad_input');
    mkdirSync(join(ws.root, 'runs'), { recursive: true });
    writeFileSync(join(ws.root, 'runs', 'spar-001-spar-zoner.json'), '{"x":1}');
    expect(readFile(ws, { path: 'spar-001-spar-zoner.json' }).content).toBe('{"x":1}');
    expect(await code(() => readFile(ws, { path: '../.arena/state.json' }))).toBe('bad_input');
  });
  it('读大文件：截断并标明', () => {
    const { ws } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    writeFileSync(join(d, 'DESIGN.md'), 'x'.repeat(300_000));
    const r = readFile(ws, { id: 'aa', path: 'DESIGN.md' });
    expect(r.truncated).toBe(true);
    expect(r.content.length).toBe(200_000);
  });
  it('写入后 validate 能看出产物过期（文件确实落盘在角色目录）', () => {
    const { ws } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    writeFile(ws, { id: 'aa', path: 'moves.json', content: readFileSync(join(d, 'moves.json'), 'utf8') });
    expect(readFileSync(join(d, 'moves.json'), 'utf8').length).toBeGreaterThan(10);
  });
});
```

`test/tools.test.ts`：工具名列表加入三个新工具（在 `arena_validate` 之前）。

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/agent-kit/test/files.test.ts packages/agent-kit/test/tools.test.ts`
Expected: FAIL（模块不存在；工具列表不符）。

- [ ] **Step 3: 实现**

`src/files.ts`：文件名校验函数 `safeName(path)`：必须是 `ALLOWED_FILES` 中的一项（写），或 `ALLOWED_FILES ∪ READABLE_EXTRA` 中的一项（读）；对 `runs/` 的读取，文件名必须匹配 `/^spar-\d{3}-[a-z0-9-]+\.json$/`。不做任何路径拼接后的"规范化再判断"——只接受白名单里的确切字符串，其余一律 `bad_input`。写入用 `writeFileSync`（UTF-8），读取超过 200 000 字符截断。

`tools.ts` 注册三个工具（描述写清白名单和大小上限）。`SKILL.md` 工具表加三行，推荐流程第 2–6 步里"在角色目录写 …"统一改为"用 `arena_write_file` 写 …"，并说明"这些工具是你读写文件的唯一方式"。`acceptance.ts` 的 TASK.md 加一行："读写角色文件只能用 `arena_read_file` / `arena_write_file` / `arena_list_files`。"

- [ ] **Step 4: 运行，确认通过；提交**

Run: `pnpm vitest run packages/agent-kit/test && pnpm typecheck`
Expected: PASS（`skill.test.ts` 会要求 SKILL.md 提到新工具）。

```bash
git add packages/agent-kit
git commit -m "feat(agent-kit): confined file tools (arena_list_files / read_file / write_file) so agents need no host file access

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: P2b 验收的文档补丁

**Files:**
- Modify: `packages/agent-kit/src/spec-sections.ts`、`packages/agent-kit/test/spec-sections.test.ts`、`packages/agent-kit/blender/session_server.py`、`packages/agent-kit/src/tools.ts`（日志 `result`）、对应测试

**Interfaces:**
- Produces:
  - `blender` 分节追加"外形检查"：从 `packages/bake/src/visual.ts` 导出的限值生成（宽度上限 `maxWidthRatio × 600 mm` 等——执行方读 `visual.ts`，把其中所有外形检查及其限值导出为常量 `VISUAL_LIMITS` 并在分节里逐条列出）
  - `kit` 分节追加"常量"：`SHAPES`、`STANCE` / `CROUCH` 涉及的骨骼、`COMMON`、`DEFAULT_ACTIONS`（从 `arena_kit` 源码读取：`defaults.py`、`parts.py` 里的模块级常量定义原文）
  - `blender_view` 渲染改为材质颜色（Workbench `shading.color_type = 'MATERIAL'`）
  - 调用日志：`arena_validate` 返回 `stale: true` 时 `result` 记为 `'stale'`（不是 `'fail'`）

- [ ] **Step 1: 写失败测试**

`spec-sections.test.ts` 追加：

```ts
  it('blender 分节写明外形检查的限值，数值来自 visual.ts', () => {
    const t = text('blender');
    for (const [k, v] of Object.entries(VISUAL_LIMITS)) expect(t, k).toContain(String(v));
    expect(t).toMatch(/宽度/);
  });
  it('kit 分节列出常量', () => {
    const t = text('kit');
    for (const s of ['SHAPES', 'STANCE', 'CROUCH', 'COMMON', 'DEFAULT_ACTIONS']) expect(t, s).toContain(s);
  });
```

（`VISUAL_LIMITS` 从 `@arena/bake` 导出；若 bake 包入口不导出 `visual.ts`，在 `packages/bake/package.json` 的 `exports` 加 `"./visual": "./src/visual.ts"`，记 Ruling。）

`tools.test.ts` 追加：产物过期时 `arena_validate` 的日志行 `result === 'stale'`。

`test/integration/blender-session.test.ts` 追加：渲染一张带材质的部件（`kit.add_part('head','sphere',(0.1,0.1,0.1), material=kit.material('red', color=(1,0,0)))`），让 `session_server.py` 的 `render` 额外返回画面中心像素的颜色 `data.center = [r, g, b]`（渲染后从 `bpy.data.images['Render Result']` 或写出的 PNG 用 `bpy.data.images.load` 读取），断言红色通道明显大于绿、蓝通道。

- [ ] **Step 2: 运行，确认失败** → **Step 3: 实现** → **Step 4: 通过**

Run: `pnpm vitest run packages/agent-kit/test && pnpm typecheck && pnpm vitest run -c vitest.blender.config.ts packages/agent-kit/test/integration/blender-session.test.ts`

- [ ] **Step 5: 提交**

```bash
git add packages/agent-kit packages/bake
git commit -m "docs(agent-kit): visual limits and kit constants in spec sections; colored blender_view; stale validate logged as stale

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: bake 命令行支持输出目录与 JSON

**Files:**
- Create: `packages/bake/src/cli-args.ts`、`packages/bake/test/cli.test.ts`
- Modify: `packages/bake/src/cli.ts`

**Interfaces:**
- Produces: `parseBuildArgs(argv: string[]): { dir: string; out?: string; json: boolean }`；`pnpm fg build <角色目录> [--out <输出目录>] [--json]`——`--json` 时 stdout 只打印 `BuildReport` 的 JSON（最后一行）。

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { parseBuildArgs } from '../src/cli-args';

describe('fg build 参数', () => {
  it('解析目录、--out 与 --json', () => {
    expect(parseBuildArgs(['build', 'a'])).toEqual({ dir: 'a', json: false });
    expect(parseBuildArgs(['build', 'a', '--out', 'o', '--json'])).toEqual({ dir: 'a', out: 'o', json: true });
  });
  it('缺目录或命令不对：抛错', () => {
    expect(() => parseBuildArgs(['build'])).toThrow();
    expect(() => parseBuildArgs(['nope', 'a'])).toThrow();
  });
});
```

- [ ] **Step 2–4: 确认失败 → 实现 → 通过；提交**

Run: `pnpm vitest run packages/bake/test/cli.test.ts` 先 FAIL 后 PASS；`pnpm typecheck`。

```bash
git add packages/bake
git commit -m "feat(bake): fg build --out and --json for container use

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: 构建镜像 ——【STOP-A 开头必停】

**Files:**
- Create: `docker/build/Dockerfile`、`docker/build/.dockerignore`、`docker/README.md`、`scripts/docker-image.mjs`
- Modify: 根 `package.json`（`"docker:image": "node scripts/docker-image.mjs"`）、`.gitignore`（`docker/cache/`）

- [ ] **Step 1: ⛔ 停下请示**

运行 `docker version`。向用户汇报并等待明确同意：Docker 引擎是否在运行（没运行就请用户启动 Docker Desktop）；将要下载：(1) 基础镜像 `node:24-bookworm-slim`（Docker Hub，压缩后约 80 MB）；(2) `blender-4.5.10-linux-x64.tar.xz`（`https://download.blender.org/release/Blender4.5/`，约 350 MB），先下载同目录的 `blender-4.5.10.sha256` 取校验和；(3) 镜像构建时 `apt-get` 系统库（约 30 MB）与 `pnpm install`。下载位置 `docker/cache/`，不进 git。

- [ ] **Step 2: 下载、校验、构建**

`scripts/docker-image.mjs`：若 `docker/cache/blender-4.5.10-linux-x64.tar.xz` 不存在则用 `fetch`（走环境变量代理）下载，按 `.sha256` 校验，不符就删除并报错；然后 `docker build -t arena-build:4.5.10 -f docker/build/Dockerfile .`。

`docker/build/Dockerfile`：

```dockerfile
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      xz-utils libx11-6 libxi6 libxxf86vm1 libxfixes3 libxrender1 libxkbcommon0 libsm6 libice6 libgl1 libegl1 libglu1-mesa \
    && rm -rf /var/lib/apt/lists/*
COPY docker/cache/blender-4.5.10-linux-x64.tar.xz /tmp/blender.tar.xz
RUN mkdir -p /opt/blender && tar -xJf /tmp/blender.tar.xz -C /opt/blender --strip-components=1 && rm /tmp/blender.tar.xz
ENV ARENA_BLENDER=/opt/blender/blender PYTHONHASHSEED=0
RUN corepack enable
WORKDIR /arena
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
RUN pnpm install --frozen-lockfile --filter @arena/bake... --filter @arena/agent-kit...
USER node
```

`docker/build/.dockerignore`：排除 `**/node_modules`、`**/out`、`runs`、`apps`、`docs`、`fighters`、`.superpowers`、`.git`、`docker/cache/*.sha256`。

- [ ] **Step 3: 冒烟与提交**

Run: `pnpm docker:image`；`docker run --rm --network none arena-build:4.5.10 /opt/blender/blender -b --factory-startup --python-expr "import bpy; print(bpy.app.version_string)"`
Expected: 打印 `4.5.10`。缺系统库就按报错补，记 Ruling。

`docker/README.md`：镜像内容、构建命令、版本与校验和、为什么运行时断网。

```bash
git add docker/build docker/README.md scripts/docker-image.mjs package.json .gitignore
git commit -m "build(docker): pinned build image — Node 24 + Blender 4.5.10 Linux, offline at run time

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: `containerBuilder` 与构建模式

**Files:**
- Create: `packages/agent-kit/src/container.ts`、`packages/agent-kit/test/container.test.ts`、`packages/agent-kit/test/fake-docker.mjs`、`packages/agent-kit/test/integration/container-build.test.ts`
- Modify: `packages/agent-kit/src/tools.ts`、`packages/agent-kit/src/submit.ts`、`packages/agent-kit/src/acceptance.ts`

**Interfaces:**
- Produces:
  - `IMAGE = 'arena-build:4.5.10'`
  - `dockerRunArgs(o: { image: string; src: string; out: string; name: string }): string[]`——`['run', '--rm', '--name', name, '--network', 'none', '--memory', '4g', '--cpus', '2', '-v', `${src}:/work/src:ro`, '-v', `${out}:/work/out`, image, 'node', '--import', 'tsx', 'packages/bake/src/cli.ts', 'build', '/work/src', '--out', '/work/out', '--json']`
  - `containerBuilder(o?: { docker?: string; image?: string; timeoutMs?: number }): Builder`——`docker version` 失败 → 抛 `Error('Docker 没有运行：启动 Docker Desktop')`；`docker image inspect` 失败 → 抛 `Error('没有构建镜像：先运行 pnpm docker:image')`；超时（缺省 10 分钟）→ `docker rm -f <name>` 后抛错；成功时解析 stdout 最后一行 JSON 为 `BuildReport`，`outDir` 改回宿主路径。`docker` 参数支持 `"可执行文件|脚本"` 形式（测试用 `node|fake-docker.mjs`）。
  - 环境变量 `ARENA_BUILD_MODE=local|container`、`ARENA_SUBMIT_MODE=local|container`（缺省 `local`）；`Submission` 新增 `builder: 'local' | 'container'`、`image: string | null`；`writeAcceptanceFiles` 的 `.mcp.json` 在 `mcpServers.arena.env` 写入 `ARENA_BUILD_MODE=container`、`ARENA_SUBMIT_MODE=container`、`ARENA_BLENDER_MODE=container`

- [ ] **Step 1: 写假 docker 与失败测试**

`test/fake-docker.mjs`：按第一个参数应答——`version`：`FAKE_DOCKER_DOWN=1` 时退出码 1；`image inspect`：`FAKE_DOCKER_NOIMAGE=1` 时退出码 1，否则打印 `sha256:fake`；`run`：把参数写进 `FAKE_DOCKER_LOG` 指定的文件；`FAKE_DOCKER_HANG=1` 时挂住；否则在 `-v <宿主>:/work/out` 的宿主目录写合成 `frames.json` 和 `report.json`（`makeTestPack`），打印 `BuildReport` JSON；`rm`：参数追加进日志。

`test/container.test.ts`：

```ts
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { containerBuilder, dockerRunArgs } from '../src/container';

const docker = `${process.execPath}|${resolve(import.meta.dirname, 'fake-docker.mjs')}`;
afterEach(() => { for (const k of ['FAKE_DOCKER_DOWN', 'FAKE_DOCKER_NOIMAGE', 'FAKE_DOCKER_HANG', 'FAKE_DOCKER_LOG']) delete process.env[k]; });

describe('containerBuilder', () => {
  it('docker run 参数：断网、源码只读、输出单独挂载、--rm、限内存与 CPU', () => {
    const a = dockerRunArgs({ image: 'img', src: 'S', out: 'O', name: 'n' });
    expect(a.slice(0, 2)).toEqual(['run', '--rm']);
    expect(a.join(' ')).toContain('--network none');
    expect(a).toContain('S:/work/src:ro');
    expect(a).toContain('O:/work/out');
    expect(a.join(' ')).toMatch(/--memory 4g --cpus 2/);
  });
  it('Docker 没运行 / 镜像不存在：可读错误', async () => {
    process.env.FAKE_DOCKER_DOWN = '1';
    await expect(containerBuilder({ docker })('x')).rejects.toThrow(/Docker Desktop/);
    delete process.env.FAKE_DOCKER_DOWN;
    process.env.FAKE_DOCKER_NOIMAGE = '1';
    await expect(containerBuilder({ docker })('x')).rejects.toThrow(/docker:image/);
  });
  it('超时：清理容器并抛错', async () => {
    const log = join(mkdtempSync(join(tmpdir(), 'fd-')), 'log');
    process.env.FAKE_DOCKER_LOG = log; process.env.FAKE_DOCKER_HANG = '1';
    await expect(containerBuilder({ docker, timeoutMs: 300 })(mkdtempSync(join(tmpdir(), 'src-')))).rejects.toThrow(/超时/);
    expect(readFileSync(log, 'utf8')).toMatch(/rm -f/);
  });
  it('成功：返回宿主路径的 outDir', async () => {
    const src = mkdtempSync(join(tmpdir(), 'src-'));
    const r = await containerBuilder({ docker })(src);
    expect(r.ok).toBe(true);
    expect(r.outDir).toBe(join(src, 'out'));
  });
});
```

`tools.test.ts`、`submit.test.ts`、`acceptance.test.ts` 各追加：`ARENA_SUBMIT_MODE=container` 时报名使用 `Ctx.containerBuilder`（测试注入假构建器），结果 `builder === 'container'`、`image` 非空；`.mcp.json` 的 `env` 含三个变量。

- [ ] **Step 2: 运行，确认失败** → **Step 3: 实现** → **Step 4: 通过**

Run: `pnpm vitest run packages/agent-kit/test && pnpm typecheck`

- [ ] **Step 5: 集成测试（真实 Docker，镜像存在时）**

`test/integration/container-build.test.ts`：
1. 拷 `fighters/paper-crane`（不含 `out/`），`containerBuilder()` 构建两次：都 `ok`，三份产物逐字节相同。
2. 与本机 `buildFighter` 的产物逐字节比较（P2c 之后本机已确定）——**不同 → STOP-C**。
3. 恶意 `build.py`（模板末尾追加 `open('/work/src/pwned.txt','w').write('x')`）：构建失败，宿主源码目录没有 `pwned.txt`。
4. 恶意 `build.py`（追加 `import urllib.request; urllib.request.urlopen('http://example.com', timeout=5)`）：构建失败，错误里有网络异常。

Run: `pnpm vitest run -c vitest.blender.config.ts packages/agent-kit/test/integration/container-build.test.ts`

- [ ] **Step 6: 提交**

```bash
git add packages/agent-kit
git commit -m "feat(agent-kit): containerBuilder (offline, read-only source) and build/submit mode switches; acceptance workspaces default to container

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: 容器版 Blender 会话

**Files:**
- Modify: `packages/agent-kit/src/blender-session.ts`（`containerSpawn`）、`packages/agent-kit/src/blender-tools.ts`（路径映射）、`packages/agent-kit/src/tools.ts`
- Test: `packages/agent-kit/test/blender-tools.test.ts`、`packages/agent-kit/test/integration/blender-container.test.ts`

**Interfaces:**
- Produces:
  - `containerSpawn(ws: string, o?: { image?: string; docker?: string }): SpawnSpec`——`docker run -i --rm --name arena-session-<随机> --network none --memory 4g --cpus 2 -v <ws>:/ws -v <KIT_DIR>:/kit:ro -v <blender 目录>:/kit-server:ro <image> /opt/blender/blender -b --factory-startup --python /kit-server/session_server.py -- /kit`
  - `ARENA_BLENDER_MODE=local|container`（缺省 `local`）选择 `blenderSpawn()` 或 `containerSpawn(ws.root)`
  - 路径映射：容器模式下发给会话的渲染路径是 `/ws/views/...`、`load` 的目录是 `/ws/fighters/<id>`；返回给 agent 的 `images` 是宿主路径
  - 关闭会话时 `docker rm -f <name>`（进程被杀时容器可能残留）

- [ ] **Step 1: 写失败测试**

`blender-tools.test.ts` 追加（用记录请求参数的假会话）：容器模式下 `render` 请求的 `path` 以 `/ws/views/` 开头、返回的 `images[0]` 是宿主路径；`load` 请求的 `dir` 是 `/ws/fighters/<id>`。

`integration/blender-container.test.ts`（Docker 与镜像可用时）：`exec` 打印骨骼数为 26；`exec` 写 `/ws/probe.txt` 后宿主工作区出现该文件；`exec` 列出 `/` 下看不到宿主仓库路径（如不存在 `/arena/fighters`，且 `os.path.exists('/mnt/e')` 为假）；`blender_view` 的 PNG 落在宿主 `views/` 下。

- [ ] **Step 2–4: 确认失败 → 实现 → 通过；提交**

Run: `pnpm vitest run packages/agent-kit/test && pnpm typecheck && pnpm vitest run -c vitest.blender.config.ts packages/agent-kit/test/integration/blender-container.test.ts`

```bash
git add packages/agent-kit
git commit -m "feat(agent-kit): blender_exec session in an offline container with only the workspace mounted

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: 宿主适配与运行器

**Files:**
- Create: `packages/agent-kit/src/hosts.ts`、`packages/agent-kit/src/runner.ts`、`packages/agent-kit/test/hosts.test.ts`、`packages/agent-kit/test/runner.test.ts`、`packages/agent-kit/test/fake-host.mjs`
- Modify: `packages/agent-kit/src/cli.ts`（`run` 子命令）、`packages/agent-kit/README.md`

**Interfaces:**
- Produces:
  - `interface HostSpec { id: 'claude' | 'grok'; command: string; args(o: { ws: string; mcpConfig: string; promptFile: string; model?: string; maxTurns: number }): string[]; parseUsage(transcript: string): Usage; toolCalls(transcript: string): string[] }`
  - `interface Usage { inputTokens: number | null; outputTokens: number | null; costUsd: number | null; model: string | null; turns: number | null }`
  - `HOSTS: Record<'claude' | 'grok', HostSpec>`，参数要点（执行方用各 CLI 的 `--help` 核对后写死，并在 `hosts.test.ts` 里断言）：
    - `claude`：`-p` 读提示文件内容、`--mcp-config <ws>/.mcp.json --strict-mcp-config`、`--allowedTools mcp__arena__*`、`--disallowedTools` 列出全部内置工具（Bash、Edit、Write、Read、Glob、Grep、WebFetch、WebSearch、NotebookEdit、Task 及 `--help` 里出现的其他内置工具）、`--output-format stream-json --verbose`、`--max-turns <n>`、`--no-session-persistence`、`--permission-mode` 取能让 MCP 工具无需人工确认的值
    - `grok`：`-p --prompt-file <f>`、`--cwd <ws>`、`--tools ""`（不允许任何内置工具；若 CLI 不接受空值，用 `--disallowed-tools` 列出全部内置工具）、`--allow mcp__arena__*`、`--disable-web-search`、`--no-subagents`、`--no-memory`、`--output-format streaming-json`、`--max-turns <n>`、`--permission-mode` 同上
  - `runAttempt(o: { host: 'claude' | 'grok'; task: string; outRoot: string; attempt: number; model?: string; maxTurns?: number; wallMs?: number; spawn?: (cmd: string, args: string[], opts) => ChildProcess }): Promise<AttemptResult>`
  - `interface AttemptResult { host: string; model: string | null; workspace: string; status: 'submitted' | 'not_submitted' | 'timeout' | 'host_error'; exitCode: number | null; startedAt: number; endedAt: number; usage: Usage; nonArenaToolCalls: string[]; submission: Submission | null }`——写入 `<ws>/.arena/attempt.json`；对话原文写 `<ws>/.arena/host-transcript.jsonl`
  - 命令行：`pnpm agent run --host claude|grok --task <题目文本或 @文件> --out <目录> [--attempt N] [--model M] [--max-turns N] [--hours H]`
  - 墙钟：到点后在 Windows 上 `taskkill /PID <pid> /T /F`（其他平台 `process.kill(-pid)`），再 `docker rm -f` 名字以 `arena-` 开头且由本次尝试创建的容器（运行器为每次尝试生成前缀，容器名带前缀——Task 5、6 的容器名改为 `${ARENA_RUN_ID ?? 'arena'}-…`，`ARENA_RUN_ID` 由运行器写进 `.mcp.json` 的 `env`）

- [ ] **Step 1: 写失败测试**

`test/fake-host.mjs`：模拟宿主 CLI——读参数里的提示文件；按环境变量 `FAKE_HOST_MODE` 输出：`ok`（打印几行 stream-json：一条 `mcp__arena__arena_status` 工具调用、一条结果带 `usage`、退出 0）、`bash`（额外打印一条 `Bash` 工具调用）、`hang`（启动一个子进程后无限等待）、`crash`（退出码 2）。

`test/hosts.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { HOSTS } from '../src/hosts';

const o = { ws: 'W', mcpConfig: 'W/.mcp.json', promptFile: 'W/TASK.md', maxTurns: 300 };
describe('宿主参数', () => {
  it('claude：无头、严格 MCP、只放行 arena 工具、禁掉内置工具、结构化输出', () => {
    const a = HOSTS.claude.args(o).join(' ');
    for (const s of ['-p', '--strict-mcp-config', 'mcp__arena__', '--disallowedTools', 'Bash', 'Write', 'Edit', 'Read', 'WebFetch', 'WebSearch', 'stream-json', '--max-turns 300']) expect(a, s).toContain(s);
  });
  it('grok：无头、不开内置工具、关网页搜索 / 子代理 / 记忆、结构化输出', () => {
    const a = HOSTS.grok.args(o).join(' ');
    for (const s of ['--prompt-file', '--disable-web-search', '--no-subagents', '--no-memory', 'streaming-json', '--max-turns 300']) expect(a, s).toContain(s);
  });
  it('从对话记录里找出非 arena 工具调用', () => {
    const t = ['{"type":"tool_use","name":"mcp__arena__arena_status"}', '{"type":"tool_use","name":"Bash"}'].join('\n');
    expect(HOSTS.claude.toolCalls(t)).toEqual(['mcp__arena__arena_status', 'Bash']);
  });
});
```

（`toolCalls` 的解析以两家 CLI 实际的结构化输出格式为准：执行方从 `--help` 和公开文档确定字段名；**不要为了确定格式去调用付费模型**——Task 8 试跑后若格式不符，修解析并补测试。）

`test/runner.test.ts`（用 `fake-host.mjs` 作为宿主命令）：
- `ok`：`status` 为 `not_submitted`（假宿主不报名）、`usage` 有数、`nonArenaToolCalls` 为空、`attempt.json` 存在、工作区里 `.mcp.json` 的 `env` 有 `ARENA_RUN_ID`。
- `bash`：`nonArenaToolCalls` 为 `['Bash']`。
- `hang`（`wallMs: 500`）：`status` 为 `timeout`；假宿主及其子进程都已结束（用子进程写的 pid 文件检查进程不存在）。
- `crash`：`status` 为 `host_error`，`exitCode` 为 2。
- 已存在同名工作区：拒绝（不覆盖旧尝试）。

- [ ] **Step 2: 运行，确认失败** → **Step 3: 实现** → **Step 4: 通过**

Run: `pnpm vitest run packages/agent-kit/test && pnpm typecheck`

- [ ] **Step 5: 提交**

```bash
git add packages/agent-kit
git commit -m "feat(agent-kit): headless host adapters (claude, grok) with arena-only tool allowlists and an attempt runner with transcript, usage and wall-clock kill

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: 每个宿主试跑一次 ——【STOP-B 开头必停】

**Files:**
- Create: `docs/agent/p2d1-trial.md`

- [ ] **Step 1: ⛔ 停下请示**

全量回归先跑通（`pnpm test && pnpm typecheck && pnpm test:blender`）。然后向用户列出将要运行的两条命令（例如 `pnpm agent run --host claude --task "造一位能诱使对手挥空、再贴身反击的格斗家。" --out runs/p2d1-trial --attempt 1` 与同样参数的 `--host grok`）、各自会用到的模型（`claude` 取用户全局配置里的 DeepSeek 模型；`grok` 取 `--model` 或其缺省）、墙钟（缺省 3 小时）与最大轮数，**等用户明确同意**。用户可以要求先只跑一个、或缩短墙钟。

- [ ] **Step 2: 运行（用户同意后）**

按用户同意的命令运行（后台运行，完成后读结果）。同时记录 `icacls E:\fightinggame` 前后对比。

- [ ] **Step 3: 检查并写报告**

`docs/agent/p2d1-trial.md`：每次尝试的 `attempt.json` 摘要（状态、模型、用时、用量）、`nonArenaToolCalls`（**必须为空；不为空就是白名单有漏洞，先修再写报告**）、报名结果、独立复核（`fight verify --fighter-dir`、对三陪练 `--repeats 5` 的批量）、权限与工作区外改动检查、两家宿主的已知差异（系统提示、输出格式、用量字段是否齐全）。

```bash
git add docs/agent/p2d1-trial.md
git commit -m "docs(agent): P2d-1 trial runs — one attempt per host under the arena-only, containerized setup

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: 文档与 spec 修改

**Files:**
- Modify: `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§8.3、§11 第 3 条、§10）、`docs/agent/ACCEPTANCE.md`、`packages/agent-kit/README.md`

- [ ] **Step 1: spec**

- §8.3"参赛配置"第一条改为："**主榜**：用各家官方 CLI 的无头模式运行（2026-11-28 用户裁定），但只开放同一组 arena MCP 工具（含受限文件工具），关闭全部内置工具；相同的任务说明、限额、墙钟与隔离（构建与 Blender 会话在断网容器里）。各 CLI 自带的系统提示不同，记入每次尝试的记录，作为已知局限。"
- §11 第 3 条：写明容器镜像 `arena-build:4.5.10` 与"正式评测在断网容器中构建与运行 Blender 会话"。
- §10 P2 行下方的 P2 分期段落补："P2d 拆为 P2d-1（运行器与隔离）、P2d-2（题目集与循环赛评分）、P2d-3（排名页）。"

- [ ] **Step 2: 操作文档**

`ACCEPTANCE.md` 增加"正式尝试"一节：启动 Docker Desktop → `pnpm docker:image`（首次）→ `pnpm agent run …`；结束后检查 `attempt.json` 的 `nonArenaToolCalls` 为空、权限对比、批量复核。`README.md` 补 `run` 子命令与三种 `ARENA_*_MODE` 环境变量。

- [ ] **Step 3: 全量回归；提交**

Run: `pnpm test && pnpm typecheck && pnpm test:blender && pnpm --filter @arena/app build`
Expected: 全部通过；快照无变化。

```bash
git add docs packages/agent-kit/README.md
git commit -m "docs: main board via vendor CLIs with arena-only tools and containerized builds (user ruling); P2d split

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

之后做全分支终审（`git merge-base main HEAD` 起算）。**合并到 `main` 需要用户确认。**
