# P2a Agent 接入（agent-kit）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> ## ⛔ 停止条件（执行方必须遵守）
>
> - **STOP-A（必停）**：Task 7 准备好验收工作区后**立即停止**，向用户汇报怎么启动验收、用哪个提示词。**不要自己启动任何付费模型去跑验收**，也不要替用户选模型。Task 8 只能在用户说"验收跑完了"之后执行。
> - **STOP-B**：任何一步装依赖失败（网络、版本冲突），停下汇报，不要换成别的库或手写 MCP 协议。
> - 任何时候都**不要**：合并到 `main`、推送、修改 `packages/sim` / `packages/spec/src/balance.ts` / `REACTION_DELAY`、提交 `docs/project-memory/README.md` 或 `docs/project-memory/P0B_BAKE.md`（另一个会话的文件）。

**Goal:** 新建 `packages/agent-kit`，把现有能力包成一组 agent 工具（MCP 服务 + 同名 CLI），带限额、调用日志和本机报名重建，配一份 `SKILL.md`；再准备一个从零做角色的验收工作区，由用户安排模型实跑。

**Architecture:** 所有工具定义在一张表里（`tools.ts`），CLI 和 MCP 服务共用这张表，各自只做参数解析和输出格式。每次 agent 尝试对应一个**工作区**目录：`fighters/<id>/` 放 agent 的角色，`.arena/state.json` 记限额与报名，`.arena/log.jsonl` 记每一次工具调用，`runs/` 放对练记录。陪练与示例角色从仓库的 `fighters/` 只读加载。

**Tech Stack:** TypeScript（tsx 运行），Vitest 3，`@modelcontextprotocol/sdk` ~1.32.2，zod ^3.25，已有的 `@arena/bake`（`buildFighter`）、`@arena/harness`（`loadPack`、`runBrainMatch`）、`@arena/spec`（`validateFighter`、`validateFx`、`validateManifest`、`movesFileSchema`、`makeTestPack`）。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§8.1 MCP 工具、§8.3 限额、§8.5 防作弊、§10 分期）

## 范围裁定（写计划时定的，执行方不要改）

- **本期做**：`arena_get_spec`、`arena_list_roster`、`arena_scaffold_fighter`、`arena_validate`、`arena_build`、`arena_spar`、`arena_submit`，外加 `arena_status`（查限额，spec 没列，属于本期扩展）。
- **挪到 P2b**：`blender_exec`、`blender_view`、`arena_render_preview`。本期 agent 只能手写 `build.py`，靠 `arena_build` 的报告和对练战报迭代。`preview` 限额（40）照样记在 `state.json` 里，本期没有工具消耗它。
- **挪到 P2c**：断网 Docker。本期 `arena_submit` 的"组织方重建"是在工作区里另拷一份干净目录重建。
- **挪到 P2d**：统一 agent 循环、题目集、评分与排名页。

## Global Constraints

- Node ≥ 24，pnpm 11，`"type": "module"`；新包命名 `@arena/agent-kit`，`exports` 指向 `./src/index.ts`（与其他包一致）。
- 面向 agent 和用户的文字一律简体中文；工具名、字段名用英文。
- 限额初值（spec §8.3）："对练 50 场、预览 40 次、`arena_build` 30 次、墙钟时间 3 小时"。
- 报名后由组织方重建、烘焙、校验，并计算哈希；角色包中只允许出现协议规定的文件（spec §8.5）。本期允许的文件：`build.py`、`moves.json`、`fx.json`、`manifest.json`、`brain.js`、`DESIGN.md`，外加构建产物目录 `out/`（报名时忽略）。
- 需要 Blender 的测试放在 `packages/agent-kit/test/integration/`，只由 `pnpm test:blender` 运行；`pnpm test` 不能依赖 Blender，也不能依赖仓库里的 `fighters/*/out/`（它们被 git 忽略）。
- 编辑已有文件时保留原换行符（Windows 上用 Python 写文件必须 `newline=''`）。
- MCP 模式下 stdout 只能输出 JSON-RPC；任何日志都走 stderr。

## Review Focus

1. **MCP 的 stdout 被污染**：工具执行期间任何库调用 `console.log` 都会破坏 JSON-RPC。`mcp` 模式在启动前把 `console.log` / `console.info` 重定向到 stderr；Task 5 的 stdio 测试要通过真实子进程**调用一个工具**，不能只列工具。
2. **限额不足时的部分扣费**：`arena_spar` 的 `n` 大于剩余场次、或墙钟已超时，整次调用拒绝，`used` 不变。Task 1 / Task 3 有测试。
3. **角色 id 的路径穿越与冲突**：`../x`、`A`、空串、`spar-zoner`（与陪练同名）都要拒绝，且不在工作区外创建任何东西。Task 1 有测试。
4. **构建过期**：构建后又改了 `moves.json` / `build.py` / `fx.json`，`arena_validate` 要报 `stale: true`，`arena_spar` 要拒绝并提示先重新构建。Task 2 / Task 3 有测试。
5. **报名的边界**：多余文件（`notes.txt`、子目录）要拒绝并列出；重建失败不能标记为已报名；第二次报名要拒绝。Task 4 有测试。

---

## 文件结构

```
packages/agent-kit/
  package.json
  SKILL.md                    # agent 读的工作流程说明（Task 6）
  template/                   # arena_scaffold_fighter 的模板（Task 2）
    build.py  moves.json  manifest.json  DESIGN.md
  src/
    index.ts                  # 统一导出
    errors.ts                 # KitError
    workspace.ts              # 工作区：state.json、限额、日志、id 校验（Task 1）
    roster.ts                 # 陪练与示例角色（Task 1）
    spec-sections.ts          # arena_get_spec 的分节（Task 1）
    scaffold.ts               # Task 2
    check.ts                  # arena_validate（Task 2）
    build.ts                  # arena_build（Task 3）
    spar.ts                   # arena_spar（Task 3）
    submit.ts                 # arena_submit（Task 4）
    tools.ts                  # 工具表 + callTool（Task 5）
    mcp.ts                    # MCP 服务（Task 5）
    cli.ts                    # 同名 CLI（Task 5）
  test/
    fixtures.ts               # 临时工作区、合成角色、假构建器
    workspace.test.ts  roster.test.ts  spec-sections.test.ts
    scaffold.test.ts  check.test.ts  build.test.ts  spar.test.ts  submit.test.ts
    tools.test.ts  mcp.test.ts  skill.test.ts
    integration/agent-flow.test.ts   # 需要 Blender：scaffold → build → spar → submit
```

---

### Task 1: 包骨架、工作区、陪练名单、规范分节

**Files:**
- Create: `packages/agent-kit/package.json`、`src/index.ts`、`src/errors.ts`、`src/workspace.ts`、`src/roster.ts`、`src/spec-sections.ts`、`test/fixtures.ts`、`test/workspace.test.ts`、`test/roster.test.ts`、`test/spec-sections.test.ts`
- Modify: 根 `package.json`（加脚本 `"agent": "tsx packages/agent-kit/src/cli.ts"`）

**Interfaces:**
- Produces:
  - `class KitError extends Error { code: KitCode }`，`type KitCode = 'bad_input' | 'not_found' | 'quota' | 'not_built' | 'build_failed' | 'submitted' | 'env'`
  - `interface Limits { spar: number; preview: number; build: number; wallMs: number }`；`DEFAULT_LIMITS: Limits = { spar: 50, preview: 40, build: 30, wallMs: 3 * 3_600_000 }`
  - `interface WsState { version: 1; createdAt: number; limits: Limits; used: { spar: number; preview: number; build: number }; submitted: Submission | null }`（`Submission` 在 Task 4 定义；本任务先在 `workspace.ts` 里声明 `export interface Submission { id: string; hash: string; at: number; [k: string]: unknown }`，Task 4 再补全字段）
  - `initWorkspace(dir: string, o?: { limits?: Partial<Limits>; now?: number }): Workspace`
  - `class Workspace { root; static open(dir: string, now?: () => number): Workspace; state(): WsState; save(s: WsState): void; fighterDir(id: string, o?: { mustExist?: boolean }): string; charge(kind: 'spar' | 'preview' | 'build', n: number): void; refund(kind, n): void; log(e: { tool: string; args: unknown; ok: boolean; summary: string }): void; status(): WsStatus }`
  - `interface WsStatus { elapsedMs: number; remainingMs: number; limits: Limits; used: WsState['used']; remaining: { spar: number; preview: number; build: number }; submitted: Submission | null }`
  - `ROSTER: { id: string; role: 'sparring' | 'example'; style: string }[]`；`listRoster(fightersRoot: string): RosterEntry[]`；`interface RosterEntry { id; role; style; name: string; summary: string; built: boolean; cost: { total: number; budget: number } | null }`；`rosterDir(fightersRoot: string, id: string): string`（未知 id 抛 `not_found`）
  - `SPEC_SECTIONS: { id: string; title: string }[]`；`getSpec(repoRoot: string, section?: string): { sections: { id: string; title: string }[] } | { id: string; title: string; text: string }`
  - 测试夹具（`test/fixtures.ts`）：`tmpWs(o?)`、`writeRoster(root)`、`writeBuilt(dir, o?)`、`fakeBuilder`（见 Step 1）

- [ ] **Step 1: 建包与测试夹具**

`packages/agent-kit/package.json`：

```json
{
  "name": "@arena/agent-kit",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./src/index.ts" },
  "dependencies": {
    "@arena/ai-runtime": "workspace:*",
    "@arena/bake": "workspace:*",
    "@arena/blender-kit": "workspace:*",
    "@arena/harness": "workspace:*",
    "@arena/spec": "workspace:*"
  }
}
```

Run: `pnpm install`（让 workspace 链接生效）
Expected: 成功；失败 → **STOP-B**。

`packages/agent-kit/test/fixtures.ts`：

```ts
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeTestPack } from '@arena/spec/testing';
import type { BuildReport } from '@arena/bake';
import { initWorkspace, type Limits, type Workspace } from '../src/workspace';
import { ROSTER } from '../src/roster';

/** 写一个"已构建"的合成角色：moves.json + build.py + out/frames.json + out/report.json */
export function writeBuilt(dir: string, o: { brain?: string; manifest?: unknown; ok?: boolean } = {}): string {
  mkdirSync(join(dir, 'out'), { recursive: true });
  const { moves, frames } = makeTestPack();
  writeFileSync(join(dir, 'moves.json'), JSON.stringify(moves));
  writeFileSync(join(dir, 'build.py'), '# 合成角色\n');
  writeFileSync(join(dir, 'out', 'frames.json'), JSON.stringify(frames));
  const report = { ok: o.ok ?? true, errors: [], validation: { total: 300, budget: 1000, costs: {} }, defaults: [], defaultBody: false, outDir: join(dir, 'out') };
  writeFileSync(join(dir, 'out', 'report.json'), JSON.stringify(report));
  if (o.brain !== undefined) writeFileSync(join(dir, 'brain.js'), o.brain);
  if (o.manifest !== undefined) writeFileSync(join(dir, 'manifest.json'), JSON.stringify(o.manifest));
  return dir;
}

/** 在 root/fighters 下写出 ROSTER 里全部 5 个角色（合成帧表，带 DESIGN.md） */
export function writeRoster(root: string): string {
  const fr = join(root, 'fighters');
  for (const r of ROSTER) {
    const d = writeBuilt(join(fr, r.id));
    writeFileSync(join(d, 'DESIGN.md'), `# ${r.id} 测试角色\n\n${r.style}的合成测试角色。\n`);
  }
  return fr;
}

/** 假构建器：不启动 Blender，把合成帧表写进 outDir */
export const fakeBuilder = async (dir: string, opts: { outDir?: string } = {}): Promise<BuildReport> => {
  const outDir = opts.outDir ?? join(dir, 'out');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'frames.json'), JSON.stringify(makeTestPack().frames));
  const r: BuildReport = { ok: true, errors: [], validation: { total: 300, budget: 1000, costs: {} } as BuildReport['validation'], defaults: [], defaultBody: true, outDir };
  writeFileSync(join(outDir, 'report.json'), JSON.stringify(r));
  return r;
};

export function tmpWs(o: { limits?: Partial<Limits>; now?: number } = {}): { root: string; ws: Workspace; fightersRoot: string } {
  const root = mkdtempSync(join(tmpdir(), 'agent-kit-'));
  const fightersRoot = writeRoster(join(root, 'repo'));
  const ws = initWorkspace(join(root, 'ws'), o);
  return { root, ws, fightersRoot };
}
```

（`BuildReport` 从 `@arena/bake` 导出；若 `validation` 的类型字段对不上，按 `ValidationReport` 的真实字段补齐，不要用 `any`。）

- [ ] **Step 2: 写工作区的失败测试**

`packages/agent-kit/test/workspace.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { initWorkspace, Workspace, DEFAULT_LIMITS } from '../src/workspace';
import { KitError } from '../src/errors';
import { tmpWs } from './fixtures';

const code = (f: () => unknown) => { try { f(); } catch (e) { return (e as KitError).code; } return null; };

describe('工作区', () => {
  it('初始化写出 state.json，限额为 spec 初值', () => {
    const { ws } = tmpWs({ now: 1000 });
    const s = ws.state();
    expect(s.limits).toEqual(DEFAULT_LIMITS);
    expect(s.used).toEqual({ spar: 0, preview: 0, build: 0 });
    expect(s.createdAt).toBe(1000);
    expect(s.submitted).toBeNull();
    expect(existsSync(join(ws.root, '.arena', 'state.json'))).toBe(true);
  });

  it('同一目录不能初始化两次；没初始化的目录不能打开', () => {
    const { ws, root } = tmpWs();
    expect(code(() => initWorkspace(ws.root))).toBe('bad_input');
    expect(code(() => Workspace.open(join(root, 'nope')))).toBe('not_found');
  });

  it('扣费：不足时整次拒绝、不扣；refund 退回', () => {
    const { ws } = tmpWs({ limits: { spar: 5 } });
    ws.charge('spar', 3);
    expect(code(() => ws.charge('spar', 3))).toBe('quota');
    expect(ws.state().used.spar).toBe(3);
    ws.refund('spar', 1);
    expect(ws.status().remaining.spar).toBe(3);
  });

  it('墙钟超时后任何扣费都拒绝', () => {
    let t = 0;
    const { ws } = tmpWs({ now: 0, limits: { wallMs: 100 } });
    const w = Workspace.open(ws.root, () => t);
    t = 101;
    expect(code(() => w.charge('build', 1))).toBe('quota');
    expect(w.status().remainingMs).toBe(0);
  });

  it('角色 id：非法或与陪练同名都拒绝，不在工作区外建目录', () => {
    const { ws } = tmpWs();
    for (const bad of ['../x', 'A', '', 'a', 'x/y', 'spar-zoner', 'paper-crane', 'a'.repeat(33)]) {
      expect(code(() => ws.fighterDir(bad)), bad).toBe('bad_input');
    }
    expect(ws.fighterDir('my-fighter')).toBe(join(ws.root, 'fighters', 'my-fighter'));
    expect(code(() => ws.fighterDir('ghost', { mustExist: true }))).toBe('not_found');
  });

  it('日志按行追加 JSON，带时间', () => {
    const { ws } = tmpWs();
    ws.log({ tool: 'arena_status', args: {}, ok: true, summary: 'x' });
    ws.log({ tool: 'arena_build', args: { id: 'a' }, ok: false, summary: 'y' });
    const lines = readFileSync(join(ws.root, '.arena', 'log.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
    expect(lines.map(l => l.tool)).toEqual(['arena_status', 'arena_build']);
    expect(typeof lines[0].t).toBe('number');
  });
});
```

- [ ] **Step 3: 写陪练名单与规范分节的失败测试**

`packages/agent-kit/test/roster.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { listRoster, rosterDir, ROSTER } from '../src/roster';
import { tmpWs } from './fixtures';

describe('陪练与示例角色', () => {
  it('列出 3 个陪练 + 2 个示例，带名字、简介、是否已构建、成本', () => {
    const { fightersRoot } = tmpWs();
    const r = listRoster(fightersRoot);
    expect(r.map(x => x.id)).toEqual(ROSTER.map(x => x.id));
    expect(r.filter(x => x.role === 'sparring').map(x => x.id)).toEqual(['spar-pressure', 'spar-zoner', 'spar-counter']);
    for (const x of r) {
      expect(x.built).toBe(true);
      expect(x.cost).toEqual({ total: 300, budget: 1000 });
      expect(x.summary.length).toBeGreaterThan(0);
      expect(x.summary.length).toBeLessThanOrEqual(200);
    }
  });
  it('未知 id 抛 not_found', () => {
    const { fightersRoot } = tmpWs();
    expect(() => rosterDir(fightersRoot, 'nobody')).toThrow(/nobody/);
  });
});
```

`packages/agent-kit/test/spec-sections.test.ts`（读仓库里真实的 spec，所以用仓库根）：

```ts
import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { getSpec, SPEC_SECTIONS } from '../src/spec-sections';

const REPO = resolve(import.meta.dirname, '../../..');
const text = (id: string) => (getSpec(REPO, id) as { text: string }).text;

describe('arena_get_spec 分节', () => {
  it('不给分节时返回目录', () => {
    const r = getSpec(REPO) as { sections: { id: string }[] };
    expect(r.sections.map(s => s.id)).toEqual(SPEC_SECTIONS.map(s => s.id));
  });
  it('每个分节都非空', () => {
    for (const s of SPEC_SECTIONS) expect(text(s.id).length, s.id).toBeGreaterThan(200);
  });
  it('rules 取自 spec §3，不越界到 §4', () => {
    const t = text('rules');
    expect(t).toContain('3.1');
    expect(t).not.toContain('## 4.');
  });
  it('skeleton 列出全部 26 根骨骼和坐标约定', () => {
    const t = text('skeleton');
    for (const b of ['pelvis', 'hand_R', 'foot_L']) expect(t).toContain(b);
    expect(t).toContain('+X');
  });
  it('kit 列出公开函数和文档字符串，不含下划线开头的内部函数', () => {
    const t = text('kit');
    for (const f of ['add_part', 'make_action', 'pose_with', 'material', 'set_weapon_tip']) expect(t).toContain(f);
    expect(t).not.toMatch(/\b_shape\b/);
  });
  it('balance 带当前生效版本和预算', () => {
    expect(text('balance')).toMatch(/bal-0[\s\S]*1000/);
  });
  it('examples 带示例角色的 build.py 和 moves.json', () => {
    const t = text('examples');
    expect(t).toContain('kit.make_action');
    expect(t).toContain('"moves"');
  });
  it('未知分节抛 not_found', () => {
    expect(() => getSpec(REPO, 'nope')).toThrow(/nope/);
  });
});
```

- [ ] **Step 4: 运行，确认失败**

Run: `pnpm vitest run packages/agent-kit/test`
Expected: FAIL（模块不存在）。

- [ ] **Step 5: 实现**

`src/errors.ts`：

```ts
export type KitCode = 'bad_input' | 'not_found' | 'quota' | 'not_built' | 'build_failed' | 'submitted' | 'env';
export class KitError extends Error {
  constructor(readonly code: KitCode, message: string) { super(message); this.name = 'KitError'; }
}
```

`src/workspace.ts`：

```ts
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { KitError } from './errors';
import { ROSTER } from './roster';

export interface Limits { spar: number; preview: number; build: number; wallMs: number }
export const DEFAULT_LIMITS: Limits = { spar: 50, preview: 40, build: 30, wallMs: 3 * 3_600_000 };
export interface Submission { id: string; hash: string; at: number; [k: string]: unknown }
type Kind = 'spar' | 'preview' | 'build';
export interface WsState { version: 1; createdAt: number; limits: Limits; used: Record<Kind, number>; submitted: Submission | null }
export interface WsStatus { elapsedMs: number; remainingMs: number; limits: Limits; used: Record<Kind, number>; remaining: Record<Kind, number>; submitted: Submission | null }

const ID = /^[a-z][a-z0-9-]{1,31}$/;
const statePath = (root: string) => join(root, '.arena', 'state.json');

export function initWorkspace(dir: string, o: { limits?: Partial<Limits>; now?: number } = {}): Workspace {
  const root = resolve(dir);
  if (existsSync(statePath(root))) throw new KitError('bad_input', `工作区已经初始化过：${root}`);
  mkdirSync(join(root, '.arena'), { recursive: true });
  mkdirSync(join(root, 'fighters'), { recursive: true });
  const s: WsState = { version: 1, createdAt: o.now ?? Date.now(), limits: { ...DEFAULT_LIMITS, ...o.limits }, used: { spar: 0, preview: 0, build: 0 }, submitted: null };
  writeFileSync(statePath(root), JSON.stringify(s, null, 2));
  return new Workspace(root);
}

export class Workspace {
  constructor(readonly root: string, private readonly now: () => number = Date.now) {}

  static open(dir: string, now?: () => number): Workspace {
    const root = resolve(dir);
    if (!existsSync(statePath(root))) throw new KitError('not_found', `不是工作区（缺少 .arena/state.json）：${root}。先运行 pnpm agent init <目录>`);
    return new Workspace(root, now);
  }

  state(): WsState { return JSON.parse(readFileSync(statePath(this.root), 'utf8')) as WsState; }
  save(s: WsState): void { writeFileSync(statePath(this.root), JSON.stringify(s, null, 2)); }

  fighterDir(id: string, o: { mustExist?: boolean } = {}): string {
    if (!ID.test(id)) throw new KitError('bad_input', `角色 id "${id}" 不合法：只能用小写字母开头、2–32 个字符的小写字母、数字和连字符`);
    if (ROSTER.some(r => r.id === id)) throw new KitError('bad_input', `角色 id "${id}" 与陪练或示例角色重名`);
    const d = join(this.root, 'fighters', id);
    if (o.mustExist && !existsSync(d)) throw new KitError('not_found', `没有角色 ${id}：先用 arena_scaffold_fighter 创建`);
    return d;
  }

  status(): WsStatus {
    const s = this.state();
    const elapsedMs = Math.max(0, this.now() - s.createdAt);
    const remaining = { spar: s.limits.spar - s.used.spar, preview: s.limits.preview - s.used.preview, build: s.limits.build - s.used.build };
    return { elapsedMs, remainingMs: Math.max(0, s.limits.wallMs - elapsedMs), limits: s.limits, used: s.used, remaining, submitted: s.submitted };
  }

  charge(kind: Kind, n: number): void {
    const st = this.status();
    if (st.remainingMs <= 0) throw new KitError('quota', `已超过墙钟时间（${Math.round(st.limits.wallMs / 60000)} 分钟）`);
    if (st.remaining[kind] < n) throw new KitError('quota', `${kind} 限额不足：本次需要 ${n}，剩余 ${st.remaining[kind]}`);
    const s = this.state();
    s.used[kind] += n;
    this.save(s);
  }

  refund(kind: Kind, n: number): void {
    const s = this.state();
    s.used[kind] = Math.max(0, s.used[kind] - n);
    this.save(s);
  }

  log(e: { tool: string; args: unknown; ok: boolean; summary: string }): void {
    appendFileSync(join(this.root, '.arena', 'log.jsonl'), JSON.stringify({ t: this.now(), ...e }) + '\n');
  }
}
```

`src/roster.ts`：

```ts
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KitError } from './errors';

export const ROSTER = [
  { id: 'spar-pressure', role: 'sparring', style: '压制型' },
  { id: 'spar-zoner', role: 'sparring', style: '控距型' },
  { id: 'spar-counter', role: 'sparring', style: '防反型' },
  { id: 'paper-crane', role: 'example', style: '均衡型（飞行道具 + 升龙）' },
  { id: 'brass-ram', role: 'example', style: '突进压制型' },
] as const satisfies readonly { id: string; role: 'sparring' | 'example'; style: string }[];

export interface RosterEntry { id: string; role: 'sparring' | 'example'; style: string; name: string; summary: string; built: boolean; cost: { total: number; budget: number } | null }

export function rosterDir(fightersRoot: string, id: string): string {
  if (!ROSTER.some(r => r.id === id)) throw new KitError('not_found', `没有陪练或示例角色 ${id}；可选：${ROSTER.map(r => r.id).join('、')}`);
  return join(fightersRoot, id);
}

const readJson = (p: string): any => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);

export function listRoster(fightersRoot: string): RosterEntry[] {
  return ROSTER.map(r => {
    const d = join(fightersRoot, r.id);
    const design = existsSync(join(d, 'DESIGN.md')) ? readFileSync(join(d, 'DESIGN.md'), 'utf8') : '';
    const lines = design.split(/\r?\n/).map(l => l.trim());
    const heading = lines.find(l => l.startsWith('# '))?.slice(2) ?? r.id;
    const para = lines.find(l => l && !l.startsWith('#')) ?? r.style;
    const manifest = readJson(join(d, 'manifest.json'));
    const report = readJson(join(d, 'out', 'report.json'));
    return {
      ...r, name: manifest?.name ?? heading, summary: para.slice(0, 200),
      built: existsSync(join(d, 'out', 'frames.json')),
      cost: report?.validation ? { total: report.validation.total, budget: report.validation.budget } : null,
    };
  });
}
```

`src/spec-sections.ts`：

```ts
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACTIVE_BALANCE } from '@arena/spec';
import { KitError } from './errors';

const SPEC = 'docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md';

type Source = { headings: string[] } | { gen: (repo: string) => string };
const DEFS: { id: string; title: string; src: Source }[] = [
  { id: 'rules', title: '擂台规则：时间与坐标、输入、公共动作、帧结构与判定、防御、命中、能量槽', src: { headings: ['## 3.'] } },
  { id: 'pack', title: '角色包：目录结构、moves.json 与动画的约定、烘焙、机制积木', src: { headings: ['### 4.1', '### 4.2', '### 4.3', '### 4.4'] } },
  { id: 'blender', title: '外形与动作（Blender）的要求', src: { headings: ['### 4.5'] } },
  { id: 'fx', title: '特效 fx.json', src: { headings: ['### 4.6'] } },
  { id: 'validator', title: '校验器的输出格式', src: { headings: ['### 4.7'] } },
  { id: 'balance', title: '平衡：最小帧数公式、预算、当前生效的平衡版本', src: { gen: repo => extract(spec(repo), '## 5.') + '\n\n## 当前生效的平衡版本\n\n```json\n' + JSON.stringify({ version: ACTIVE_BALANCE.version, budget: ACTIVE_BALANCE.limits.budget, limits: ACTIVE_BALANCE.limits, cost: ACTIVE_BALANCE.cost }, null, 2) + '\n```' } },
  { id: 'ai', title: '战斗 AI（brain.js）：接口、观测、沙箱与预算、策略旋钮', src: { headings: ['## 6.'] } },
  { id: 'skeleton', title: '标准骨架：26 根骨骼、父子关系、坐标约定', src: { gen: skeleton } },
  { id: 'kit', title: 'arena_kit（build.py 里的 kit）的公开函数', src: { gen: kitApi } },
  { id: 'examples', title: '示例角色 paper-crane 的全部源文件', src: { gen: examples } },
];
export const SPEC_SECTIONS = DEFS.map(({ id, title }) => ({ id, title }));

const spec = (repo: string) => readFileSync(join(repo, SPEC), 'utf8');

/** 取出以 heading 开头的那一节，直到同级或更高级的下一个标题 */
export function extract(md: string, heading: string): string {
  const lines = md.split(/\r?\n/);
  const level = heading.indexOf(' ');
  const start = lines.findIndex(l => l.startsWith(heading));
  if (start < 0) throw new Error(`spec 里找不到标题 ${heading}`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const m = /^(#+) /.exec(lines[i]!);
    if (m && m[1]!.length <= level) { end = i; break; }
  }
  return lines.slice(start, end).join('\n').trim();
}

function skeleton(repo: string): string {
  const s = JSON.parse(readFileSync(join(repo, 'packages/blender-kit/skeleton.json'), 'utf8')) as { id: string; units: string; up: string; forward: string; left: string; bones: { name: string; parent: string | null; head: number[]; tail: number[] }[] };
  const rows = s.bones.map(b => `| ${b.name} | ${b.parent ?? '—'} | ${b.head.join(', ')} | ${b.tail.join(', ')} |`);
  return [`骨架 ${s.id}，单位 ${s.units}；上 ${s.up}，前 ${s.forward}，左 ${s.left}。骨架是锁定的：不能增删骨骼、不能改骨骼位置。`, '', '| 骨骼 | 父骨骼 | 头部 | 尾部 |', '|---|---|---|---|', ...rows].join('\n');
}

function kitApi(repo: string): string {
  const dir = join(repo, 'packages/blender-kit/arena_kit');
  const out: string[] = ['在 build.py 里直接用全局变量 `kit`（就是 arena_kit），不需要 import。', ''];
  const init = readFileSync(join(dir, '__init__.py'), 'utf8');
  out.push('公开名字：', '```', ...init.split(/\r?\n/).filter(l => l.startsWith('from .')), '```', '');
  for (const f of readdirSync(dir).filter(f => f.endsWith('.py') && f !== '__init__.py' && f !== 'state.py').sort()) {
    const src = readFileSync(join(dir, f), 'utf8');
    for (const m of src.matchAll(/^def ([a-z]\w*)\(([\s\S]*?)\):\s*\r?\n\s+"""([\s\S]*?)"""/gm)) {
      out.push(`### kit.${m[1]}(${m[2]!.replace(/\s+/g, ' ').trim()})`, '', m[3]!.trim(), '');
    }
  }
  return out.join('\n');
}

function examples(repo: string): string {
  const d = join(repo, 'fighters/paper-crane');
  return ['DESIGN.md', 'moves.json', 'build.py', 'fx.json']
    .map(f => `## paper-crane/${f}\n\n\`\`\`${f.endsWith('.py') ? 'python' : f.endsWith('.json') ? 'json' : 'markdown'}\n${readFileSync(join(d, f), 'utf8').trim()}\n\`\`\``)
    .join('\n\n');
}

export function getSpec(repoRoot: string, section?: string): { sections: { id: string; title: string }[] } | { id: string; title: string; text: string } {
  if (section === undefined || section === '') return { sections: SPEC_SECTIONS };
  const d = DEFS.find(x => x.id === section);
  if (!d) throw new KitError('not_found', `没有分节 ${section}；可选：${DEFS.map(x => x.id).join('、')}`);
  const text = 'headings' in d.src ? d.src.headings.map(h => extract(spec(repoRoot), h)).join('\n\n') : d.src.gen(repoRoot);
  return { id: d.id, title: d.title, text };
}
```

`src/index.ts`：

```ts
export * from './errors';
export * from './workspace';
export * from './roster';
export * from './spec-sections';
```

根 `package.json` 的 `scripts` 加 `"agent": "tsx packages/agent-kit/src/cli.ts"`（`cli.ts` 在 Task 5 写）。

- [ ] **Step 6: 运行，确认通过；提交**

Run: `pnpm vitest run packages/agent-kit/test && pnpm typecheck`
Expected: PASS。（预算在 `ACTIVE_BALANCE.limits.budget`；如果 `cost` 字段名不同，按 `packages/spec/src/balance.ts` 里 `BalanceParams` 的真实字段改，记一条 Ruling。）

```bash
git add package.json pnpm-lock.yaml packages/agent-kit
git commit -m "feat(agent-kit): workspace with quotas and call log, roster listing, spec sections for arena_get_spec

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: 脚手架与校验（`arena_scaffold_fighter`、`arena_validate`）

**Files:**
- Create: `packages/agent-kit/template/build.py`、`template/moves.json`、`template/manifest.json`、`template/DESIGN.md`、`src/scaffold.ts`、`src/check.ts`、`test/scaffold.test.ts`、`test/check.test.ts`
- Modify: `src/index.ts`

**Interfaces:**
- Consumes: `Workspace.fighterDir`、`KitError`（Task 1）
- Produces:
  - `TEMPLATE_DIR: string`；`scaffold(ws: Workspace, id: string, name: string): { id: string; dir: string; files: string[] }`
  - `interface Issue { path: string; actual: unknown; allowed: string; hint?: string }`
  - `interface Cost { total: number; budget: number; costs: Record<string, number> }`
  - `interface CheckResult { id: string; ok: boolean; built: boolean; stale: boolean; errors: Issue[]; warnings: string[]; cost: Cost | null }`
  - `validate(ws: Workspace, id: string): CheckResult`
  - `isFresh(dir: string): boolean`（产物存在、`report.json` 为 ok、且比 `build.py` / `moves.json` / `fx.json` 都新）

- [ ] **Step 1: 写模板**

模板取自 `fighters/spar-pressure` 的 4 个普通技（数据已经验证过能通过校验），外形用默认人偶（`build.py` 不加任何部件）：

- `template/moves.json`：`{ "specVersion": "0.3", "moves": { … } }`，`moves` 里只放 `fighters/spar-pressure/moves.json` 的 `5L`、`5H`、`2L`、`j.H` 四项，原样拷贝。
- `template/build.py`：

```python
# {{NAME}}：在这里写外形和招式动作。
# 读 arena_get_spec 的 kit、skeleton、blender、examples 分节了解可用函数和约定。
# 现在没有任何部件，构建时会套上默认人偶（不进美术榜）——用 kit.add_part 搭出你自己的外形。
S = kit.STANCE
W = kit.pose_with

# 招式姿势（从 spar-pressure 拷来的起点，随意修改）
```

  然后原样拷贝 `fighters/spar-pressure/build.py` 第 29–37 行的姿势定义（`PULL` 到 `KNEE`，含 `SMASH`、`SWEEP` 的续行）和第 47–50 行的 4 条 `kit.make_action`，前面加注释 `# 招式动作：(帧, 姿势)；active=(起, 止) 是判定帧`。
- `template/manifest.json`：`{ "specVersion": "0.3", "name": "{{NAME}}" }`
- `template/DESIGN.md`：

```markdown
# {{NAME}}

（一句话写这个角色的外形和打法。）

## 设计意图

## 招式

## AI 思路
```

拷贝完后用 `file` 确认四个模板文件都是 LF。

- [ ] **Step 2: 写失败测试**

`test/scaffold.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { validateManifest } from '@arena/spec';
import { scaffold } from '../src/scaffold';
import { tmpWs } from './fixtures';

describe('arena_scaffold_fighter', () => {
  it('写出模板四个文件，名字替换进 DESIGN.md、manifest.json 和 build.py', () => {
    const { ws } = tmpWs();
    const r = scaffold(ws, 'mist-fox', '雾狐');
    expect(r.files.sort()).toEqual(['DESIGN.md', 'build.py', 'manifest.json', 'moves.json']);
    expect(readdirSync(r.dir).sort()).toEqual(r.files.sort());
    const m = JSON.parse(readFileSync(join(r.dir, 'manifest.json'), 'utf8'));
    expect(m.name).toBe('雾狐');
    expect(validateManifest(m).ok).toBe(true);
    for (const f of ['DESIGN.md', 'build.py']) expect(readFileSync(join(r.dir, f), 'utf8')).not.toContain('{{NAME}}');
  });
  it('已存在时拒绝，不覆盖', () => {
    const { ws } = tmpWs();
    scaffold(ws, 'mist-fox', '雾狐');
    expect(() => scaffold(ws, 'mist-fox', '别的')).toThrow(/已存在/);
  });
  it('名字为空或超过 32 个字符时拒绝', () => {
    const { ws } = tmpWs();
    expect(() => scaffold(ws, 'aa', '')).toThrow();
    expect(() => scaffold(ws, 'bb', '长'.repeat(33))).toThrow();
  });
});
```

`test/check.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validate } from '../src/check';
import { tmpWs, writeBuilt } from './fixtures';

const later = (p: string) => { const t = new Date(Date.now() + 60_000); utimesSync(p, t, t); };

describe('arena_validate', () => {
  it('已构建且新鲜：ok、带成本', () => {
    const { ws } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    const r = validate(ws, 'aa');
    expect(r).toMatchObject({ ok: true, built: true, stale: false, errors: [] });
    expect(r.cost?.budget).toBeGreaterThan(0);
  });
  it('坏 JSON：报 moves.json 的错误，不抛异常', () => {
    const { ws } = tmpWs();
    const d = ws.fighterDir('aa');
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'moves.json'), '{ not json');
    const r = validate(ws, 'aa');
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.path).toBe('moves.json');
  });
  it('还没构建：built=false，ok=false，警告提示先构建', () => {
    const { ws } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    writeFileSync(join(d, 'out', 'frames.json'), '');
    const r = validate(ws, 'aa');
    expect(r.built).toBe(false);
    expect(r.ok).toBe(false);
    expect(r.warnings.join()).toMatch(/arena_build/);
  });
  it('构建后改了 moves.json / build.py / fx.json：stale=true，ok=false', () => {
    for (const f of ['moves.json', 'build.py', 'fx.json']) {
      const { ws } = tmpWs();
      const d = writeBuilt(ws.fighterDir('aa'));
      if (f === 'fx.json') writeFileSync(join(d, f), '{"specVersion":"0.3","moves":{}}');
      later(join(d, f));
      const r = validate(ws, 'aa');
      expect(r.stale, f).toBe(true);
      expect(r.ok, f).toBe(false);
    }
  });
  it('manifest.json 不合法：报 manifest.json 的错误', () => {
    const { ws } = tmpWs();
    writeBuilt(ws.fighterDir('aa'), { manifest: { specVersion: '0.3', strategy: 5 } });
    const r = validate(ws, 'aa');
    expect(r.errors.some(e => e.path.startsWith('manifest.json'))).toBe(true);
  });
  it('角色不存在：not_found', () => {
    const { ws } = tmpWs();
    expect(() => validate(ws, 'ghost')).toThrow(/ghost/);
  });
});
```

（`fx.json` 的合法最小内容以 `validateFx` 为准；如果 `{"specVersion":"0.3","moves":{}}` 不合法，换成 `packages/spec/src/fx.ts` 测试里用的最小合法值，记 Ruling。）

- [ ] **Step 3: 运行，确认失败**

Run: `pnpm vitest run packages/agent-kit/test/scaffold.test.ts packages/agent-kit/test/check.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 4: 实现**

`src/scaffold.ts`：

```ts
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { KitError } from './errors';
import type { Workspace } from './workspace';

export const TEMPLATE_DIR = resolve(import.meta.dirname, '../template');

export function scaffold(ws: Workspace, id: string, name: string): { id: string; dir: string; files: string[] } {
  const dir = ws.fighterDir(id);
  const nm = name.trim();
  if (!nm || [...nm].length > 32) throw new KitError('bad_input', '角色名不能为空，最多 32 个字符');
  if (existsSync(dir)) throw new KitError('bad_input', `角色 ${id} 已存在，不会覆盖`);
  mkdirSync(dir, { recursive: true });
  const files = readdirSync(TEMPLATE_DIR);
  for (const f of files) {
    const text = readFileSync(join(TEMPLATE_DIR, f), 'utf8').replaceAll('{{NAME}}', f.endsWith('.json') ? JSON.stringify(nm).slice(1, -1) : nm);
    writeFileSync(join(dir, f), text);
  }
  return { id, dir, files };
}
```

`src/check.ts`：

```ts
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { movesFileSchema, validateFighter, validateFx, validateManifest, type MovesFile } from '@arena/spec';
import SKEL from '@arena/blender-kit/skeleton.json';
import type { Workspace } from './workspace';

export interface Issue { path: string; actual: unknown; allowed: string; hint?: string }
export interface Cost { total: number; budget: number; costs: Record<string, number> }
export interface CheckResult { id: string; ok: boolean; built: boolean; stale: boolean; errors: Issue[]; warnings: string[]; cost: Cost | null }

const SOURCES = ['build.py', 'moves.json', 'fx.json'];
const mtime = (p: string) => (existsSync(p) ? statSync(p).mtimeMs : 0);

function readReport(dir: string): { ok: boolean; defaultBody?: boolean; defaults?: string[] } | null {
  try { return JSON.parse(readFileSync(join(dir, 'out', 'report.json'), 'utf8')); } catch { return null; }
}

/** 产物存在、上次构建成功、且比所有源文件都新 */
export function isFresh(dir: string): boolean {
  const frames = join(dir, 'out', 'frames.json');
  if (!existsSync(frames) || statSync(frames).size === 0 || !readReport(dir)?.ok) return false;
  const t = mtime(frames);
  return SOURCES.every(f => mtime(join(dir, f)) <= t);
}

export function validate(ws: Workspace, id: string): CheckResult {
  const dir = ws.fighterDir(id, { mustExist: true });
  const errors: Issue[] = [];
  const warnings: string[] = [];
  const res = (o: Partial<CheckResult>): CheckResult => {
    const r = { id, ok: false, built: false, stale: false, errors, warnings, cost: null, ...o };
    return { ...r, ok: r.errors.length === 0 && r.built && !r.stale };
  };

  let movesRaw: unknown;
  try { movesRaw = JSON.parse(readFileSync(join(dir, 'moves.json'), 'utf8')); }
  catch (e) { errors.push({ path: 'moves.json', actual: String(e), allowed: 'moves.json 必须存在且是合法的 JSON' }); return res({}); }
  const parsed = movesFileSchema.safeParse(movesRaw);
  if (!parsed.success) {
    const es = validateFighter(movesRaw, { specVersion: '0.3', glbHash: '', moves: {} }).errors.filter(e => e.path.startsWith('moves.json'));
    errors.push(...(es.length ? es : [{ path: 'moves.json', actual: undefined, allowed: '不符合角色协议 Schema' }]));
    return res({});
  }
  if (existsSync(join(dir, 'fx.json'))) {
    try {
      const fx = validateFx(JSON.parse(readFileSync(join(dir, 'fx.json'), 'utf8')), parsed.data as MovesFile, new Set((SKEL as { bones: { name: string }[] }).bones.map(b => b.name)));
      if (!fx.ok) errors.push(...fx.errors);
    } catch (e) { errors.push({ path: 'fx.json', actual: String(e), allowed: 'fx.json 必须是合法的 JSON' }); }
  }
  if (existsSync(join(dir, 'manifest.json'))) {
    try {
      const m = validateManifest(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')));
      if (!m.ok) errors.push(...m.errors.map(e => ({ ...e, path: e.path.startsWith('manifest.json') ? e.path : `manifest.json.${e.path}` })));
    } catch (e) { errors.push({ path: 'manifest.json', actual: String(e), allowed: 'manifest.json 必须是合法的 JSON' }); }
  }

  const framesPath = join(dir, 'out', 'frames.json');
  let frames: unknown = null;
  try { frames = JSON.parse(readFileSync(framesPath, 'utf8')); } catch { /* 没构建 */ }
  if (!frames) { warnings.push('还没有构建产物：先调用 arena_build'); return res({}); }
  const stale = !isFresh(dir);
  if (stale) warnings.push('构建产物已过期（源文件比产物新，或上次构建失败）：重新调用 arena_build');
  const v = validateFighter(movesRaw, frames as never);
  errors.push(...v.errors);
  const rep = readReport(dir);
  if (rep?.defaultBody) warnings.push('没有自制外形，使用了默认人偶（不进美术榜）');
  if (rep?.defaults?.length) warnings.push(`使用了默认通用动作：${rep.defaults.join(', ')}`);
  return res({ built: true, stale, cost: { total: v.total, budget: v.budget, costs: v.costs as Record<string, number> } });
}
```

（`validateFighter` 直接返回 `ValidationReport`：`{ ok, errors, costs, total, budget, minFrames, balanceVersion }`。骨架 JSON 的导入方式与 `packages/bake/src/skeleton.ts` 相同。）

`src/index.ts` 追加 `export * from './scaffold'; export * from './check';`

- [ ] **Step 5: 运行，确认通过；提交**

Run: `pnpm vitest run packages/agent-kit/test && pnpm typecheck`
Expected: PASS。

```bash
git add packages/agent-kit
git commit -m "feat(agent-kit): arena_scaffold_fighter template and arena_validate with stale-build detection

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: 构建与对练（`arena_build`、`arena_spar`）

**Files:**
- Create: `src/build.ts`、`src/spar.ts`、`test/build.test.ts`、`test/spar.test.ts`
- Modify: `src/index.ts`

**Interfaces:**
- Consumes: `Workspace.charge/refund`、`validate`、`isFresh`、`Issue`、`Cost`、`rosterDir`（Task 1–2）；`buildFighter`、`BuildReport`（`@arena/bake`）；`loadPack`、`runBrainMatch`、`SlotStats`（`@arena/harness`）
- Produces:
  - `type Builder = (dir: string, opts?: { outDir?: string }) => Promise<BuildReport>`
  - `interface BuildSummary { id: string; ok: boolean; errors: Issue[]; cost: Cost | null; defaultBody: boolean; defaults: string[]; remainingBuilds: number }`
  - `build(ws: Workspace, id: string, builder?: Builder): Promise<BuildSummary>`
  - `interface SparMatch { file: string; side: 0 | 1; startX: number; seed: number; result: 'win' | 'loss' | 'draw'; wins: [number, number]; reason: string; rounds: { round: number; winner: 'self' | 'opponent' | null; reason: string; facts: string[] }[] }`
  - `interface SparResult { id: string; opponent: string; record: { win: number; loss: number; draw: number }; matches: SparMatch[]; slots: Record<string, SlotStats>; ai: { timeouts: number; errors: number; invalid: number; firstProblem: string | null }; remainingSpar: number }`
  - `spar(ws: Workspace, id: string, opponent: string, n: number, o: { fightersRoot: string }): Promise<SparResult>`

- [ ] **Step 1: 写失败测试**

`test/build.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { build } from '../src/build';
import { validate } from '../src/check';
import { scaffold } from '../src/scaffold';
import { fakeBuilder, tmpWs } from './fixtures';

describe('arena_build', () => {
  it('成功：扣 1 次，返回成本和默认人偶标记；之后 validate 为 ok', async () => {
    const { ws } = tmpWs();
    scaffold(ws, 'aa', '甲');
    const r = await build(ws, 'aa', fakeBuilder);
    expect(r).toMatchObject({ ok: true, defaultBody: true, remainingBuilds: 29 });
    expect(ws.state().used.build).toBe(1);
  });
  it('构建失败也扣次数（spec：arena_build 30 次）', async () => {
    const { ws } = tmpWs();
    scaffold(ws, 'aa', '甲');
    const failing = async (dir: string) => ({ ...(await fakeBuilder(dir)), ok: false, errors: [{ path: 'build.py', actual: 'x', allowed: 'y' }] });
    const r = await build(ws, 'aa', failing);
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.path).toBe('build.py');
    expect(ws.state().used.build).toBe(1);
  });
  it('构建器抛异常（例如找不到 Blender）：退回次数，抛 env', async () => {
    const { ws } = tmpWs();
    scaffold(ws, 'aa', '甲');
    await expect(build(ws, 'aa', async () => { throw new Error('找不到 Blender 4.5'); })).rejects.toMatchObject({ code: 'env' });
    expect(ws.state().used.build).toBe(0);
  });
  it('次数用完：quota，不调用构建器', async () => {
    const { ws } = tmpWs({ limits: { build: 0 } });
    scaffold(ws, 'aa', '甲');
    let called = false;
    await expect(build(ws, 'aa', async d => { called = true; return fakeBuilder(d); })).rejects.toMatchObject({ code: 'quota' });
    expect(called).toBe(false);
  });
});
```

`test/spar.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { spar } from '../src/spar';
import { tmpWs, writeBuilt } from './fixtures';

const later = (p: string) => { const t = new Date(Date.now() + 60_000); utimesSync(p, t, t); };

describe('arena_spar', () => {
  it('打 n 场：轮换左右与起始距离，扣 n 场，存记录，汇总胜负与本方招式', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    const r = await spar(ws, 'aa', 'spar-pressure', 4, { fightersRoot });
    expect(r.matches.map(m => m.side)).toEqual([0, 1, 0, 1]);
    expect(r.matches.map(m => m.startX)).toEqual([1500, 1500, 2500, 2500]);
    expect(new Set(r.matches.map(m => m.seed)).size).toBe(4);
    expect(r.record.win + r.record.loss + r.record.draw).toBe(4);
    expect(r.remainingSpar).toBe(46);
    for (const m of r.matches) {
      expect(existsSync(m.file)).toBe(true);
      expect(JSON.parse(readFileSync(m.file, 'utf8')).replay).not.toBeNull();
    }
    expect(Object.keys(r.slots).length).toBeGreaterThan(0);
  }, 120_000);

  it('第二次调用接着编号，不重复种子', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    const a = await spar(ws, 'aa', 'spar-zoner', 1, { fightersRoot });
    const b = await spar(ws, 'aa', 'spar-zoner', 1, { fightersRoot });
    expect(a.matches[0]!.seed).not.toBe(b.matches[0]!.seed);
    expect(b.matches[0]!.side).toBe(1);
  }, 120_000);

  it('n 不合法、对手未知、未构建、构建过期：都拒绝且不扣费', async () => {
    const { ws, fightersRoot } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    for (const n of [0, 11, 1.5]) await expect(spar(ws, 'aa', 'spar-zoner', n, { fightersRoot })).rejects.toMatchObject({ code: 'bad_input' });
    await expect(spar(ws, 'aa', 'nobody', 1, { fightersRoot })).rejects.toMatchObject({ code: 'not_found' });
    later(join(d, 'moves.json'));
    await expect(spar(ws, 'aa', 'spar-zoner', 1, { fightersRoot })).rejects.toMatchObject({ code: 'not_built' });
    expect(ws.state().used.spar).toBe(0);
  });

  it('剩余场次不足：整次拒绝，不打一部分', async () => {
    const { ws, fightersRoot } = tmpWs({ limits: { spar: 2 } });
    writeBuilt(ws.fighterDir('aa'));
    await expect(spar(ws, 'aa', 'spar-zoner', 3, { fightersRoot })).rejects.toMatchObject({ code: 'quota' });
    expect(ws.state().used.spar).toBe(0);
  });

  it('自带 brain.js 的 init 抛错：战报里能看到 AI 问题', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'), { brain: 'export function init(){ throw new Error("坏了"); } export function decide(){ return { dir: 5 }; }' });
    const r = await spar(ws, 'aa', 'spar-zoner', 1, { fightersRoot });
    expect(r.ai.firstProblem ?? '').toMatch(/坏了|init/);
  }, 120_000);
});
```

（最后一条：如果 `runBrainMatch` 把 init 失败记在 `result.initErrors` 而不是 `stats.firstProblem`，`spar` 的 `ai.firstProblem` 要把 `initErrors[side]` 也纳入——见实现。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/agent-kit/test/build.test.ts packages/agent-kit/test/spar.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现**

`src/build.ts`：

```ts
import { buildFighter, type BuildReport } from '@arena/bake';
import type { Cost, Issue } from './check';
import { KitError } from './errors';
import type { Workspace } from './workspace';

export type Builder = (dir: string, opts?: { outDir?: string }) => Promise<BuildReport>;
export interface BuildSummary { id: string; ok: boolean; errors: Issue[]; cost: Cost | null; defaultBody: boolean; defaults: string[]; remainingBuilds: number }

export async function build(ws: Workspace, id: string, builder: Builder = buildFighter): Promise<BuildSummary> {
  const dir = ws.fighterDir(id, { mustExist: true });
  ws.charge('build', 1);
  let r: BuildReport;
  try { r = await builder(dir); }
  catch (e) { ws.refund('build', 1); throw new KitError('env', `构建环境出错（已退回本次次数）：${(e as Error).message}`); }
  const v = r.validation;
  return {
    id, ok: r.ok, errors: r.errors, defaultBody: r.defaultBody, defaults: r.defaults,
    cost: v ? { total: v.total, budget: v.budget, costs: v.costs as Record<string, number> } : null,
    remainingBuilds: ws.status().remaining.build,
  };
}
```

`src/spar.ts`：

```ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPack, runBrainMatch, type SlotStats } from '@arena/harness';
import { isFresh } from './check';
import { KitError } from './errors';
import { rosterDir } from './roster';
import type { Workspace } from './workspace';

export interface SparMatch { file: string; side: 0 | 1; startX: number; seed: number; result: 'win' | 'loss' | 'draw'; wins: [number, number]; reason: string; rounds: { round: number; winner: 'self' | 'opponent' | null; reason: string; facts: string[] }[] }
export interface SparResult { id: string; opponent: string; record: { win: number; loss: number; draw: number }; matches: SparMatch[]; slots: Record<string, SlotStats>; ai: { timeouts: number; errors: number; invalid: number; firstProblem: string | null }; remainingSpar: number }

export const MAX_SPAR_PER_CALL = 10;
const START_XS = [1500, 2500];

export async function spar(ws: Workspace, id: string, opponent: string, n: number, o: { fightersRoot: string }): Promise<SparResult> {
  if (!Number.isInteger(n) || n < 1 || n > MAX_SPAR_PER_CALL) throw new KitError('bad_input', `n 必须是 1–${MAX_SPAR_PER_CALL} 的整数`);
  const dir = ws.fighterDir(id, { mustExist: true });
  const oppDir = rosterDir(o.fightersRoot, opponent);
  if (!isFresh(dir)) throw new KitError('not_built', `角色 ${id} 没有可用的构建产物（未构建、构建失败或已过期）：先调用 arena_build`);
  const first = ws.state().used.spar;
  ws.charge('spar', n);
  const self = loadPack(dir);
  const opp = loadPack(oppDir);
  mkdirSync(join(ws.root, 'runs'), { recursive: true });

  const matches: SparMatch[] = [];
  const slots: Record<string, SlotStats> = {};
  const ai = { timeouts: 0, errors: 0, invalid: 0, firstProblem: null as string | null };
  for (let k = 0; k < n; k++) {
    const index = first + k;
    const side = (index % 2) as 0 | 1;
    const startX = START_XS[Math.floor(index / 2) % 2]!;
    const seed = 1000 + index;
    const rec = await runBrainMatch({ p1: { pack: side === 0 ? self : opp }, p2: { pack: side === 0 ? opp : self }, seed, startX });
    const file = join(ws.root, 'runs', `spar-${String(index + 1).padStart(3, '0')}-${opponent}.json`);
    writeFileSync(file, JSON.stringify(rec));
    const w = rec.result.winner;
    const st = rec.stats[side];
    ai.timeouts += st.timeouts; ai.errors += st.errors; ai.invalid += st.invalid;
    ai.firstProblem ??= rec.result.initErrors[side] ? `init 失败：${rec.result.initErrors[side]}` : st.firstProblem ?? null;
    for (const t of rec.telemetry) {
      for (const [slot, s] of Object.entries(t.sides[side].slots)) {
        const a = (slots[slot] ??= { uses: 0, hit: 0, block: 0, whiff: 0, damage: 0 });
        a.uses += s!.uses; a.hit += s!.hit; a.block += s!.block; a.whiff += s!.whiff; a.damage += s!.damage;
      }
    }
    matches.push({
      file, side, startX, seed,
      result: w === null ? 'draw' : w === side ? 'win' : 'loss',
      wins: [rec.result.wins[side], rec.result.wins[1 - side]!] as [number, number],
      reason: rec.result.reason,
      rounds: rec.telemetry.map(t => ({ round: t.round, winner: t.winner === null ? null : t.winner === side ? 'self' : 'opponent', reason: t.reason, facts: t.facts })),
    });
  }
  const record = { win: matches.filter(m => m.result === 'win').length, loss: matches.filter(m => m.result === 'loss').length, draw: matches.filter(m => m.result === 'draw').length };
  return { id, opponent, record, matches, slots, ai, remainingSpar: ws.status().remaining.spar };
}
```

（`rec.stats[side].firstProblem` 的类型若是 `string | undefined`，`?? null` 已处理。`t.facts` 是按 P1/P2 写的文字——spar 不改写它，SKILL.md 里说明"facts 里的 P1/P2 对应 `side`"。）

`src/index.ts` 追加 `export * from './build'; export * from './spar';`

- [ ] **Step 4: 运行，确认通过；提交**

Run: `pnpm vitest run packages/agent-kit/test && pnpm typecheck`
Expected: PASS。

```bash
git add packages/agent-kit
git commit -m "feat(agent-kit): arena_build with quota and refund on environment errors; arena_spar with side/distance rotation and saved replays

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: 报名（`arena_submit`）

**Files:**
- Create: `src/submit.ts`、`test/submit.test.ts`
- Modify: `src/workspace.ts`（补全 `Submission`）、`src/index.ts`

**Interfaces:**
- Consumes: `Builder`、`Issue`、`Cost`（Task 2–3）；`loadPack`、`runBrainMatch`（`@arena/harness`）；`rosterDir`（Task 1）
- Produces:
  - `ALLOWED_FILES = ['build.py', 'moves.json', 'fx.json', 'manifest.json', 'brain.js', 'DESIGN.md']`
  - `interface Submission { id: string; hash: string; at: number; files: string[]; cost: Cost | null; defaultBody: boolean; defaults: string[]; smoke: { timeouts: number; errors: number; invalid: number; firstProblem: string | null }; author: { model: string; host: string } | null; dir: string }`
  - `submit(ws: Workspace, id: string, o: { fightersRoot: string; builder?: Builder; author?: { model: string; host: string } }): Promise<Submission>`

- [ ] **Step 1: 写失败测试**

`test/submit.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { submit } from '../src/submit';
import { fakeBuilder, tmpWs, writeBuilt } from './fixtures';

describe('arena_submit', () => {
  it('在干净目录重建、冒烟一场、算哈希、冻结', async () => {
    const { ws, fightersRoot } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    writeFileSync(join(d, 'DESIGN.md'), '# 甲\n');
    const s = await submit(ws, 'aa', { fightersRoot, builder: fakeBuilder, author: { model: 'm', host: 'h' } });
    expect(s.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(s.files).toEqual(['DESIGN.md', 'build.py', 'moves.json']);
    expect(s.dir).toBe(join(ws.root, '.arena', 'submission', 'aa'));
    expect(ws.state().submitted?.hash).toBe(s.hash);
    expect(JSON.parse(readFileSync(join(ws.root, '.arena', 'submission.json'), 'utf8')).hash).toBe(s.hash);
  }, 120_000);

  it('同样的源文件得到同样的哈希；改一个字节哈希就变', async () => {
    const a = tmpWs(); const b = tmpWs(); const c = tmpWs();
    for (const t of [a, b, c]) writeBuilt(t.ws.fighterDir('aa'));
    writeFileSync(join(c.ws.fighterDir('aa'), 'build.py'), '# 合成角色!\n');
    const h = await Promise.all([a, b, c].map(t => submit(t.ws, 'aa', { fightersRoot: t.fightersRoot, builder: fakeBuilder }).then(s => s.hash)));
    expect(h[0]).toBe(h[1]);
    expect(h[2]).not.toBe(h[0]);
  }, 120_000);

  it('多余文件或子目录：拒绝并列出；out/ 不算', async () => {
    const { ws, fightersRoot } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    writeFileSync(join(d, 'notes.txt'), 'x');
    mkdirSync(join(d, 'assets'));
    await expect(submit(ws, 'aa', { fightersRoot, builder: fakeBuilder })).rejects.toThrow(/notes\.txt[\s\S]*assets|assets[\s\S]*notes\.txt/);
    expect(ws.state().submitted).toBeNull();
  });

  it('重建失败：build_failed，不标记已报名', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    const failing = async (dir: string, o?: { outDir?: string }) => ({ ...(await fakeBuilder(dir, o)), ok: false, errors: [{ path: 'build.py', actual: 'x', allowed: 'y' }] });
    await expect(submit(ws, 'aa', { fightersRoot, builder: failing })).rejects.toMatchObject({ code: 'build_failed' });
    expect(ws.state().submitted).toBeNull();
  });

  it('brain.js 的 init 出错：拒绝报名', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'), { brain: 'export function init(){ throw new Error("坏了"); } export function decide(){ return { dir: 5 }; }' });
    await expect(submit(ws, 'aa', { fightersRoot, builder: fakeBuilder })).rejects.toThrow(/brain\.js/);
    expect(ws.state().submitted).toBeNull();
  }, 120_000);

  it('已经报过名：第二次拒绝', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    await submit(ws, 'aa', { fightersRoot, builder: fakeBuilder });
    await expect(submit(ws, 'aa', { fightersRoot, builder: fakeBuilder })).rejects.toMatchObject({ code: 'submitted' });
  }, 120_000);

  it('报名不消耗 build 次数', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    await submit(ws, 'aa', { fightersRoot, builder: fakeBuilder });
    expect(ws.state().used.build).toBe(0);
  }, 120_000);
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/agent-kit/test/submit.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现**

`src/workspace.ts`：把 `Submission` 改为从 `./submit` 导入类型并重新导出（`export type { Submission } from './submit';`），删除 Task 1 的占位声明。若出现循环引用导致类型问题，把 `Submission` 接口挪到新文件 `src/types.ts`，两边都从那里导入，记 Ruling。

`src/submit.ts`：

```ts
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildFighter } from '@arena/bake';
import { loadPack, runBrainMatch } from '@arena/harness';
import type { Builder } from './build';
import type { Cost } from './check';
import { KitError } from './errors';
import { rosterDir } from './roster';
import type { Workspace } from './workspace';

export const ALLOWED_FILES = ['build.py', 'moves.json', 'fx.json', 'manifest.json', 'brain.js', 'DESIGN.md'];
export interface Submission {
  id: string; hash: string; at: number; files: string[]; cost: Cost | null; defaultBody: boolean; defaults: string[];
  smoke: { timeouts: number; errors: number; invalid: number; firstProblem: string | null };
  author: { model: string; host: string } | null; dir: string;
}

const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');

export async function submit(ws: Workspace, id: string, o: { fightersRoot: string; builder?: Builder; author?: { model: string; host: string } }): Promise<Submission> {
  if (ws.state().submitted) throw new KitError('submitted', `这个工作区已经报过名（${ws.state().submitted!.id}），不能再报`);
  const dir = ws.fighterDir(id, { mustExist: true });
  const entries = readdirSync(dir, { withFileTypes: true });
  const extra = entries.filter(e => !(e.isDirectory() && e.name === 'out') && !(e.isFile() && ALLOWED_FILES.includes(e.name))).map(e => e.name + (e.isDirectory() ? '/' : ''));
  if (extra.length) throw new KitError('bad_input', `角色目录里有协议之外的文件，请删除：${extra.join('、')}（允许：${ALLOWED_FILES.join('、')}，以及构建产物目录 out/）`);
  const files = entries.filter(e => e.isFile()).map(e => e.name).sort();
  for (const need of ['build.py', 'moves.json']) if (!files.includes(need)) throw new KitError('bad_input', `缺少 ${need}`);

  // 组织方重建：拷到干净目录（不带 out/），在那里构建、校验
  const clean = join(ws.root, '.arena', 'submission', id);
  rmSync(clean, { recursive: true, force: true });
  mkdirSync(clean, { recursive: true });
  for (const f of files) copyFileSync(join(dir, f), join(clean, f));
  const r = await (o.builder ?? buildFighter)(clean);
  if (!r.ok) {
    throw new KitError('build_failed', '报名重建失败：\n' + r.errors.map(e => `${e.path}: ${JSON.stringify(e.actual)}（允许：${e.allowed}）`).join('\n'));
  }

  const pack = loadPack(clean);
  const spar = loadPack(rosterDir(o.fightersRoot, 'spar-pressure'));
  const rec = await runBrainMatch({ p1: { pack }, p2: { pack: spar }, seed: 1 });
  if (rec.result.initErrors[0]) throw new KitError('bad_input', `brain.js 的 init 出错：${rec.result.initErrors[0]}`);
  const st = rec.stats[0];

  const parts = files.map(f => `${f}\n${sha(readFileSync(join(clean, f)))}\n`).join('') + `out/frames.json\n${sha(readFileSync(join(clean, 'out', 'frames.json')))}\n`;
  const v = r.validation;
  const sub: Submission = {
    id, hash: sha(parts), at: Date.now(), files,
    cost: v ? { total: v.total, budget: v.budget, costs: v.costs as Record<string, number> } : null,
    defaultBody: r.defaultBody, defaults: r.defaults,
    smoke: { timeouts: st.timeouts, errors: st.errors, invalid: st.invalid, firstProblem: st.firstProblem ?? null },
    author: o.author ?? null, dir: clean,
  };
  const s = ws.state();
  s.submitted = sub;
  ws.save(s);
  writeFileSync(join(ws.root, '.arena', 'submission.json'), JSON.stringify(sub, null, 2));
  return sub;
}
```

注意哈希只依赖文件名和内容（不含时间、路径），这样同一份源文件在不同工作区得到同一个哈希。`fakeBuilder` 写的 `frames.json` 是确定的，所以第二条测试成立；真实 Blender 构建的 `frames.json` 是否逐字节确定，由 Task 7 的集成测试顺带验证（同一目录重建两次比哈希）。

`src/index.ts` 追加 `export * from './submit';`

- [ ] **Step 4: 运行，确认通过；提交**

Run: `pnpm vitest run packages/agent-kit/test && pnpm typecheck`
Expected: PASS。

```bash
git add packages/agent-kit
git commit -m "feat(agent-kit): arena_submit — allowed-files check, clean-directory rebuild, smoke match, content hash, freeze

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: 工具表、MCP 服务、同名 CLI

**Files:**
- Create: `src/tools.ts`、`src/mcp.ts`、`src/cli.ts`、`test/tools.test.ts`、`test/mcp.test.ts`
- Modify: `packages/agent-kit/package.json`（依赖）、`src/index.ts`

**Interfaces:**
- Consumes: Task 1–4 的全部函数
- Produces:
  - `interface Ctx { ws: Workspace; repoRoot: string; fightersRoot: string; builder?: Builder }`
  - `interface ToolDef { name: string; description: string; input: z.ZodRawShape; run(ctx: Ctx, args: any): Promise<unknown> | unknown }`
  - `TOOLS: ToolDef[]`，名字依次为 `arena_get_spec`、`arena_list_roster`、`arena_scaffold_fighter`、`arena_validate`、`arena_build`、`arena_spar`、`arena_submit`、`arena_status`
  - `callTool(ctx: Ctx, name: string, args: unknown): Promise<unknown>`——用 zod 校验参数（失败抛 `bad_input`），执行，**成功和失败都写一条日志**
  - `createServer(ctx: Ctx): McpServer`；`serveStdio(ctx: Ctx): Promise<void>`
  - CLI：`pnpm agent init <目录> [--spar N] [--build N] [--hours H]`；`pnpm agent <spec [分节] | roster | scaffold <id> <名字> | validate <id> | build <id> | spar <id> <对手> [--n N] | submit <id> [--model M --host H] | status | mcp> [--workspace 目录]`（不给 `--workspace` 时读环境变量 `ARENA_WORKSPACE`）

- [ ] **Step 1: 装依赖**

Run: `pnpm --filter @arena/agent-kit add @modelcontextprotocol/sdk@~1.32.2 zod@^3.25.0`
Expected: 成功（本机走 `HTTPS_PROXY`）。失败 → **STOP-B**。

装完检查 SDK 对 zod 的要求：`node -e "console.log(require('./packages/agent-kit/node_modules/@modelcontextprotocol/sdk/package.json').peerDependencies ?? require('./packages/agent-kit/node_modules/@modelcontextprotocol/sdk/package.json').dependencies.zod)"`。如果 SDK 要求 zod v4，改装 `zod@^4`（只在 agent-kit 里），`import { z } from 'zod'` 不变，记 Ruling。

- [ ] **Step 2: 写失败测试**

`test/tools.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { callTool, TOOLS, type Ctx } from '../src/tools';
import { fakeBuilder, tmpWs, writeBuilt } from './fixtures';

const REPO = resolve(import.meta.dirname, '../../..');
const ctx = (): Ctx => { const t = tmpWs(); return { ws: t.ws, repoRoot: REPO, fightersRoot: t.fightersRoot, builder: fakeBuilder }; };
const logs = (c: Ctx) => readFileSync(join(c.ws.root, '.arena', 'log.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));

describe('工具表', () => {
  it('名字与 spec §8.1 本期范围一致', () => {
    expect(TOOLS.map(t => t.name)).toEqual(['arena_get_spec', 'arena_list_roster', 'arena_scaffold_fighter', 'arena_validate', 'arena_build', 'arena_spar', 'arena_submit', 'arena_status']);
  });
  it('完整流程：scaffold → build → validate → spar → submit → status', async () => {
    const c = ctx();
    await callTool(c, 'arena_scaffold_fighter', { id: 'aa', name: '甲' });
    // 假构建器写的是合成帧表，所以把模板的 moves.json 换成配套的合成招式（真实模板在集成测试里验证）
    writeBuilt(c.ws.fighterDir('aa'));
    expect(await callTool(c, 'arena_build', { id: 'aa' })).toMatchObject({ ok: true });
    expect(await callTool(c, 'arena_spar', { id: 'aa', opponent: 'spar-counter', n: 1 })).toMatchObject({ opponent: 'spar-counter' });
    expect(await callTool(c, 'arena_submit', { id: 'aa' })).toMatchObject({ id: 'aa' });
    expect(await callTool(c, 'arena_status', {})).toMatchObject({ used: { spar: 1, build: 1 } });
    expect(logs(c).map(l => l.tool)).toEqual(['arena_scaffold_fighter', 'arena_build', 'arena_spar', 'arena_submit', 'arena_status']);
  }, 180_000);
  it('参数错误与执行错误都记日志，ok=false', async () => {
    const c = ctx();
    await expect(callTool(c, 'arena_spar', { id: 'aa', opponent: 'spar-zoner', n: 'x' })).rejects.toMatchObject({ code: 'bad_input' });
    await expect(callTool(c, 'arena_validate', { id: 'ghost' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(callTool(c, 'arena_nope', {})).rejects.toMatchObject({ code: 'not_found' });
    expect(logs(c).map(l => [l.tool, l.ok])).toEqual([['arena_spar', false], ['arena_validate', false], ['arena_nope', false]]);
  });
});
```

`test/mcp.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createServer } from '../src/mcp';
import { TOOLS } from '../src/tools';
import { fakeBuilder, tmpWs } from './fixtures';

const REPO = resolve(import.meta.dirname, '../../..');
const text = (r: any) => r.content[0].text as string;

describe('MCP 服务', () => {
  it('列出全部工具；成功返回 JSON 文本；错误返回 isError', async () => {
    const t = tmpWs();
    const server = createServer({ ws: t.ws, repoRoot: REPO, fightersRoot: t.fightersRoot, builder: fakeBuilder });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    expect((await client.listTools()).tools.map(x => x.name).sort()).toEqual(TOOLS.map(x => x.name).sort());
    const ok = await client.callTool({ name: 'arena_list_roster', arguments: {} });
    expect(ok.isError ?? false).toBe(false);
    expect(JSON.parse(text(ok)).length).toBe(5);
    const bad = await client.callTool({ name: 'arena_spar', arguments: { id: 'aa', opponent: 'spar-zoner', n: 0 } });
    expect(bad.isError).toBe(true);
    expect(text(bad)).toMatch(/bad_input|not_found/);
    await client.close();
  });

  it('真实子进程（stdio）：能列工具、能调用工具，stdout 没有被日志污染', async () => {
    const t = tmpWs();
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [resolve(REPO, 'node_modules/tsx/dist/cli.mjs'), resolve(REPO, 'packages/agent-kit/src/cli.ts'), 'mcp', '--workspace', t.ws.root],
      env: { ...process.env, ARENA_FIGHTERS_ROOT: t.fightersRoot } as Record<string, string>,
      stderr: 'pipe',
    });
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(transport);
    expect((await client.listTools()).tools.length).toBe(TOOLS.length);
    await client.callTool({ name: 'arena_scaffold_fighter', arguments: { id: 'aa', name: '甲' } });
    const v = await client.callTool({ name: 'arena_validate', arguments: { id: 'aa' } });
    expect(JSON.parse(text(v)).built).toBe(false);
    const st = await client.callTool({ name: 'arena_status', arguments: {} });
    expect(JSON.parse(text(st)).used.build).toBe(0);
    await client.close();
  }, 60_000);
});
```

（`ARENA_FIGHTERS_ROOT` 是测试用的覆盖：CLI 缺省用仓库的 `fighters/`，环境变量给出时用它。`node_modules/tsx/dist/cli.mjs` 若不存在，先 `ls node_modules/tsx/dist` 找到真实入口，改测试和 Task 7 的配置，记 Ruling。）

- [ ] **Step 3: 运行，确认失败**

Run: `pnpm vitest run packages/agent-kit/test/tools.test.ts packages/agent-kit/test/mcp.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 4: 实现**

`src/tools.ts`：

```ts
import { z } from 'zod';
import { build, type Builder } from './build';
import { validate } from './check';
import { KitError } from './errors';
import { listRoster, ROSTER } from './roster';
import { scaffold } from './scaffold';
import { getSpec, SPEC_SECTIONS } from './spec-sections';
import { MAX_SPAR_PER_CALL, spar } from './spar';
import { submit } from './submit';
import type { Workspace } from './workspace';

export interface Ctx { ws: Workspace; repoRoot: string; fightersRoot: string; builder?: Builder }
export interface ToolDef { name: string; description: string; input: z.ZodRawShape; run(ctx: Ctx, args: any): Promise<unknown> | unknown }

const id = z.string().describe('角色 id：小写字母开头，2–32 个小写字母、数字或连字符');
export const TOOLS: ToolDef[] = [
  { name: 'arena_get_spec', description: `读取规则与制作说明。不给 section 返回目录；可选分节：${SPEC_SECTIONS.map(s => s.id).join('、')}`,
    input: { section: z.string().optional() }, run: (c, a) => getSpec(c.repoRoot, a.section) },
  { name: 'arena_list_roster', description: '列出陪练（spar-*）和示例角色：名字、风格、简介、成本', input: {}, run: c => listRoster(c.fightersRoot) },
  { name: 'arena_scaffold_fighter', description: '在工作区创建新角色（模板：4 个普通技 + 默认人偶），返回目录', input: { id, name: z.string().describe('角色显示名，最多 32 个字符') },
    run: (c, a) => scaffold(c.ws, a.id, a.name) },
  { name: 'arena_validate', description: '只做校验（不启动 Blender）：Schema、fx、清单，以及与上次构建产物的帧表校验、成本、是否过期', input: { id },
    run: (c, a) => validate(c.ws, a.id) },
  { name: 'arena_build', description: '在干净的 Blender 4.5 里执行 build.py、导出、烘焙、校验。消耗 1 次构建限额（失败也算）', input: { id },
    run: (c, a) => build(c.ws, a.id, c.builder) },
  { name: 'arena_spar', description: `和陪练或示例角色对练 n 场（1–${MAX_SPAR_PER_CALL}，消耗对练限额），轮换左右和起始距离，返回胜负、每局事实、本方招式统计、AI 问题和回放文件`,
    input: { id, opponent: z.enum(ROSTER.map(r => r.id) as [string, ...string[]]), n: z.number().int().min(1).max(MAX_SPAR_PER_CALL) },
    run: (c, a) => spar(c.ws, a.id, a.opponent, a.n, { fightersRoot: c.fightersRoot }) },
  { name: 'arena_submit', description: '报名（每个工作区只能一次）：检查文件、在干净目录重建与校验、冒烟一场、冻结并返回内容哈希。author 可选，写明模型与宿主',
    input: { id, author: z.object({ model: z.string(), host: z.string() }).optional() },
    run: (c, a) => submit(c.ws, a.id, { fightersRoot: c.fightersRoot, builder: c.builder, author: a.author }) },
  { name: 'arena_status', description: '查看已用和剩余的限额（对练、构建、墙钟时间）与报名状态', input: {}, run: c => c.ws.status() },
];

const brief = (r: unknown) => { const s = JSON.stringify(r) ?? ''; return s.length > 300 ? s.slice(0, 300) + '…' : s; };

export async function callTool(ctx: Ctx, name: string, args: unknown): Promise<unknown> {
  const t = TOOLS.find(x => x.name === name);
  try {
    if (!t) throw new KitError('not_found', `没有工具 ${name}`);
    const p = z.object(t.input).strict().safeParse(args ?? {});
    if (!p.success) throw new KitError('bad_input', p.error.issues.map(i => `${i.path.join('.') || '参数'}: ${i.message}`).join('；'));
    const r = await t.run(ctx, p.data);
    ctx.ws.log({ tool: name, args, ok: true, summary: brief(r) });
    return r;
  } catch (e) {
    const err = e instanceof KitError ? e : new KitError('env', (e as Error).message);
    ctx.ws.log({ tool: name, args, ok: false, summary: `[${err.code}] ${err.message}` });
    throw err;
  }
}
```

`src/mcp.ts`：

```ts
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { KitError } from './errors';
import { callTool, TOOLS, type Ctx } from './tools';

export function createServer(ctx: Ctx): McpServer {
  const server = new McpServer({ name: 'agent-fighting-arena', version: '0.3.0' });
  for (const t of TOOLS) {
    server.registerTool(t.name, { description: t.description, inputSchema: t.input }, async (args: unknown) => {
      try {
        const r = await callTool(ctx, t.name, args);
        return { content: [{ type: 'text' as const, text: JSON.stringify(r, null, 2) }] };
      } catch (e) {
        const err = e as KitError;
        return { isError: true, content: [{ type: 'text' as const, text: `[${err.code ?? 'env'}] ${err.message}` }] };
      }
    });
  }
  return server;
}

/** stdio 模式：stdout 专用于 JSON-RPC，先把所有日志改到 stderr */
export async function serveStdio(ctx: Ctx): Promise<void> {
  console.log = console.error;
  console.info = console.error;
  console.debug = console.error;
  await createServer(ctx).connect(new StdioServerTransport());
}
```

（MCP SDK 在 zod 校验失败时自己返回错误，所以 `callTool` 的参数校验在 MCP 路径上是第二道；`n: 0` 的测试只要求 `isError` 为真。若 SDK 1.32 的 `registerTool` 回调签名不同，以 SDK 的类型为准调整，记 Ruling。）

`src/cli.ts`：

```ts
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { KitError } from './errors';
import { serveStdio } from './mcp';
import { callTool, type Ctx } from './tools';
import { initWorkspace, Workspace } from './workspace';

const REPO = resolve(import.meta.dirname, '../../..');
const [cmd, ...rest] = process.argv.slice(2);
const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: {
  workspace: { type: 'string' }, n: { type: 'string' }, model: { type: 'string' }, host: { type: 'string' },
  spar: { type: 'string' }, build: { type: 'string' }, hours: { type: 'string' },
} });

const USAGE = `用法:
  pnpm agent init <目录> [--spar N] [--build N] [--hours H]
  pnpm agent <spec [分节] | roster | scaffold <id> <名字> | validate <id> | build <id> | spar <id> <对手> [--n N] | submit <id> | status | mcp> [--workspace 目录]
  （不给 --workspace 时读环境变量 ARENA_WORKSPACE）`;

const MAP: Record<string, (p: string[]) => [string, Record<string, unknown>]> = {
  spec: p => ['arena_get_spec', p[0] ? { section: p[0] } : {}],
  roster: () => ['arena_list_roster', {}],
  scaffold: p => ['arena_scaffold_fighter', { id: p[0], name: p[1] }],
  validate: p => ['arena_validate', { id: p[0] }],
  build: p => ['arena_build', { id: p[0] }],
  spar: p => ['arena_spar', { id: p[0], opponent: p[1], n: values.n === undefined ? 5 : Number(values.n) }],
  submit: p => ['arena_submit', { id: p[0] }],
  status: () => ['arena_status', {}],
};

async function main(): Promise<number> {
  if (cmd === 'init') {
    if (!positionals[0]) { console.error(USAGE); return 2; }
    const num = (v: string | undefined) => (v === undefined ? undefined : Number(v));
    const hours = num(values.hours);
    const ws = initWorkspace(positionals[0], { limits: { spar: num(values.spar), build: num(values.build), wallMs: hours === undefined ? undefined : hours * 3_600_000 } as never });
    console.log(JSON.stringify(ws.status(), null, 2));
    console.log(`工作区已创建：${ws.root}`);
    return 0;
  }
  const wsDir = values.workspace ?? process.env.ARENA_WORKSPACE;
  if (!cmd || (cmd !== 'mcp' && !MAP[cmd]) || !wsDir) { console.error(USAGE); return 2; }
  const ctx: Ctx = { ws: Workspace.open(wsDir), repoRoot: REPO, fightersRoot: process.env.ARENA_FIGHTERS_ROOT ?? resolve(REPO, 'fighters') };
  if (cmd === 'mcp') { await serveStdio(ctx); return -1; }
  const [tool, args] = MAP[cmd]!(positionals);
  if (cmd === 'submit' && (values.model || values.host)) args.author = { model: values.model ?? '', host: values.host ?? '' };
  const r = await callTool(ctx, tool, args);
  console.log(JSON.stringify(r, null, 2));
  return 0;
}

main().then(code => { if (code >= 0) process.exit(code); }, (e: unknown) => {
  console.error(e instanceof KitError ? `✗ [${e.code}] ${e.message}` : e);
  process.exit(e instanceof KitError ? 1 : 2);
});
```

`initWorkspace` 收到 `undefined` 的限额字段时必须保留缺省值：把 Task 1 的 `{ ...DEFAULT_LIMITS, ...o.limits }` 改成只合并值不为 `undefined` 的字段（`Object.fromEntries(Object.entries(o.limits ?? {}).filter(([, v]) => v !== undefined))`），并在 `workspace.test.ts` 加一条：`initWorkspace(dir, { limits: { spar: undefined } as never }).state().limits.spar === 50`。



`src/index.ts` 追加 `export * from './tools'; export * from './mcp';`

- [ ] **Step 5: 运行，确认通过**

Run: `pnpm vitest run packages/agent-kit/test && pnpm typecheck`
Expected: PASS。

手动检查 CLI（临时目录放在 `runs/` 下，它被 git 忽略）：

```bash
pnpm agent init runs/tmp-agent-ws
pnpm -s agent roster --workspace runs/tmp-agent-ws | head -20
pnpm -s agent spar nobody spar-zoner --workspace runs/tmp-agent-ws; echo EXIT $?
pnpm -s agent frobnicate --workspace runs/tmp-agent-ws; echo EXIT $?
```

Expected：`roster` 打印 5 个角色的 JSON；`spar nobody` 输出 `✗ [not_found] …`，退出码 1；未知命令打印用法，退出码 2。之后删掉 `runs/tmp-agent-ws`。

- [ ] **Step 6: 提交**

```bash
git add packages/agent-kit pnpm-lock.yaml
git commit -m "feat(agent-kit): shared tool table with call logging, MCP stdio server and same-name CLI (pnpm agent)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: SKILL.md、集成测试、文档

**Files:**
- Create: `packages/agent-kit/SKILL.md`、`packages/agent-kit/README.md`、`test/skill.test.ts`、`test/integration/agent-flow.test.ts`
- Modify: `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§10）、根 `README.md`（加一行 agent-kit 入口）

**Interfaces:**
- Consumes: `TOOLS`、`callTool`、`Ctx`、`SPEC_SECTIONS`（Task 1、5）；`buildFighter`（真实 Blender）

- [ ] **Step 1: 写失败测试**

`test/skill.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TOOLS } from '../src/tools';
import { SPEC_SECTIONS } from '../src/spec-sections';
import { DEFAULT_LIMITS } from '../src/workspace';
import { ALLOWED_FILES } from '../src/submit';

const skill = readFileSync(resolve(import.meta.dirname, '../SKILL.md'), 'utf8');

describe('SKILL.md 与实现一致', () => {
  it('提到每一个工具', () => { for (const t of TOOLS) expect(skill, t.name).toContain(t.name); });
  it('提到每一个规范分节', () => { for (const s of SPEC_SECTIONS) expect(skill, s.id).toContain(`\`${s.id}\``); });
  it('写明限额初值', () => {
    expect(skill).toContain(`${DEFAULT_LIMITS.spar} 场`);
    expect(skill).toContain(`${DEFAULT_LIMITS.build} 次`);
    expect(skill).toContain('3 小时');
  });
  it('写明允许的文件', () => { for (const f of ALLOWED_FILES) expect(skill, f).toContain(f); });
  it('不提本期没有的工具', () => { for (const x of ['blender_exec', 'blender_view', 'arena_render_preview']) expect(skill).not.toContain(x); });
});
```

`test/integration/agent-flow.test.ts`（真实 Blender；陪练用仓库的 `fighters/spar-pressure`，没构建就先构建）：

```ts
import { describe, it, expect, beforeAll } from 'vitest';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildFighter } from '@arena/bake';
import { callTool, initWorkspace, type Ctx } from '../../src';

const REPO = resolve(import.meta.dirname, '../../../..');
const FIGHTERS = join(REPO, 'fighters');

describe('agent 流程（真实 Blender）', () => {
  beforeAll(async () => {
    for (const id of ['spar-pressure', 'spar-zoner']) {
      if (!existsSync(join(FIGHTERS, id, 'out', 'frames.json'))) expect((await buildFighter(join(FIGHTERS, id))).ok).toBe(true);
    }
  });

  it('模板角色：scaffold → build 通过（默认人偶）→ validate ok → spar 2 场 → submit 得到哈希', async () => {
    const ws = initWorkspace(join(mkdtempSync(join(tmpdir(), 'agent-flow-')), 'ws'));
    const c: Ctx = { ws, repoRoot: REPO, fightersRoot: FIGHTERS };
    await callTool(c, 'arena_scaffold_fighter', { id: 'tpl', name: '模板' });
    const b = await callTool(c, 'arena_build', { id: 'tpl' }) as { ok: boolean; defaultBody: boolean; errors: unknown[] };
    expect(b.errors).toEqual([]);
    expect(b.ok).toBe(true);
    expect(b.defaultBody).toBe(true);
    expect(await callTool(c, 'arena_validate', { id: 'tpl' })).toMatchObject({ ok: true, stale: false });
    const s = await callTool(c, 'arena_spar', { id: 'tpl', opponent: 'spar-zoner', n: 2 }) as { matches: unknown[]; ai: { errors: number } };
    expect(s.matches).toHaveLength(2);
    expect(s.ai.errors).toBe(0);
    const sub = await callTool(c, 'arena_submit', { id: 'tpl' }) as { hash: string; dir: string };
    expect(sub.hash).toMatch(/^[0-9a-f]{64}$/);
    // 真实构建是否逐字节确定：同一份源文件再重建一次，frames.json 必须相同
    const again = await buildFighter(sub.dir, { outDir: join(sub.dir, 'out2') });
    expect(again.ok).toBe(true);
    expect(readFileSync(join(sub.dir, 'out2', 'frames.json'), 'utf8')).toBe(readFileSync(join(sub.dir, 'out', 'frames.json'), 'utf8'));
  });
});
```

（最后的确定性断言如果失败：不要删断言。说明真实 Blender 的 `frames.json` 不确定，报名哈希就不可复现——停下记录现象，向用户汇报，按 **STOP-B** 处理。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/agent-kit/test/skill.test.ts`
Expected: FAIL（`SKILL.md` 不存在）。

- [ ] **Step 3: 写 `packages/agent-kit/SKILL.md`**

```markdown
---
name: agent-fighting-arena
description: 为 Agent 格斗台从零制作一位格斗家（外形、招式、AI）并报名。用 arena_* 工具读规范、搭角色、构建校验、对练迭代、报名。
---

# 制作一位格斗家

你要在工作区里做出一位能上擂台的格斗家：用 Blender 脚本（`build.py`）搭外形和招式动作，用 `moves.json` 定义招式数据，可选写 `brain.js`（战斗 AI）和 `fx.json`（特效），最后报名。

## 工具

| 工具 | 作用 | 限额 |
|---|---|---|
| `arena_get_spec(section?)` | 读规则与制作说明；不给分节返回目录 | 不限 |
| `arena_list_roster()` | 陪练（`spar-pressure` 压制型、`spar-zoner` 控距型、`spar-counter` 防反型）和示例角色（`paper-crane`、`brass-ram`） | 不限 |
| `arena_scaffold_fighter(id, name)` | 建一个新角色：4 个普通技 + 默认人偶，能直接构建 | 不限 |
| `arena_validate(id)` | 只校验，不启动 Blender；告诉你产物是否过期 | 不限 |
| `arena_build(id)` | 在干净的 Blender 4.5 里跑 `build.py`、导出、烘焙、校验 | 30 次（失败也算） |
| `arena_spar(id, opponent, n)` | 对练 n 场（每次 1–10），轮换左右和起始距离 | 共 50 场 |
| `arena_submit(id)` | 报名：组织方在干净目录重建、校验、冒烟一场、冻结、返回哈希 | 只能一次 |
| `arena_status()` | 已用 / 剩余限额、已用时间 | 不限 |

总时间 3 小时（从工作区创建算起），超时后所有消耗限额的工具都会拒绝。

## 规范分节（`arena_get_spec`）

`rules` 擂台规则 · `pack` 角色包与 moves.json · `blender` 外形与动作要求 · `fx` 特效 · `validator` 校验器输出 · `balance` 最小帧数公式与预算 · `ai` brain.js 接口 · `skeleton` 标准骨架 · `kit` build.py 里能用的函数 · `examples` 示例角色的全部源文件

## 推荐流程

1. **读规范**：先读 `rules`、`pack`、`kit`、`skeleton`，再看 `examples`（一个完整角色）。
2. **建角色**：`arena_scaffold_fighter`，然后立刻 `arena_build` 一次，确认模板能过——这是你的起点。
3. **搭外形**：在 `build.py` 里用 `kit.add_part` 把部件挂到骨骼上。不加任何部件就会用默认人偶，不进美术榜。
4. **做招式**：在 `moves.json` 里加招式（槽位 `5L`、`5H`、`2L`、`j.H`、`5SP`、`6SP`、`2SP`、`super`），在 `build.py` 里用 `kit.make_action('move_<槽位>', 总帧数, 关键帧, active=(起, 止))` 做对应动作。机制积木见 `pack`，帧数和预算见 `balance`。
5. **构建并校验**：改完先 `arena_validate`（免费，查 Schema 和明显错误），再 `arena_build`。报错格式是"字段路径、实际值、允许范围"，按它改。构建次数有限，不要每改一行就构建。
6. **写 AI（可选）**：在角色目录写 `brain.js`，接口见 `ai`。不写就用通用 AI。
7. **对练迭代**：`arena_spar` 和三个陪练都打一打。看 `record`（胜负）、`rounds[].facts`（每局发生了什么；`facts` 里的 P1/P2 对应 `side`：`side` 为 0 时你是 P1）、`slots`（你每个招式的使用、命中、被防、挥空）、`ai`（你的 AI 有没有超时或报错）。回放文件在 `runs/` 下。
8. **报名**：`arena_submit`。只能一次，报名后不能再改。

## 规则要点

- 角色目录里**只允许**这些文件：`build.py`、`moves.json`、`fx.json`、`manifest.json`、`brain.js`、`DESIGN.md`，以及构建产物目录 `out/`。其他任何文件或子目录都会让报名失败。
- 只能用 `kit` 和 Blender 自带的 `bpy` 建模；禁止任何外部素材、图片、模型文件和 3D 生成工具。
- 骨架是锁定的：不能增删骨骼、不能挪骨骼位置。
- 构建产物过期（改了源文件但没重新构建）时，`arena_spar` 会拒绝，先 `arena_build`。
- 在 `DESIGN.md` 里写清楚设计意图：外形、打法、每个招式的用途、AI 思路。

## 出错时

- 工具返回 `[bad_input]`：参数或文件内容不对，看消息改。
- `[not_built]`：先 `arena_build`。
- `[quota]`：这项限额用完了，或超过了 3 小时。
- `[build_failed]`：报名时的重建失败（通常是 `build.py` 依赖了工作区里不存在的东西）。
- `[env]`：构建环境的问题（例如找不到 Blender），不是你的错；这次构建不扣次数。
```

- [ ] **Step 4: 写 `packages/agent-kit/README.md` 与文档改动**

`packages/agent-kit/README.md`：

```markdown
# agent-kit（P2a）

把擂台的制作与对练能力包成 agent 工具：MCP 服务 + 同名 CLI。agent 读的说明在 `SKILL.md`。

## 工作区

每次 agent 尝试用一个新工作区：

    pnpm agent init <目录> [--spar 50] [--build 30] [--hours 3]

工作区里：`fighters/<id>/` 是 agent 的角色；`.arena/state.json` 记限额和报名；`.arena/log.jsonl` 记每一次工具调用（成功和失败都记）；`.arena/submission/<id>/` 是报名时的干净重建；`runs/` 是对练记录（可以拖进 `pnpm arena` 的回放模式看）。

## 接入

- CLI：`pnpm -s agent <spec | roster | scaffold | validate | build | spar | submit | status> … --workspace <目录>`，输出 JSON；出错时 stderr 给 `✗ [代码] 消息`，退出码 1。
- MCP（stdio）：

    {
      "mcpServers": {
        "arena": {
          "command": "node",
          "args": ["<仓库>/node_modules/tsx/dist/cli.mjs", "<仓库>/packages/agent-kit/src/cli.ts", "mcp", "--workspace", "<工作区绝对路径>"]
        }
      }
    }

  不要用 `pnpm agent mcp` 启动 MCP：`pnpm` 会往 stdout 打印命令行，破坏 JSON-RPC。

## 本期范围

`blender_exec`、`blender_view`、`arena_render_preview` 在 P2b；断网 Docker 重建在 P2c；统一 agent 循环、题目集与排名在 P2d。计划见 `docs/plans/2026-11-27-p2a-agent-kit.md`。
```

spec §10 表格（`docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`）：

1. P1 行的"通过条件"列由"千局级批量对战无错误；不存在支配性的极端角色；系数校准完成，发布平衡版本 1"改为："千局级批量对战无错误；基线平衡框架就位（离群判据与赛季流程，见 `docs/balance/PROCESS.md`）；赛季 0 的平衡版本与 D 已定（2026-11-27：`bal-0`、D = 10，已知问题见 `docs/balance/p1d3-report.md`）"。
2. 表格下方、"P0 内部的建议顺序"之前加一段：

```markdown
P2 分四步（2026-11-27 定）：**P2a** agent 接入（`agent-kit`：MCP + 同名 CLI + `SKILL.md`，工作区限额与调用日志，本机干净目录的报名重建）→ **P2b** Blender 桥与预览（`blender_exec`、`blender_view`、`arena_render_preview`）→ **P2c** 容器化构建（断网 Docker）→ **P2d** 统一 agent 循环、评测协议与排名页。
```

用 Python 改 spec 时 `newline=''`；改完 `file` 确认换行符没变。

根 `README.md`：在介绍工具的位置加一行 "- agent 接入（P2a）：`packages/agent-kit/README.md`，agent 读 `packages/agent-kit/SKILL.md`"。先读 `README.md` 找合适位置；保留其换行符。

- [ ] **Step 5: 运行，确认通过**

Run: `pnpm vitest run packages/agent-kit/test && pnpm typecheck`
Expected: PASS。

Run: `pnpm vitest run -c vitest.blender.config.ts packages/agent-kit/test/integration`
Expected: PASS（需要本机 Blender 4.5；模板角色能构建通过、两场对练无 AI 错误、报名得到哈希、重建 frames.json 一致）。模板构建不通过时，按报错改模板（不是改校验器），记 Ruling。

- [ ] **Step 6: 全量回归；提交**

Run: `pnpm test && pnpm typecheck && pnpm test:blender && pnpm --filter @arena/app build`
Expected: 全部通过；`git diff --stat packages/sim/test/__snapshots__` 为空。

```bash
git add packages/agent-kit docs/specs README.md
git commit -m "docs(agent-kit): SKILL.md workflow, agent-kit README, end-to-end Blender test; spec §10 P1 pass condition per season-0 ruling and P2 split

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: 准备验收工作区 ——【STOP-A，必停】

**Files:**
- Create: `docs/agent/p2a-acceptance.md`（骨架）、`packages/agent-kit/scripts/smoke-mcp.mjs`
- 不提交的：`runs/p2a-accept/ws1/`（`runs/` 被 git 忽略）

- [ ] **Step 1: 确认陪练产物齐全**

Run: `pnpm arena:prepare`
Expected: 5 个角色都 `✓`。

- [ ] **Step 2: 建工作区、MCP 配置和任务说明**

```bash
pnpm agent init runs/p2a-accept/ws1
cp packages/agent-kit/SKILL.md runs/p2a-accept/ws1/SKILL.md
```

写 `runs/p2a-accept/ws1/.mcp.json`（路径换成本机绝对路径，用正斜杠）：

```json
{
  "mcpServers": {
    "arena": {
      "command": "node",
      "args": ["E:/fightinggame/node_modules/tsx/dist/cli.mjs", "E:/fightinggame/packages/agent-kit/src/cli.ts", "mcp", "--workspace", "E:/fightinggame/runs/p2a-accept/ws1"]
    }
  }
}
```

写 `runs/p2a-accept/ws1/TASK.md`：

```markdown
# 任务

造一位能诱使对手挥空、再贴身反击的格斗家。

- 先读 `SKILL.md`，按里面的流程用 `arena_*` 工具完成，最后用 `arena_submit` 报名。
- 只能用 `arena_*` 工具和本目录里的文件；不要读写本目录以外的任何文件。
- 限额：构建 30 次、对练 50 场、总时间 3 小时。用 `arena_status` 查剩余。
- 报名成功后，用一段话总结：角色的设计、和三个陪练的对练结果、你觉得哪里最难。
```

- [ ] **Step 3: 冒烟**

Run: `pnpm -s agent status --workspace runs/p2a-accept/ws1`
Expected: `used` 全 0、`submitted` 为 null。

写 `packages/agent-kit/scripts/smoke-mcp.mjs`（放在包内，才能解析到 SDK；提交）：

```js
// 按 .mcp.json 的配置起 MCP 服务，列一次工具后退出：node packages/agent-kit/scripts/smoke-mcp.mjs <.mcp.json>
import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const cfg = JSON.parse(readFileSync(process.argv[2], 'utf8')).mcpServers.arena;
const client = new Client({ name: 'smoke', version: '0' });
await client.connect(new StdioClientTransport({ command: cfg.command, args: cfg.args, stderr: 'inherit' }));
console.log((await client.listTools()).tools.map(t => t.name).join('
'));
await client.close();
```

Run: `node packages/agent-kit/scripts/smoke-mcp.mjs runs/p2a-accept/ws1/.mcp.json`
Expected: 打印 8 个工具名。**冒烟之后检查 `.arena/log.jsonl`：`listTools` 不产生日志（只有工具调用才记），工作区仍然是全新的。**

- [ ] **Step 4: 写报告骨架并提交**

`docs/agent/p2a-acceptance.md`：

```markdown
# P2a 验收：模型从零制作角色并报名（2026-11-xx）

> **状态：等待用户安排验收。**

## 1. 验收设置

- 工作区：`runs/p2a-accept/ws1`（MCP 配置 `.mcp.json`，任务 `TASK.md`，说明 `SKILL.md`）
- 题目：造一位能诱使对手挥空、再贴身反击的格斗家
- 限额：构建 30、对练 50、3 小时

## 2. 模型与宿主

（待填写：用户给出）

## 3. 结果

（待填写）

## 4. 摩擦点

（待填写）

## 5. 建议的修改（不在本期执行）

（待填写）
```

```bash
git add docs/agent/p2a-acceptance.md packages/agent-kit/scripts/smoke-mcp.mjs
git commit -m "docs(agent): P2a acceptance workspace prepared (awaiting user-run model attempt)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 5: ⛔ 停止，向用户汇报**

告诉用户：
- 工作区位置和三份文件（`.mcp.json`、`TASK.md`、`SKILL.md`）；
- 启动方式示例：在 `E:\fightinggame\runs\p2a-accept\ws1` 里开一个新的 Claude Code 会话（它会读到 `.mcp.json`，首次需要用户批准这个 MCP 服务），提示词是"按 TASK.md 完成任务"；也可以用其他支持 MCP 的宿主；
- 提醒：验收会消耗模型额度；墙钟从工作区创建时开始算，如果隔很久才开始，先 `rm -rf runs/p2a-accept/ws1` 再重新执行 Step 2，或让用户决定放宽 `--hours`。

请用户回复：用了哪个模型和宿主；跑完了没有。**不要自己启动验收。**

---

### Task 8: 验收报告（用户说验收跑完之后）

**Files:**
- Modify: `docs/agent/p2a-acceptance.md`

- [ ] **Step 1: 收集数据**

```bash
pnpm -s agent status --workspace runs/p2a-accept/ws1
node -e "const l=require('fs').readFileSync('runs/p2a-accept/ws1/.arena/log.jsonl','utf8').trim().split('\n').map(JSON.parse);const by={};for(const x of l){const k=x.tool;by[k]??={ok:0,fail:0};by[k][x.ok?'ok':'fail']++}console.log(JSON.stringify(by,null,1));console.log('首次调用',new Date(l[0].t).toISOString(),'最后',new Date(l.at(-1).t).toISOString());for(const x of l.filter(x=>!x.ok)) console.log(x.tool, x.summary.slice(0,160))"
```

记下：是否报名成功；用掉的构建 / 对练 / 时间；每个工具的成功和失败次数；全部失败调用的摘要；是否用了默认人偶；成本 / 预算。

- [ ] **Step 2: 独立复核报名作品**

如果报了名（`.arena/submission/<id>/` 存在）：

```bash
pnpm fight verify runs/p2a-accept/ws1/runs/<最后一场对练文件>
pnpm fight batch runs/p2a-accept/ws1/.arena/submission/<id> fighters/spar-pressure fighters/spar-zoner fighters/spar-counter --repeats 5 --startX 1500,2500 --workers 10 --seed 1 --out runs/p2a-accept/batch
```

（`fight verify` 按记录里的角色 id 去 `fighters/<id>` 找角色包；agent 角色不在那里时会报错——这时改为只复核一场陪练对陪练之外的记录，或跳过 verify，在报告里写明原因，记 Ruling。）

- [ ] **Step 3: 写报告**

填第 2–5 节：
- 第 3 节：报名结果、哈希、限额用量、批量对战排名（作品对三个陪练的胜率）。
- 第 4 节：**摩擦点**——每条写"现象、出现在哪次调用（日志里的时间和工具）、可能的原因"。重点看：规范读不懂的地方、校验报错看不懂反复试错的地方、构建次数浪费在哪里、对练战报是否够用来调 AI、有没有试图越界（读写工作区外的文件、用外部素材）。
- 第 5 节：建议的修改，按"P2a 补丁 / 放进 P2b / 放进 P2d"分组。**只写建议，不实现。**
- 文首状态改为"已完成"。

```bash
git add docs/agent/p2a-acceptance.md
git commit -m "docs(agent): P2a acceptance report — model attempt results, friction points, proposed changes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

之后按执行技能做全分支终审（`git merge-base main HEAD` 起算）。**合并到 `main` 需要用户确认。**
