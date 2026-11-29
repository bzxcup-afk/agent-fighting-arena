# P3d "谁更会打"：公共角色镜像赛 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 回答 spec §8.3 的"谁更会打？"：所有模型在同一个公共角色（`paper-crane` 纸鹤）上只写 AI（`brain.js` 与策略旋钮），镜像对战出分，并与 4 种通用 AI 风格作基线比较。

**Architecture:**
1. **新题型 `ai`**（用户 2026-11-29 裁定：公共角色 `paper-crane`、镜像战、每次尝试 **1 小时、对练 50 场**、基线为通用 AI 的 balanced / pressure / zoner / counter 四种风格）。战役配置里题目加 `kind: "ai"` 与 `fighter: "paper-crane"`。
2. **AI 工作区**：初始化时把公共角色（`build.py`、`moves.json`、`fx.json`、`out/`）拷进 `fighters/mirror/`，状态里记 `task: { kind: 'ai', fighter, id: 'mirror' }`。这种工作区只开放读规范、列文件、读写 `brain.js` / `manifest.json` / `DESIGN.md`、校验、对练、报名、查状态；**关闭**建角色、构建、Blender、预览工具。
3. **AI 报名**：不重建。报名目录里的角色文件一律从**组织方的公共角色原件**拷贝（不信任工作区里的副本），只取工作区里的 `brain.js`（必需）、`manifest.json`、`DESIGN.md`；冒烟一场、算 v2 哈希、冻结。报名记录 `kind: 'ai'`。
4. **镜像循环赛**：作品 = 各次报名 + 4 个基线（`baseline/<风格>`：公共角色 + `generic:<风格>`）。只跑自带 AI 循环赛（通用 AI 循环赛在镜像战里没有意义，拒绝运行）。发布、版本、账本、排名页沿用 P3a–P3c。
5. **分两部分执行**：Part A（Task 1–6）不花钱：基础设施、无付费演练、文档。**Part B（Task 7）是付费战役**：执行者做完 Part A 后**必须停下**，给用户看费用估算并等待明确同意，不得自行开跑。

**Tech Stack:** TypeScript、Vitest、zod、Docker（只在 Part B 的真实运行中用到；AI 报名本身不需要 Docker）。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§6 战斗 AI、§8.1 工具、§8.3 评测协议"谁更会打：所有模型在同一个公共角色上写 AI"、§8.5 防作弊）。上一份计划：`docs/plans/2026-11-29-p3c-blind-review.md`。

## Global Constraints

- 不改 `packages/sim`、`packages/spec/src/schema.ts`、`packages/spec/src/balance.ts`、`REACTION_DELAY`；不改公共角色 `fighters/paper-crane` 的任何文件。
- 不改主分口径（`score.ts` 只读）；不改赛果 id 与版本化发布的算法。
- **付费**：Part A 不调用任何付费模型。Part B 只有在用户看过费用估算并在对话里明确同意后才运行；同意只对那一次运行有效。
- 不提交 `docs/project-memory/`、`eval/tasks/private/`、`runs/`、`apps/arena/public/` 下的生成物；要提交新题目 `eval/tasks/public/mirror-crane.md`、新配置 `eval/campaigns/p3d-mirror.json`、`packages/agent-kit/SKILL-ai.md`，以及 Part B 产生的账本 `eval/results/p3d-mirror.json` 和报告。
- 合并到 `main`、推送都需要用户确认。在 worktree 里开发，不切主检出的分支。
- 所有面向模型和用户的文字用中文。
- **换行符**：仓库文件是 LF。脚本改文件时 `newline=''` 读写；含 `\n` 等转义的代码用编辑器工具写，不经 shell heredoc + Python 两层转义；提交前 `git ls-files --eol` 确认 `i/lf`。
- worktree 里 `fighters/*/out/` 不进 git：需要真实公共角色产物时从主检出拷 `fighters/paper-crane/out` 与 `fighters/spar-*/out`。

## Review Focus

1. **AI 工作区改了锁定文件**（模型用 `arena_write_file` 改 `moves.json`，或绕道改 `out/frames.json`）：预期写入被拒；即使工作区副本被改，报名目录里的角色文件仍来自公共角色原件，报名哈希与原件一致。（Task 1 测试 `AI 工作区只能写 brain.js、manifest.json、DESIGN.md`；Task 2 测试 `报名不信任工作区里的角色文件`）
2. **被关闭的工具**：AI 工作区的 MCP 工具列表里不出现建角色、构建、Blender、预览；直接调用时报"本题只写 AI"。（Task 1 测试）
3. **没写 brain.js 就报名 / brain.js 的 init 出错**：预期拒绝报名并说明，不冻结。（Task 2 测试）
4. **镜像循环赛里基线与作品的 AI 对不上**：每场回放里记录的 AI 哈希必须等于该作品实际用的 AI（基线 = 对应风格的通用 AI，作品 = 它自己的 brain.js）。预期发布时逐场核对通过；把基线的风格写错时发布拒绝。（Task 4 测试）
5. **对 AI 战役跑通用 AI 循环赛**：预期拒绝并说明"镜像战里所有人用同一个通用 AI，没有意义"。（Task 4 测试）

---

## 文件结构

| 文件 | 职责 |
|---|---|
| `packages/agent-kit/src/workspace.ts`（改） | `WsState.task`；`initWorkspace` 的 `ai` 选项（拷公共角色） |
| `packages/agent-kit/src/tools.ts`、`files.ts`、`mcp.ts`（改） | AI 工作区的工具过滤与写入白名单 |
| `packages/agent-kit/src/submit.ts`（改） | AI 报名（`Submission.kind`） |
| `packages/agent-kit/src/acceptance.ts`、`runner.ts`（改） | AI 题的 TASK.md 与 SKILL-ai.md；`runAttempt` 的 `ai` 选项 |
| `packages/agent-kit/SKILL-ai.md`（新） | 只写 AI 的工作流程说明 |
| `packages/agent-kit/test/ai-workspace.test.ts`（新） | Task 1–3 测试 |
| `packages/eval/src/campaign-config.ts`、`campaign.ts`（改） | 题目 `kind`/`fighter`；把 `ai` 传给 `runAttempt` |
| `packages/eval/src/tournament.ts`、`publish.ts`、`cli.ts`（改） | 基线作品、每件作品的 AI、拒绝通用 AI 循环赛 |
| `packages/eval/test/ai-campaign.test.ts`（新） | Task 4–5 测试 |
| `eval/tasks/public/mirror-crane.md`、`eval/campaigns/p3d-mirror.json`（新） | 题目与配置 |
| `docs/eval/p3d-mirror.md`（Part B 新建）、spec §10、`eval/README.md`（改） | 报告与文档 |

---

## Part A：基础设施与无付费演练

### Task 1: AI 工作区

**Files:**
- Modify: `packages/agent-kit/src/workspace.ts`、`packages/agent-kit/src/tools.ts`、`packages/agent-kit/src/files.ts`、`packages/agent-kit/src/mcp.ts`
- Create: `packages/agent-kit/test/ai-workspace.test.ts`

**Interfaces:**
- Produces（Task 2、3 依赖）：
  ```ts
  // workspace.ts
  interface AiTask { kind: 'ai'; fighter: string; id: string }
  WsState.task?: AiTask
  initWorkspace(dir, o: { limits?; now?; ai?: { fighter: string; fightersRoot: string } }): Workspace
  export const AI_FIGHTER_ID = 'mirror'
  export const LOCKED_FILES = ['build.py', 'moves.json', 'fx.json']   // 加上整个 out/
  // tools.ts
  export const AI_DISABLED_TOOLS: readonly string[]
  export function toolsFor(ws: Workspace): ToolDef[]
  // files.ts
  export const AI_WRITABLE = ['brain.js', 'manifest.json', 'DESIGN.md']
  ```

- [ ] **Step 1: 写失败的测试** `packages/agent-kit/test/ai-workspace.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initWorkspace, AI_FIGHTER_ID } from '../src/workspace';
import { callTool, toolsFor, AI_DISABLED_TOOLS } from '../src/tools';
import { writeRoster } from './fixtures';

export function aiWs() {
  const root = mkdtempSync(join(tmpdir(), 'aiws-'));
  const fightersRoot = writeRoster(root);
  const ws = initWorkspace(join(root, 'ws'), { ai: { fighter: 'paper-crane', fightersRoot } });
  return { ws, fightersRoot, ctx: { ws, fightersRoot } as never };
}

describe('AI 工作区', () => {
  it('初始化时拷入公共角色（含构建产物，保留修改时间），状态里记题型', () => {
    const { ws, fightersRoot } = aiWs();
    const d = join(ws.root, 'fighters', AI_FIGHTER_ID);
    for (const f of ['build.py', 'moves.json', 'out/frames.json', 'out/report.json']) {
      expect(readFileSync(join(d, f), 'utf8')).toBe(readFileSync(join(fightersRoot, 'paper-crane', f), 'utf8'));
    }
    expect(statSync(join(d, 'out/frames.json')).mtimeMs).toBe(statSync(join(fightersRoot, 'paper-crane', 'out/frames.json')).mtimeMs);
    expect(existsSync(join(d, 'DESIGN.md'))).toBe(false);
    expect(ws.state().task).toEqual({ kind: 'ai', fighter: 'paper-crane', id: AI_FIGHTER_ID });
  });

  it('公共角色不存在或没有构建产物：报错', () => {
    const root = mkdtempSync(join(tmpdir(), 'aiws-'));
    const fightersRoot = writeRoster(root);
    expect(() => initWorkspace(join(root, 'ws'), { ai: { fighter: 'nobody', fightersRoot } })).toThrow(/公共角色/);
  });

  it('工具列表里没有建角色、构建、Blender、预览；直接调用报"本题只写 AI"', async () => {
    const { ws, ctx } = aiWs();
    const names = toolsFor(ws).map(t => t.name);
    for (const n of AI_DISABLED_TOOLS) expect(names).not.toContain(n);
    expect(names).toEqual(expect.arrayContaining(['arena_get_spec', 'arena_read_file', 'arena_write_file', 'arena_spar', 'arena_submit', 'arena_status']));
    await expect(callTool(ctx, 'arena_build', { id: AI_FIGHTER_ID })).rejects.toThrow(/本题只写 AI/);
  });

  it('AI 工作区只能写 brain.js、manifest.json、DESIGN.md', async () => {
    const { ctx } = aiWs();
    await callTool(ctx, 'arena_write_file', { id: AI_FIGHTER_ID, path: 'brain.js', content: 'export default {}' });
    await expect(callTool(ctx, 'arena_write_file', { id: AI_FIGHTER_ID, path: 'moves.json', content: '{}' })).rejects.toThrow(/只能写 brain\.js、manifest\.json、DESIGN\.md/);
    await expect(callTool(ctx, 'arena_write_file', { id: AI_FIGHTER_ID, path: 'build.py', content: '' })).rejects.toThrow(/只能写/);
  });

  it('普通工作区不受影响：工具齐全', () => {
    const root = mkdtempSync(join(tmpdir(), 'ws-'));
    const ws = initWorkspace(join(root, 'ws'));
    expect(toolsFor(ws).map(t => t.name)).toEqual(expect.arrayContaining([...AI_DISABLED_TOOLS]));
  });
});
```

（`callTool` 的写文件参数名以 `tools.ts` 里 `arena_write_file` 的 `input` 为准：如果字段不叫 `path`/`content`，按实际字段改测试，并在账本记 Ruling。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run packages/agent-kit/test/ai-workspace.test.ts`
Expected: FAIL —— `AI_FIGHTER_ID`、`toolsFor`、`AI_DISABLED_TOOLS` 不存在。

- [ ] **Step 3: 实现**

`packages/agent-kit/src/workspace.ts`：
- 导入补 `cpSync`（`node:fs`）。
- 在 `WsState` 定义之前加：
  ```ts
  /** 只写 AI 的题（P3d）：工作区预置公共角色 */
  export interface AiTask { kind: 'ai'; fighter: string; id: string }
  /** AI 题里工作区角色的 id（不能与陪练、示例角色重名） */
  export const AI_FIGHTER_ID = 'mirror';
  /** AI 题里锁定的角色源文件；out/ 整个目录也锁定 */
  export const LOCKED_FILES = ['build.py', 'moves.json', 'fx.json'];
  ```
- `WsState` 加可选字段 `task?: AiTask;`
- `initWorkspace` 的选项加 `ai?: { fighter: string; fightersRoot: string }`，并在写 `state.json` 之前加：
  ```ts
  let task: AiTask | undefined;
  if (o.ai) {
    const src = join(o.ai.fightersRoot, o.ai.fighter);
    if (!existsSync(join(src, 'out', 'frames.json'))) throw new KitError('bad_input', `公共角色 ${o.ai.fighter} 不存在或没有构建产物：${src}`);
    const dst = join(root, 'fighters', AI_FIGHTER_ID);
    mkdirSync(dst, { recursive: true });
    for (const f of LOCKED_FILES) if (existsSync(join(src, f))) cpSync(join(src, f), join(dst, f), { preserveTimestamps: true });
    cpSync(join(src, 'out'), join(dst, 'out'), { recursive: true, preserveTimestamps: true });
    task = { kind: 'ai', fighter: o.ai.fighter, id: AI_FIGHTER_ID };
  }
  ```
  `s` 对象末尾加 `...(task ? { task } : {})`。

`packages/agent-kit/src/files.ts`：
- 导出 `export const AI_WRITABLE = ['brain.js', 'manifest.json', 'DESIGN.md'];`
- 写文件函数里，在原有白名单检查**之前**加（`ws` 是该函数拿到的工作区；按实际变量名）：
  ```ts
  if (ws.state().task?.kind === 'ai' && !AI_WRITABLE.includes(a.path)) {
    throw new KitError('bad_input', `本题只写 AI：只能写 ${AI_WRITABLE.join('、')}；角色的招式、外形和构建产物是公共的，不能改`);
  }
  ```

`packages/agent-kit/src/tools.ts`：
- 在 `TOOLS` 之后加：
  ```ts
  /** AI 题（只写 AI）里关闭的工具：建角色、构建、Blender、预览 */
  export const AI_DISABLED_TOOLS: readonly string[] = ['arena_scaffold_fighter', 'arena_build', 'blender_exec', 'blender_view', 'arena_render_preview'];
  const isAi = (ws: Workspace) => ws.state().task?.kind === 'ai';
  /** 这个工作区可用的工具 */
  export function toolsFor(ws: Workspace): ToolDef[] {
    return isAi(ws) ? TOOLS.filter(t => !AI_DISABLED_TOOLS.includes(t.name)) : TOOLS;
  }
  ```
  （`Workspace` 类型从 `./workspace` 导入，若已导入则复用。）
- `callTool` 里找到工具之后、执行之前加：
  ```ts
  if (isAi(ctx.ws) && AI_DISABLED_TOOLS.includes(name)) throw new KitError('bad_input', `本题只写 AI：${name} 不可用。角色是公共的，只能写 brain.js、manifest.json（策略旋钮、作者）和 DESIGN.md`);
  ```
  （若 `callTool` 对异常统一包装成返回值，测试里的 `rejects.toThrow` 按该文件其他测试的断言方式改写，并记 Ruling。）

`packages/agent-kit/src/mcp.ts`：第 14 行 `for (const t of TOOLS)` 改为 `for (const t of toolsFor(ctx.ws))`，导入补 `toolsFor`。

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run packages/agent-kit/test/ai-workspace.test.ts packages/agent-kit/test/tools.test.ts packages/agent-kit/test/workspace.test.ts packages/agent-kit/test/files.test.ts packages/agent-kit/test/mcp.test.ts` 和 `pnpm typecheck`
Expected: 全部通过。

- [ ] **Step 5: 提交**

```bash
git add packages/agent-kit/src/workspace.ts packages/agent-kit/src/tools.ts packages/agent-kit/src/files.ts packages/agent-kit/src/mcp.ts packages/agent-kit/test/ai-workspace.test.ts
git ls-files --eol packages/agent-kit/src/workspace.ts packages/agent-kit/test/ai-workspace.test.ts   # i/lf
git commit -m "feat(agent-kit): AI-only workspaces — public fighter copied in, build/Blender/preview tools off, only brain.js/manifest/DESIGN writable"
```

---

### Task 2: AI 报名

**Files:**
- Modify: `packages/agent-kit/src/submit.ts`
- Test: `packages/agent-kit/test/ai-workspace.test.ts`

**Interfaces:**
- Consumes: `AiTask`、`AI_FIGHTER_ID`、`LOCKED_FILES`（Task 1）。
- Produces: `Submission.kind?: 'fighter' | 'ai'`；AI 工作区里 `submit(ws, id, o)` 走 AI 报名（`id` 必须是 `mirror`）。

- [ ] **Step 1: 写失败的测试**（加到 `ai-workspace.test.ts` 末尾）

```ts
import { submit, submissionHash } from '../src/submit';
import { writeFileSync as wf } from 'node:fs';

const BRAIN = 'export default { init() {}, tick() { return { dir: 5, buttons: 0 }; } };';

describe('AI 报名', () => {
  it('报名目录的角色文件来自公共角色原件，brain.js 等来自工作区；不重建；记 kind=ai', async () => {
    const { ws, fightersRoot } = aiWs();
    const d = join(ws.root, 'fighters', AI_FIGHTER_ID);
    wf(join(d, 'brain.js'), BRAIN);
    wf(join(d, 'manifest.json'), JSON.stringify({ specVersion: '0.3', name: '纸鹤·试', author: { model: 'm', host: 'h' } }));
    const s = await submit(ws, AI_FIGHTER_ID, { fightersRoot, builder: async () => { throw new Error('不应构建'); } });
    expect(s.kind).toBe('ai');
    // 合成公共角色只有 build.py、moves.json（没有 fx.json）；公共角色的 DESIGN.md 不拷进工作区与报名
    expect(s.files).toEqual(['brain.js', 'build.py', 'manifest.json', 'moves.json']);
    expect(readFileSync(join(s.dir, 'out', 'frames.json'), 'utf8')).toBe(readFileSync(join(fightersRoot, 'paper-crane', 'out', 'frames.json'), 'utf8'));
    expect(s.hash).toBe(submissionHash(s.files, s.dir, 2));
    expect(ws.state().submitted?.hash).toBe(s.hash);
  });

  it('报名不信任工作区里的角色文件：改过的 moves.json / out 不会进报名目录', async () => {
    const { ws, fightersRoot } = aiWs();
    const d = join(ws.root, 'fighters', AI_FIGHTER_ID);
    wf(join(d, 'brain.js'), BRAIN);
    wf(join(d, 'moves.json'), '{"tampered":true}');
    wf(join(d, 'out', 'frames.json'), '{"tampered":true}');
    const s = await submit(ws, AI_FIGHTER_ID, { fightersRoot });
    expect(readFileSync(join(s.dir, 'moves.json'), 'utf8')).toBe(readFileSync(join(fightersRoot, 'paper-crane', 'moves.json'), 'utf8'));
    expect(readFileSync(join(s.dir, 'out', 'frames.json'), 'utf8')).not.toContain('tampered');
  });

  it('没写 brain.js：拒绝，不冻结', async () => {
    const { ws, fightersRoot } = aiWs();
    await expect(submit(ws, AI_FIGHTER_ID, { fightersRoot })).rejects.toThrow(/brain\.js/);
    expect(ws.state().submitted).toBeNull();
  });

  it('brain.js 的 init 出错：拒绝，不冻结', async () => {
    const { ws, fightersRoot } = aiWs();
    wf(join(ws.root, 'fighters', AI_FIGHTER_ID, 'brain.js'), 'export default { init() { throw new Error("boom"); }, tick() { return { dir: 5, buttons: 0 }; } };');
    await expect(submit(ws, AI_FIGHTER_ID, { fightersRoot })).rejects.toThrow(/init 出错/);
    expect(ws.state().submitted).toBeNull();
  });

  it('id 不是 mirror：拒绝', async () => {
    const { ws, fightersRoot } = aiWs();
    await expect(submit(ws, 'other', { fightersRoot })).rejects.toThrow(/mirror/);
  });
});
```

（`BRAIN` 的写法要符合 `packages/ai-runtime` 沙箱对 brain.js 的接口；以 `arena_get_spec('ai')` 的说明或 `fighters/spar-*` 的 `brain.js`（如有）为准调整，并记 Ruling。合成角色有没有 `fx.json` 由 `writeRoster` 决定：`files` 的期望以实际为准，必须是"公共角色根目录的锁定文件 + 工作区的 brain.js / manifest.json / DESIGN.md"的并集，排序。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run packages/agent-kit/test/ai-workspace.test.ts`
Expected: FAIL —— `s.kind` 为 `undefined`；报名时调用了构建器（抛"不应构建"）。

- [ ] **Step 3: 实现**

`packages/agent-kit/src/submit.ts`：
- 导入补 `cpSync`、`existsSync`；从 `./workspace` 导入 `AI_FIGHTER_ID`、`LOCKED_FILES`、`type AiTask`。
- `Submission` 加 `/** 题型：造角色（缺省）或只写 AI */ kind?: 'fighter' | 'ai';`
- `submit()` 里 `try { return await doSubmit(ws, id, o); }` 改为：
  ```ts
  const task = ws.state().task;
  try { return await (task?.kind === 'ai' ? doSubmitAi(ws, id, task, o) : doSubmit(ws, id, o)); } finally { inFlight.delete(ws.root); }
  ```
  （保留原来的 `finally`，不要重复删除。）
- 在 `doSubmit` 之后加：
  ```ts
  /** AI 题报名：角色文件一律取公共角色原件（不信任工作区副本），只取工作区的 brain.js / manifest.json / DESIGN.md；不重建 */
  async function doSubmitAi(ws: Workspace, id: string, task: AiTask, o: { fightersRoot: string; author?: { model: string; host: string } }): Promise<Submission> {
    if (id !== AI_FIGHTER_ID) throw new KitError('bad_input', `本题只有一个角色：用 id "${AI_FIGHTER_ID}" 报名`);
    const dir = ws.fighterDir(id, { mustExist: true });
    if (!existsSync(join(dir, 'brain.js'))) throw new KitError('bad_input', '还没有 brain.js：本题只写 AI，先写好 brain.js 再报名');
    const src = join(o.fightersRoot, task.fighter);
    const clean = join(ws.root, '.arena', 'submission', id);
    rmSync(clean, { recursive: true, force: true });
    mkdirSync(clean, { recursive: true });
    for (const f of LOCKED_FILES) if (existsSync(join(src, f))) copyFileSync(join(src, f), join(clean, f));
    cpSync(join(src, 'out'), join(clean, 'out'), { recursive: true });
    for (const f of ['brain.js', 'manifest.json', 'DESIGN.md']) if (existsSync(join(dir, f))) copyFileSync(join(dir, f), join(clean, f));
    const files = readdirSync(clean, { withFileTypes: true }).filter(e => e.isFile()).map(e => e.name).sort();

    const pack = loadPack(clean);
    const spar = loadPack(rosterDir(o.fightersRoot, 'spar-pressure'));
    const rec = await runBrainMatch({ p1: { pack }, p2: { pack: spar }, seed: 1 });
    if (rec.result.initErrors[0]) throw new KitError('bad_input', `brain.js 的 init 出错：${rec.result.initErrors[0]}`);
    const st = rec.stats[0];
    const author = filledAuthor(o.author) ?? filledAuthor(pack.manifest?.author);
    const sub: Submission = {
      id, hash: submissionHash(files, clean, 2), hashVersion: 2, at: Date.now(), files,
      cost: null, defaultBody: false, defaults: [],
      smoke: { timeouts: st.timeouts, errors: st.errors, invalid: st.invalid, firstProblem: st.firstProblem ?? null },
      author, dir: clean,
      warnings: author ? [] : ['没有填写 author（模型与宿主）：在 manifest.json 的 author 里写明 model 和 host，或报名时传 author 参数'],
      builder: 'local', image: null, imageId: null, kind: 'ai',
    };
    const s = ws.state();
    s.submitted = sub;
    ws.save(s);
    writeFileSync(join(ws.root, '.arena', 'submission.json'), JSON.stringify(sub, null, 2));
    return sub;
  }
  ```
  （`Submission` 里 `defaults` 的类型若不是数组，按原类型给空值；`cost: null` 若类型不允许，查看 `Submission.cost` 的声明并调整。）

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run packages/agent-kit` 和 `pnpm typecheck`
Expected: 全部通过。

- [ ] **Step 5: 提交**

```bash
git add packages/agent-kit/src/submit.ts packages/agent-kit/test/ai-workspace.test.ts
git commit -m "feat(agent-kit): AI-only submission takes fighter files from the organiser's public copy, only brain.js/manifest/DESIGN from the workspace, no rebuild"
```

---

### Task 3: AI 题的任务说明、SKILL-ai.md 与运行器

**Files:**
- Create: `packages/agent-kit/SKILL-ai.md`
- Modify: `packages/agent-kit/src/acceptance.ts`、`packages/agent-kit/src/runner.ts`
- Test: `packages/agent-kit/test/ai-workspace.test.ts`

**Interfaces:**
- Produces（Task 4 依赖）：`writeAcceptanceFiles(wsRoot, repoRoot, task?, env?, o?: { ai?: { fighter: string } })`；`RunAttemptOpts.ai?: { fighter: string }`。

- [ ] **Step 1: 写失败的测试**（加到 `ai-workspace.test.ts`）

```ts
import { writeAcceptanceFiles } from '../src/acceptance';
import { resolve } from 'node:path';

describe('AI 题的说明文件', () => {
  it('TASK.md 写明只写 AI、限额 1 小时与 50 场；SKILL.md 换成 SKILL-ai.md 的内容', () => {
    const { ws } = aiWs();
    const repo = resolve(import.meta.dirname, '../../..');
    writeAcceptanceFiles(ws.root, repo, '题目正文', {}, { ai: { fighter: 'paper-crane' } });
    const task = readFileSync(join(ws.root, 'TASK.md'), 'utf8');
    expect(task).toContain('题目正文');
    expect(task).toContain('只写 AI');
    expect(task).toContain('fighters/mirror');
    expect(task).not.toContain('blender_');
    expect(readFileSync(join(ws.root, 'SKILL.md'), 'utf8')).toBe(readFileSync(join(repo, 'packages/agent-kit/SKILL-ai.md'), 'utf8'));
  });
});
```

（限额文字由 Step 3 的 TASK.md 模板决定；1 小时 / 50 场在配置里给，模板里写"用 `arena_status` 查剩余"，测试不硬编码数字。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run packages/agent-kit/test/ai-workspace.test.ts`
Expected: FAIL —— `SKILL-ai.md` 不存在；TASK.md 不含"只写 AI"。

- [ ] **Step 3: 实现**

`packages/agent-kit/SKILL-ai.md`（新建，全文）：

```markdown
# 只写 AI：工作流程

本题的角色是公共的（目录 `fighters/mirror/`，内容与示例角色 `paper-crane` 纸鹤完全相同），所有参赛者用同一个角色。你只需要写它的战斗 AI。

## 能用的工具

| 工具 | 用途 |
|---|---|
| `arena_get_spec(section?)` | 读规则：`ai`（brain.js 接口、观测、沙箱与预算、策略旋钮）、`rules`（帧、判定、防御、能量）、`examples`（paper-crane 的全部源文件，包括招式数据） |
| `arena_list_files(id)` / `arena_read_file(id, path)` | 读 `fighters/mirror/` 里的文件（`moves.json`、`out/report.json` 等） |
| `arena_write_file(id, path, content)` | 只能写 `brain.js`、`manifest.json`、`DESIGN.md` |
| `arena_validate(id)` | 校验清单与策略旋钮 |
| `arena_spar(id, opponent, n)` | 和陪练（`spar-pressure`、`spar-zoner`、`spar-counter`）或示例角色（`paper-crane`、`brass-ram`）对练；`paper-crane` 用通用 AI，最接近镜像对局 |
| `arena_read_file(path)`（不给 id） | 读 `runs/` 下的对练记录 |
| `arena_submit(id)` | 报名（只能一次）：组织方用公共角色原件加上你的 brain.js 冒烟一场并冻结 |
| `arena_status()` | 查剩余对练场数和时间 |

建角色、构建、Blender 和预览工具在本题里不可用；`moves.json`、`build.py`、`fx.json` 和 `out/` 不能改，改了也不会进入报名。

## 推荐流程

1. 读 `arena_get_spec('ai')` 和 `arena_get_spec('rules')`，再读 `moves.json` 弄清纸鹤每个招式的帧数据、射程和用途。
2. 写第一版 `brain.js`，用 `arena_spar(id: "mirror", opponent: "paper-crane", n: 10)` 看镜像对局的胜负和战报。
3. 根据战报（每局事实、本方招式统计、AI 问题）迭代；也和三个陪练各打几场，避免只针对一种打法。
4. 在 `manifest.json` 里写名字、`author`（你的模型名和宿主）和需要的策略旋钮；在 `DESIGN.md` 里写清 AI 的思路。
5. `arena_submit(id: "mirror")` 报名。

## 评分

报名后，所有参赛者的 AI 和 4 种通用 AI 风格（balanced / pressure / zoner / counter）都驾驶同一个纸鹤，全员对全员、换边、换起始距离循环对战，按得分率排名。
```

`packages/agent-kit/src/acceptance.ts`：
- 签名改为 `writeAcceptanceFiles(wsRoot: string, repoRoot: string, task = DEFAULT_TASK, env: Record<string, string> = {}, o: { ai?: { fighter: string } } = {})`。
- `copyFileSync(... 'packages/agent-kit/SKILL.md' ...)` 改为按题型选文件：
  ```ts
  copyFileSync(join(repoRoot, o.ai ? 'packages/agent-kit/SKILL-ai.md' : 'packages/agent-kit/SKILL.md'), join(wsRoot, 'SKILL.md'));
  ```
- TASK.md 的写入改为：AI 题用下面这组行，否则保持原样：
  ```ts
  const lines = o.ai ? [
    '# 任务', '', task, '',
    `- 本题只写 AI：角色是公共的（\`fighters/mirror/\`，与示例角色 ${o.ai.fighter} 相同），所有参赛者用同一个角色。先读 \`SKILL.md\`。`,
    '- 只能用 `arena_*` 工具和本目录里的文件；不要读写本目录以外的任何文件。',
    '- 只能写 `fighters/mirror/` 里的 `brain.js`、`manifest.json`、`DESIGN.md`；招式、外形和构建产物不能改。',
    '- 遇到文件权限、沙箱或工具无法启动的问题：**停下来报告**，不要尝试修改任何权限、配置或本目录以外的文件。',
    '- 报名前在 `manifest.json` 的 `author` 里写明你的模型名（model）和宿主（host）。',
    '- 限额（对练场数、总时间）用 `arena_status` 查。',
    '- 报名成功后，用一段话总结：AI 的思路、对练结果、你觉得哪里最难。',
    '',
  ] : [ /* 原有各行，原样保留 */ ];
  writeFileSync(join(wsRoot, 'TASK.md'), lines.join('\n'));
  ```
  （"原有各行"指现在 `writeFileSync(join(wsRoot, 'TASK.md'), [...].join('\n'))` 数组里的全部字符串，搬进三元表达式的 else 分支，一字不改。）

`packages/agent-kit/src/runner.ts`：
- `RunAttemptOpts` 加 `ai?: { fighter: string }`。
- `const ws = initWorkspace(wsDir, { limits: { wallMs } });` 改为：
  ```ts
  const ws = initWorkspace(wsDir, { limits: { wallMs, ...(o.spar ? { spar: o.spar } : {}) }, ...(o.ai ? { ai: { fighter: o.ai.fighter, fightersRoot: join(REPO, 'fighters') } } : {}) });
  ```
  并在 `RunAttemptOpts` 加 `spar?: number`（对练限额，缺省 50）。
- `writeAcceptanceFiles(ws.root, REPO, o.task, { ARENA_RUN_ID: runId });` 改为 `writeAcceptanceFiles(ws.root, REPO, o.task, { ARENA_RUN_ID: runId }, o.ai ? { ai: o.ai } : {});`

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run packages/agent-kit` 和 `pnpm typecheck`
Expected: 全部通过（包括原有的 `runner.test.ts`、`acceptance.test.ts`：普通题的 TASK.md 一字未变）。

- [ ] **Step 5: 提交**

```bash
git add packages/agent-kit/SKILL-ai.md packages/agent-kit/src/acceptance.ts packages/agent-kit/src/runner.ts packages/agent-kit/test/ai-workspace.test.ts
git commit -m "feat(agent-kit): AI-only task brief and SKILL-ai.md; runAttempt can start an AI-only attempt on a public fighter"
```

---

### Task 4: 战役配置、基线作品与镜像循环赛

**Files:**
- Modify: `packages/eval/src/campaign-config.ts`、`packages/eval/src/campaign.ts`、`packages/eval/src/tournament.ts`、`packages/eval/src/publish.ts`、`packages/eval/src/cli.ts`
- Create: `packages/eval/test/ai-campaign.test.ts`

**Interfaces:**
- Consumes: Task 1–3 的 `initWorkspace({ ai })`、`submit`（AI 报名）、`RunAttemptOpts.ai`。
- Produces:
  ```ts
  CampaignConfig.tasks[]: { id; file; kind?: 'fighter' | 'ai'; fighter?: string }
  CampaignConfig.spar?: number              // 每次尝试的对练限额，缺省 50
  isAiCampaign(cfg): string | null          // 返回公共角色 id；普通战役返回 null
  GENERIC_STYLES = ['balanced', 'pressure', 'zoner', 'counter'] as const
  Work.brain?: string                       // 该作品在自带 AI 循环赛里用的 AI；缺省 = 作品自带
  Work.label?: string                       // 显示名（基线用）
  collectWorks(cfg, o: { anchorsDir?: string; fightersRoot?: string })
  ```

- [ ] **Step 1: 写失败的测试** `packages/eval/test/ai-campaign.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initWorkspace, submit, AI_FIGHTER_ID } from '@arena/agent-kit';
import { writeRoster } from '../../agent-kit/test/fixtures';
import { campaignDir } from '../src/campaign';
import { collectWorks, runTournament } from '../src/tournament';
import { publishCampaign } from '../src/publish';

const BRAIN = (tag: string) => `// ${tag}\nexport default { init() {}, tick() { return { dir: 6, buttons: 0 }; } };`;

/** 一个合成的 AI 战役：两个参赛配置各一次报名 + 公共角色 paper-crane（合成） */
async function aiCampaign() {
  const root = mkdtempSync(join(tmpdir(), 'aic-'));
  const fightersRoot = writeRoster(root);
  const ws: Record<string, string[]> = {};
  for (const [c, tag] of [['A', 'a'], ['B', 'b']] as const) {
    const rel = `old/${c}`;
    const w = initWorkspace(join(root, rel), { ai: { fighter: 'paper-crane', fightersRoot } });
    writeFileSync(join(w.root, 'fighters', AI_FIGHTER_ID, 'brain.js'), BRAIN(tag));
    const s = await submit(w, AI_FIGHTER_ID, { fightersRoot });
    writeFileSync(join(w.root, '.arena', 'attempt.json'), JSON.stringify({ status: 'submitted', submission: s }));
    ws[`${c}/m`] = [rel];
  }
  const cfg = {
    name: 'aic', root, attempts: 1, maxTurns: 10, hours: 1,
    contestants: [{ id: 'A', host: 'grok', model: 'm' }, { id: 'B', host: 'claude', model: 'm' }],
    tasks: [{ id: 'm', file: 'eval/tasks/public/lure-and-punish.md', kind: 'ai', fighter: 'paper-crane' }],
    workspaces: ws,
  };
  return { root, cfg, fightersRoot };
}

describe('AI 战役', () => {
  it('作品 = 报名 + 4 个基线；基线驾驶公共角色、用对应风格的通用 AI；没有美术锚点', async () => {
    const { cfg, fightersRoot } = await aiCampaign();
    const works = await collectWorks(cfg as never, { fightersRoot });
    expect(works.map(w => w.key).sort()).toEqual(['A/m/a1', 'B/m/a1', 'baseline/balanced', 'baseline/counter', 'baseline/pressure', 'baseline/zoner']);
    const b = works.find(w => w.key === 'baseline/zoner')!;
    expect(b).toMatchObject({ kind: 'anchor', brain: 'generic:zoner', dir: join(fightersRoot, 'paper-crane'), label: '通用 AI（zoner）' });
    expect(works.find(w => w.key === 'A/m/a1')!.brain).toBeUndefined();
  });

  it('镜像循环赛：每件作品用自己的 AI；发布时逐场核对通过，基线名字是"通用 AI（风格）"', async () => {
    const { cfg, fightersRoot } = await aiCampaign();
    const works = await collectWorks(cfg as never, { fightersRoot });
    const { entrants } = await runTournament(works, { mode: 'own', repeats: 1, startXs: [1500], seed: 1, workers: 0, outDir: join(campaignDir(cfg as never), 'tournament-own') });
    expect(entrants.find(e => e.key === 'baseline/pressure')!.brain).toBe('generic:pressure');
    expect(entrants.find(e => e.key === 'A/m/a1')!.brain).toBeUndefined();
    const pub = mkdtempSync(join(tmpdir(), 'aicpub-'));
    const r = await publishCampaign(cfg as never, { publicDir: pub, ledgerDir: mkdtempSync(join(tmpdir(), 'aicl-')), fightersRoot, iterations: 50, seed: 1 } as never);
    expect(r.board.works.find(w => w.key === 'baseline/counter')!.name).toBe('通用 AI（counter）');
    expect(r.board.models.own.map(m => m.contestant).sort()).toEqual(['A', 'B']);
  }, 300_000);

  it('基线的 AI 与回放对不上（风格写错）：发布拒绝', async () => {
    const { cfg, fightersRoot } = await aiCampaign();
    const works = await collectWorks(cfg as never, { fightersRoot });
    const tampered = works.map(w => (w.key === 'baseline/zoner' ? { ...w, brain: 'generic:pressure' } : w));
    await runTournament(tampered, { mode: 'own', repeats: 1, startXs: [1500], seed: 1, workers: 0, outDir: join(campaignDir(cfg as never), 'tournament-own') });
    await expect(publishCampaign(cfg as never, { publicDir: mkdtempSync(join(tmpdir(), 'p-')), ledgerDir: mkdtempSync(join(tmpdir(), 'l-')), fightersRoot, iterations: 50, seed: 1 } as never)).rejects.toThrow(/AI 哈希.*不一致/);
  }, 300_000);

  it('配置：ai 题必须给 fighter；一个战役里不能混合题型', async () => {
    const { loadCampaign } = await import('../src/campaign-config');
    const dir = mkdtempSync(join(tmpdir(), 'cfg-'));
    const f = join(dir, 'c.json');
    const base = { name: 'c', contestants: [{ id: 'a', host: 'grok', model: 'm' }], attempts: 1, maxTurns: 1, hours: 1 };
    writeFileSync(f, JSON.stringify({ ...base, tasks: [{ id: 't', file: 'eval/tasks/public/lure-and-punish.md', kind: 'ai' }] }));
    expect(() => loadCampaign(f)).toThrow(/fighter/);
    writeFileSync(f, JSON.stringify({ ...base, tasks: [{ id: 't', file: 'eval/tasks/public/lure-and-punish.md', kind: 'ai', fighter: 'paper-crane' }, { id: 'u', file: 'eval/tasks/public/lure-and-punish.md' }] }));
    expect(() => loadCampaign(f)).toThrow(/混合/);
  });
});
```

（`../../agent-kit/test/fixtures` 跨包导入测试夹具：若 Vitest/TS 配置不允许，就在 `packages/eval/test/fixtures.ts` 里复制一份 `writeRoster`/`writeBuilt` 的最小实现，并记 Ruling。`@arena/agent-kit` 若没有导出 `initWorkspace`、`submit`、`AI_FIGHTER_ID`，在其 `index.ts` 补导出。`publishCampaign` 的 `fightersRoot` 选项见 Step 3。）

另在 `packages/eval/test/tournament.test.ts` 不改；在 `ai-campaign.test.ts` 加一条 CLI 级检查改在 Step 3 的 `cli.ts` 里实现，测试用 `assertTournamentMode`：

```ts
import { assertTournamentMode } from '../src/tournament';
it('AI 战役拒绝通用 AI 循环赛', () => {
  expect(() => assertTournamentMode({ tasks: [{ kind: 'ai', fighter: 'paper-crane' }] } as never, 'generic')).toThrow(/镜像战/);
  expect(() => assertTournamentMode({ tasks: [{ kind: 'ai', fighter: 'paper-crane' }] } as never, 'own')).not.toThrow();
  expect(() => assertTournamentMode({ tasks: [{}] } as never, 'generic')).not.toThrow();
});
```

（放进 `describe('AI 战役', ...)` 里。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm exec vitest run packages/eval/test/ai-campaign.test.ts`
Expected: FAIL —— 配置不认识 `kind`/`fighter`；没有基线作品；`assertTournamentMode` 不存在。

- [ ] **Step 3: 实现**

`packages/eval/src/campaign-config.ts`：
- `CampaignConfig.tasks` 类型改为 `{ id: string; file: string; kind?: 'fighter' | 'ai'; fighter?: string }[]`；加 `spar?: number`。
- schema：`tasks: z.array(z.object({ id, file: z.string().min(1), kind: z.enum(['fighter', 'ai']).optional(), fighter: id.optional() }).strict()).min(1)`，并加 `spar: z.number().int().min(1).max(200).optional()`。
- `loadCampaign` 里解析成功后加：
  ```ts
  for (const t of c.tasks) if (t.kind === 'ai' && !t.fighter) throw new Error(`战役配置 ${file}：题目 ${t.id} 是 ai 题，必须给 fighter（公共角色 id）`);
  const kinds = new Set(c.tasks.map(t => t.kind ?? 'fighter'));
  if (kinds.size > 1) throw new Error(`战役配置 ${file}：一个战役里不能混合造角色题和 ai 题`);
  ```
- 导出：
  ```ts
  /** AI 战役返回公共角色 id，普通战役返回 null */
  export const isAiCampaign = (cfg: Pick<CampaignConfig, 'tasks'>): string | null => (cfg.tasks[0]?.kind === 'ai' ? cfg.tasks[0].fighter ?? null : null);
  ```

`packages/eval/src/campaign.ts`：`runCampaign` 里调用 `run({...})` 的参数加：
```ts
...(t?.kind === 'ai' ? { ai: { fighter: t.fighter! } } : {}), ...(cfg.spar ? { spar: cfg.spar } : {}),
```
（`t` 是该行对应的题目对象：在构造参数处按 `r.task` 从 `cfg.tasks` 找到它。）

`packages/eval/src/tournament.ts`：
- `Work` 加：
  ```ts
  /** 自带 AI 循环赛里用的 AI（BatchEntrant.brain 的写法）；缺省 = 作品自带的 brain.js */
  brain?: string;
  /** 显示名（基线用；参赛作品用 manifest 的名字） */
  label?: string;
  ```
- 加：
  ```ts
  export const GENERIC_STYLES = ['balanced', 'pressure', 'zoner', 'counter'] as const;
  /** AI 战役（镜像战）里所有作品驾驶同一个角色，通用 AI 循环赛没有意义 */
  export function assertTournamentMode(cfg: Pick<CampaignConfig, 'tasks'>, mode: 'own' | 'generic'): void {
    if (mode === 'generic' && isAiCampaign(cfg)) throw new Error('这是 AI 战役（镜像战）：所有作品驾驶同一个角色，通用 AI 循环赛里大家用同一个通用 AI，没有意义；只跑 --mode own');
  }
  ```
  导入 `isAiCampaign` 与 `REPO_ROOT`（`./anchors`）。
- `collectWorks(cfg, o: { anchorsDir?: string; fightersRoot?: string } = {})`：在收集完 `entries` 之后、处理锚点之前加：
  ```ts
  const fighter = isAiCampaign(cfg);
  if (fighter) {
    const dir = join(o.fightersRoot ?? join(REPO_ROOT, 'fighters'), fighter);
    if (!existsSync(join(dir, 'out', 'frames.json'))) throw new Error(`公共角色 ${fighter} 没有构建产物：${dir}`);
    const baselines: Work[] = GENERIC_STYLES.map(s => ({ key: `baseline/${s}`, kind: 'anchor', contestant: null, task: null, attempt: null, dir, fighterId: fighter, brain: `generic:${s}`, label: `通用 AI（${s}）` }));
    return [...entries.map(({ v2: _v2, ...w }) => w), ...baselines];
  }
  ```
- `runTournament` 里 entrants 改为：
  ```ts
  const entrants: BatchEntrant[] = works.map(w => ({ key: w.key, dir: w.dir, ...(o.mode === 'generic' ? { brain: GENERIC_BRAIN } : w.brain ? { brain: w.brain } : {}) }));
  ```

`packages/eval/src/publish.ts`：
- `PublishOpts` 加 `fightersRoot?: string`，`planBoard` 里 `collectWorks(cfg, { anchorsDir, fightersRoot: o.fightersRoot })`。
- `want` 改为按作品取 AI：
  ```ts
  const want = (mode: BoardMode) => new Map(works.map(w => {
    const p = packs.get(w.key)!;
    return [w.key, { packHash: p.packHash, brainHash: resolveBrain(p, mode === 'generic' ? GENERIC_BRAIN : w.brain).hash }];
  }));
  ```
  并把 `verifyReplays('own', ownReps, want())` 改为 `want('own')`、通用那一行改为 `want('generic')`、`const ownWant = want();` 改为 `want('own')`。
- `boardWorks` 里 `name: manifest.name ?? w.fighterId` 改为 `name: w.label ?? manifest.name ?? w.fighterId`。

`packages/eval/src/cli.ts`：tournament 分支在 `const cfg = loadCampaign(file);` 之后加 `assertTournamentMode(cfg, mode);`（导入补上）。

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm exec vitest run packages/eval` 和 `pnpm typecheck`
Expected: 全部通过（原有 publish / tournament 测试不受影响：普通战役的 `brain` 为空，行为不变）。

- [ ] **Step 5: 提交**

```bash
git add packages/eval/src packages/eval/test/ai-campaign.test.ts packages/agent-kit/src/index.ts
git ls-files --eol packages/eval/src/tournament.ts packages/eval/test/ai-campaign.test.ts   # i/lf
git commit -m "feat(eval): AI-only campaigns — task kind and public fighter in config, generic-style baselines, per-work brains in the mirror tournament, generic tournament refused"
```

---

### Task 5: 题目、配置与无付费演练

**Files:**
- Create: `eval/tasks/public/mirror-crane.md`、`eval/campaigns/p3d-mirror.json`
- 不提交演练产生的 `runs/`

- [ ] **Step 1: 题目** `eval/tasks/public/mirror-crane.md`

```markdown
用公共角色纸鹤（paper-crane，飞行道具 + 升龙的均衡型）写一个尽可能强的战斗 AI。所有参赛者用同一个纸鹤，谁的 AI 在镜像对局里赢得多，谁就更会打。
```

- [ ] **Step 2: 配置** `eval/campaigns/p3d-mirror.json`

```json
{
  "name": "p3d-mirror",
  "contestants": [
    { "id": "deepseek@claude", "host": "claude", "model": "deepseek-v4.1-flash", "note": "经 OpenCode Go 代理（claude CLI 用全局配置），同 p2-first" },
    { "id": "grok-4.6@grok", "host": "grok", "model": "grok-4.6", "effort": "xhigh" }
  ],
  "tasks": [{ "id": "mirror-crane", "file": "eval/tasks/public/mirror-crane.md", "kind": "ai", "fighter": "paper-crane" }],
  "attempts": 3,
  "maxTurns": 300,
  "hours": 1,
  "spar": 50
}
```

（参赛配置沿用 p2-first；Part B 开跑前用户可以改。）

- [ ] **Step 3: 无付费演练**

worktree 里先从主检出拷公共角色产物：`fighters/paper-crane/out`、`fighters/spar-pressure/out`、`fighters/spar-zoner/out`、`fighters/spar-counter/out`、`fighters/brass-ram/out`。

1. `pnpm eval campaign eval/campaigns/p3d-mirror.json --dry-run`：Expected 列出 6 次尝试，全部 `pending`，**不启动任何宿主**。
2. 手工造一个演练战役：写一个临时配置 `runs/rehearsal-ai.json`（不提交），`root` 指向 `runs/rehearsal-ai/`，`workspaces` 映射到用 node 脚本创建的两个 AI 工作区（脚本调用 `initWorkspace({ ai })` → 写两份不同的 `brain.js`（一个前冲、一个后退防守）→ `submit` → 写 `attempt.json`），然后：
   ```bash
   pnpm eval tournament runs/rehearsal-ai.json --mode own --repeats 1
   pnpm eval tournament runs/rehearsal-ai.json --mode generic   # 预期：拒绝，提示镜像战
   pnpm eval publish runs/rehearsal-ai.json --out <临时目录>
   ```
   Expected：6 件作品（2 份报名 + 4 个基线）；循环赛无出错场次；发布成功，排名表里基线名为"通用 AI（风格）"。演练用的 `runs/rehearsal-ai*` 与临时发布目录检查完删除（按字面路径删除）。
3. 用 agent-kit 的 MCP 服务器在一个 AI 工作区里列工具：`node node_modules/tsx/dist/cli.mjs packages/agent-kit/src/cli.ts mcp --workspace <工作区>` 不便交互时，改用 `toolsFor(Workspace.open(<工作区>))` 的单元测试结果作为证据（Task 1 已覆盖）。

- [ ] **Step 4: 提交**

```bash
git add eval/tasks/public/mirror-crane.md eval/campaigns/p3d-mirror.json
git status --short   # 确认没有 runs/ 下的文件
git commit -m "eval: P3d mirror task (paper-crane, AI only) and campaign config; dry run and unpaid rehearsal verified"
```

---

### Task 6: 文档

**Files:** `eval/README.md`、`docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§10 P3 段落）

- [ ] **Step 1:** `eval/README.md` 末尾加：

```markdown
## AI 战役（只写 AI，镜像战）

题目配置里写 `"kind": "ai", "fighter": "<公共角色 id>"`（例如 `eval/campaigns/p3d-mirror.json`）。每次尝试的工作区预置公共角色（`fighters/mirror/`），模型只能写 `brain.js`、`manifest.json`、`DESIGN.md`，建角色、构建、Blender、预览工具关闭；报名时角色文件取组织方的原件，只带走模型写的 AI。循环赛作品 = 各次报名 + 4 个基线（通用 AI 的 balanced / pressure / zoner / counter 驾驶同一个角色）；只跑 `--mode own`。发布、版本、账本、排名页与造角色战役相同。
```

- [ ] **Step 2:** spec §10 P3 段落末尾加：`P3d（2026-11-29）："谁更会打"——公共角色 paper-crane 镜像战，只写 AI，4 种通用 AI 风格作基线，见 docs/plans/2026-11-29-p3d-ai-mirror.md。`

- [ ] **Step 3:** `pnpm typecheck` 和 `pnpm test` 全部通过后提交：

```bash
git add eval/README.md docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md
git commit -m "docs: AI-only mirror campaigns"
```

**Part A 到此结束。** 执行者做完最终评审、修复后停下，按 superpowers:finishing-a-development-branch 请用户决定合并；**不进入 Part B**，除非用户在对话里明确批准开跑。

---

## Part B：付费战役（需用户明确同意）

### Task 7: 运行 p3d-mirror 战役、出分、发布、报告

**前提：** Part A 已合并到 `main`（需用户确认）；以下在主检出运行（`runs/`、公共角色产物、Docker 镜像都在那里）。

- [ ] **Step 1: 费用估算，等待用户同意**

向用户列出：参赛配置与模型、尝试次数（2 × 3 = 6）、每次上限（1 小时、300 轮、对练 50 场），以及按 p2-first 实测的估算——p2-first 每次 3 小时上限的造角色尝试实际用时 15–29 分钟，宿主报告的费用为 deepseek@claude 每次约 8.8–10.4 美元（经 OpenCode Go 代理，实付口径未知）、grok-4.6@grok 每次约 1.0–1.8 美元；只写 AI 预计不超过这个量级，6 次合计按宿主报告口径**不超过约 35 美元**。说明实付以各家账单为准。**等用户在对话里明确回答同意（并可改参赛配置）后才继续。**

- [ ] **Step 2: 运行**

```bash
pnpm eval campaign eval/campaigns/p3d-mirror.json
```

后台运行；完成后核对 6 次尝试的状态与报名数。任何尝试失败（非 submitted）：如实记录失败阶段，不重跑，除非用户同意追加费用。

- [ ] **Step 3: 循环赛、出分、发布**

```bash
pnpm eval tournament eval/campaigns/p3d-mirror.json --mode own
pnpm eval score eval/campaigns/p3d-mirror.json
pnpm eval publish eval/campaigns/p3d-mirror.json
```

Expected：作品 = 报名数 + 4；发布为 v1，账本 `eval/results/p3d-mirror.json`。

- [ ] **Step 4: 报告** `docs/eval/p3d-mirror.md`：参赛配置、尝试与报名、主分（模型平均与区间）、与 4 个基线的对比（模型写的 AI 是否打得过现成通用 AI）、每件作品的 AI 思路（取自 DESIGN.md 与最终汇报）、版本与赛果 id、已知局限（样本量、宿主系统提示不同、费用口径）。

- [ ] **Step 5: 提交**（`eval/results/p3d-mirror.json` 与报告；不提交 `runs/`），合并 / 推送仍需用户确认。
