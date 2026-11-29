# P3a 版本化赛果 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 每次发布战役都留下一个不可变、可复核的版本：排名页能看到并切换版本，每个版本记下当时的运行条件与全部内容哈希，仓库里有一份账本能证明"这个榜就是由这些作品、这套规则打出来的"。这是 P3 的通过条件（spec §10："版本化的赛果可以追溯"）。

**Architecture:**
1. **版本快照**：`pnpm eval publish` 不再覆盖 `public/campaigns/<名>/`，而是写一个新的 `v<N>/` 目录（先写到临时目录，写完再整体改名，失败不留半成品，旧版本永不改动），并维护 `versions.json`。
2. **赛果 id**：board 去掉发布时间、发布者和版本号后的 sha256。同一份赛果在任何机器、任何检出位置重新发布都得到同一个 id；id 已存在就不生成新版本。
3. **账本**：`eval/results/<名>.json` 进 git，每个版本一条：赛果 id、规则 / 平衡版本 / D、循环赛参数、引擎提交、回放摘要、每件作品的哈希与镜像 id、模型分。`public/` 和 `runs/` 都不进 git，账本是唯一随代码保存的记录；新机器上重新发布时按账本复用版本号并核对 id。
4. **发布前的内容核对**：逐场检查回放里记录的帧表哈希和 AI 哈希等于当前作品的实际内容（原来只比作品键），并检查全部对局的规则、平衡版本、D 一致。
5. **溯源字段**：报名记录镜像的内容 id（标签会被重新指向，2026-11-28 发生过）；循环赛记录引擎提交；发布的回放去掉本机绝对路径。
6. 前端：URL 加 `v` 参数（缺省取最新），页面内所有链接钉住当前版本；排名页显示版本条、旧版本提示和"溯源"一节。

**Tech Stack:** TypeScript、Vitest、Vite 7、Node `fs`/`crypto`/`child_process`、git CLI、Docker CLI（只用 `image inspect`）。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§8.3 评测协议、§8.5 防作弊、§10 分期）。上一份计划：`docs/plans/2026-11-29-p2d3-leaderboard.md`；它的最终评审留下的三条小问题（发布不是原子的、只比作品键不比内容、回放含本机绝对路径）在本计划里修掉。

## Global Constraints

- 不改 `packages/sim`、`packages/spec/src/schema.ts`、`packages/spec/src/balance.ts`、`REACTION_DELAY`。
- 不改评分口径（`packages/eval/src/score.ts` 只读）；排名页的数字必须与 `pnpm eval score` 一致。
- 不调用任何付费模型；本计划没有付费步骤。不重跑 p2-first 的循环赛（它的引擎提交记为"未记录"）。
- 不提交 `docs/project-memory/`、`eval/tasks/private/`、`runs/`、`apps/arena/public/` 下的生成物；**要提交** `eval/results/*.json`（账本）。
- 合并到 `main`、推送都需要用户确认。
- 主检出 `E:\fightinggame` 被多个会话共用：在 worktree 里开发，不切主检出的分支。
- 所有界面文字、报错文字用中文。
- 测试一律写临时目录：`publishCampaign` 的 `ledgerDir` 是必填参数，测试传临时目录，不许落到仓库的 `eval/results/`。

## Review Focus

1. **新机器重新发布**：账本里已有 v1，但 `public/` 是空的（新克隆、或换了检出位置）。预期：按账本重新生成 **v1**（不是 v2），赛果 id 与账本一致，发布时间沿用账本里的。（Task 4 测试 `账本里已有同一赛果：重新生成同一个版本号`）
2. **发布中途失败**：写到一半出错（例如某件作品缺产物文件）。预期：已有版本、`versions.json`、账本都不变，不留临时目录。（Task 4 测试 `写到一半失败：旧版本与清单不变、不留临时目录`）
3. **循环赛结果过期**：回放里记录的帧表哈希或 AI 哈希与当前作品对不上（作品重建过、通用 AI 改过）。预期：拒绝发布并说明先重跑循环赛。（Task 3 测试 `回放里的内容哈希与当前作品不一致：拒绝发布`）
4. **在旧版本里点链接**：最新是 v2，用户在 v1 的榜上点回放、看外形、Esc 菜单开局、回放页的"返回排名"。预期：全部留在 v1，回放与角色都取 v1 的文件。（Task 5 测试 `链接都带上版本号`、`菜单保留版本号`）
5. **P2d-3 留下的旧布局与旧链接**：`public/campaigns/p2-first/board.json`（没有版本目录）已经存在；旧链接 `?mode=board&campaign=p2-first` 没有 `v`。预期：发布时清掉旧布局文件；不带 `v` 的链接打开最新版本；`v` 指向不存在的版本时报错并列出现有版本。（Task 4 测试 `清掉 P2d-3 的旧布局`；Task 5 测试 `pickVersion`）

---

## 磁盘布局（Task 4 之后）

```
apps/arena/public/campaigns/               （不进 git）
  index.json                               ["p2-first", ...]
  <名>/versions.json                       [{ v, id, publishedAt, publisher }]，按 v 升序
  <名>/v<N>/board.json                     Board（version: 2，含 snapshot）
  <名>/v<N>/fighters.json                  [{ id, files, base: "/campaigns/<名>/v<N>/fighters/<id>/" }]
  <名>/v<N>/fighters/<entryId>/            fighter.glb、frames.json、anim.json、moves.json（+ manifest/fx/brain）
  <名>/v<N>/own|generic/<index>.json       回放（job 里只留 key 和 brain，去掉 dir）
eval/results/<名>.json                     （进 git）{ name, versions: LedgerEntry[] }
```

## 文件结构

| 文件 | 职责 |
|---|---|
| `packages/agent-kit/src/container.ts`（改） | `dockerImageId`：镜像内容 id |
| `packages/agent-kit/src/submit.ts`（改） | `Submission.imageId` |
| `packages/agent-kit/src/tools.ts`（改） | 容器报名时取镜像 id（`Ctx.imageId` 可注入） |
| `packages/eval/src/provenance.ts`（新） | `EngineState`、`engineState(cwd)` |
| `packages/eval/src/tournament.ts`（改） | `GENERIC_BRAIN`；`summary.json` 记 `engine` |
| `packages/eval/src/publish.ts`（改） | 内容核对、回放去路径、溯源字段、赛果 id、版本目录、原子写、账本 |
| `packages/eval/src/cli.ts`（改） | tournament 传引擎状态；publish 传 `ledgerDir`、发布者，打印版本 |
| `packages/eval/src/index.ts`（改） | 导出 `provenance` |
| `apps/arena/src/board-model.ts`（改） | `CampaignRef`、带版本的链接、`engineLabel`、`versionOptions` |
| `apps/arena/src/load.ts`（改） | `campaignBase`、`pickVersion`、`campaignVersions`、`resolveCampaign`；`campaignIndex`/`loadBoard` 收 `CampaignRef` |
| `apps/arena/src/main.ts`、`replay-ui.ts`、`menu.ts`（改） | 版本号贯穿回放、预览、菜单 |
| `apps/arena/src/board-ui.ts`、`style.css`（改） | 版本条、旧版本提示、溯源一节 |
| `eval/results/p2-first.json`（新，生成后提交） | p2-first 的账本 |
| `eval/README.md`、`apps/arena/README.md`、`docs/eval/p2-first.md`、spec §10（改） | 文档 |

---

### Task 1: 报名记录镜像内容 id

标签 `arena-build:4.5.10` 在 p2-first 中途被重新指向过（`docs/eval/p2-first.md` 已知局限 5），只记标签无法追溯。报名时额外记 `docker image inspect` 的 `Id`。

**Files:**
- Modify: `packages/agent-kit/src/container.ts`
- Modify: `packages/agent-kit/src/submit.ts`（`Submission` 接口约第 15–23 行；`submit` / `doSubmit` 的参数类型第 47、55 行；`sub` 对象约第 85–90 行）
- Modify: `packages/agent-kit/src/tools.ts`（`Ctx` 第 18 行起；`resolveBuilder` 第 29–34 行；`arena_submit` 第 82–86 行）
- Test: `packages/agent-kit/test/container.test.ts`、`packages/agent-kit/test/tools.test.ts`

**Interfaces:**
- Produces: `dockerImageId(docker?: string, image?: string): string | null`；`Submission.imageId?: string | null`；`Ctx.imageId?: () => string | null`。Task 3 从 `attempt.json` 的 `submission.imageId` 读取。

- [ ] **Step 1: 写失败的测试**

`packages/agent-kit/test/container.test.ts`：把第 5 行的导入改成

```ts
import { containerBuilder, dockerImageId, dockerRunArgs } from '../src/container';
```

在文件末尾加：

```ts
describe('dockerImageId', () => {
  it('返回 docker image inspect 的 Id', () => {
    expect(dockerImageId(docker, 'img')).toBe('sha256:fake');
  });
  it('镜像不存在或 Docker 不可用：返回 null，不抛错', () => {
    process.env.FAKE_DOCKER_NOIMAGE = '1';
    expect(dockerImageId(docker, 'img')).toBeNull();
    expect(dockerImageId('definitely-not-a-docker-binary', 'img')).toBeNull();
  });
});
```

`packages/agent-kit/test/tools.test.ts`：把 `ARENA_SUBMIT_MODE=container 时报名使用 containerBuilder 并记录 builder 与 image` 这个测试整体替换为：

```ts
  it('ARENA_SUBMIT_MODE=container 时报名使用 containerBuilder，并记录 builder、image 与镜像 id', async () => {
    const c = ctx();
    writeBuilt(c.ws.fighterDir('aa'));
    process.env.ARENA_SUBMIT_MODE = 'container';
    try {
      const s = await callTool({ ...c, containerBuilder: fakeBuilder, imageId: () => 'sha256:abc' }, 'arena_submit', { id: 'aa' }) as { builder: string; image: string | null; imageId: string | null };
      expect(s.builder).toBe('container');
      expect(s.image).toBeTruthy();
      expect(s.imageId).toBe('sha256:abc');
    } finally {
      delete process.env.ARENA_SUBMIT_MODE;
    }
  });
  it('本地构建报名：imageId 为 null', async () => {
    const c = ctx();
    writeBuilt(c.ws.fighterDir('aa'));
    const s = await callTool({ ...c, imageId: () => 'sha256:abc' }, 'arena_submit', { id: 'aa' }) as { builder: string; imageId: string | null };
    expect(s.builder).toBe('local');
    expect(s.imageId).toBeNull();
  });
```

（第二个测试依赖 `ctx()` 默认的本地 builder；如果该文件里本地报名需要注入 `builder`，照该文件里其他 `arena_submit` 测试的写法注入同一个假 builder。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run packages/agent-kit/test/container.test.ts packages/agent-kit/test/tools.test.ts`
Expected: FAIL —— `dockerImageId is not a function`（或导入报错），`s.imageId` 为 `undefined`。

- [ ] **Step 3: 实现**

`packages/agent-kit/src/container.ts`，在 `ensureDockerImage` 之后加：

```ts
/** 镜像的内容 id（`docker image inspect` 的 Id，形如 sha256:…）。标签可以被重新指向，id 不会。取不到返回 null */
export function dockerImageId(docker = 'docker', image = IMAGE): string | null {
  const { cmd, prefix } = parseDockerBin(docker);
  try {
    const out = execFileSync(cmd, [...prefix, 'image', 'inspect', '--format', '{{.Id}}', image], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000, windowsHide: true,
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}
```

`packages/agent-kit/src/submit.ts`：
- `Submission` 接口里 `image?: string | null;` 之后加一行：
  ```ts
  /** 构建镜像的内容 id（容器构建时记录）；旧记录与本地构建没有 */
  imageId?: string | null;
  ```
- `submit` 和 `doSubmit` 的参数类型里，`image?: string | null;` 之后都加 `imageId?: string | null;`。
- `sub` 对象最后一行改为：
  ```ts
    builder: o.builderKind ?? 'local', image: o.image ?? null, imageId: o.imageId ?? null,
  ```
- 确认 `submit` 把 `o` 原样传给 `doSubmit`（如果是逐字段转发，把 `imageId` 也转发）。

`packages/agent-kit/src/tools.ts`：
- 第 7 行导入改为 `import { containerBuilder, dockerImageId, ensureDockerImage, IMAGE } from './container';`
- `Ctx` 里 `containerBuilder?: Builder;` 之后加：
  ```ts
  /** 取构建镜像的内容 id；测试注入，缺省调用 docker image inspect */
  imageId?: () => string | null;
  ```
- `resolveBuilder` 整体替换为：
  ```ts
  function resolveBuilder(c: Ctx, mode: string | undefined): { builder: Builder; kind: 'local' | 'container'; image: string | null; imageId: string | null } {
    if (mode === 'container') {
      return { builder: c.containerBuilder ?? containerBuilder(), kind: 'container', image: IMAGE, imageId: (c.imageId ?? (() => dockerImageId()))() };
    }
    return { builder: c.builder ?? buildFighter, kind: 'local', image: null, imageId: null };
  }
  ```
- `arena_submit` 的 `run` 里 `submit(...)` 的选项加 `imageId: b.imageId`：
  ```ts
      return submit(c.ws, a.id, { fightersRoot: c.fightersRoot, builder: b.builder, builderKind: b.kind, image: b.image, imageId: b.imageId, author: a.author });
  ```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run packages/agent-kit/test/container.test.ts packages/agent-kit/test/tools.test.ts packages/agent-kit/test/submit.test.ts`
Expected: PASS。

- [ ] **Step 5: 类型检查与提交**

Run: `pnpm typecheck`
Expected: 无错误。

```bash
git add packages/agent-kit/src/container.ts packages/agent-kit/src/submit.ts packages/agent-kit/src/tools.ts packages/agent-kit/test/container.test.ts packages/agent-kit/test/tools.test.ts
git commit -m "feat(agent-kit): submissions record the build image's content id, since the tag can be re-pointed"
```

---

### Task 2: 循环赛记录引擎提交

**Files:**
- Create: `packages/eval/src/provenance.ts`
- Create: `packages/eval/test/provenance.test.ts`
- Modify: `packages/eval/src/tournament.ts`（第 48–58 行）
- Modify: `packages/eval/src/cli.ts`（tournament 分支）
- Modify: `packages/eval/src/index.ts`
- Test: `packages/eval/test/tournament.test.ts`

**Interfaces:**
- Produces:
  - `interface EngineState { commit: string; dirty: boolean }`
  - `engineState(cwd: string): EngineState | null` —— `dirty` 只看 `packages/` 下（含未跟踪的新文件）；不在 git 仓库里返回 `null`。
  - `GENERIC_BRAIN = 'generic:balanced'`（`tournament.ts` 导出，Task 3 用来算通用 AI 的期望哈希）。
  - `TournamentOpts.engine?: EngineState | null`；`summary.json` 新增顶层字段 `engine`（`EngineState | null`）。

- [ ] **Step 1: 写失败的测试**

`packages/eval/test/provenance.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { engineState } from '../src/provenance';

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }).trim();

function repo() {
  const d = mkdtempSync(join(tmpdir(), 'eng-'));
  git(d, 'init', '-q');
  mkdirSync(join(d, 'packages'));
  writeFileSync(join(d, 'packages', 'a.ts'), 'a\n');
  writeFileSync(join(d, 'README.md'), 'r\n');
  git(d, 'add', '.');
  git(d, 'commit', '-q', '-m', 'init');
  return d;
}

describe('engineState', () => {
  it('记录 HEAD 提交；packages/ 干净时 dirty 为 false', () => {
    const d = repo();
    expect(engineState(d)).toEqual({ commit: git(d, 'rev-parse', 'HEAD'), dirty: false });
  });
  it('packages/ 下有改动或新文件：dirty 为 true', () => {
    const d = repo();
    writeFileSync(join(d, 'packages', 'a.ts'), 'changed\n');
    expect(engineState(d)?.dirty).toBe(true);
    const e = repo();
    writeFileSync(join(e, 'packages', 'new.ts'), 'n\n');
    expect(engineState(e)?.dirty).toBe(true);
  });
  it('只改 packages/ 以外的文件（文档等）：dirty 仍为 false', () => {
    const d = repo();
    writeFileSync(join(d, 'README.md'), 'changed\n');
    expect(engineState(d)?.dirty).toBe(false);
  });
  it('不是 git 仓库：返回 null', () => {
    expect(engineState(mkdtempSync(join(tmpdir(), 'nogit-')))).toBeNull();
  });
});
```

`packages/eval/test/tournament.test.ts`，在 `describe` 里加：

```ts
  it('summary.json 记下跑循环赛时的引擎状态；不给时为 null', async () => {
    const { cfg, anchors, root } = setup();
    const works = (await collectWorks(cfg as never, { anchorsDir: anchors })).slice(0, 2);
    await runTournament(works, { mode: 'own', repeats: 1, startXs: [1500], seed: 1, workers: 0, outDir: join(root, 'e1'), engine: { commit: 'abc', dirty: true } });
    expect(JSON.parse(readFileSync(join(root, 'e1', 'summary.json'), 'utf8')).engine).toEqual({ commit: 'abc', dirty: true });
    await runTournament(works, { mode: 'own', repeats: 1, startXs: [1500], seed: 1, workers: 0, outDir: join(root, 'e2') });
    expect(JSON.parse(readFileSync(join(root, 'e2', 'summary.json'), 'utf8')).engine).toBeNull();
  }, 120_000);
```

（`readFileSync`、`join`、`setup` 在该文件里已经导入；没有的话补上。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run packages/eval/test/provenance.test.ts packages/eval/test/tournament.test.ts`
Expected: FAIL —— 找不到 `../src/provenance`；`engine` 为 `undefined`。

- [ ] **Step 3: 实现**

`packages/eval/src/provenance.ts`：

```ts
import { execFileSync } from 'node:child_process';

/** 引擎代码的版本 */
export interface EngineState { commit: string; dirty: boolean }

/**
 * HEAD 提交，以及 packages/ 下有没有未提交的改动（含未跟踪的新文件）。
 * 只看 packages/：文档、配置的改动不影响对局。不在 git 仓库里返回 null。
 */
export function engineState(cwd: string): EngineState | null {
  const git = (args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim();
  try {
    return { commit: git(['rev-parse', 'HEAD']), dirty: git(['status', '--porcelain', '--', 'packages']) !== '' };
  } catch {
    return null;
  }
}
```

`packages/eval/src/tournament.ts`：
- 导入加 `import type { EngineState } from './provenance';`
- 在 `TournamentOpts` 之前加：
  ```ts
  /** 通用 AI 循环赛统一使用的 AI */
  export const GENERIC_BRAIN = 'generic:balanced';
  ```
- `TournamentOpts` 改为：
  ```ts
  export interface TournamentOpts { mode: 'own' | 'generic'; repeats: number; startXs: number[]; seed: number; workers: number; outDir: string; /** 跑循环赛时的引擎状态，写进 summary.json */ engine?: EngineState | null }
  ```
- `runTournament` 里 `{ brain: 'generic:balanced' }` 改为 `{ brain: GENERIC_BRAIN }`；写 `summary.json` 那一行改为：
  ```ts
  writeFileSync(join(o.outDir, 'summary.json'), JSON.stringify({ mode: o.mode, startXs: o.startXs, repeats: o.repeats, seed: o.seed, engine: o.engine ?? null, works, results, standings }, null, 2) + '\n');
  ```

`packages/eval/src/index.ts` 末尾加 `export * from './provenance';`

`packages/eval/src/cli.ts`：
- 导入加 `import { engineState } from './provenance';`
- tournament 分支的 `runTournament(...)` 选项里加 `engine: engineState(REPO_ROOT)`：
  ```ts
  const { results } = await runTournament(works, { mode, repeats, startXs: TOURNAMENT_START_XS, seed: TOURNAMENT_SEED, workers: posInt(values.workers, 'workers'), outDir, engine: engineState(REPO_ROOT) });
  ```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run packages/eval/test/provenance.test.ts packages/eval/test/tournament.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/eval/src/provenance.ts packages/eval/src/tournament.ts packages/eval/src/cli.ts packages/eval/src/index.ts packages/eval/test/provenance.test.ts packages/eval/test/tournament.test.ts
git commit -m "feat(eval): tournaments record the engine commit and whether packages/ had uncommitted changes"
```

---

### Task 3: 发布前核对内容哈希、回放去路径、溯源字段与赛果 id

这一步仍写到原来的扁平目录 `public/campaigns/<名>/`（版本目录在 Task 4）。先把 `publishCampaign` 拆成"读取与核对、算出 board"（`planBoard`）和"写文件"（`writeVersion`）两半，Task 4 只换写的方式。

**Files:**
- Modify: `packages/eval/src/publish.ts`（整体替换，代码见 Step 3）
- Test: `packages/eval/test/publish.test.ts`

**Interfaces:**
- Consumes: `EngineState`（Task 2）；`GENERIC_BRAIN`（Task 2）；`submission.imageId`（Task 1）；`loadPack`、`resolveBrain`（`@arena/harness`）。
- Produces（Task 4、5、6 依赖这些名字）：
  ```ts
  interface WorkProvenance { packHash: string; brainHash: string; builder: 'local' | 'container' | null; image: string | null; imageId: string | null; hashVersion: 1 | 2 | null }
  interface BoardWork { /* 原有字段 */ prov: WorkProvenance }
  interface TournamentProvenance { rules: string; balance: string; delay: number; startXs: number[]; repeats: number; seed: number; engine: EngineState | null; matches: number; replayDigest: string }
  interface Snapshot { id: string; publishedAt: string; publisher: EngineState | null; bootstrap: { iterations: number; seed: number }; tournament: { own: TournamentProvenance; generic: TournamentProvenance | null } }
  interface Board { version: 2; /* 原有字段 */ snapshot: Snapshot }
  resultId(board: Board): string
  PublishOpts += { now?: () => Date; publisher?: EngineState | null }
  ```

- [ ] **Step 1: 写失败的测试**

`packages/eval/test/publish.test.ts`：
- 第 2 行导入加上 `readdirSync`。
- 第 8 行导入改为 `import { entryId, publishCampaign, resultId, type Board } from '../src/publish';`
- `const OPTS = ...` 改为：
  ```ts
  const OPTS = { iterations: 200, seed: 7, now: () => new Date('2026-11-29T00:00:00Z'), publisher: { commit: 'pub', dirty: false } };
  /** 路径在 JSON 里的写法（Windows 反斜杠会被转义） */
  const jsonPath = (p: string) => JSON.stringify(p).slice(1, -1);
  const replayFile = (c: { cfg: unknown }, mode: string, i: number) => join(campaignDir(c.cfg as never), `tournament-${mode}`, 'matches', `${i}.json`);
  ```
- `重复发布清掉上一次的残留；战役列表去重` 测试最后一行的 `.toBe(1)` 改为 `.toBe(2)`。

在 `describe('publishCampaign', ...)` 里加：

```ts
  it('回放去掉本机路径：job 两边只留作品键（和 AI），board 与回放里都没有本机目录', async () => {
    const c = await campaign(['own', 'generic']);
    const board = await publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS });
    for (const mode of ['own', 'generic'] as const) {
      for (const f of readdirSync(join(c.pub, mode))) {
        const text = readFileSync(join(c.pub, mode, f), 'utf8');
        expect(text).not.toContain(jsonPath(tmpdir()));
        const rep = JSON.parse(text) as { job: { p1: Record<string, unknown> } };
        expect(Object.keys(rep.job.p1).sort()).toEqual(mode === 'own' ? ['key'] : ['brain', 'key']);
      }
    }
    expect(JSON.stringify(board)).not.toContain(jsonPath(tmpdir()));
  });

  it('溯源：规则、平衡版本、D、循环赛参数、引擎状态、作品的内容哈希与构建环境', async () => {
    const c = await campaign(['own', 'generic']);
    const board = await publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS });
    const t = board.snapshot.tournament;
    expect(t.own).toMatchObject({ rules: 'rules-0.3', balance: 'bal-0', delay: 10, startXs: [1500, 2500], repeats: 1, seed: 1, engine: null, matches: 12 });
    expect(t.own.replayDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(t.generic!.replayDigest).not.toBe(t.own.replayDigest);
    expect(board.snapshot).toMatchObject({ publishedAt: '2026-11-29T00:00:00.000Z', publisher: { commit: 'pub', dirty: false }, bootstrap: { iterations: 200, seed: 7 } });
    const a1 = board.works.find(w => w.key === 'A/t/a1')!;
    const m = board.matches.own.find(x => x.p1 === 'A/t/a1')!;
    const rep = read<{ record: { p1: { packHash: string; brainHash: string } } }>(join(c.pub, 'own', `${m.index}.json`));
    expect(a1.prov).toMatchObject({ packHash: rep.record.p1.packHash, brainHash: rep.record.p1.brainHash });
    // 合成夹具的 attempt.json 没有 builder / image 字段
    expect(a1.prov).toMatchObject({ hashVersion: 2, builder: null, image: null, imageId: null });
    expect(board.works.find(w => w.key === 'anchor/anc')!.prov.hashVersion).toBeNull();
  });

  it('summary.json 里有引擎状态时原样记进溯源', async () => {
    const c = await campaign();
    const f = join(campaignDir(c.cfg as never), 'tournament-own', 'summary.json');
    writeFileSync(f, JSON.stringify({ ...read<object>(f), engine: { commit: 'eng', dirty: true } }));
    const board = await publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS });
    expect(board.snapshot.tournament.own.engine).toEqual({ commit: 'eng', dirty: true });
  });

  it('回放里的内容哈希与当前作品不一致：拒绝发布', async () => {
    const c = await campaign();
    const f = replayFile(c, 'own', 3);
    const rep = read<{ record: { p1: { packHash: string } } }>(f);
    rep.record.p1.packHash = '0'.repeat(64);
    writeFileSync(f, JSON.stringify(rep));
    await expect(publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS })).rejects.toThrow(/帧表内容哈希.*不一致/);

    const d = await campaign(['own', 'generic']);
    const g = replayFile(d, 'generic', 0);
    const rg = read<{ record: { p2: { brainHash: string } } }>(g);
    rg.record.p2.brainHash = 'f'.repeat(64);
    writeFileSync(g, JSON.stringify(rg));
    await expect(publishCampaign(d.cfg as never, { publicDir: d.publicDir, anchorsDir: d.anchors, ...OPTS })).rejects.toThrow(/AI 哈希.*不一致/);
  });

  it('各场对局的规则 / 平衡版本 / D 不一致：拒绝发布', async () => {
    const c = await campaign();
    const f = replayFile(c, 'own', 5);
    const rep = read<{ record: { delay: number } }>(f);
    rep.record.delay = 8;
    writeFileSync(f, JSON.stringify(rep));
    await expect(publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS })).rejects.toThrow(/delay 不一致/);
  });

  it('赛果 id：与发布时间、发布者无关；对局结果一变就变', async () => {
    const c = await campaign();
    const a = await publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS });
    const b = await publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS, now: () => new Date('2030-01-01T00:00:00Z'), publisher: null });
    expect(a.snapshot.id).toMatch(/^[0-9a-f]{64}$/);
    expect(b.snapshot.id).toBe(a.snapshot.id);
    expect(resultId(a)).toBe(a.snapshot.id);
    const changed: Board = { ...a, matches: { ...a.matches, own: a.matches.own.map((m, i) => (i === 0 ? { ...m, frames: m.frames + 1 } : m)) } };
    expect(resultId(changed)).not.toBe(a.snapshot.id);
  });
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run packages/eval/test/publish.test.ts`
Expected: FAIL —— `resultId` 未导出；`board.snapshot` 为 `undefined`；回放里仍有 `dir`；被篡改的哈希没有被拒绝；`version` 仍是 1。

- [ ] **Step 3: 实现 —— 整体替换 `packages/eval/src/publish.ts`**

```ts
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { loadPack, resolveBrain, type MatchSummary } from '@arena/harness';
import { ANCHORS_DIR, loadAnchors } from './anchors';
import type { CampaignConfig } from './campaign-config';
import { campaignDir, planCampaign } from './campaign';
import type { EngineState } from './provenance';
import { modelScores, subScores, workScores, type ModelScore, type Pricing, type SubScore, type WorkScore } from './score';
import { collectWorks, GENERIC_BRAIN, type Work } from './tournament';

/** 作品键 → 前端条目 id（URL 与文件名安全）。不用角色 id：不同作品的角色 id 可能相同 */
export const entryId = (key: string) => key.replace(/[^A-Za-z0-9.-]+/g, '-');

/** 作品的溯源字段：对局里实际用到的内容哈希，以及报名时的构建环境 */
export interface WorkProvenance {
  /** moves.json + frames.json 的哈希，与回放记录里的 packHash 同口径 */
  packHash: string;
  /** 自带 AI 循环赛里这件作品用的 AI 源码哈希 */
  brainHash: string;
  builder: 'local' | 'container' | null;
  /** 构建镜像标签；标签可能被重新指向，以 imageId 为准 */
  image: string | null;
  imageId: string | null;
  /** 报名哈希的口径；锚点为 null */
  hashVersion: 1 | 2 | null;
}
export interface BoardWork {
  key: string; entryId: string; kind: 'entry' | 'anchor';
  contestant: string | null; attempt: number | null; fighterId: string;
  name: string; author: { model: string; host: string } | null; hash: string | null;
  prov: WorkProvenance;
  own: WorkScore; generic: WorkScore | null;
}
export interface BoardMatch {
  index: number; p1: string; p2: string; winner: 0 | 1 | null; reason: string;
  wins: [number, number]; frames: number; startX: number; seed: number;
}
export type BoardMode = 'own' | 'generic';
export interface TournamentProvenance {
  rules: string; balance: string; delay: number;
  startXs: number[]; repeats: number; seed: number;
  /** 跑循环赛时的引擎提交；P3a 之前跑的循环赛没有记录，为 null */
  engine: EngineState | null;
  matches: number;
  /** 全部回放（去掉本机路径后）按场次顺序拼起来的 sha256 */
  replayDigest: string;
}
export interface Snapshot {
  /** 赛果 id，见 resultId */
  id: string;
  publishedAt: string;
  /** 发布时的代码版本（不进赛果 id） */
  publisher: EngineState | null;
  bootstrap: { iterations: number; seed: number };
  tournament: { own: TournamentProvenance; generic: TournamentProvenance | null };
}
export interface Board {
  version: 2; name: string;
  contestants: { id: string; host: string; model: string; effort?: string }[];
  works: BoardWork[];
  models: { own: ModelScore[]; generic: ModelScore[] | null };
  sub: SubScore[];
  matches: { own: BoardMatch[]; generic: BoardMatch[] | null };
  pricingSource: string | null;
  snapshot: Snapshot;
}
export interface PublishOpts {
  publicDir: string; anchorsDir?: string; pricing?: Pricing; pricingSource?: string | null; iterations: number; seed: number;
  /** 发布时间（测试注入） */
  now?: () => Date;
  /** 发布时的代码版本；CLI 传 engineState(REPO_ROOT) */
  publisher?: EngineState | null;
}

interface Summary { works: Work[]; results: MatchSummary[]; startXs: number[]; repeats: number; seed: number; engine?: EngineState | null }
interface ReplaySide { key: string; dir?: string; brain?: string }
interface SideRecord { packHash: string; brainHash: string }
interface Replay {
  job: { index: number; p1: ReplaySide; p2: ReplaySide; seed: number; startX: number };
  record: { rules: string; balance: string; delay: number; p1: SideRecord; p2: SideRecord };
}
interface FighterCopy { id: string; dir: string; files: string[] }
/** 读取、核对完、还没写盘的一次发布 */
export interface BoardPlan { board: Board; fighters: FighterCopy[]; replays: { own: Replay[]; generic: Replay[] | null } }

const RENDER_FILES = ['fighter.glb', 'frames.json', 'anim.json'];
const OPTIONAL_FILES = ['manifest.json', 'fx.json', 'brain.js'];
const RULE_FIELDS = ['rules', 'balance', 'delay'] as const;
const readJson = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

function readSummary(dir: string, mode: BoardMode): Summary | null {
  const f = join(dir, `tournament-${mode}`, 'summary.json');
  if (!existsSync(f)) return null;
  const s = readJson<Summary>(f);
  const bad = s.results.filter(r => r.error !== null).length;
  if (bad) throw new Error(`${mode} 循环赛里有 ${bad} 场出错（STOP-B），不发布`);
  return s;
}

function sameKeys(a: Work[], b: Work[]): boolean {
  const x = a.map(w => w.key).sort();
  const y = b.map(w => w.key).sort();
  return x.length === y.length && x.every((k, i) => k === y[i]);
}

interface SubmissionRecord { hash?: string; hashVersion?: 1 | 2; builder?: 'local' | 'container'; image?: string | null; imageId?: string | null }
/** 参赛作品的报名记录（attempt.json）；锚点没有 */
function submissionOf(w: Work): SubmissionRecord | null {
  if (w.kind === 'anchor') return null;
  const f = join(dirname(dirname(w.dir)), 'attempt.json');
  return existsSync(f) ? (readJson<{ submission?: SubmissionRecord }>(f).submission ?? null) : null;
}

/** 作品的报名哈希：参赛作品读 attempt.json，锚点读 anchors.json */
function workHash(w: Work, anchorsDir: string): string | null {
  if (w.kind === 'anchor') return loadAnchors(anchorsDir).find(a => `anchor/${a.id}` === w.key)?.hash ?? null;
  return submissionOf(w)?.hash ?? null;
}

/** 去掉回放里的本机路径（job.p1/p2.dir），其余原样保留 */
function stripReplay(r: Replay): Replay {
  const side = ({ dir: _dir, ...s }: ReplaySide): ReplaySide => s;
  return { ...r, job: { ...r.job, p1: side(r.job.p1), p2: side(r.job.p2) } };
}

function readReplays(dir: string, mode: BoardMode, s: Summary): Replay[] {
  return s.results.map(r => r.index).sort((a, b) => a - b).map(i => {
    const f = join(dir, `tournament-${mode}`, 'matches', `${i}.json`);
    if (!existsSync(f)) throw new Error(`缺少回放文件：${f}`);
    return stripReplay(readJson<Replay>(f));
  });
}

/** 逐场核对：回放里记录的帧表哈希、AI 哈希必须等于当前作品的实际内容 */
function verifyReplays(mode: BoardMode, reps: Replay[], want: Map<string, SideRecord>): void {
  for (const r of reps) {
    for (const side of ['p1', 'p2'] as const) {
      const key = r.job[side].key;
      const w = want.get(key);
      const got = r.record[side];
      if (!w) throw new Error(`${mode} 第 ${r.job.index} 场的作品 ${key} 不在当前战役里：先重跑循环赛再发布`);
      if (got.packHash !== w.packHash) throw new Error(`${mode} 第 ${r.job.index} 场里 ${key} 的帧表内容哈希与当前作品不一致（回放 ${got.packHash.slice(0, 12)}，当前 ${w.packHash.slice(0, 12)}）：先重跑循环赛再发布`);
      if (got.brainHash !== w.brainHash) throw new Error(`${mode} 第 ${r.job.index} 场里 ${key} 的 AI 哈希与当前作品不一致（回放 ${got.brainHash.slice(0, 12)}，当前 ${w.brainHash.slice(0, 12)}）：先重跑循环赛再发布`);
    }
  }
}

/** 全部对局（两种模式合在一起）的规则、平衡版本、D 必须一致 */
function sameRules(reps: Replay[]): void {
  const first = reps[0];
  if (!first) throw new Error('循环赛没有任何对局，不发布');
  for (const r of reps) {
    for (const k of RULE_FIELDS) {
      if (r.record[k] !== first.record[k]) throw new Error(`循环赛里各场的 ${k} 不一致（第 ${r.job.index} 场为 ${String(r.record[k])}，第 ${first.job.index} 场为 ${String(first.record[k])}）：不发布`);
    }
  }
}

function tournamentProvenance(s: Summary, reps: Replay[]): TournamentProvenance {
  const { rules, balance, delay } = reps[0]!.record;
  return {
    rules, balance, delay, startXs: s.startXs, repeats: s.repeats, seed: s.seed, engine: s.engine ?? null,
    matches: reps.length, replayDigest: sha(reps.map(r => JSON.stringify(r)).join('\n')),
  };
}

function boardMatches(s: Summary, reps: Replay[]): BoardMatch[] {
  const job = new Map(reps.map(r => [r.job.index, r.job]));
  return s.results.map(r => ({
    index: r.index, p1: r.p1, p2: r.p2, winner: r.winner, reason: r.reason, wins: r.wins, frames: r.frames,
    startX: job.get(r.index)!.startX, seed: job.get(r.index)!.seed,
  })).sort((a, b) => a.index - b.index);
}

/** 赛果 id：board 去掉发布时间、发布者（和版本号）后的 sha256。同一份赛果在任何机器上重新发布得到同一个 id */
export function resultId(board: Board): string {
  const { snapshot, ...rest } = board;
  const { id: _id, publishedAt: _at, publisher: _by, ...stable } = snapshot;
  return sha(JSON.stringify({ ...rest, snapshot: stable }));
}

/** 读取并核对一个已跑完循环赛的战役，算出 board；不写任何文件 */
export async function planBoard(cfg: CampaignConfig, o: PublishOpts): Promise<BoardPlan> {
  const dir = campaignDir(cfg);
  const own = readSummary(dir, 'own');
  if (!own) throw new Error('还没有自带 AI 循环赛结果，先运行 pnpm eval tournament');
  const generic = readSummary(dir, 'generic');
  const anchorsDir = o.anchorsDir ?? ANCHORS_DIR;
  const works = await collectWorks(cfg, { anchorsDir });
  for (const [mode, s] of [['own', own], ['generic', generic]] as const) {
    if (s && !sameKeys(s.works, works)) throw new Error(`${mode} 循环赛的作品与当前战役不一致：先重跑循环赛再发布`);
  }
  const ids = works.map(w => entryId(w.key));
  if (new Set(ids).size !== ids.length) throw new Error(`作品键转成条目 id 后重复：${ids.join('、')}`);

  const packs = new Map(works.map(w => [w.key, loadPack(w.dir)]));
  const want = (brain?: string) => new Map([...packs].map(([k, p]) => [k, { packHash: p.packHash, brainHash: resolveBrain(p, brain).hash }]));
  const ownReps = readReplays(dir, 'own', own);
  const genReps = generic ? readReplays(dir, 'generic', generic) : null;
  verifyReplays('own', ownReps, want());
  if (genReps) verifyReplays('generic', genReps, want(GENERIC_BRAIN));
  sameRules([...ownReps, ...(genReps ?? [])]);

  const ownScores = workScores(own.works, own.results);
  const genericScores = generic ? workScores(generic.works, generic.results) : null;
  const ownWant = want();
  const fighters: FighterCopy[] = [];
  const boardWorks: BoardWork[] = works.map(w => {
    const id = entryId(w.key);
    const files = OPTIONAL_FILES.filter(f => existsSync(join(w.dir, f)));
    fighters.push({ id, dir: w.dir, files });
    const manifest = files.includes('manifest.json') ? readJson<{ name?: string; author?: { model: string; host: string } }>(join(w.dir, 'manifest.json')) : {};
    const sub = submissionOf(w);
    return {
      key: w.key, entryId: id, kind: w.kind, contestant: w.contestant, attempt: w.attempt, fighterId: w.fighterId,
      name: manifest.name ?? w.fighterId, author: manifest.author ?? null, hash: workHash(w, anchorsDir),
      prov: {
        packHash: ownWant.get(w.key)!.packHash, brainHash: ownWant.get(w.key)!.brainHash,
        builder: sub?.builder ?? null, image: sub?.image ?? null, imageId: sub?.imageId ?? null,
        hashVersion: sub ? (sub.hashVersion ?? 1) : null,
      },
      own: ownScores.find(s => s.key === w.key)!,
      generic: genericScores?.find(s => s.key === w.key) ?? null,
    };
  });

  const contestants = cfg.contestants.map(c => c.id);
  const board: Board = {
    version: 2,
    name: cfg.name,
    contestants: cfg.contestants.map(c => ({ id: c.id, host: c.host, model: c.model, ...(c.effort ? { effort: c.effort } : {}) })),
    works: boardWorks,
    models: {
      own: modelScores(own.works, own.results, { iterations: o.iterations, seed: o.seed, contestants }),
      generic: generic ? modelScores(generic.works, generic.results, { iterations: o.iterations, seed: o.seed, contestants }) : null,
    },
    sub: subScores(planCampaign(cfg), cfg, { pricing: o.pricing }),
    matches: { own: boardMatches(own, ownReps), generic: generic && genReps ? boardMatches(generic, genReps) : null },
    pricingSource: o.pricingSource ?? null,
    snapshot: {
      id: '',
      publishedAt: (o.now ?? (() => new Date()))().toISOString(),
      publisher: o.publisher ?? null,
      bootstrap: { iterations: o.iterations, seed: o.seed },
      tournament: { own: tournamentProvenance(own, ownReps), generic: generic && genReps ? tournamentProvenance(generic, genReps) : null },
    },
  };
  board.snapshot.id = resultId(board);
  return { board, fighters, replays: { own: ownReps, generic: genReps } };
}

/** 把一次发布写进目录 dst；base 是该目录对应的 URL 前缀（以 / 结尾） */
export function writeVersion(dst: string, base: string, plan: BoardPlan): void {
  mkdirSync(join(dst, 'fighters'), { recursive: true });
  const index = plan.fighters.map(f => {
    const out = join(dst, 'fighters', f.id);
    mkdirSync(out, { recursive: true });
    for (const n of RENDER_FILES) copyFileSync(join(f.dir, 'out', n), join(out, n));
    copyFileSync(join(f.dir, 'moves.json'), join(out, 'moves.json'));
    for (const n of f.files) copyFileSync(join(f.dir, n), join(out, n));
    return { id: f.id, files: f.files, base: `${base}fighters/${f.id}/` };
  });
  writeFileSync(join(dst, 'fighters.json'), JSON.stringify(index));
  for (const mode of ['own', 'generic'] as const) {
    const reps = plan.replays[mode];
    if (!reps) continue;
    mkdirSync(join(dst, mode), { recursive: true });
    for (const r of reps) writeFileSync(join(dst, mode, `${r.job.index}.json`), JSON.stringify(r));
  }
  writeFileSync(join(dst, 'board.json'), JSON.stringify(plan.board));
}

/** 把已跑完循环赛的战役导出成排名页用的静态数据（见 docs/plans/2026-11-29-p3a-versioned-results.md 的磁盘布局） */
export async function publishCampaign(cfg: CampaignConfig, o: PublishOpts): Promise<Board> {
  const plan = await planBoard(cfg, o);
  const pub = join(o.publicDir, 'campaigns', cfg.name);
  rmSync(pub, { recursive: true, force: true });
  writeVersion(pub, `/campaigns/${cfg.name}/`, plan);
  const listFile = join(o.publicDir, 'campaigns', 'index.json');
  const list = existsSync(listFile) ? readJson<string[]>(listFile) : [];
  writeFileSync(listFile, JSON.stringify([...new Set([...list, cfg.name])].sort()));
  return plan.board;
}
```

说明：
- `want(brain)`：自带 AI 模式用作品自己的 AI（`resolveBrain(p)`，没有 `brain.js` 时与对局一样退回通用 AI），通用 AI 模式用 `GENERIC_BRAIN`。这与 `runTournament` 给 `runBatch` 的入参一致。
- `rules`/`balance`/`delay` 取自回放记录（实际打出来的规则），不取自配置。

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run packages/eval/test/publish.test.ts`
Expected: PASS（原有 8 个测试 + 新增 6 个）。如果"溯源"测试里 `rules`/`balance`/`delay` 的实际值不同（例如合成对局的 `rules` 不是 `rules-0.3`），先打开一份合成回放确认真实值，再把测试里的期望改成真实值，并在账本里记一条 Ruling。

- [ ] **Step 5: 整包测试与提交**

Run: `pnpm exec vitest run packages/eval`
Expected: 全部通过。

```bash
git add packages/eval/src/publish.ts packages/eval/test/publish.test.ts
git commit -m "feat(eval): publish verifies replay content hashes against current works, strips local paths, and records provenance and a result id"
```

---

### Task 4: 版本目录、原子写与账本

**Files:**
- Modify: `packages/eval/src/publish.ts`（`Snapshot`、`PublishOpts`、`resultId`、`publishCampaign`；新增 `VersionEntry`、`LedgerEntry`、`Ledger`、`PublishResult`）
- Modify: `packages/eval/src/cli.ts`（publish 分支）
- Test: `packages/eval/test/publish.test.ts`

**Interfaces:**
- Consumes: Task 3 的 `planBoard`、`writeVersion`、`resultId`。
- Produces（Task 5、6 依赖）：
  ```ts
  interface Snapshot { v: number; /* 其余同 Task 3 */ }
  interface VersionEntry { v: number; id: string; publishedAt: string; publisher: EngineState | null }
  interface LedgerEntry extends VersionEntry { bootstrap; tournament; works: { key; hash; packHash; imageId }[]; models: Board['models'] }
  interface Ledger { name: string; versions: LedgerEntry[] }
  interface PublishResult { board: Board; v: number; status: 'new' | 'regenerated' | 'unchanged' }
  PublishOpts += { ledgerDir: string }   // 必填
  publishCampaign(cfg, o): Promise<PublishResult>
  ```
  `versions.json` 是 `VersionEntry[]`（按 v 升序）；URL 前缀 `/campaigns/<名>/v<N>/`。

- [ ] **Step 1: 写失败的测试**

`packages/eval/test/publish.test.ts`：
- 第 2 行导入再加 `mkdirSync`。
- `campaign()` 的返回值加 `ledgerDir`，`pub` 指向版本目录的父目录：
  ```ts
  const ledgerDir = mkdtempSync(join(tmpdir(), 'ledger-'));
  return { root, cfg, anchors, a1, publicDir, ledgerDir, pub: join(publicDir, 'campaigns', 'c1') };
  ```
- 在 `const read = ...` 之后加一个发布助手，并把文件里**所有** `publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ...OPTS })` 换成 `publish(c)`（带额外选项的写成 `publish(c, { ... })`；`rejects.toThrow` 的写成 `expect(publish(c)).rejects.toThrow(...)`）：
  ```ts
  type C = Awaited<ReturnType<typeof campaign>>;
  const publish = (c: C, extra: object = {}) =>
    publishCampaign(c.cfg as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ledgerDir: c.ledgerDir, ...OPTS, ...extra });
  const boardOf = async (c: C, extra: object = {}) => (await publish(c, extra)).board;
  ```
  原来取返回值当 board 用的地方（`const board = await publishCampaign(...)`、`const a = await publishCampaign(...)` 等）改成 `const board = await boardOf(c)`（带额外选项的写成 `boardOf(c, { ... })`），变量名不变。
- 原有测试里所有读 `join(c.pub, ...)` 的地方改成 `join(c.pub, 'v1', ...)`；`同名角色...` 测试里 `e.base` 的期望改为 `` `/campaigns/c1/v1/fighters/${e.id}/` ``。
- 删除原来的 `重复发布清掉上一次的残留；战役列表去重` 测试（行为已改变，由下面的新测试替代）。
- `赛果 id` 测试里 `b` 的那次发布会命中同一 id；它断言的是 `b.snapshot.id === a.snapshot.id`，在新行为下 `b` 返回已有的 v1 board，断言仍然成立，保留。

新增测试：

```ts
  it('第一次发布是 v1：版本目录、versions.json、战役列表、账本', async () => {
    const c = await campaign();
    const r = await publish(c);
    expect(r).toMatchObject({ v: 1, status: 'new' });
    expect(r.board.snapshot.v).toBe(1);
    expect(read<Board>(join(c.pub, 'v1', 'board.json')).snapshot.id).toBe(r.board.snapshot.id);
    expect(read<{ v: number; id: string }[]>(join(c.pub, 'versions.json'))).toEqual([
      { v: 1, id: r.board.snapshot.id, publishedAt: '2026-11-29T00:00:00.000Z', publisher: { commit: 'pub', dirty: false } },
    ]);
    expect(read<string[]>(join(c.publicDir, 'campaigns', 'index.json'))).toEqual(['c1']);
    const ledger = read<{ name: string; versions: { v: number; id: string; works: { key: string; packHash: string }[]; tournament: { own: { replayDigest: string } } }[] }>(join(c.ledgerDir, 'c1.json'));
    expect(ledger.name).toBe('c1');
    expect(ledger.versions).toHaveLength(1);
    expect(ledger.versions[0]).toMatchObject({ v: 1, id: r.board.snapshot.id });
    expect(ledger.versions[0]!.works.map(w => w.key).sort()).toEqual(['A/t/a1', 'B/t/a1', 'anchor/anc']);
    expect(ledger.versions[0]!.tournament.own.replayDigest).toBe(r.board.snapshot.tournament.own.replayDigest);
  });

  it('赛果没变：不生成新版本，返回已有的 v1', async () => {
    const c = await campaign();
    await publish(c);
    const r = await publish(c, { now: () => new Date('2030-01-01T00:00:00Z') });
    expect(r).toMatchObject({ v: 1, status: 'unchanged' });
    expect(r.board.snapshot.publishedAt).toBe('2026-11-29T00:00:00.000Z');
    expect(readdirSync(c.pub).sort()).toEqual(['v1', 'versions.json']);
  });

  it('赛果变了：生成 v2，v1 原封不动；账本追加一条', async () => {
    const c = await campaign();
    const r1 = await publish(c);
    const before = readFileSync(join(c.pub, 'v1', 'board.json'), 'utf8');
    const r2 = await publish(c, { pricingSource: 'other' });
    expect(r2).toMatchObject({ v: 2, status: 'new' });
    expect(r2.board.snapshot.id).not.toBe(r1.board.snapshot.id);
    expect(readFileSync(join(c.pub, 'v1', 'board.json'), 'utf8')).toBe(before);
    expect(read<{ base: string }[]>(join(c.pub, 'v2', 'fighters.json'))[0]!.base).toMatch(/^\/campaigns\/c1\/v2\/fighters\//);
    expect(read<{ v: number }[]>(join(c.pub, 'versions.json')).map(e => e.v)).toEqual([1, 2]);
    expect(read<{ versions: { v: number }[] }>(join(c.ledgerDir, 'c1.json')).versions.map(e => e.v)).toEqual([1, 2]);
  });

  it('账本里已有同一赛果：重新生成同一个版本号（新机器、空的 public）', async () => {
    const c = await campaign();
    const r1 = await publish(c);
    const fresh = mkdtempSync(join(tmpdir(), 'pub2-'));
    const r = await publishCampaign(c.cfg as never, { publicDir: fresh, anchorsDir: c.anchors, ledgerDir: c.ledgerDir, ...OPTS, now: () => new Date('2030-01-01T00:00:00Z'), publisher: null });
    expect(r).toMatchObject({ v: 1, status: 'regenerated' });
    expect(r.board.snapshot).toMatchObject({ id: r1.board.snapshot.id, publishedAt: '2026-11-29T00:00:00.000Z', publisher: { commit: 'pub', dirty: false } });
    expect(readFileSync(join(fresh, 'campaigns', 'c1', 'v1', 'board.json'), 'utf8')).toBe(readFileSync(join(c.pub, 'v1', 'board.json'), 'utf8'));
    expect(read<{ versions: unknown[] }>(join(c.ledgerDir, 'c1.json')).versions).toHaveLength(1);
  });

  it('写到一半失败：旧版本与清单不变、不留临时目录', async () => {
    const c = await campaign();
    await publish(c);
    const versions = readFileSync(join(c.pub, 'versions.json'), 'utf8');
    const ledger = readFileSync(join(c.ledgerDir, 'c1.json'), 'utf8');
    rmSync(join(c.a1.sub, 'out', 'anim.json'));
    await expect(publish(c, { pricingSource: 'other' })).rejects.toThrow(/anim\.json/);
    expect(readdirSync(c.pub).sort()).toEqual(['v1', 'versions.json']);
    expect(readFileSync(join(c.pub, 'versions.json'), 'utf8')).toBe(versions);
    expect(readFileSync(join(c.ledgerDir, 'c1.json'), 'utf8')).toBe(ledger);
  });

  it('清掉 P2d-3 的旧布局；不动其他战役；清掉上次崩溃留下的临时目录', async () => {
    const c = await campaign();
    for (const f of ['fighters/x', 'own', 'generic', '.tmp-1-dead']) mkdirSync(join(c.pub, f), { recursive: true });
    writeFileSync(join(c.pub, 'board.json'), '{"version":1}');
    writeFileSync(join(c.pub, 'fighters.json'), '[]');
    mkdirSync(join(c.publicDir, 'campaigns', 'other'), { recursive: true });
    writeFileSync(join(c.publicDir, 'campaigns', 'index.json'), '["other"]');
    await publish(c);
    expect(readdirSync(c.pub).sort()).toEqual(['v1', 'versions.json']);
    expect(existsSync(join(c.publicDir, 'campaigns', 'other'))).toBe(true);
    expect(read<string[]>(join(c.publicDir, 'campaigns', 'index.json'))).toEqual(['c1', 'other']);
  });

  it('战役名以 .json 结尾：拒绝（会与 campaigns/index.json 冲突）', async () => {
    const c = await campaign();
    await expect(publishCampaign({ ...(c.cfg as object), name: 'index.json' } as never, { publicDir: c.publicDir, anchorsDir: c.anchors, ledgerDir: c.ledgerDir, ...OPTS })).rejects.toThrow(/\.json/);
  });
```

（`rmSync` 需要加进第 2 行的导入。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run packages/eval/test/publish.test.ts`
Expected: FAIL —— 返回值没有 `v`/`status`；没有 `v1/` 目录与 `versions.json`；没有账本文件。

- [ ] **Step 3: 实现**

`packages/eval/src/publish.ts`：

1. 导入改为：
   ```ts
   import { createHash, randomUUID } from 'node:crypto';
   import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
   ```
2. `Snapshot` 的第一个字段加版本号：
   ```ts
   export interface Snapshot {
     /** 版本号：同一战役从 1 递增；不进赛果 id */
     v: number;
     /** 赛果 id，见 resultId */
     id: string;
     // ……其余字段不变
   }
   ```
3. `PublishOpts` 里加：
   ```ts
     /** 账本目录（进 git）；CLI 传 eval/results，测试传临时目录 */
     ledgerDir: string;
   ```
4. 在 `PublishOpts` 之后加：
   ```ts
   /** versions.json 的一条 */
   export interface VersionEntry { v: number; id: string; publishedAt: string; publisher: EngineState | null }
   /** 账本的一条：足以复核这个版本的全部输入，但不含回放本身 */
   export interface LedgerEntry extends VersionEntry {
     bootstrap: Snapshot['bootstrap'];
     tournament: Snapshot['tournament'];
     works: { key: string; hash: string | null; packHash: string; imageId: string | null }[];
     models: Board['models'];
   }
   export interface Ledger { name: string; versions: LedgerEntry[] }
   export interface PublishResult {
     board: Board; v: number;
     /** new：新版本；regenerated：账本里已有、本机缺文件，按账本重新生成；unchanged：本机已有同一赛果 */
     status: 'new' | 'regenerated' | 'unchanged';
   }
   ```
5. `resultId` 里也去掉 `v`：
   ```ts
   const { v: _v, id: _id, publishedAt: _at, publisher: _by, ...stable } = snapshot;
   ```
6. `planBoard` 里 `snapshot` 对象的第一行加 `v: 0,`（版本号在 `publishCampaign` 里定）。
7. 整体替换 `publishCampaign`，并在它之前加三个助手：
   ```ts
   /** 先写临时文件再改名：读者要么看到旧内容，要么看到完整的新内容 */
   function writeAtomic(f: string, data: string): void {
     const t = `${f}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
     writeFileSync(t, data);
     renameSync(t, f);
   }

   /** P2d-3 的扁平布局（没有版本目录）与上次崩溃留下的临时目录 */
   function cleanStale(root: string): void {
     if (existsSync(join(root, 'board.json'))) {
       for (const f of ['board.json', 'fighters.json', 'fighters', 'own', 'generic']) rmSync(join(root, f), { recursive: true, force: true });
     }
     for (const f of readdirSync(root)) if (f.startsWith('.tmp-')) rmSync(join(root, f), { recursive: true, force: true });
   }

   const ledgerEntry = (b: Board): LedgerEntry => ({
     v: b.snapshot.v, id: b.snapshot.id, publishedAt: b.snapshot.publishedAt, publisher: b.snapshot.publisher,
     bootstrap: b.snapshot.bootstrap, tournament: b.snapshot.tournament,
     works: b.works.map(w => ({ key: w.key, hash: w.hash, packHash: w.prov.packHash, imageId: w.prov.imageId })),
     models: b.models,
   });

   /**
    * 把已跑完循环赛的战役发布成一个不可变的版本 public/campaigns/<名>/v<N>/（布局见 docs/plans/2026-11-29-p3a-versioned-results.md）。
    * 同一赛果 id 已发布过就不生成新版本；账本里有、本机没有时按账本的版本号重新生成。
    */
   export async function publishCampaign(cfg: CampaignConfig, o: PublishOpts): Promise<PublishResult> {
     if (cfg.name.endsWith('.json')) throw new Error(`战役名不能以 .json 结尾（会与 campaigns/index.json 冲突）：${cfg.name}`);
     const plan = await planBoard(cfg, o);
     const id = plan.board.snapshot.id;
     const root = join(o.publicDir, 'campaigns', cfg.name);
     mkdirSync(root, { recursive: true });
     cleanStale(root);

     const ledgerFile = join(o.ledgerDir, `${cfg.name}.json`);
     const ledger: Ledger = existsSync(ledgerFile) ? readJson<Ledger>(ledgerFile) : { name: cfg.name, versions: [] };
     const versionsFile = join(root, 'versions.json');
     const versions: VersionEntry[] = existsSync(versionsFile) ? readJson<VersionEntry[]>(versionsFile) : [];
     const hit = ledger.versions.find(e => e.id === id) ?? versions.find(e => e.id === id);
     if (hit && existsSync(join(root, `v${hit.v}`, 'board.json'))) {
       return { board: readJson<Board>(join(root, `v${hit.v}`, 'board.json')), v: hit.v, status: 'unchanged' };
     }
     const onDisk = readdirSync(root).filter(f => /^v\d+$/.test(f)).map(f => Number(f.slice(1)));
     const v = hit?.v ?? Math.max(0, ...ledger.versions.map(e => e.v), ...versions.map(e => e.v), ...onDisk) + 1;
     plan.board.snapshot = { ...plan.board.snapshot, v, ...(hit ? { publishedAt: hit.publishedAt, publisher: hit.publisher } : {}) };

     const tmp = join(root, `.tmp-${process.pid}-${randomUUID().slice(0, 8)}`);
     try {
       writeVersion(tmp, `/campaigns/${cfg.name}/v${v}/`, plan);
       renameSync(tmp, join(root, `v${v}`));
     } finally {
       rmSync(tmp, { recursive: true, force: true });
     }

     const s = plan.board.snapshot;
     const entry: VersionEntry = { v, id, publishedAt: s.publishedAt, publisher: s.publisher };
     writeAtomic(versionsFile, JSON.stringify([...versions.filter(e => e.v !== v), entry].sort((a, b) => a.v - b.v)));
     const listFile = join(o.publicDir, 'campaigns', 'index.json');
     const list = existsSync(listFile) ? readJson<string[]>(listFile) : [];
     writeAtomic(listFile, JSON.stringify([...new Set([...list, cfg.name])].sort()));
     if (!ledger.versions.some(e => e.v === v)) {
       mkdirSync(o.ledgerDir, { recursive: true });
       writeAtomic(ledgerFile, JSON.stringify({ ...ledger, versions: [...ledger.versions, ledgerEntry(plan.board)] }, null, 2) + '\n');
     }
     return { board: plan.board, v, status: hit ? 'regenerated' : 'new' };
   }
   ```

   注意：`plan.board.snapshot` 在 `writeVersion` 之前已带上最终的 `v`、`publishedAt`、`publisher`，所以写进 `board.json` 的就是最终内容；`id` 不受这三项影响。

`packages/eval/src/cli.ts`，publish 分支整体替换为：

```ts
  if (cmd === 'publish' && file) {
    const cfg = loadCampaign(file);
    const pricingFile = join(REPO_ROOT, 'eval', 'pricing.json');
    const pricing = existsSync(pricingFile) ? (JSON.parse(readFileSync(pricingFile, 'utf8')) as Pricing) : undefined;
    const publicDir = values.out ?? join(REPO_ROOT, 'apps', 'arena', 'public');
    const { board, v, status } = await publishCampaign(cfg, {
      publicDir, ledgerDir: join(REPO_ROOT, 'eval', 'results'), pricing, pricingSource: pricing ? 'eval/pricing.json' : null,
      iterations: BOOTSTRAP_ITERATIONS, seed: BOOTSTRAP_SEED, publisher: engineState(REPO_ROOT),
    });
    const what = status === 'new' ? `新版本 v${v}（已追加到 eval/results/${cfg.name}.json，记得提交）`
      : status === 'regenerated' ? `按账本重新生成 v${v}（赛果 id 与账本一致）`
      : `赛果没有变化，仍是 v${v}`;
    console.log(`已发布 ${cfg.name}：${what}
${board.works.length} 件作品，${board.matches.own.length} 场自带 AI 回放${board.matches.generic ? `、${board.matches.generic.length} 场通用 AI 回放` : ''}，赛果 id ${board.snapshot.id.slice(0, 12)}
打开 http://127.0.0.1:5190/?mode=board&campaign=${encodeURIComponent(cfg.name)}&v=${v}`);
    return 0;
  }
```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run packages/eval/test/publish.test.ts`
Expected: PASS。

Windows 注意：`renameSync` 把临时目录改名成 `v<N>` 时目标不存在，可以直接改名；如果杀毒软件占用导致 `EPERM`，不要加重试循环掩盖，先停下记录现象。

- [ ] **Step 5: 整包测试、类型检查与提交**

Run: `pnpm exec vitest run packages/eval` 和 `pnpm typecheck`
Expected: 全部通过，无类型错误。

```bash
git add packages/eval/src/publish.ts packages/eval/src/cli.ts packages/eval/test/publish.test.ts
git commit -m "feat(eval): publish writes immutable numbered versions atomically and appends a git-tracked ledger; identical results reuse their version"
```

---

### Task 5: 前端按版本加载，链接钉住版本

**Files:**
- Modify: `apps/arena/src/board-model.ts`
- Modify: `apps/arena/src/load.ts`（第 59–75 行的战役函数）
- Modify: `apps/arena/src/main.ts`
- Modify: `apps/arena/src/replay-ui.ts`（`startReplay` 签名第 20 行；`entriesForReplay` 调用第 53 行；第 134–145 行）
- Modify: `apps/arena/src/menu.ts`
- Modify: `apps/arena/src/board-ui.ts`（只改到能编译：`campaign` 字符串换成 `CampaignRef`；版本条在 Task 6）
- Test: `apps/arena/test/board-model.test.ts`、`apps/arena/test/load.test.ts`、`apps/arena/test/menu.test.ts`

**Interfaces:**
- Consumes: `Board`（version 2）、`VersionEntry`、`EngineState`（Task 2–4，从 `@arena/eval` 只导入类型）。
- Produces（Task 6 依赖）：
  ```ts
  // board-model.ts
  interface CampaignRef { name: string; v: number }
  boardHref(r: CampaignRef, set?: BoardMode): string
  replayHref(r: CampaignRef, mode: BoardMode, index: number): string
  previewHref(r: CampaignRef, entry: string): string
  engineLabel(e: EngineState | null): string
  versionOptions(versions: VersionEntry[], cur: number): { v: number; label: string; selected: boolean }[]
  // load.ts
  campaignBase(r: CampaignRef): string
  pickVersion(versions: VersionEntry[], want: string | null): number
  campaignVersions(name: string): Promise<VersionEntry[]>
  resolveCampaign(name: string, want: string | null): Promise<CampaignRef>
  campaignIndex(r: CampaignRef): Promise<FighterEntry[]>
  loadBoard(r: CampaignRef): Promise<Board>
  ```

- [ ] **Step 1: 写失败的测试**

`apps/arena/test/board-model.test.ts`：
- 第 3 行导入改为：
  ```ts
  import { boardHref, engineLabel, entriesForReplay, pairCell, pairGames, pct, previewHref, ranked, replayHref, versionOptions } from '../src/board-model';
  ```
- `ws()` 里 `hash: null,` 之后加：
  ```ts
  prov: { packHash: 'p'.repeat(64), brainHash: 'b'.repeat(64), builder: null, image: null, imageId: null, hashVersion: null },
  ```
- `board` 的 `version: 1` 改为 `version: 2`，并在 `matches` 之后加：
  ```ts
  snapshot: {
    v: 1, id: 'i'.repeat(64), publishedAt: '2026-11-29T00:00:00.000Z', publisher: null, bootstrap: { iterations: 1, seed: 1 },
    tournament: { own: { rules: 'rules-0.3', balance: 'bal-0', delay: 10, startXs: [1500], repeats: 1, seed: 1, engine: null, matches: 4, replayDigest: 'd'.repeat(64) }, generic: null },
  },
  ```
- 把第 41–42 行的两个链接断言替换为下面的测试（放在同一个 `describe` 里或新开一个）：
  ```ts
  describe('链接都带上版本号', () => {
    const ref = { name: 'p2 first', v: 2 };
    const q = (href: string) => Object.fromEntries(new URLSearchParams(href.slice(1)));
    it('回放、预览、排名页链接都钉住当前版本', () => {
      expect(q(replayHref(ref, 'own', 12))).toEqual({ mode: 'replay', campaign: 'p2 first', v: '2', set: 'own', match: '12' });
      expect(q(previewHref(ref, 'G-t-a3'))).toEqual({ mode: 'preview', campaign: 'p2 first', v: '2', p1: 'G-t-a3', view: 'side' });
      expect(q(boardHref(ref))).toEqual({ mode: 'board', campaign: 'p2 first', v: '2' });
      expect(q(boardHref(ref, 'generic'))).toEqual({ mode: 'board', campaign: 'p2 first', v: '2', set: 'generic' });
    });
  });

  describe('版本显示', () => {
    it('engineLabel：短提交号；有未提交改动时注明；没有记录时写"未记录"', () => {
      expect(engineLabel({ commit: 'abcdef1234', dirty: false })).toBe('abcdef1');
      expect(engineLabel({ commit: 'abcdef1234', dirty: true })).toBe('abcdef1（有未提交改动）');
      expect(engineLabel(null)).toBe('未记录');
    });
    it('versionOptions：新版本在前，标出最新与当前', () => {
      const vs = [
        { v: 1, id: 'a', publishedAt: '2026-11-29T01:00:00.000Z', publisher: null },
        { v: 2, id: 'b', publishedAt: '2026-12-01T01:00:00.000Z', publisher: null },
      ];
      expect(versionOptions(vs, 1)).toEqual([
        { v: 2, label: 'v2 · 2026-12-01 · 最新', selected: false },
        { v: 1, label: 'v1 · 2026-11-29', selected: true },
      ]);
    });
  });
  ```

`apps/arena/test/load.test.ts` 整体替换为：

```ts
import { describe, it, expect } from 'vitest';
import { campaignBase, fighterBase, pickVersion } from '../src/load';

describe('fighterBase', () => {
  it('普通角色在 /fighters/<id>/；战役作品用条目里的 base', () => {
    expect(fighterBase({ id: 'paper-crane', files: [] })).toBe('/fighters/paper-crane/');
    expect(fighterBase({ id: 'anchor-silk-fox', files: [], base: '/campaigns/p2-first/v1/fighters/anchor-silk-fox/' })).toBe('/campaigns/p2-first/v1/fighters/anchor-silk-fox/');
  });
});

describe('战役版本', () => {
  const vs = [1, 3, 2].map(v => ({ v, id: `id${v}`, publishedAt: '2026-11-29T00:00:00.000Z', publisher: null }));
  it('campaignBase：/campaigns/<名>/v<N>/', () => {
    expect(campaignBase({ name: 'p2-first', v: 3 })).toBe('/campaigns/p2-first/v3/');
  });
  it('pickVersion：不指定取最新；接受 "2" 和 "v2"', () => {
    expect(pickVersion(vs, null)).toBe(3);
    expect(pickVersion(vs, '')).toBe(3);
    expect(pickVersion(vs, '2')).toBe(2);
    expect(pickVersion(vs, 'v2')).toBe(2);
  });
  it('pickVersion：版本不存在时报错并列出现有版本；一个版本都没有时也报错', () => {
    expect(() => pickVersion(vs, '9')).toThrow(/没有版本 9（现有 v1、v2、v3）/);
    expect(() => pickVersion([], null)).toThrow(/还没有发布/);
  });
});
```

`apps/arena/test/menu.test.ts`，在 `describe` 里加：

```ts
  it('菜单保留版本号：从旧版本打开菜单开局，角色仍取该版本', () => {
    const q = new URLSearchParams(menuUrl({ ...base, campaign: 'p2-first', v: '1' }));
    expect(q.get('campaign')).toBe('p2-first');
    expect(q.get('v')).toBe('1');
  });
  it('没有战役时忽略版本号', () => {
    expect(new URLSearchParams(menuUrl({ ...base, v: '1' })).has('v')).toBe(false);
  });
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run apps/arena`
Expected: FAIL —— `boardHref`、`engineLabel`、`versionOptions`、`campaignBase`、`pickVersion` 不存在；`menuUrl` 不认 `v`。

- [ ] **Step 3: 实现**

`apps/arena/src/board-model.ts`：
- 第 1 行改为：
  ```ts
  import type { Board, BoardMatch, BoardMode, BoardWork, EngineState, VersionEntry } from '@arena/eval';

  /** 一个战役的一个已发布版本 */
  export interface CampaignRef { name: string; v: number }
  ```
- 把 `replayHref`、`previewHref` 两个定义替换为：
  ```ts
  const refQuery = (r: CampaignRef) => ({ campaign: r.name, v: String(r.v) });
  export const boardHref = (r: CampaignRef, set?: BoardMode) =>
    `?${new URLSearchParams({ mode: 'board', ...refQuery(r), ...(set ? { set } : {}) })}`;
  export const replayHref = (r: CampaignRef, mode: BoardMode, index: number) =>
    `?${new URLSearchParams({ mode: 'replay', ...refQuery(r), set: mode, match: String(index) })}`;
  export const previewHref = (r: CampaignRef, entry: string) =>
    `?${new URLSearchParams({ mode: 'preview', ...refQuery(r), p1: entry, view: 'side' })}`;

  export const engineLabel = (e: EngineState | null) => (e ? `${e.commit.slice(0, 7)}${e.dirty ? '（有未提交改动）' : ''}` : '未记录');

  /** 版本下拉框：新版本在前 */
  export function versionOptions(versions: VersionEntry[], cur: number): { v: number; label: string; selected: boolean }[] {
    const latest = Math.max(...versions.map(e => e.v));
    return [...versions].sort((a, b) => b.v - a.v).map(e => ({
      v: e.v, label: `v${e.v} · ${e.publishedAt.slice(0, 10)}${e.v === latest ? ' · 最新' : ''}`, selected: e.v === cur,
    }));
  }
  ```

`apps/arena/src/load.ts`：
- 第 3 行改为 `import type { Board, VersionEntry } from '@arena/eval';`，并加 `import type { CampaignRef } from './board-model';`
- 把 `campaignPath`、`campaignIndex`、`loadBoard` 替换为（`campaignList` 保留不变）：
  ```ts
  const campaignRoot = (name: string) => `/campaigns/${encodeURIComponent(name)}/`;
  export const campaignBase = (r: CampaignRef) => `${campaignRoot(r.name)}v${r.v}/`;

  /** 从已发布的版本里挑一个：不指定取最新；指定的版本不存在时报错并列出现有版本 */
  export function pickVersion(versions: VersionEntry[], want: string | null): number {
    const have = versions.map(e => e.v).sort((a, b) => a - b);
    if (!have.length) throw new Error('这个战役还没有发布过版本。请先运行：pnpm eval publish <配置文件>');
    if (want === null || want === '') return have[have.length - 1]!;
    const n = Number(want.replace(/^v/, ''));
    if (!have.includes(n)) throw new Error(`没有版本 ${want}（现有 ${have.map(v => `v${v}`).join('、')}）`);
    return n;
  }
  export async function campaignVersions(name: string): Promise<VersionEntry[]> {
    const raw = await text(campaignRoot(name) + 'versions.json').catch(() => { throw new Error(`没有找到战役 "${name}"。请先运行：pnpm eval publish eval/campaigns/${name}.json`); });
    return JSON.parse(raw) as VersionEntry[];
  }
  export async function resolveCampaign(name: string, want: string | null): Promise<CampaignRef> {
    return { name, v: pickVersion(await campaignVersions(name), want) };
  }
  export async function campaignIndex(r: CampaignRef): Promise<FighterEntry[]> {
    return JSON.parse(await text(campaignBase(r) + 'fighters.json')) as FighterEntry[];
  }
  export async function loadBoard(r: CampaignRef): Promise<Board> {
    const b = JSON.parse(await text(campaignBase(r) + 'board.json')) as Board;
    if (b.version !== 2) throw new Error(`战役 ${r.name} v${r.v} 的 board.json 版本不受支持：${String(b.version)}。请重新运行 pnpm eval publish`);
    return b;
  }
  ```

`apps/arena/src/main.ts`：
- 第 2 行改为 `import { campaignIndex, fighterIndex, loadBoard, resolveCampaign } from './load';`
- `main()` 里从 `const campaign = q.get('campaign');` 到 `startReplay` 那一行替换为：
  ```ts
  const campaign = q.get('campaign');
  if (mode === 'board') return startBoard(q);
  const ref = campaign ? await resolveCampaign(campaign, q.get('v')) : null;
  const index = ref ? await campaignIndex(ref) : await fighterIndex();
  if (mode === 'preview') return startPreview(q, index);
  mountMenu(index, q);
  if (mode === 'replay') return startReplay(q, index, ref ? { ref, board: await loadBoard(ref) } : null);
  ```

`apps/arena/src/replay-ui.ts`：
- 导入：`import { boardHref, entriesForReplay, type CampaignRef } from './board-model';`，并从 `./load` 多导入 `campaignBase`。
- 签名改为：
  ```ts
  export async function startReplay(q: URLSearchParams, index: FighterEntry[], campaign: { ref: CampaignRef; board: Board } | null = null): Promise<void> {
  ```
- 第 53 行改为 `const entries = entriesForReplay(raw, index, campaign?.board ?? null);`
- 第 134–145 行（从 `const campaign = q.get('campaign');` 到 `$('replay').prepend(back);` 所在的 `if` 结束）替换为：
  ```ts
  const match = q.get('match');
  const src = campaign && match !== null
    ? `${campaignBase(campaign.ref)}${q.get('set') === 'generic' ? 'generic' : 'own'}/${encodeURIComponent(match)}.json`
    : q.get('src');
  if (campaign) {
    const back = document.createElement('a');
    back.id = 'board-back';
    back.href = boardHref(campaign.ref);
    back.textContent = `← 返回 ${campaign.ref.name} v${campaign.ref.v} 排名`;
    $('replay').prepend(back);
  }
  ```
  （原来的 `const match = q.get('match');` 已包含在上面，删掉旧的那行，避免重复声明。）

`apps/arena/src/menu.ts`：
- `MenuState` 末尾加 `/** 战役版本：与 campaign 一起保留 */ v?: string`。
- `menuUrl` 里 `if (s.campaign) q.set('campaign', s.campaign);` 改为：
  ```ts
  if (s.campaign) {
    q.set('campaign', s.campaign);
    if (s.v) q.set('v', s.v);
  }
  ```
- 点击处理里两行改为：
  ```ts
    const campaign = q.get('campaign');
    const v = q.get('v');
    location.search = menuUrl(campaign ? { ...s, campaign, ...(v ? { v } : {}) } : s);
  ```

`apps/arena/src/board-ui.ts`（本任务只做到能编译、行为不变，版本条在 Task 6）：
- 导入改为 `import { boardHref, pairCell, pairGames, pct, previewHref, ranked, replayHref, type CampaignRef } from './board-model';` 和 `import { campaignList, loadBoard, resolveCampaign } from './load';`
- `cards`、`pairPanel` 的参数 `campaign: string` 改为 `ref: CampaignRef`，函数体里的 `previewHref(campaign, …)`、`replayHref(campaign, …)` 改为 `previewHref(ref, …)`、`replayHref(ref, …)`。
- `startBoard` 里 `const board = await loadBoard(campaign);` 改为：
  ```ts
  const ref = await resolveCampaign(campaign, q.get('v'));
  const board = await loadBoard(ref);
  ```
  `tab` 改为 `` const tab = (s: BoardMode, label: string) => `<a class="${s === set ? 'cur' : ''}" href="${boardHref(ref, s)}">${label}</a>`; ``；`cards(board, set, campaign)` 改为 `cards(board, set, ref)`；`pairPanel(board, set, campaign!, …)` 改为 `pairPanel(board, set, ref, …)`。

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run apps/arena` 和 `pnpm typecheck`
Expected: PASS，无类型错误。

- [ ] **Step 5: 提交**

```bash
git add apps/arena/src/board-model.ts apps/arena/src/load.ts apps/arena/src/main.ts apps/arena/src/replay-ui.ts apps/arena/src/menu.ts apps/arena/src/board-ui.ts apps/arena/test/board-model.test.ts apps/arena/test/load.test.ts apps/arena/test/menu.test.ts
git commit -m "feat(arena): campaign pages load a published version (v param, latest by default) and every link stays on it"
```

---

### Task 6: 排名页的版本条、旧版本提示与溯源一节

**Files:**
- Modify: `apps/arena/src/board-ui.ts`
- Modify: `apps/arena/src/style.css`
- Test: 浏览器检查，在 Task 7 Step 3 做（需要真实的已发布数据）。`board-ui.ts` 是纯 DOM 拼接，其中的标签函数已在 Task 5 单测，这里不加 DOM 测试。

**Interfaces:**
- Consumes: `campaignVersions`、`pickVersion`、`loadBoard`（Task 5 `load.ts`）；`boardHref`、`engineLabel`、`versionOptions`、`CampaignRef`（Task 5 `board-model.ts`）；`Board.snapshot`、`BoardWork.prov`、`TournamentProvenance`、`VersionEntry`（Task 3–4）。

- [ ] **Step 1: 实现**

`apps/arena/src/board-ui.ts`：
- 导入改为：
  ```ts
  import type { Board, BoardMode, BoardWork, TournamentProvenance, VersionEntry } from '@arena/eval';
  import { boardHref, engineLabel, pairCell, pairGames, pct, previewHref, ranked, replayHref, versionOptions, type CampaignRef } from './board-model';
  import { campaignList, campaignVersions, loadBoard, pickVersion } from './load';
  ```
- 在 `subTable` 之后加：
  ```ts
  const short = (h: string | null) => (h ? `<code>${esc(h.replace(/^sha256:/, '').slice(0, 12))}</code>` : '未记录');

  function versionBar(board: Board, versions: VersionEntry[], ref: CampaignRef, set: BoardMode): string {
    const s = board.snapshot;
    const t = s.tournament.own;
    const latest = Math.max(...versions.map(e => e.v));
    const opts = versionOptions(versions, ref.v).map(o => `<option value="${o.v}"${o.selected ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
    return `<div class="ver"><label>版本 <select id="ver">${opts}</select></label>
      <span>发布于 ${esc(s.publishedAt.slice(0, 16).replace('T', ' '))} UTC</span>
      <span>规则 ${esc(t.rules)} · 平衡 ${esc(t.balance)} · D = ${t.delay}</span>
      <span>赛果 id ${short(s.id)}</span></div>
      ${ref.v !== latest ? `<p class="old">这是旧版本 v${ref.v}。<a href="${boardHref({ name: ref.name, v: latest }, set)}">看最新的 v${latest}</a></p>` : ''}`;
  }

  function provenance(board: Board): string {
    const s = board.snapshot;
    const row = (label: string, t: TournamentProvenance | null) => (t
      ? `<tr><td>${label}</td><td>${t.matches}</td><td>${t.startXs.join('、')}</td><td>${t.repeats}</td><td>${t.seed}</td><td>${esc(engineLabel(t.engine))}</td><td>${short(t.replayDigest)}</td></tr>`
      : `<tr><td>${label}</td><td colspan="6">未运行</td></tr>`);
    const works = board.works.map(w => `<tr><td>${esc(w.key)}</td><td>${short(w.hash)}</td><td>${short(w.prov.packHash)}</td><td>${short(w.prov.brainHash)}</td><td>${esc(w.prov.builder ?? '—')}</td><td>${esc(w.prov.image ?? '—')}</td><td>${short(w.prov.imageId)}</td></tr>`).join('');
    return `<table><tr><th>循环赛</th><th>场数</th><th>起始距离</th><th>每组种子数</th><th>种子</th><th>引擎提交</th><th>回放摘要</th></tr>${row('自带 AI', s.tournament.own)}${row('通用 AI', s.tournament.generic)}</table>
      <p class="note">发布时的代码 ${esc(engineLabel(s.publisher))}；区间用自助法 ${s.bootstrap.iterations} 次、种子 ${s.bootstrap.seed}。每个版本的完整记录在仓库的 <code>eval/results/${esc(board.name)}.json</code>，同一份赛果在任何机器上重新发布得到同一个赛果 id。</p>
      <table><tr><th>作品</th><th>报名哈希</th><th>帧表哈希</th><th>AI 哈希</th><th>构建</th><th>镜像</th><th>镜像 id</th></tr>${works}</table>`;
  }
  ```
- `startBoard` 里，把 Task 5 写的
  ```ts
  const ref = await resolveCampaign(campaign, q.get('v'));
  const board = await loadBoard(ref);
  ```
  改为：
  ```ts
  const versions = await campaignVersions(campaign);
  const ref: CampaignRef = { name: campaign, v: pickVersion(versions, q.get('v')) };
  const board = await loadBoard(ref);
  ```
  `root.innerHTML` 的模板改为：
  ```ts
  root.innerHTML = `<h1>${esc(board.name)}</h1>
    ${versionBar(board, versions, ref, set)}
    <div class="tabs">${tab('own', '自带 AI（主分）')}${tab('generic', '通用 AI（只比招式）')}</div>
    <h2>主分</h2>${modelTable(board, set)}
    <h2>作品</h2>${cards(board, set, ref)}
    <h2>对阵</h2>${board.matches[set] ? matrix(board, set) : '<p>通用 AI 循环赛未运行。</p>'}
    <h2>分项分</h2>${subTable(board)}
    <h2>溯源</h2>${provenance(board)}`;
  root.querySelector('#ver')!.addEventListener('change', e => {
    location.search = boardHref({ name: ref.name, v: Number((e.target as HTMLSelectElement).value) }, set);
  });
  ```
  （`resolveCampaign` 从这个文件的导入里去掉；`.matrix` 的点击监听保持不变。）

`apps/arena/src/style.css`，在 `#board` 相关规则之后加：

```css
#board .ver { display: flex; flex-wrap: wrap; gap: 6px 18px; align-items: center; color: #aaa; margin: 0 0 10px; }
#board .ver select { background: #222; color: #ddd; border: 1px solid #444; padding: 2px 4px; }
#board .old { background: #4a3a12; color: #f3d98b; padding: 6px 10px; border-radius: 4px; }
#board .old a { color: #ffe9a8; }
#board code { font: 12px/1.4 ui-monospace, monospace; color: #bbb; }
```

- [ ] **Step 2: 类型检查与单测**

Run: `pnpm typecheck` 和 `pnpm exec vitest run apps/arena`
Expected: 无错误，全部通过。

- [ ] **Step 3: 提交**

```bash
git add apps/arena/src/board-ui.ts apps/arena/src/style.css
git commit -m "feat(arena): leaderboard shows the version bar, an old-version notice, and a provenance section"
```

---


### Task 7: 发布 p2-first v1、提交账本、文档

**Files:**
- Create: `eval/results/p2-first.json`（由 publish 生成）
- Modify: `eval/README.md`（第 5–10 行 publish 一段）
- Modify: `apps/arena/README.md`（第 15 行）
- Modify: `docs/eval/p2-first.md`（加"版本与溯源"一节）
- Modify: `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§10 P2 段落之后）
- Modify: `.claude/launch.json`（会话目录里的，不是仓库里的；加 worktree 的预览配置，检查完删掉）

- [ ] **Step 1: 把 p2-first 的数据拷进 worktree**

`runs/` 不进 git，worktree 里没有。从主检出拷一份（约 145 MB）：

```bash
mkdir -p runs/campaigns
cp -r /e/fightinggame/runs/campaigns/p2-first runs/campaigns/
diff -rq /e/fightinggame/runs/campaigns/p2-first runs/campaigns/p2-first && echo same
```

Expected: `same`。

- [ ] **Step 2: 发布**

```bash
pnpm eval publish eval/campaigns/p2-first.json
```

Expected：
- 打印 `已发布 p2-first：新版本 v1（已追加到 eval/results/p2-first.json，记得提交）`，11 件作品，660 场自带 AI 回放、660 场通用 AI 回放；
- 内容核对全部通过（若报"帧表内容哈希 / AI 哈希不一致"，**停下**：说明 p2-first 的循环赛结果与当前作品或当前通用 AI 对不上，需要用户决定是否重跑循环赛（不花钱），不要改核对逻辑绕过）；
- `apps/arena/public/campaigns/p2-first/` 下只有 `v1/` 和 `versions.json`（P2d-3 的旧布局被清掉）；
- 账本里 `tournament.own.engine` 为 `null`（P3a 之前的循环赛），每件作品 `imageId` 为 `null`（P3a 之前的报名）。

再跑一次同一命令：

Expected: `赛果没有变化，仍是 v1`。

再验证可复现：发布到一个空目录，id 必须与账本相同：

```bash
pnpm eval publish eval/campaigns/p2-first.json --out "$(mktemp -d)"
```

Expected: `按账本重新生成 v1（赛果 id 与账本一致）`，打印的赛果 id 前 12 位与第一次相同。

- [ ] **Step 3: 浏览器检查（也是 Task 6 的验收）**

在会话的 `.claude/launch.json` 里加一条指向 worktree 的配置：端口用 5191，避免和主检出的 5190 冲突；`runtimeArgs` 照现有 `arena` 配置写，只改工作目录和端口。

先手工造一个 v2，只用于检查旧版本提示，检查完删掉：

```bash
cp -r apps/arena/public/campaigns/p2-first/v1 apps/arena/public/campaigns/p2-first/v2
node -e "const fs=require('fs');const f='apps/arena/public/campaigns/p2-first/versions.json';const v=JSON.parse(fs.readFileSync(f,'utf8'));v.push({...v[0],v:2,id:'f'.repeat(64),publishedAt:'2026-12-01T00:00:00.000Z'});fs.writeFileSync(f,JSON.stringify(v))"
```

用 `preview_start` 打开，逐项检查：
1. `?mode=board&campaign=p2-first`（不带 `v`）：打开最新的 v2，显示"版本 v2 · 2026-12-01 · 最新"，没有旧版本提示；"溯源"一节有两行循环赛、11 行作品，引擎提交和镜像 id 显示"未记录"。
2. 下拉框切到 v1：URL 变为 `v=1`，出现"这是旧版本 v1"提示，提示里的链接指向 v2。
3. 在 v1 页面点任一"看回放"：URL 带 `v=1`；回放加载并校验通过（`__arena.status().verified === true`）；"← 返回 p2-first v1 排名"回到 v1。
4. 在 v1 页面点"看外形"：URL 带 `v=1`，网络请求取的是 `/campaigns/p2-first/v1/fighters/…`。
5. 在 v1 的回放页按 Esc、点"开始"：URL 仍带 `campaign=p2-first&v=1`，角色正常加载。
6. `?mode=board&campaign=p2-first&v=9`：页面报错"没有版本 9（现有 v1、v2）"。
7. 控制台没有报错。

检查完删掉手工造的 v2：

```bash
rm -rf apps/arena/public/campaigns/p2-first/v2
node -e "const fs=require('fs');const f='apps/arena/public/campaigns/p2-first/versions.json';const v=JSON.parse(fs.readFileSync(f,'utf8')).filter(e=>e.v!==2);fs.writeFileSync(f,JSON.stringify(v))"
```

再确认 `?mode=board&campaign=p2-first` 打开的是 v1，且没有旧版本提示。


- [ ] **Step 4: 文档**

`eval/README.md` 第 5–10 行替换为：

```markdown
`pnpm eval publish <配置文件> [--out <目录>]`：把已跑完循环赛的战役发布成一个**不可变的版本**（默认 `apps/arena/public`，不进 git）。发布前逐场核对回放里的帧表哈希、AI 哈希与当前作品一致，全部对局的规则、平衡版本、D 一致；有出错场次、作品集合不一致或哈希对不上时拒绝。输出：

- `campaigns/<名>/v<N>/board.json`：排名、作品（含溯源字段）、分项分、每场对局摘要（与 `score` 同口径），以及 `snapshot`（版本号、赛果 id、规则 / 平衡版本 / D、循环赛参数、引擎提交、回放摘要、自助法参数）；
- `campaigns/<名>/v<N>/fighters.json` 与 `fighters/<entryId>/`：每件作品的渲染产物；
- `campaigns/<名>/v<N>/own|generic/<index>.json`：每场回放（去掉了本机路径）；
- `campaigns/<名>/versions.json`、`campaigns/index.json`：版本列表与战役列表；
- **`eval/results/<名>.json`（进 git）**：账本，每个版本一条。

赛果 id 是 board 去掉发布时间、发布者和版本号后的 sha256：同一份赛果在任何机器上重新发布得到同一个 id，不会生成新版本；账本里已有、本机缺文件时按账本的版本号重新生成。新版本生成后要提交账本。版本目录先写到临时目录再整体改名，失败不留半成品，旧版本永不改动。
```

`apps/arena/README.md` 第 15 行替换为：

```markdown
- `?mode=board&campaign=p2-first[&v=1]`：战役排名页（需先 `pnpm eval publish eval/campaigns/p2-first.json`）。不带 `v` 打开最新版本；页面顶部可以切换版本，旧版本有提示；页面里的回放、外形、Esc 菜单链接都留在当前版本。`set=generic` 切到通用 AI 成绩。只发布了一个战役时，`?mode=board` 直接打开它。
```

`docs/eval/p2-first.md`，在"已知局限"之前加：

```markdown
## 版本与溯源

排名页发布为 **v1**，赛果 id `<填 Step 2 打印的前 12 位>`，账本见 `eval/results/p2-first.json`。

- 规则 `rules-0.3`、平衡 `bal-0`、D = 10，取自回放记录本身；发布前逐场核对了回放里的帧表哈希与 AI 哈希等于当前作品。
- 循环赛的引擎提交"未记录"：循环赛在 P3a 之前跑，那时还不记引擎提交。之后的战役会记录。
- 镜像 id"未记录"：报名在 P3a 之前，那时只记标签 `arena-build:4.5.10`，而这个标签在战役中途被重新指向过（见已知局限 5）。之后的报名会记 `docker image inspect` 的内容 id。
```

（把 `<填 Step 2 打印的前 12 位>` 换成真实值；不要提交占位文字。）

spec §10，在"P2 分四步……"那一段之后加一段：

```markdown
P3 分五步（2026-11-29 定）：**P3a** 版本化赛果（发布为不可变的版本目录，赛果 id 与进 git 的账本 `eval/results/<名>.json`，见 `docs/plans/2026-11-29-p3a-versioned-results.md`；P3 的通过条件由它满足）→ **P3b** 观战页（作品卡、逐帧分析、设计说明对照）→ **P3c** 盲评页 → **P3d** "谁更会打"赛制 → **P3e** 回合间教练赛道。P3d、P3e 需要新的付费战役，开跑前单独确认。
```

- [ ] **Step 5: 全量测试**

Run: `pnpm test > .superpowers/p3a-full-test.log 2>&1; tail -30 .superpowers/p3a-full-test.log`
Expected: 全部通过。

- [ ] **Step 6: 提交**

```bash
git add eval/results/p2-first.json eval/README.md apps/arena/README.md docs/eval/p2-first.md docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md
git status --short   # 确认没有 runs/、apps/arena/public/、docs/project-memory/ 下的文件
git commit -m "docs: publish p2-first as v1 with its ledger; P3 split and P3a versioned results"
```

- [ ] **Step 7: 清理**

删掉 Step 3 加的 launch 配置；worktree 里拷进来的 `runs/campaigns/p2-first` 留到合并后再随 worktree 一起删。

合并到 main 之后（需用户确认），在主检出运行一次 `pnpm eval publish eval/campaigns/p2-first.json`：主检出的 `runs/` 数据与 worktree 相同，预期打印 `按账本重新生成 v1（赛果 id 与账本一致）`，同时清掉主检出里 P2d-3 的旧布局。这一步不在本计划的提交里，由合并时执行。
