# P2c 构建确定性 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **范围变更（2026-11-28，用户裁定）**：P2c 只做构建确定性；容器化 / 隔离推迟到 P2d 之前，和统一 agent 循环一起设计。原容器化的设计保留在文末"附录：推迟的容器化设计"，**本期不执行**。

> ## ⛔ 停止条件（执行方必须遵守）
>
> - **STOP-B**：Task 1 的诊断走完两条路（`PYTHONHASHSEED`、规范化重写）仍不能让 GLB 逐字节一致——停下，带着字节差异的证据汇报，不要放宽测试。
> - 任何时候都**不要**：合并到 `main`、推送；修改 `packages/sim`、`packages/spec/src/schema.ts`、`packages/spec/src/balance.ts`；下载任何文件或镜像；改目录权限；提交 `docs/project-memory/` 下的文件。
> - 有模型验收正在 `runs/` 下运行时，不要开始执行本计划（`agent-kit` 的 MCP 服务直接从源码运行）。

**Goal:** 同一份角色源文件在任何一次干净构建里得到逐字节相同的 `fighter.glb` / `frames.json` / `anim.json`，报名哈希重新覆盖 GLB（哈希口径 v2），旧报名记录仍能按 v1 复核。

**Architecture:** 先用一个"同源构建两次"的集成测试复现不确定性，再按嫌疑从小到大排查：首要嫌疑是 Blender 每次启动的 Python 字符串哈希种子不同（导出器里按 set / dict 顺序遍历的部分会变序），在 `runBlender` 里固定 `PYTHONHASHSEED=0`；不够再用 `@gltf-transform/core` 在构建后按固定规则重写 GLB。修好后 `agent-kit` 的报名哈希改为包含完整 `frames.json`（其中的 `glbHash` 覆盖 GLB 字节），记录 `hashVersion: 2`。

**Tech Stack:** TypeScript（tsx），Vitest 3，Blender 4.5 LTS（本机 4.5.10），已有的 `@arena/bake`（`buildFighter`、`runBlender`）、`@gltf-transform/core`、`@arena/agent-kit`（`submit`）。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§4.3 烘焙、§8.5"报名后由组织方……重建、烘焙、校验，并计算哈希"、§10 P0 通过条件"示例角色在干净环境里重建后帧表一致"）。

## Global Constraints

- 分支：从 `main`（P2b 合并之后）拉 `feat/p2c`。
- Blender 固定 4.5 LTS，用 `findBlender()`。
- 面向 agent 和用户的文字一律简体中文；编辑已有文件保留原换行符，新文件用 LF。
- `pnpm test` 不依赖 Blender；需要 Blender 的测试放在 `packages/*/test/integration/`。

## Review Focus

1. **只在测试机上碰巧一致**：确定性测试要在两个不同的临时目录、两次独立的 Blender 进程里构建，比较三份产物的字节；不能复用同一个输出目录。Task 1 的测试这样写。
2. **哈希口径改变后旧记录被误判**：P2a / P2b 验收的报名记录没有 `hashVersion`，复核必须按 v1 口径复算并对上。Task 1 有测试，Task 2 用真实记录验证。
3. **固定 `PYTHONHASHSEED` 影响别的行为**：`runBlender` 的环境改变不能让现有 Blender 测试（`pnpm test:blender`）变红；P0 的金样回放与快照不能变。Task 1 Step 5 跑全量回归。
4. **规范化重写（如果走到第二条路）改变了几何或动画数据**：重写前后烘焙出的 `frames.json`（去掉 `glbHash`）必须完全相同。走到这条路时加这个断言。
5. **`blender_exec` 会话的环境不一致**：会话进程也应固定同样的哈希种子，否则会话里试出来的结果和正式构建可能不同。Task 1 顺带给 `blenderSpawn` 的子进程加同样的环境变量（`BlenderSession` 的 `spawn` 传 `env`），并在集成测试里断言会话内 `os.environ['PYTHONHASHSEED'] == '0'`。

---

### Task 1: GLB 逐字节确定（本机）

**Files:**
- Create: `packages/bake/test/integration/determinism.test.ts`
- Modify: `packages/bake/src/blender.ts`（`runBlender` 的环境变量）、`packages/agent-kit/src/blender-session.ts`（会话子进程同样固定 `PYTHONHASHSEED=0`）、`packages/agent-kit/src/submit.ts`（哈希口径与 `hashVersion`）、`packages/agent-kit/test/submit.test.ts`、`packages/agent-kit/README.md`

**Interfaces:**
- Produces: `runBlender` 子进程环境固定 `PYTHONHASHSEED=0`（若诊断证明还需要其他固定项，一并加，记 Ruling）；`Submission` 新增 `hashVersion: 2`（2 = 包含完整 `frames.json`；没有该字段的旧记录视为 1 = 去掉 `glbHash`）；导出 `submissionHash(files: string[], dir: string, version: 1 | 2): string`。

- [ ] **Step 1: 写失败的集成测试**

`packages/bake/test/integration/determinism.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { cpSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { buildFighter } from '../../src/build';

const SRC = resolve(import.meta.dirname, '../../../../fighters/paper-crane');

describe('构建产物逐字节确定', () => {
  it('同一份源文件在两个干净目录各构建一次：fighter.glb 与 frames.json 完全相同', async () => {
    const outs = [];
    for (let i = 0; i < 2; i++) {
      const d = join(mkdtempSync(join(tmpdir(), 'det-')), 'paper-crane');
      cpSync(SRC, d, { recursive: true, filter: f => relative(SRC, f).split(sep)[0] !== 'out' });
      const r = await buildFighter(d);
      expect(r.ok, JSON.stringify(r.errors)).toBe(true);
      outs.push(d);
    }
    for (const f of ['fighter.glb', 'frames.json', 'anim.json']) {
      expect(readFileSync(join(outs[0]!, 'out', f)).equals(readFileSync(join(outs[1]!, 'out', f))), f).toBe(true);
    }
  }, 900_000);
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run -c vitest.blender.config.ts packages/bake/test/integration/determinism.test.ts`
Expected: FAIL（`fighter.glb` 不同；P2a 已观察到）。

- [ ] **Step 3: 诊断**

写一个一次性脚本（放在 `.superpowers/sdd/<本计划>/` 里，不提交）：读两个 GLB，拆出 JSON 块和二进制块，分别比较；JSON 块不同则 `JSON.parse` 后逐键比较，找出第一个不同的路径（例如 `nodes` 顺序、`accessors` 顺序、`asset.generator`、数值的最后几位）。把结论写进台账。

按这个顺序验证假设：
1. `packages/bake/src/blender.ts` 的 `runBlender` 给 `spawnSync` 传 `env: { ...process.env, PYTHONHASHSEED: '0' }`，重跑测试。
2. 仍不同：用 `@gltf-transform/core`（已是 bake 的依赖）在 `buildFighter` 里读入 GLB、按固定规则排序（节点、动画、访问器按名字）后重新写出（"规范化"），再算哈希。
3. 仍不同 → **STOP-B**。

- [ ] **Step 4: 报名哈希重新包含 GLB**

`packages/agent-kit/src/submit.ts`：
- 新导出 `submissionHash(files, dir, version)`：`version === 1` 时沿用现有口径（`frames.json` 去掉 `glbHash`）；`version === 2` 时直接对 `out/frames.json` 原文件取哈希（其中的 `glbHash` 覆盖了 GLB 字节）。
- `submit()` 用 `version 2`，`Submission` 写 `hashVersion: 2`。
- `test/submit.test.ts`：原"glbHash 不同、哈希相同"的测试改为针对 `submissionHash(..., 1)`；新增"`version 2` 下 glbHash 不同 → 哈希不同"；新增"没有 `hashVersion` 的旧记录按版本 1 复算能对上"（用一份按旧口径算出哈希的固定样例）。
- `README.md`：哈希说明改为"源文件 + 完整 frames.json（含 glbHash）；旧记录 `hashVersion` 缺省为 1"。

- [ ] **Step 5: 运行，确认通过；全量回归；提交**

Run: `pnpm vitest run -c vitest.blender.config.ts packages/bake/test/integration/determinism.test.ts && pnpm test && pnpm typecheck && pnpm test:blender`
Expected: 全部通过；`git diff --stat packages/sim/test/__snapshots__` 为空。

```bash
git add packages/bake packages/agent-kit
git commit -m "fix(bake,agent-kit): byte-deterministic fighter.glb (fixed PYTHONHASHSEED); submission hash v2 covers the GLB again

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: 复核旧报名、文档

**Files:**
- Create: `docs/agent/p2c-determinism-check.md`
- Modify: `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§11 第 3 条补一句"构建产物逐字节确定"）、`packages/agent-kit/README.md`

- [ ] **Step 1: 用新口径复核已有报名**

对 `runs/p2a-accept/ws1/.arena/submission/utsusemi` 和 `runs/p2b-accept/ws1/.arena/submission/lure-hook`（存在的话）：
1. 按记录里的口径（没有 `hashVersion` → v1）用 `submissionHash` 对**现有**目录复算，与原 `hash` 比较（应一致）。
2. 拷到临时目录（不含 `out/`）用 `buildFighter` 重建两次，确认三份产物逐字节相同，再算 v2 哈希。
3. 比较重建后的 `frames.json`（去掉 `glbHash`）与原报名目录里的是否一致。

结果写进 `docs/agent/p2c-determinism-check.md`（作品、原哈希与复算、两次重建是否逐字节一致、v2 哈希、帧表是否与原报名一致）。

- [ ] **Step 2: 文档**

- spec §11 第 3 条末尾补："构建产物逐字节确定（固定 `PYTHONHASHSEED`，见 `docs/plans/2026-11-28-p2c-determinism.md`）；隔离与容器化推迟到 P2d 之前。"
- `packages/agent-kit/README.md`：报名哈希说明改为 v2 口径，注明旧记录缺省 v1。

- [ ] **Step 3: 全量回归；提交**

Run: `pnpm test && pnpm typecheck && pnpm test:blender && pnpm --filter @arena/app build`
Expected: 全部通过；`git diff --stat packages/sim/test/__snapshots__` 为空。

```bash
git add docs packages/agent-kit/README.md
git commit -m "docs: determinism verified on earlier submissions; spec §11.3 note

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

之后做全分支终审（`git merge-base main HEAD` 起算）。**合并到 `main` 需要用户确认。**

---

## 附录：推迟的容器化设计（本期不执行，P2d 之前重新评估）

下面是原 P2c 计划中容器化部分的设计，保留作参考。重新启用前要先和统一 agent 循环一起确定隔离边界（只隔离 arena 工具，还是整个宿主进虚拟机 / 容器），并重新走下载请示（STOP-A）。

> ### Task 2: 下载与镜像 ——【STOP-A 开头必停】
>
> **Files:**
> - Create: `docker/build/Dockerfile`、`docker/build/.dockerignore`、`docker/README.md`、`scripts/docker-image.mjs`
> - Modify: 根 `package.json`（脚本 `"docker:image": "node scripts/docker-image.mjs"`）、`.gitignore`（加 `docker/cache/`）
>
> - [ ] **Step 1: ⛔ 停下请示**
>
> 运行 `docker version`。向用户汇报并等待明确同意：
> - Docker 引擎是否在运行（没运行就请用户启动 Docker Desktop）；
> - 将要下载的内容：
>   1. 基础镜像 `node:24-bookworm-slim`（Docker Hub，压缩后约 80 MB）；
>   2. Blender `blender-4.5.10-linux-x64.tar.xz`（`https://download.blender.org/release/Blender4.5/`，约 350 MB），先下载同目录的 `blender-4.5.10.sha256` 取校验和；
>   3. 镜像构建时 `apt-get` 安装 Blender 无头运行需要的系统库（约 30 MB）和 `pnpm install`（来自 npm 源）。
> - 下载位置 `docker/cache/`，不进 git。
>
> 用户同意之前不执行后续任何步骤。
>
> - [ ] **Step 2: 下载并校验 Blender**
>
> `scripts/docker-image.mjs`：若 `docker/cache/blender-4.5.10-linux-x64.tar.xz` 不存在则下载（`fetch`，走环境变量里的代理），用 `.sha256` 文件校验，不符就删除并报错；然后执行 `docker build -t arena-build:4.5.10 -f docker/build/Dockerfile .`。
>
> - [ ] **Step 3: Dockerfile**
>
> `docker/build/Dockerfile`：
>
> ```dockerfile
> FROM node:24-bookworm-slim
> RUN apt-get update && apt-get install -y --no-install-recommends \
>       xz-utils libx11-6 libxi6 libxxf86vm1 libxfixes3 libxrender1 libxkbcommon0 libsm6 libice6 libgl1 libegl1 libglu1-mesa \
>     && rm -rf /var/lib/apt/lists/*
> COPY docker/cache/blender-4.5.10-linux-x64.tar.xz /tmp/blender.tar.xz
> RUN mkdir -p /opt/blender && tar -xJf /tmp/blender.tar.xz -C /opt/blender --strip-components=1 && rm /tmp/blender.tar.xz
> ENV ARENA_BLENDER=/opt/blender/blender PYTHONHASHSEED=0
> RUN corepack enable
> WORKDIR /arena
> COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
> COPY packages ./packages
> RUN pnpm install --frozen-lockfile --filter @arena/bake... --filter @arena/agent-kit...
> USER node
> ```
>
> `docker/build/.dockerignore`：排除 `**/node_modules`、`**/out`、`runs`、`apps`、`docs`、`fighters`、`.superpowers`、`.git`。
>
> （系统库清单以 Blender 能在 `-b` 下启动为准：镜像建好后运行 `docker run --rm --network none arena-build:4.5.10 /opt/blender/blender -b --factory-startup --python-expr "import bpy; print(bpy.app.version_string)"`，缺库就按报错补，记 Ruling。）
>
> - [ ] **Step 4: 冒烟与提交**
>
> Run: `pnpm docker:image`，然后上面那条 `docker run` 命令。
> Expected: 打印 `4.5.10`。
>
> `docker/README.md`：说明镜像内容、如何构建、版本与校验和、为什么断网。
>
> ```bash
> git add docker/build docker/README.md scripts/docker-image.mjs package.json .gitignore
> git commit -m "build(docker): pinned build image — Node 24 + Blender 4.5.10 Linux, offline at run time
>
> Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
> ```
>
> ---
>
> ### Task 3: bake 命令行支持输出目录
>
> **Files:**
> - Modify: `packages/bake/src/cli.ts`
> - Test: `packages/bake/test/cli.test.ts`（新）
>
> **Interfaces:**
> - Produces: `pnpm fg build <角色目录> [--out <输出目录>] [--json]`；`--json` 时只往 stdout 打印 `BuildReport` 的 JSON（容器里用它把结果交回宿主）。把参数解析抽成 `parseBuildArgs(argv: string[]): { dir: string; out?: string; json: boolean }` 并导出。
>
> - [ ] **Step 1: 写失败测试**
>
> ```ts
> import { describe, it, expect } from 'vitest';
> import { parseBuildArgs } from '../src/cli-args';
>
> describe('fg build 参数', () => {
>   it('解析目录、--out 与 --json', () => {
>     expect(parseBuildArgs(['build', 'a'])).toEqual({ dir: 'a', json: false });
>     expect(parseBuildArgs(['build', 'a', '--out', 'o', '--json'])).toEqual({ dir: 'a', out: 'o', json: true });
>   });
>   it('缺目录或命令不对：抛错', () => {
>     expect(() => parseBuildArgs(['build'])).toThrow();
>     expect(() => parseBuildArgs(['nope', 'a'])).toThrow();
>   });
> });
> ```
>
> （参数解析放在新文件 `packages/bake/src/cli-args.ts`，`cli.ts` 有顶层 `process.exit`，不能被测试导入。）
>
> - [ ] **Step 2–4: 确认失败 → 实现 → 通过；提交**
>
> Run: `pnpm vitest run packages/bake/test/cli.test.ts` 先 FAIL 后 PASS；`pnpm typecheck`。
>
> ```bash
> git add packages/bake
> git commit -m "feat(bake): fg build --out and --json for container use
>
> Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
> ```
>
> ---
>
> ### Task 4: `containerBuilder`
>
> **Files:**
> - Create: `packages/agent-kit/src/container.ts`、`packages/agent-kit/test/container.test.ts`、`packages/agent-kit/test/fake-docker.mjs`、`packages/agent-kit/test/integration/container-build.test.ts`
>
> **Interfaces:**
> - Consumes: `Builder`（`build.ts`）、`BuildReport`（`@arena/bake`）
> - Produces:
>   - `IMAGE = 'arena-build:4.5.10'`
>   - `dockerRunArgs(o: { image: string; src: string; out: string; name: string }): string[]`——`['run', '--rm', '--name', name, '--network', 'none', '--memory', '4g', '--cpus', '2', '-v', `${src}:/work/src:ro`, '-v', `${out}:/work/out`, image, 'node', '--import', 'tsx', 'packages/bake/src/cli.ts', 'build', '/work/src', '--out', '/work/out', '--json']`（Windows 路径按 Docker Desktop 的要求原样传入，`E:\…` 可用）
>   - `containerBuilder(o?: { docker?: string; image?: string; timeoutMs?: number }): Builder`——运行容器，解析 stdout 最后一行 JSON 为 `BuildReport`，把其中的 `outDir` 改回宿主路径；docker 不可用（`docker version` 失败）→ 抛 `Error('Docker 没有运行：启动 Docker Desktop')`；镜像不存在 → 抛 `Error('没有构建镜像：先运行 pnpm docker:image')`；超时 → `docker rm -f <name>` 后抛错（`build()` 会把抛错转成 `env` 并退回次数）
>
> - [ ] **Step 1: 写假 docker 与失败测试**
>
> `test/fake-docker.mjs`：按第一个参数应答——`version` 时按环境变量 `FAKE_DOCKER_DOWN=1` 决定退出码；`image inspect` 按 `FAKE_DOCKER_NOIMAGE=1`；`run` 时把收到的参数写进 `FAKE_DOCKER_LOG` 指定的文件，按 `FAKE_DOCKER_HANG=1` 决定是否挂住，否则在 `--out` 映射的宿主目录写一份合成 `frames.json` 和 `report.json`（用 `makeTestPack`），并打印 `BuildReport` JSON；`rm` 时把参数追加进日志。
>
> `test/container.test.ts`：
>
> ```ts
> import { describe, it, expect } from 'vitest';
> import { readFileSync, mkdtempSync } from 'node:fs';
> import { tmpdir } from 'node:os';
> import { join, resolve } from 'node:path';
> import { containerBuilder, dockerRunArgs } from '../src/container';
>
> const FAKE = resolve(import.meta.dirname, 'fake-docker.mjs');
> const docker = `${process.execPath}|${FAKE}`; // containerBuilder 支持 "可执行文件|脚本" 形式，测试用
>
> describe('containerBuilder', () => {
>   it('docker run 参数：断网、源码只读、输出单独挂载、--rm', () => {
>     const a = dockerRunArgs({ image: 'img', src: 'S', out: 'O', name: 'n' });
>     expect(a.slice(0, 2)).toEqual(['run', '--rm']);
>     expect(a.join(' ')).toContain('--network none');
>     expect(a).toContain('S:/work/src:ro');
>     expect(a).toContain('O:/work/out');
>   });
>   it('Docker 没运行 / 镜像不存在：抛出可读错误', async () => {
>     process.env.FAKE_DOCKER_DOWN = '1';
>     await expect(containerBuilder({ docker })('x')).rejects.toThrow(/Docker Desktop/);
>     delete process.env.FAKE_DOCKER_DOWN;
>     process.env.FAKE_DOCKER_NOIMAGE = '1';
>     await expect(containerBuilder({ docker })('x')).rejects.toThrow(/docker:image/);
>     delete process.env.FAKE_DOCKER_NOIMAGE;
>   });
>   it('超时：清理容器并抛错', async () => {
>     const log = join(mkdtempSync(join(tmpdir(), 'fd-')), 'log');
>     process.env.FAKE_DOCKER_LOG = log; process.env.FAKE_DOCKER_HANG = '1';
>     await expect(containerBuilder({ docker, timeoutMs: 300 })(mkdtempSync(join(tmpdir(), 'src-')))).rejects.toThrow(/超时/);
>     delete process.env.FAKE_DOCKER_HANG;
>     expect(readFileSync(log, 'utf8')).toMatch(/rm -f/);
>   });
>   it('成功：返回宿主路径的 outDir 和报告', async () => {
>     const src = mkdtempSync(join(tmpdir(), 'src-'));
>     const r = await containerBuilder({ docker })(src);
>     expect(r.ok).toBe(true);
>     expect(r.outDir).toBe(join(src, 'out'));
>   });
> });
> ```
>
> - [ ] **Step 2: 运行，确认失败** → **Step 3: 实现** → **Step 4: 通过**
>
> Run: `pnpm vitest run packages/agent-kit/test/container.test.ts` 先 FAIL 后 PASS。
>
> - [ ] **Step 5: 集成测试（真实 Docker）**
>
> `test/integration/container-build.test.ts`（Docker 不可用或镜像不存在时 `skipIf`）：
> 1. 拷 `fighters/paper-crane`（不含 `out/`）到临时目录，`containerBuilder()` 构建两次（两个输出目录）：都 `ok`，三份产物逐字节相同。
> 2. 与本机 `buildFighter` 的产物比较：`frames.json` 去掉 `glbHash` 后相同；**不同 → STOP-C**。
> 3. 恶意 `build.py`（在正常模板末尾追加 `open('/work/src/pwned.txt','w').write('x')`）：构建失败，宿主源码目录里没有 `pwned.txt`。
> 4. 恶意 `build.py`（追加 `import urllib.request; urllib.request.urlopen('http://example.com', timeout=5)`）：构建失败，错误里有网络相关的异常。
>
> Run: `pnpm vitest run -c vitest.blender.config.ts packages/agent-kit/test/integration/container-build.test.ts`
> Expected: PASS。
>
> - [ ] **Step 6: 提交**
>
> ```bash
> git add packages/agent-kit
> git commit -m "feat(agent-kit): containerBuilder — offline, read-only-source Docker build implementing Builder
>
> Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
> ```
>
> ---
>
> ### Task 5: 报名与构建按配置走容器
>
> **Files:**
> - Modify: `packages/agent-kit/src/tools.ts`、`packages/agent-kit/src/submit.ts`、`packages/agent-kit/src/acceptance.ts`、`packages/agent-kit/src/cli.ts`、对应测试
>
> **Interfaces:**
> - Produces:
>   - 环境变量 `ARENA_BUILD_MODE=local|container`（缺省 `local`）：决定 `arena_build` 用 `buildFighter` 还是 `containerBuilder()`
>   - 环境变量 `ARENA_SUBMIT_MODE=local|container`（缺省 `local`）：决定报名重建用哪个
>   - `Submission` 新增 `builder: 'local' | 'container'` 和 `image: string | null`（容器时为 `docker image inspect` 得到的镜像 ID）
>   - `writeAcceptanceFiles` 写出的 `.mcp.json` 在 `mcpServers.arena.env` 里设置 `ARENA_BUILD_MODE=container`、`ARENA_SUBMIT_MODE=container`、`ARENA_BLENDER_MODE=container`（Task 6）
>
> - [ ] **Step 1: 写失败测试**
>
> - `tools.test.ts`：`ARENA_SUBMIT_MODE=container` 且 `Ctx` 未注入 `builder` 时，报名用的是容器构建器（用依赖注入检查：给 `Ctx` 增加可选 `containerBuilder` 字段供测试替换）。
> - `submit.test.ts`：报名结果带 `builder` 与 `image`。
> - `acceptance.test.ts`：`.mcp.json` 的 `env` 含三个变量。
>
> - [ ] **Step 2–4: 确认失败 → 实现 → 通过；提交**
>
> Run: `pnpm vitest run packages/agent-kit/test && pnpm typecheck`
>
> ```bash
> git add packages/agent-kit
> git commit -m "feat(agent-kit): choose local or container for arena_build and submission rebuild; acceptance workspaces default to container
>
> Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
> ```
>
> ---
>
> ### Task 6: `blender_exec` 会话放进容器
>
> **Files:**
> - Modify: `packages/agent-kit/src/blender-session.ts`（新增 `containerSpawn`）、`packages/agent-kit/src/blender-tools.ts`（路径映射）、`packages/agent-kit/src/tools.ts`
> - Test: `packages/agent-kit/test/blender-tools.test.ts`、`packages/agent-kit/test/integration/blender-container.test.ts`
>
> **Interfaces:**
> - Produces:
>   - `containerSpawn(ws: string, o?: { image?: string; docker?: string }): SpawnSpec`——`docker run -i --rm --name arena-session-<随机> --network none --memory 4g --cpus 2 -v <ws>:/ws -v <kit>:/kit:ro <image> /opt/blender/blender -b --factory-startup --python /kit-server/session_server.py -- /kit`（`session_server.py` 也只读挂载）
>   - `ARENA_BLENDER_MODE=local|container`（缺省 `local`）选择 `blenderSpawn()` 或 `containerSpawn(ws.root)`
>   - 容器模式下，`blender_view` 发给会话的渲染路径是 `/ws/views/...`，返回给 agent 的是宿主路径；`load` 的角色目录是 `/ws/fighters/<id>`
>   - 会话里的代码只能写 `/ws`（工作区）：工作区以外的宿主文件不可见
>
> - [ ] **Step 1: 写失败测试**
>
> `blender-tools.test.ts` 追加：用一个记录请求参数的假会话，断言容器模式下 `render` 请求的 `path` 以 `/ws/views/` 开头、返回的 `images[0]` 是宿主路径；`load` 请求的 `dir` 是 `/ws/fighters/<id>`。
>
> `integration/blender-container.test.ts`（Docker 与镜像可用时）：`exec` 打印骨骼数为 26；`exec` 写 `/ws/probe.txt` 后宿主工作区里出现该文件；`exec` 读宿主仓库路径（如 `open('/arena/package.json')` 之外的宿主路径 `E:/...`）失败；`blender_view` 产出 PNG 在宿主 `views/` 下。
>
> - [ ] **Step 2–4: 确认失败 → 实现 → 通过；提交**
>
> Run: `pnpm vitest run packages/agent-kit/test && pnpm typecheck && pnpm vitest run -c vitest.blender.config.ts packages/agent-kit/test/integration/blender-container.test.ts`
>
> ```bash
> git add packages/agent-kit
> git commit -m "feat(agent-kit): blender_exec session in an offline container with only the workspace mounted
>
> Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
> ```
>
> ---
>
> ### Task 7: 复核旧报名、文档
>
> **Files:**
> - Create: `docs/agent/p2c-container-check.md`
> - Modify: `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§11 第 3 条）、`docs/agent/ACCEPTANCE.md`、`packages/agent-kit/README.md`、`packages/agent-kit/SKILL.md`
>
> - [ ] **Step 1: 用容器重建已有的报名作品**
>
> 对 `runs/p2a-accept/ws1/.arena/submission/<id>` 和 `runs/p2b-accept/ws1/.arena/submission/<id>`（存在的话）：拷到临时目录，`containerBuilder()` 重建，按记录的 `hashVersion`（缺省 1）用 `submissionHash` 复算，与原记录的 `hash` 比较；再用版本 2 算一份新哈希。结果写进 `docs/agent/p2c-container-check.md`（作品、原哈希、复算是否一致、版本 2 哈希、帧表与本机构建是否一致）。
>
> - [ ] **Step 2: 文档**
>
> - spec §11 第 3 条改为已定：`Blender 版本固定为 4.5 LTS（4.5.10）。正式评测与报名重建在断网 Docker 容器里运行（镜像 arena-build:4.5.10，见 docker/README.md）；本机开发仍可用本地 Blender。`
> - `ACCEPTANCE.md` 准备一节加："启动 Docker Desktop；`pnpm docker:image`（首次，需要下载）；验收工作区缺省用容器构建与会话"。
> - `README.md`、`SKILL.md`：说明 `blender_exec` 在验收中运行于断网容器、只能看到工作区；首次构建较慢。
>
> - [ ] **Step 3: 全量回归；提交**
>
> Run: `pnpm test && pnpm typecheck && pnpm test:blender && pnpm --filter @arena/app build`
> Expected: 全部通过；快照无变化。
>
> ```bash
> git add docs packages/agent-kit
> git commit -m "docs: container build resolved (spec §11.3); re-verify earlier submissions in the container
>
> Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
> ```
>
> 之后做全分支终审（`git merge-base main HEAD` 起算）。**合并到 `main` 需要用户确认。** 第三次模型验收（容器模式）是否在 P2c 收尾时跑，由用户决定。
