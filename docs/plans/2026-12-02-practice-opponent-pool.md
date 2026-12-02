# 练习对手池 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 开发期 `arena_spar` 可以对战冻结的、匿名的 LLM 作品（练习池），池的内容与哈希进入每次尝试、账本和榜单快照；不改规则和平衡。

**Architecture:** 池是 `eval/practice/<池 id>/`（`pool.json` + 冻结的条目目录），加载与校验放在 `agent-kit`（`practice.ts`），工作区在 `init` 时把池目录和哈希记进 `.arena/state.json`。`arena_list_roster` / `arena_spar` 经 `Workspace.pool()` 取池；`eval` 负责建池（`pnpm eval pool build`）、战役配置的 `practice` 字段、开跑前校验、`attempt.json` / 账本 / `board.json` 里记池。没有池时，所有输出（包括赛果 id）与现在逐字节相同。

**Tech Stack:** TypeScript（Vitest）、zod、pnpm monorepo。纯代码和测试，不启动 Blender、不跑付费战役。

**Spec:** `docs/specs/2026-12-02-practice-opponent-pool-design.md`（§7 的取舍已定：每池 8 个、铁潮不入池、对练额度仍 50、造角色池和只写 AI 池同时做、给一句话概要）

## Global Constraints

- 不改 `packages/sim`、`packages/spec`、平衡；不触发新赛季；`packages/ai-runtime/brains/generic.js` 不动。
- 池条目匿名：编号 `practice-01…`，顺序用固定种子洗牌；agent 能看到的只有编号、角色名（manifest 的 `name`）、成本、体型、自动生成的一句话招式概要。**不给** `DESIGN.md`、模型名、战役名、得分率；冻结进池的 `manifest.json` 去掉 `author`。
- 对手源码不可读：不新增任何读取池目录的工具；`runs/` 里的对练记录不含 `brain.js` 源码。
- 对练额度仍是总共 50 场，池和陪练共用；`MAX_SPAR_PER_CALL` 不变。
- 池 / 锚点 / 参赛者的哈希必须不相交（造角色池比 `packHash`，只写 AI 池比 `brain.js` 的 sha256）；相交就拒绝。
- 池内容变动 = 新池 id；`pool build` 拒绝写入已存在的目录。
- 战役配置 `practice` 缺省或 `"none"` = 旧条件；此时 `attempt.json`、账本、`board.json` 都不出现 `practice` 键，已发布赛果的 id 必须不变（`resultId` 回归测试）。
- 不提交 `docs/project-memory/`、`eval/tasks/private/`；不合并、不推送、不跑付费战役，除非用户确认。
- 在 worktree `E:/fightinggame-practice`（分支 `feat/practice-pool`）里做。文件用 LF，提交前 `git ls-files --eol` 检查；提交说明末尾加 `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`。
- **建池（`pnpm eval pool build`）的真实运行不在本计划内**：它依赖本机已发布的战役（`apps/arena/public/campaigns/`，不进 git）和已构建的锚点；本计划只用合成数据测它。真实池的生成与提交是实验前的单独一步，需要用户确认入选名单。

## Review Focus

1. **池条目与锚点 / 参赛作品相同**：建池、开跑前、发布时都拒绝，并说出是哪个条目（Task 4、5、6 测试）。
2. **没有池时一切照旧**：不写 `practice` 键；旧工作区的 `state.json`（没有 `practice` 字段）照常打开；未加池的发布得到与改动前相同的赛果 id（Task 2、5、6 测试）。
3. **池在尝试中途被改动**：条目文件被改、被删、`pool.json` 被改，`arena_spar` 报错而不是悄悄换对手（Task 1、2、3 测试）。
4. **越权的对手 / 池**：非池编号、`practice-NN` 当自己的角色 id、AI 工作区配造角色池、造角色工作区配 AI 池（Task 2、3 测试）。
5. **泄漏**：`arena_list_roster` 的输出不含 `author`、`DESIGN.md` 文字、战役名；`runs/spar-*.json` 不含对手 `brain.js` 的源码（Task 3 测试）。

---

## 文件结构

| 文件 | 责任 |
|---|---|
| `packages/agent-kit/src/practice.ts`（新） | 池的数据结构、校验、哈希、招式概要、体型描述、`brain` 条目取 `BrainRef` |
| `packages/agent-kit/src/workspace.ts` | `WsState.practice`、`initWorkspace` 的 `practice` 选项、`Workspace.pool()`、保留 `practice-NN` 作角色 id 之外 |
| `packages/agent-kit/src/roster.ts` | `listRoster` 追加练习条目 |
| `packages/agent-kit/src/spar.ts` | 对手解析（陪练 / 池）、`byOpponent`、`.arena/spar-log.jsonl` |
| `packages/agent-kit/src/tools.ts` | `opponent` 改运行时校验；`listRoster` 传池 |
| `packages/agent-kit/src/cli.ts` | `init --practice <池目录>` |
| `packages/agent-kit/src/runner.ts` | `RunAttemptOpts.practice`、`AttemptResult.practice` |
| `packages/agent-kit/SKILL.md`、`SKILL-ai.md`、`README.md` | 练习池怎么用 |
| `packages/eval/src/practice.ts`（新） | 选取、冻结、不相交检查、`buildPool`、开跑前校验 |
| `packages/eval/src/campaign-config.ts`、`campaign.ts` | `practice` 字段、开跑前校验、传给 `runAttempt` |
| `packages/eval/src/publish.ts` | 快照 / 账本里记池，发布时再查不相交 |
| `packages/eval/src/cli.ts`、`eval/README.md` | `pnpm eval pool build` |

测试：`packages/agent-kit/test/practice.test.ts`（新）、`ai-workspace.test.ts`、`workspace.test.ts`、`roster.test.ts`、`spar.test.ts`、`tools.test.ts`；`packages/eval/test/practice.test.ts`（新）、`campaign-config.test.ts`、`campaign.test.ts`、`publish.test.ts`。

---

### Task 1: 池的数据结构、校验、哈希、概要（agent-kit）

**Files:**
- Create: `packages/agent-kit/src/practice.ts`
- Create: `packages/agent-kit/test/practice.test.ts`
- Modify: `packages/agent-kit/test/fixtures.ts`（加 `writePool`）
- Modify: `packages/agent-kit/src/index.ts`（加 `export * from './practice';`）

**Interfaces:**
- Produces（后面所有任务依赖这些名字和签名）：
  - `type PoolKind = 'fighter' | 'brain'`
  - `PRACTICE_ID: RegExp`（`/^practice-\d{2,}$/`）、`isPracticeId(id: string): boolean`
  - `interface PoolEntry { id: string; hash: string; tier: 'strong' | 'mid' | 'weak'; cost: { total: number; budget: number } | null; origin: { campaign: string; v: number; entryId: string; rate: number; rules: string } }`
  - `interface PoolManifest { v: 1; id: string; kind: PoolKind; frozenAt: string; seed: number; entries: PoolEntry[] }`
  - `interface LoadedPool { dir: string; manifest: PoolManifest; hash: string }`
  - `entryFiles(kind: PoolKind, dir: string): string[]`、`entryHash(kind: PoolKind, dir: string): string`
  - `poolHash(m: Pick<PoolManifest, 'kind' | 'entries'>): string`
  - `loadPool(dir: string, o?: { verify?: boolean }): LoadedPool`（`verify` 缺省 true：逐条核对条目哈希）
  - `poolEntryDir(pool: LoadedPool, id: string): string`、`verifyPoolEntry(pool: LoadedPool, id: string): void`
  - `loadPoolBrain(dir: string, name: string): BrainRef`
  - `summarizeMoves(moves: { moves: Record<string, { block: string; guard?: string; knockdown?: string }> }): string`
  - `describeBody(body?: { height?: number; arm?: number; leg?: number; wings?: boolean; tail?: boolean } | null): string`
  - `practiceEntries(pool: LoadedPool): RosterEntry[]`
  - 测试夹具 `writePool(dir: string, o?: { kind?: PoolKind; n?: number; id?: string }): string`

- [ ] **Step 1: 写夹具 `writePool`**

在 `packages/agent-kit/test/fixtures.ts` 末尾追加（并在顶部补 `import { entryHash, type PoolKind, type PoolManifest } from '../src/practice';`；`mkdirSync` / `writeFileSync` / `join` 已有；`rmSync` 不需要）：

```ts
export const POOL_BRAIN = (i: number) => `export function init() {} export function decide() { return { dir: 5 }; } // SECRET-SOURCE-${i}`;

/** 写一个合成练习池：fighter 池每条是已构建的合成角色，brain 池每条只有 brain.js；返回池目录 */
export function writePool(dir: string, o: { kind?: PoolKind; n?: number; id?: string } = {}): string {
  const kind = o.kind ?? 'fighter';
  const n = o.n ?? 3;
  mkdirSync(dir, { recursive: true });
  const tiers = ['strong', 'mid', 'weak'] as const;
  const entries: PoolManifest['entries'] = [];
  for (let i = 1; i <= n; i++) {
    const id = `practice-${String(i).padStart(2, '0')}`;
    const d = join(dir, id);
    if (kind === 'fighter') {
      writeBuilt(d, { brain: POOL_BRAIN(i), manifest: { specVersion: '0.3', name: `对手${i}`, body: { height: 1.1, wings: i === 1 } } });
    } else {
      mkdirSync(d, { recursive: true });
      writeFileSync(join(d, 'brain.js'), POOL_BRAIN(i));
    }
    entries.push({
      id, hash: entryHash(kind, d), tier: tiers[(i - 1) % 3]!, cost: kind === 'fighter' ? { total: 300 + i, budget: 1000 } : null,
      origin: { campaign: 'orig-campaign', v: 1, entryId: `orig-entry-${i}`, rate: 0.5, rules: 'rules-0.5' },
    });
  }
  const m: PoolManifest = { v: 1, id: o.id ?? 'test-pool', kind, frozenAt: '2026-12-02T00:00:00.000Z', seed: 1, entries };
  writeFileSync(join(dir, 'pool.json'), JSON.stringify(m, null, 2));
  return dir;
}
```

- [ ] **Step 2: 写失败的测试**

`packages/agent-kit/test/practice.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describeBody, entryHash, isPracticeId, loadPool, loadPoolBrain, poolEntryDir, poolHash, practiceEntries, summarizeMoves, verifyPoolEntry } from '../src/practice';
import { writePool } from './fixtures';

const tmp = () => mkdtempSync(join(tmpdir(), 'pool-'));

describe('练习池：编号与哈希', () => {
  it('只有 practice-NN 是池编号', () => {
    expect(['practice-01', 'practice-12', 'practice-100'].every(isPracticeId)).toBe(true);
    expect(['practice-1', 'practice-aa', 'spar-zoner', 'xpractice-01', 'practice-01x'].some(isPracticeId)).toBe(false);
  });
  it('条目哈希只看池里的文件：改 brain.js 就变，加 build.py / DESIGN.md 不变', () => {
    const dir = writePool(join(tmp(), 'p'), { n: 1 });
    const d = join(dir, 'practice-01');
    const h = entryHash('fighter', d);
    writeFileSync(join(d, 'DESIGN.md'), '# 泄漏\n');
    writeFileSync(join(d, 'build.py'), '# changed\n');
    expect(entryHash('fighter', d)).toBe(h);
    writeFileSync(join(d, 'brain.js'), '// changed');
    expect(entryHash('fighter', d)).not.toBe(h);
  });
  it('池哈希与条目顺序无关，但随内容和类型变化', () => {
    const a = loadPool(writePool(join(tmp(), 'a'), { n: 3 })).manifest;
    const rev = { kind: a.kind, entries: [...a.entries].reverse() };
    expect(poolHash(rev)).toBe(poolHash(a));
    expect(poolHash({ ...a, entries: a.entries.slice(1) })).not.toBe(poolHash(a));
    expect(poolHash({ ...a, kind: 'brain' })).not.toBe(poolHash(a));
  });
});

describe('loadPool', () => {
  it('读出清单并给出池哈希', () => {
    const dir = writePool(join(tmp(), 'p'), { n: 4 });
    const p = loadPool(dir);
    expect(p.manifest.entries).toHaveLength(4);
    expect(p.hash).toBe(poolHash(p.manifest));
    expect(poolEntryDir(p, 'practice-02')).toBe(join(dir, 'practice-02'));
  });
  it('条目文件被改：verify 时报错并指出是哪个条目；verify:false 时放过，单条核对仍然报错', () => {
    const dir = writePool(join(tmp(), 'p'), { n: 2 });
    writeFileSync(join(dir, 'practice-02', 'brain.js'), '// tampered');
    expect(() => loadPool(dir)).toThrow(/practice-02/);
    const p = loadPool(dir, { verify: false });
    expect(() => verifyPoolEntry(p, 'practice-01')).not.toThrow();
    expect(() => verifyPoolEntry(p, 'practice-02')).toThrow(/practice-02/);
  });
  it('条目目录被删：报错', () => {
    const dir = writePool(join(tmp(), 'p'), { n: 2 });
    rmSync(join(dir, 'practice-01'), { recursive: true });
    expect(() => loadPool(dir)).toThrow(/practice-01/);
  });
  it('清单不合法（缺字段、编号重复、非 practice 编号、多余字段）：报错', () => {
    const dir = writePool(join(tmp(), 'p'), { n: 2 });
    const f = join(dir, 'pool.json');
    const m = JSON.parse(readFileSync(f, 'utf8'));
    const bad = (x: unknown) => { writeFileSync(f, JSON.stringify(x)); expect(() => loadPool(dir)).toThrow(); };
    bad({ ...m, entries: [m.entries[0], m.entries[0]] });
    bad({ ...m, entries: [{ ...m.entries[0], id: 'spar-zoner' }] });
    bad({ ...m, entries: [] });
    bad({ ...m, extra: 1 });
    bad({ ...m, kind: 'nope' });
  });
  it('不是池目录：报错', () => {
    expect(() => loadPool(tmp())).toThrow(/pool\.json/);
  });
});

describe('招式概要与体型描述', () => {
  const mv = (block: string, extra: object = {}) => ({ block, guard: 'mid', knockdown: 'none', ...extra });
  it('按固定顺序列出特征，没有特征就说只有普通攻击', () => {
    expect(summarizeMoves({ moves: { '5L': mv('strike'), '5SP': mv('projectile'), '2L': mv('strike', { guard: 'low' }), '6SP': mv('command_grab') } })).toBe('含飞行道具、指令投、下段攻击');
    expect(summarizeMoves({ moves: { '5L': mv('strike'), '2SP': mv('anti_air'), super: mv('rush') } })).toBe('含对空技、突进技');
    expect(summarizeMoves({ moves: { '5L': mv('strike'), '5H': mv('strike') } })).toBe('只有普通攻击');
  });
  it('体型：缺省按标准 1.00，带翅膀 / 尾巴时注明', () => {
    expect(describeBody(undefined)).toBe('标准体型');
    expect(describeBody({ height: 1.1, arm: 0.95 })).toBe('身高 1.10 · 手臂 0.95 · 腿长 1.00');
    expect(describeBody({ wings: true, tail: true })).toBe('标准体型，带翅膀、尾巴');
  });
});

describe('practiceEntries / loadPoolBrain', () => {
  it('fighter 池：编号、名字、成本、体型、概要，不含 author 和来源', () => {
    const p = loadPool(writePool(join(tmp(), 'p'), { n: 2 }));
    const r = practiceEntries(p);
    expect(r.map(x => x.id)).toEqual(['practice-01', 'practice-02']);
    expect(r[0]).toMatchObject({ role: 'practice', name: '对手1', built: true, cost: { total: 301, budget: 1000 } });
    expect(r[0]!.body).toBe('身高 1.10 · 手臂 1.00 · 腿长 1.00，带翅膀');
    const text = JSON.stringify(r);
    expect(text).not.toContain('orig-campaign');
    expect(text).not.toContain('orig-entry');
    expect(text).not.toContain('SECRET-SOURCE');
  });
  it('brain 池：名字就是编号，没有成本和体型；loadPoolBrain 返回 BrainRef', () => {
    const p = loadPool(writePool(join(tmp(), 'p'), { kind: 'brain', n: 1 }));
    const r = practiceEntries(p)[0]!;
    expect(r).toMatchObject({ id: 'practice-01', name: 'practice-01', cost: null, body: null });
    expect(JSON.stringify(r)).not.toContain('SECRET-SOURCE');
    const b = loadPoolBrain(poolEntryDir(p, 'practice-01'), 'practice-01');
    expect(b.name).toBe('practice-01');
    expect(b.source).toContain('SECRET-SOURCE-1');
    expect(b.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(b.strategy).toEqual({});
  });
});
```

- [ ] **Step 3: 跑测试确认失败**

Run: `pnpm vitest run packages/agent-kit/test/practice.test.ts`
Expected: FAIL，`Cannot find module '../src/practice'`（或夹具 import 报同样的错）。

- [ ] **Step 4: 实现 `practice.ts`**

```ts
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { BrainRef } from '@arena/harness';
import { strategyDefaults, validateManifest } from '@arena/spec';
import { z } from 'zod';
import { KitError } from './errors';
import type { RosterEntry } from './roster';

export type PoolKind = 'fighter' | 'brain';
export const PRACTICE_ID = /^practice-\d{2,}$/;
export const isPracticeId = (id: string): boolean => PRACTICE_ID.test(id);

const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');

const entrySchema = z.object({
  id: z.string().regex(PRACTICE_ID),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  tier: z.enum(['strong', 'mid', 'weak']),
  cost: z.object({ total: z.number(), budget: z.number() }).strict().nullable(),
  origin: z.object({ campaign: z.string(), v: z.number().int(), entryId: z.string(), rate: z.number(), rules: z.string() }).strict(),
}).strict();
const manifestSchema = z.object({
  v: z.literal(1),
  id: z.string().regex(/^[a-z0-9][a-z0-9.@_-]*$/),
  kind: z.enum(['fighter', 'brain']),
  frozenAt: z.string(),
  seed: z.number().int(),
  entries: z.array(entrySchema).min(1),
}).strict();
export type PoolEntry = z.infer<typeof entrySchema>;
export type PoolManifest = z.infer<typeof manifestSchema>;
export interface LoadedPool { dir: string; manifest: PoolManifest; hash: string }

/** 池条目里参与哈希的文件（不含 build.py、DESIGN.md）；brain 条目只有 brain.js 与可选的 manifest.json（策略旋钮） */
const FILES: Record<PoolKind, string[]> = {
  fighter: ['fx.json', 'manifest.json', 'brain.js', 'moves.json'],
  brain: ['brain.js', 'manifest.json'],
};
export const entryFiles = (kind: PoolKind, dir: string): string[] => FILES[kind].filter(f => existsSync(join(dir, f)));

export function entryHash(kind: PoolKind, dir: string): string {
  const parts = entryFiles(kind, dir).map(f => `${f}\n${sha(readFileSync(join(dir, f)))}\n`).join('');
  const frames = kind === 'fighter' ? `out/frames.json\n${sha(readFileSync(join(dir, 'out', 'frames.json')))}\n` : '';
  return sha(parts + frames);
}

export function poolHash(m: Pick<PoolManifest, 'kind' | 'entries'>): string {
  return sha(JSON.stringify({ kind: m.kind, entries: [...m.entries].sort((a, b) => a.id.localeCompare(b.id)).map(e => [e.id, e.hash]) }));
}

export const poolEntryDir = (pool: LoadedPool, id: string): string => join(pool.dir, id);

export function verifyPoolEntry(pool: LoadedPool, id: string): void {
  const e = pool.manifest.entries.find(x => x.id === id);
  if (!e) throw new KitError('not_found', `练习池 ${pool.manifest.id} 里没有 ${id}`);
  const dir = poolEntryDir(pool, id);
  const need = pool.manifest.kind === 'fighter' ? join(dir, 'out', 'frames.json') : join(dir, 'brain.js');
  if (!existsSync(need)) throw new KitError('env', `练习池条目 ${id} 缺少 ${need}`);
  if (entryHash(pool.manifest.kind, dir) !== e.hash) throw new KitError('env', `练习池条目 ${id} 与冻结时不一致（池 ${pool.manifest.id}）`);
}

export function loadPool(dirIn: string, o: { verify?: boolean } = {}): LoadedPool {
  const dir = resolve(dirIn);
  const file = join(dir, 'pool.json');
  if (!existsSync(file)) throw new KitError('bad_input', `不是练习池（缺少 pool.json）：${dir}`);
  const p = manifestSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!p.success) throw new KitError('bad_input', `练习池清单不合法 ${file}：${p.error.issues.map(i => `${i.path.join('.') || '清单'}: ${i.message}`).join('；')}`);
  const ids = p.data.entries.map(e => e.id);
  const dup = ids.find((x, i) => ids.indexOf(x) !== i);
  if (dup) throw new KitError('bad_input', `练习池清单里编号重复：${dup}`);
  const pool: LoadedPool = { dir, manifest: p.data, hash: poolHash(p.data) };
  if (o.verify ?? true) for (const id of ids) verifyPoolEntry(pool, id);
  return pool;
}

/** brain 条目：brain.js 源码 + manifest 里的策略旋钮默认值 */
export function loadPoolBrain(dir: string, name: string): BrainRef {
  const source = readFileSync(join(dir, 'brain.js'), 'utf8');
  const mp = join(dir, 'manifest.json');
  const m = existsSync(mp) ? validateManifest(JSON.parse(readFileSync(mp, 'utf8'))) : null;
  if (m && !m.ok) throw new KitError('env', `练习池条目 ${name} 的 manifest.json 不合法`);
  return { name, source, hash: sha(source), strategy: strategyDefaults(m?.manifest ?? null) };
}

type MovesLike = { moves: Record<string, { block: string; guard?: string; knockdown?: string }> };
const BLOCK_WORDS: [string, string][] = [['projectile', '飞行道具'], ['command_grab', '指令投'], ['anti_air', '对空技'], ['rush', '突进技'], ['counter', '反击技'], ['teleport', '瞬移'], ['buff', '强化']];
/** 一句话招式概要：只列"有没有"，不给数值和帧数 */
export function summarizeMoves(m: MovesLike): string {
  const defs = Object.values(m.moves);
  const words = BLOCK_WORDS.filter(([b]) => defs.some(d => d.block === b)).map(([, w]) => w);
  if (defs.some(d => d.block === 'strike' && d.guard === 'low')) words.push('下段攻击');
  return words.length ? `含${words.join('、')}` : '只有普通攻击';
}

type BodyLike = { height?: number; arm?: number; leg?: number; wings?: boolean; tail?: boolean };
export function describeBody(b?: BodyLike | null): string {
  const f = (v: number | undefined) => (v ?? 1).toFixed(2);
  const dims = b && (b.height !== undefined || b.arm !== undefined || b.leg !== undefined) ? `身高 ${f(b.height)} · 手臂 ${f(b.arm)} · 腿长 ${f(b.leg)}` : '标准体型';
  const extras = [b?.wings ? '翅膀' : null, b?.tail ? '尾巴' : null].filter(Boolean);
  return extras.length ? `${dims}，带${extras.join('、')}` : dims;
}

const readJson = (p: string): any => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);

/** `arena_list_roster` 里的练习条目：不含 author、DESIGN、来源、得分率 */
export function practiceEntries(pool: LoadedPool): RosterEntry[] {
  return pool.manifest.entries.map(e => {
    const d = poolEntryDir(pool, e.id);
    if (pool.manifest.kind === 'brain') {
      const summary = '对手 AI（驾驶公共角色），只能通过对练观察它的打法';
      return { id: e.id, role: 'practice', style: summary, name: e.id, summary, built: true, cost: null, body: null };
    }
    const manifest = readJson(join(d, 'manifest.json'));
    const summary = summarizeMoves(readJson(join(d, 'moves.json')));
    return { id: e.id, role: 'practice', style: summary, name: manifest?.name ?? e.id, summary, built: true, cost: e.cost, body: describeBody(manifest?.body) };
  });
}
```

在 `roster.ts` 里把 `RosterEntry` 改成（本步只改类型，`listRoster` 下个任务改）：

```ts
export interface RosterEntry { id: string; role: 'sparring' | 'example' | 'practice'; style: string; name: string; summary: string; built: boolean; cost: { total: number; budget: number } | null; body?: string | null }
```

`index.ts` 追加 `export * from './practice';`。

- [ ] **Step 5: 跑测试确认通过**

Run: `pnpm vitest run packages/agent-kit/test/practice.test.ts packages/agent-kit/test/roster.test.ts`
Expected: PASS。若 `describeBody` 的两个断言失败，按测试里的期望字符串调整格式（测试是规格）。

- [ ] **Step 6: 提交**

```bash
git add packages/agent-kit/src/practice.ts packages/agent-kit/src/roster.ts packages/agent-kit/src/index.ts packages/agent-kit/test/practice.test.ts packages/agent-kit/test/fixtures.ts
git commit -m "feat(agent-kit): 练习池的数据结构、校验、哈希与招式概要"
```

---

### Task 2: 工作区接入池（`init --practice`、`Workspace.pool()`）

**Files:**
- Modify: `packages/agent-kit/src/workspace.ts`
- Modify: `packages/agent-kit/src/cli.ts`
- Modify: `packages/agent-kit/test/ai-workspace.test.ts`（加 AI 工作区配池的用例）
- Modify: `packages/agent-kit/test/workspace.test.ts`（加造角色工作区配池、保留编号的用例）

**Interfaces:**
- Consumes: Task 1 的 `loadPool`、`isPracticeId`、`PoolKind`、`LoadedPool`
- Produces:
  - `WsState.practice?: { id: string; dir: string; hash: string; kind: PoolKind }`
  - `initWorkspace(dir, { …, practice?: { dir: string } })`
  - `Workspace.pool(): LoadedPool | null`（对条目只做清单级校验：池哈希必须等于 init 时记下的）
  - `Workspace.fighterDir('practice-01')` 抛 `bad_input`
  - CLI：`pnpm agent init <目录> --practice <池目录>`

- [ ] **Step 1: 写失败的测试**

`packages/agent-kit/test/workspace.test.ts` 追加（顶部补 `import { mkdtempSync } ...`、`writePool` 等；按该文件现有 import 风格补齐）：

```ts
describe('练习池', () => {
  const tmp = () => mkdtempSync(join(tmpdir(), 'wsp-'));
  it('造角色工作区：记下池 id、目录、哈希、类型；pool() 读得出', () => {
    const root = tmp();
    const pool = writePool(join(root, 'pool'), { id: 'pool-a' });
    const ws = initWorkspace(join(root, 'ws'), { practice: { dir: pool } });
    const s = ws.state();
    expect(s.practice).toMatchObject({ id: 'pool-a', kind: 'fighter' });
    expect(s.practice!.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(ws.pool()!.manifest.entries).toHaveLength(3);
  });
  it('不给池：state 里没有 practice 键，pool() 为 null；旧工作区（无该字段）照常打开', () => {
    const root = tmp();
    const ws = initWorkspace(join(root, 'ws'));
    expect('practice' in ws.state()).toBe(false);
    expect(ws.pool()).toBeNull();
  });
  it('造角色工作区配 brain 池：拒绝，且不留下半成品工作区', () => {
    const root = tmp();
    const pool = writePool(join(root, 'pool'), { kind: 'brain' });
    expect(() => initWorkspace(join(root, 'ws'), { practice: { dir: pool } })).toThrow(/brain.*fighter|fighter.*brain/);
    expect(existsSync(join(root, 'ws'))).toBe(false);
  });
  it('池在尝试中途被改（增删条目、改清单）：pool() 报错而不是换对手', () => {
    const root = tmp();
    const pool = writePool(join(root, 'pool'));
    const ws = initWorkspace(join(root, 'ws'), { practice: { dir: pool } });
    const f = join(pool, 'pool.json');
    const m = JSON.parse(readFileSync(f, 'utf8'));
    writeFileSync(f, JSON.stringify({ ...m, entries: m.entries.slice(1) }));
    expect(() => ws.pool()).toThrow(/不一致/);
  });
  it('practice-NN 不能当自己的角色 id', () => {
    const { ws } = tmpWs();
    expect(() => ws.fighterDir('practice-01')).toThrow(/重名|保留/);
    expect(() => ws.fighterDir('practice-ab')).not.toThrow();
  });
});
```

`packages/agent-kit/test/ai-workspace.test.ts` 追加：

```ts
it('AI 工作区配 brain 池通过，配 fighter 池拒绝', () => {
  const root = mkdtempSync(join(tmpdir(), 'aiws-'));
  const fightersRoot = writeRoster(root);
  const brainPool = writePool(join(root, 'bp'), { kind: 'brain' });
  const fighterPool = writePool(join(root, 'fp'), { kind: 'fighter' });
  const ws = initWorkspace(join(root, 'ws'), { ai: { fighter: 'paper-crane', fightersRoot }, practice: { dir: brainPool } });
  expect(ws.state().practice).toMatchObject({ kind: 'brain' });
  expect(() => initWorkspace(join(root, 'ws2'), { ai: { fighter: 'paper-crane', fightersRoot }, practice: { dir: fighterPool } })).toThrow(/brain/);
});
```
（补 `import { writePool } from './fixtures'`。）

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run packages/agent-kit/test/workspace.test.ts packages/agent-kit/test/ai-workspace.test.ts`
Expected: FAIL（`practice` 选项不存在 / `ws.pool is not a function`）。

- [ ] **Step 3: 实现**

`workspace.ts`：

1. 顶部加 `import { isPracticeId, loadPool, type LoadedPool, type PoolKind } from './practice';`
2. `WsState` 末尾加 `practice?: { id: string; dir: string; hash: string; kind: PoolKind }`。
3. `initWorkspace` 的 `o` 类型加 `practice?: { dir: string }`；在 `if (existsSync(statePath(root))) throw …` 之后、`mkdirSync` 之前插入：

```ts
  let practice: WsState['practice'];
  if (o.practice) {
    const pool = loadPool(o.practice.dir);
    const want: PoolKind = o.ai ? 'brain' : 'fighter';
    if (pool.manifest.kind !== want) throw new KitError('bad_input', `练习池 ${pool.manifest.id} 是 ${pool.manifest.kind} 池，这个工作区（${o.ai ? '只写 AI 题' : '造角色题'}）需要 ${want} 池`);
    practice = { id: pool.manifest.id, dir: pool.dir, hash: pool.hash, kind: want };
  }
```
并在构造 `s: WsState` 时追加 `...(practice ? { practice } : {})`。

4. `Workspace` 里加：

```ts
  /** 本工作区的练习池；没配池返回 null。条目的哈希在对练用到它时再核对，这里只核对池清单与 init 时一致 */
  pool(): LoadedPool | null {
    const p = this.state().practice;
    if (!p) return null;
    const pool = loadPool(p.dir, { verify: false });
    if (pool.hash !== p.hash) throw new KitError('env', `练习池 ${p.id} 与初始化时不一致（${p.hash.slice(0, 12)} → ${pool.hash.slice(0, 12)}）：池在尝试中途被改动过`);
    return pool;
  }
```
5. `fighterDir` 里 `ROSTER.some` 之后加：`if (isPracticeId(id)) throw new KitError('bad_input', \`角色 id "${id}" 是练习池的保留编号\`);`

`cli.ts`：`parseArgs` options 加 `practice: { type: 'string' }`；USAGE 的 init 行加 `[--practice <池目录>]`；`initWorkspace(...)` 的选项里加 `...(values.practice ? { practice: { dir: resolve(values.practice) } } : {})`（`resolve` 已 import）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run packages/agent-kit/test/workspace.test.ts packages/agent-kit/test/ai-workspace.test.ts packages/agent-kit/test/practice.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/agent-kit/src/workspace.ts packages/agent-kit/src/cli.ts packages/agent-kit/test/workspace.test.ts packages/agent-kit/test/ai-workspace.test.ts
git commit -m "feat(agent-kit): 工作区接入练习池（init --practice、Workspace.pool、保留编号）"
```

---

### Task 3: `arena_list_roster` / `arena_spar` 支持练习对手，增加 `byOpponent`

**Files:**
- Modify: `packages/agent-kit/src/roster.ts`、`spar.ts`、`tools.ts`
- Modify: `packages/agent-kit/test/roster.test.ts`、`spar.test.ts`、`tools.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `practiceEntries`、`poolEntryDir`、`verifyPoolEntry`、`loadPoolBrain`；Task 2 的 `Workspace.pool()`、`WsState.task`
- Produces:
  - `listRoster(fightersRoot: string, pool?: LoadedPool | null): RosterEntry[]`（陪练 + 示例在前，练习条目在后）
  - `opponentIds(ws: Workspace): string[]`
  - `interface OpponentTally { win: number; loss: number; draw: number; rounds: { won: number; lost: number } }`
  - `SparResult.byOpponent: Record<string, OpponentTally>`（本工作区这个角色截至本次调用累计的全部对练，含陪练）
  - `arena_spar` 的 `opponent` 为字符串，运行时校验

- [ ] **Step 1: 写失败的测试**

`roster.test.ts` 追加：

```ts
it('给了池：练习条目排在陪练和示例后面，role 为 practice', () => {
  const { fightersRoot, root } = tmpWs();
  const pool = loadPool(writePool(join(root, 'pool'), { n: 2 }));
  const r = listRoster(fightersRoot, pool);
  expect(r.map(x => x.id)).toEqual([...ROSTER.map(x => x.id), 'practice-01', 'practice-02']);
  expect(r.filter(x => x.role === 'practice')).toHaveLength(2);
});
it('不给池：与以前完全一样', () => {
  const { fightersRoot } = tmpWs();
  expect(listRoster(fightersRoot).map(x => x.id)).toEqual(ROSTER.map(x => x.id));
  expect(listRoster(fightersRoot, null).map(x => x.id)).toEqual(ROSTER.map(x => x.id));
});
```
（补 `import { join } from 'node:path'; import { loadPool } from '../src/practice'; import { writePool } from './fixtures';`）

`spar.test.ts` 追加（顶部补 `initWorkspace`、`writePool`、`writeRoster`、`mkdtempSync` 等 import）：

```ts
describe('练习对手', () => {
  const poolWs = (kind: 'fighter' | 'brain' = 'fighter') => {
    const root = mkdtempSync(join(tmpdir(), 'sparp-'));
    const fightersRoot = writeRoster(join(root, 'repo'));
    const pool = writePool(join(root, 'pool'), { kind, n: 3 });
    const ws = initWorkspace(join(root, 'ws'), { practice: { dir: pool }, ...(kind === 'brain' ? { ai: { fighter: 'paper-crane', fightersRoot } } : {}) });
    return { root, ws, fightersRoot, pool };
  };

  it('fighter 池：能打池里的对手，用池里角色的身体和自带 AI；记录文件名带池编号', async () => {
    const { ws, fightersRoot } = poolWs();
    writeBuilt(ws.fighterDir('aa'));
    const r = await spar(ws, 'aa', 'practice-02', 2, { fightersRoot });
    expect(r.opponent).toBe('practice-02');
    expect(r.matches[0]!.file).toMatch(/spar-001-practice-02\.json$/);
    const rec = JSON.parse(readFileSync(r.matches[0]!.file, 'utf8'));
    expect([rec.p1.id, rec.p2.id]).toContain('practice-02');
  }, 120_000);

  it('brain 池：对手驾驶工作区题目的公共角色，AI 是池里的 brain.js；记录里没有 brain 源码', async () => {
    const { ws, fightersRoot } = poolWs('brain');
    const r = await spar(ws, 'mirror', 'practice-01', 1, { fightersRoot });
    const text = readFileSync(r.matches[0]!.file, 'utf8');
    expect(text).not.toContain('SECRET-SOURCE');
    const rec = JSON.parse(text);
    const opp = rec.p1.brain === 'practice-01' ? rec.p1 : rec.p2;
    expect(opp.brain).toBe('practice-01');
    expect(opp.id).toBe('paper-crane');
  }, 120_000);

  it('非池编号、没配池时用池编号：not_found，错误里列出可选编号，不扣费', async () => {
    const { ws, fightersRoot } = poolWs();
    writeBuilt(ws.fighterDir('aa'));
    await expect(spar(ws, 'aa', 'practice-09', 1, { fightersRoot })).rejects.toMatchObject({ code: 'not_found', message: expect.stringContaining('practice-01') });
    expect(ws.status().used.spar).toBe(0);
    const plain = tmpWs();
    writeBuilt(plain.ws.fighterDir('aa'));
    await expect(spar(plain.ws, 'aa', 'practice-01', 1, { fightersRoot: plain.fightersRoot })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('池条目被改：对练拒绝且不扣费（别的条目不受影响）', async () => {
    const { ws, fightersRoot, pool } = poolWs();
    writeBuilt(ws.fighterDir('aa'));
    writeFileSync(join(pool, 'practice-03', 'brain.js'), '// tampered');
    await expect(spar(ws, 'aa', 'practice-03', 1, { fightersRoot })).rejects.toThrow(/practice-03/);
    expect(ws.status().used.spar).toBe(0);
    await expect(spar(ws, 'aa', 'practice-01', 1, { fightersRoot })).resolves.toBeTruthy();
  }, 120_000);

  it('byOpponent 累计本角色对每个对手的战绩（跨多次调用，含陪练），场次与总数一致', async () => {
    const { ws, fightersRoot } = poolWs();
    writeBuilt(ws.fighterDir('aa'));
    await spar(ws, 'aa', 'practice-01', 2, { fightersRoot });
    await spar(ws, 'aa', 'spar-zoner', 1, { fightersRoot });
    const r = await spar(ws, 'aa', 'practice-01', 1, { fightersRoot });
    expect(Object.keys(r.byOpponent).sort()).toEqual(['practice-01', 'spar-zoner']);
    const t = r.byOpponent['practice-01']!;
    expect(t.win + t.loss + t.draw).toBe(3);
    const z = r.byOpponent['spar-zoner']!;
    expect(z.win + z.loss + z.draw).toBe(1);
    expect(r.remainingSpar).toBe(46);
  }, 180_000);

  it('没有池的工作区：byOpponent 照样有；结果字段只多这一项', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    const r = await spar(ws, 'aa', 'spar-counter', 1, { fightersRoot });
    expect(Object.keys(r.byOpponent)).toEqual(['spar-counter']);
  }, 120_000);
});
```

`tools.test.ts` 追加两条：

```ts
it('arena_list_roster：配了池就带练习条目，输出里没有 author / 来源 / 源码', async () => {
  const root = mkdtempSync(join(tmpdir(), 'toolp-'));
  const fightersRoot = writeRoster(join(root, 'repo'));
  const pool = writePool(join(root, 'pool'));
  const ws = initWorkspace(join(root, 'ws'), { practice: { dir: pool } });
  const out = (await callTool({ ws, repoRoot: root, fightersRoot } as never, 'arena_list_roster', {})) as { id: string; role: string }[];
  expect(out.filter(x => x.role === 'practice').map(x => x.id)).toEqual(['practice-01', 'practice-02', 'practice-03']);
  const text = JSON.stringify(out);
  for (const leak of ['orig-campaign', 'orig-entry', 'SECRET-SOURCE', 'author', 'DESIGN']) expect(text).not.toContain(leak);
});
it('arena_spar 的 opponent 不再是静态枚举：任意字符串都能进到运行时校验', async () => {
  const { ws, fightersRoot } = tmpWs();
  const r = await callTool({ ws, repoRoot: '.', fightersRoot } as never, 'arena_spar', { id: 'aa', opponent: 'nobody', n: 1 }).catch(e => e);
  expect(r).toMatchObject({ code: expect.stringMatching(/not_found|bad_input/) });
});
```
（`callTool` 对抛错的处理以现有 tools.test.ts 的写法为准——若它把错误包装成返回值，则改成断言返回值里的错误码；关键是**不再因 zod 枚举失败而在到达 `spar` 之前被拒**。）

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run packages/agent-kit/test/roster.test.ts packages/agent-kit/test/spar.test.ts packages/agent-kit/test/tools.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`roster.ts`：

```ts
import { practiceEntries, type LoadedPool } from './practice';
// …
export function listRoster(fightersRoot: string, pool?: LoadedPool | null): RosterEntry[] {
  const base = ROSTER.map(r => { /* 原来的 map 体不变 */ });
  return pool ? [...base, ...practiceEntries(pool)] : base;
}
```
（`practice.ts` 只 `import type` roster，没有循环。）

`spar.ts`：

```ts
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadPack, runBrainMatch, type Entrant, type SlotStats } from '@arena/harness';
import { loadPoolBrain, poolEntryDir, verifyPoolEntry } from './practice';
import { ROSTER, rosterDir } from './roster';

export interface OpponentTally { win: number; loss: number; draw: number; rounds: { won: number; lost: number } }
// SparResult 加：byOpponent: Record<string, OpponentTally>

export const opponentIds = (ws: Workspace): string[] => [...ROSTER.map(r => r.id), ...(ws.pool()?.manifest.entries.map(e => e.id) ?? [])];

/** 陪练 / 示例角色 → 公共目录里的角色；练习条目 → 池里的角色（fighter 池），或"公共角色 + 池里的 brain"（brain 池） */
function resolveOpponent(ws: Workspace, opponent: string, fightersRoot: string): Entrant {
  if (ROSTER.some(r => r.id === opponent)) return { pack: loadPack(rosterDir(fightersRoot, opponent)) };
  const pool = ws.pool();
  if (!pool?.manifest.entries.some(e => e.id === opponent)) throw new KitError('not_found', `没有对手 ${opponent}；可选：${opponentIds(ws).join('、')}`);
  verifyPoolEntry(pool, opponent);
  const dir = poolEntryDir(pool, opponent);
  if (pool.manifest.kind === 'fighter') return { pack: loadPack(dir) };
  const task = ws.state().task;
  if (task?.kind !== 'ai') throw new KitError('env', '只写 AI 的练习池只能用在 AI 题工作区');
  return { pack: loadPack(join(fightersRoot, task.fighter)), brain: loadPoolBrain(dir, opponent) };
}
```

在 `spar()` 里把 `const oppDir = rosterDir(...)` 和 `const opp = loadPack(oppDir)` 换成 `const opp = resolveOpponent(ws, opponent, o.fightersRoot);`（放在原来 `rosterDir` 的位置：`fighterDir` 之后、`isFresh` 之前，保持"未知对手先于未构建"的顺序）；对阵时 `{ pack: side === 0 ? self : opp }` 改为 `side === 0 ? { pack: self } : opp` 的等价写法：

```ts
const me: Entrant = { pack: self };
const rec = await runBrainMatch({ p1: side === 0 ? me : opp, p2: side === 0 ? opp : me, seed, startX });
```

每场结束后追加日志，循环外汇总：

```ts
const logFile = join(ws.root, '.arena', 'spar-log.jsonl');
// 每场（在 matches.push 之前）：
appendFileSync(logFile, JSON.stringify({ id, opponent, result: …, wins: [rec.result.wins[side], rec.result.wins[1 - side]] }) + '\n');
// 循环后：
const byOpponent: Record<string, OpponentTally> = {};
for (const line of (existsSync(logFile) ? readFileSync(logFile, 'utf8') : '').split('\n').filter(Boolean)) {
  const l = JSON.parse(line) as { id: string; opponent: string; result: 'win' | 'loss' | 'draw'; wins: [number, number] };
  if (l.id !== id) continue;
  const t = (byOpponent[l.opponent] ??= { win: 0, loss: 0, draw: 0, rounds: { won: 0, lost: 0 } });
  t[l.result]++; t.rounds.won += l.wins[0]; t.rounds.lost += l.wins[1];
}
```
返回值加 `byOpponent`。（`.arena/` 在工作区里，`arena_read_file` 的白名单不含它；agent 看不到日志本身，只看到汇总。）

`tools.ts`：

- `arena_list_roster`：`run: c => listRoster(c.fightersRoot, c.ws.pool())`，描述改为 `'列出陪练（spar-*）、示例角色，以及（配了练习池时）练习对手（practice-NN）：名字、风格 / 概要、成本、体型'`。
- `arena_spar`：`opponent: z.string().describe('对手 id：陪练、示例角色，或 arena_list_roster 里的练习对手编号（practice-NN）')`，描述里"和陪练或示例角色对练"改成"和陪练、示例角色或练习对手对练"，并说明返回里的 `byOpponent` 是对每个对手的累计战绩。移除不再使用的 `ROSTER` import（若 `tools.ts` 别处没用）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run packages/agent-kit`
Expected: PASS（整个 agent-kit 包；已有的 spar / roster / tools / mcp 测试不能因 `byOpponent` 或 schema 变化而失败——若 `mcp.test.ts` 校验过 `arena_spar` 的 schema，按新 schema 更新其期望）。

- [ ] **Step 5: 提交**

```bash
git add packages/agent-kit/src packages/agent-kit/test
git commit -m "feat(agent-kit): arena_spar 支持练习对手，新增 byOpponent；list_roster 带练习条目"
```

---

### Task 4: `pnpm eval pool build`（选取、冻结、不相交检查）

**Files:**
- Create: `packages/eval/src/practice.ts`
- Create: `packages/eval/test/practice.test.ts`
- Modify: `packages/eval/src/cli.ts`（`pool build` 子命令与用法）
- Modify: `packages/eval/src/index.ts`（若有，加 `export * from './practice'`）

**Interfaces:**
- Consumes: Task 1 的 `entryHash`、`poolHash`、`loadPool`、`poolEntryDir`、`PoolManifest`、`PoolKind`、`LoadedPool`；`@arena/harness` 的 `loadPack`；`./publish` 的 `Board` 类型
- Produces:
  - `PRACTICE_DIR`（`<repo>/eval/practice`）、`POOL_SEED = 20261202`
  - `type Tier = 'strong' | 'mid' | 'weak'`、`tierOf(rate)`（≥ 0.6 强，< 0.35 弱，其余中）、`quotas(size)`（8 → 强 3 / 中 3 / 弱 2）
  - `interface Candidate { campaign; v; entryId; rate; rules; name; cost; dir }`
  - `readCandidates(campaign: string, publicDir: string): Candidate[]`（取该战役最新版本榜里 `kind==='entry'` 的作品）
  - `selectEntries(cands: Candidate[], size: number, seed: number): (Candidate & { tier: Tier })[]`（确定性）
  - `interface Forbidden { what: string; ids: Set<string> }`
  - `dirIdentity(kind: PoolKind, dir: string): string`（fighter → `loadPack(dir).packHash`；brain → `brain.js` 的 sha256）
  - `forbiddenFromDirs(kind: PoolKind, what: string, dirs: string[]): Forbidden`
  - `assertDisjoint(pool: LoadedPool, forbidden: Forbidden[]): void`
  - `buildPool(o: { campaigns: string[]; kind: PoolKind; size: number; seed: number; publicDir: string; outDir: string; forbidden: Forbidden[]; now?: () => Date }): PoolManifest`

- [ ] **Step 1: 写失败的测试**

`packages/eval/test/practice.test.ts`。用合成的"已发布战役"：每个候选一个平铺目录（`moves.json`、`frames.json`、`manifest.json`（带 `author`）、`brain.js`、`fx.json`、`fighter.glb`、`anim.json`），以及 `versions.json` 与 `v1/board.json`（只需 `works`、`snapshot.tournament.own.rules`）。

```ts
import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPool, poolEntryDir } from '@arena/agent-kit';
import { makeTestPack } from '@arena/spec/testing';
import { assertDisjoint, buildPool, dirIdentity, forbiddenFromDirs, quotas, readCandidates, selectEntries, tierOf, type Candidate } from '../src/practice';

const tmp = () => mkdtempSync(join(tmpdir(), 'evpool-'));
const BRAIN = (tag: string) => `export function init() {} export function decide() { return { dir: 5 }; } // ${tag}`;

/** 合成一个已发布战役：rates 里每个数是一个参赛作品的得分率；再加一个锚点（kind: anchor，不该成为候选） */
function publishedCampaign(publicDir: string, name: string, rates: number[], o: { body?: (i: number) => string } = {}) {
  const root = join(publicDir, 'campaigns', name);
  const v1 = join(root, 'v1');
  mkdirSync(join(v1, 'fighters'), { recursive: true });
  writeFileSync(join(root, 'versions.json'), JSON.stringify([{ v: 1, id: 'x', publishedAt: 't', publisher: null }]));
  const works = rates.map((rate, i) => {
    const entryId = `${name}-e${i + 1}`;
    const d = join(v1, 'fighters', entryId);
    mkdirSync(d, { recursive: true });
    const { moves, frames } = makeTestPack();
    writeFileSync(join(d, 'moves.json'), JSON.stringify(o.body ? { ...moves, tag: o.body(i) } : { ...moves }));
    writeFileSync(join(d, 'frames.json'), JSON.stringify({ ...frames, tag: `${name}-${i}` }));
    writeFileSync(join(d, 'fx.json'), '{}');
    writeFileSync(join(d, 'fighter.glb'), 'glb');
    writeFileSync(join(d, 'anim.json'), '{}');
    writeFileSync(join(d, 'brain.js'), BRAIN(`${name}-${i}`));
    writeFileSync(join(d, 'manifest.json'), JSON.stringify({ specVersion: '0.3', name: `角色${name}${i}`, author: { model: 'grok-4.6', host: 'grok' } }));
    return { key: `c/t/a${i + 1}`, entryId, kind: 'entry', name: `角色${name}${i}`, cost: { total: 500 + i, budget: 1000, costs: {} }, own: { rate } };
  });
  works.push({ key: 'anchor/a', entryId: 'anchor-a', kind: 'anchor', name: 'A', cost: null, own: { rate: 0.99 } } as never);
  writeFileSync(join(v1, 'board.json'), JSON.stringify({ works, snapshot: { tournament: { own: { rules: 'rules-0.5' } } } }));
  return publicDir;
}

describe('分档与名额', () => {
  it('得分率分档：≥0.6 强，<0.35 弱，其余中', () => {
    expect([0.883, 0.6, 0.599, 0.35, 0.349, 0.2].map(tierOf)).toEqual(['strong', 'strong', 'mid', 'mid', 'weak', 'weak']);
  });
  it('名额：8 个 = 强 3 / 中 3 / 弱 2；总和恒等于 size，每档至少 1', () => {
    expect(quotas(8)).toEqual({ strong: 3, mid: 3, weak: 2 });
    for (const n of [3, 4, 5, 6, 7, 8, 9, 10]) {
      const q = quotas(n);
      expect(q.strong + q.mid + q.weak).toBe(n);
      expect(Math.min(q.strong, q.mid, q.weak)).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('selectEntries', () => {
  const cand = (campaign: string, i: number, rate: number): Candidate => ({ campaign, v: 1, entryId: `${campaign}-${i}`, rate, rules: 'r', name: 'n', cost: null, dir: '/x' });
  const many = [...[0.9, 0.8, 0.7, 0.65].map((r, i) => cand('a', i, r)), ...[0.5, 0.4, 0.36].map((r, i) => cand('a', 10 + i, r)), ...[0.3, 0.2, 0.1].map((r, i) => cand('b', i, r)), ...[0.95, 0.45].map((r, i) => cand('b', 10 + i, r))];
  it('同样的输入和种子得到同样的选择；换种子可能不同；档位名额对得上', () => {
    const a = selectEntries(many, 8, 1);
    expect(selectEntries(many, 8, 1)).toEqual(a);
    const count = (t: string) => a.filter(x => x.tier === t).length;
    expect([count('strong'), count('mid'), count('weak')]).toEqual([3, 3, 2]);
    expect(new Set(a.map(x => x.entryId)).size).toBe(8);
  });
  it('某档不够：从还有剩余的档里补；候选不够 size 或缺整个一档：报错', () => {
    const noWeak = many.filter(c => c.rate >= 0.35);
    expect(() => selectEntries(noWeak, 8, 1)).toThrow(/弱/);
    expect(() => selectEntries(many.slice(0, 5), 8, 1)).toThrow(/凑不够/);
    const fewMid = many.filter(c => !(c.rate >= 0.35 && c.rate < 0.6) || c.rate === 0.5);
    expect(selectEntries(fewMid, 8, 1)).toHaveLength(8);
  });
});

describe('readCandidates', () => {
  it('取最新版本榜里的参赛作品，不含锚点', () => {
    const pub = publishedCampaign(tmp(), 'c1', [0.9, 0.5, 0.2]);
    const c = readCandidates('c1', pub);
    expect(c.map(x => x.entryId)).toEqual(['c1-e1', 'c1-e2', 'c1-e3']);
    expect(c[0]).toMatchObject({ rate: 0.9, rules: 'rules-0.5', cost: { total: 500, budget: 1000 }, v: 1 });
  });
});

describe('buildPool', () => {
  const base = () => {
    const pub = tmp();
    publishedCampaign(pub, 'c1', [0.9, 0.8, 0.7, 0.5, 0.4]);
    publishedCampaign(pub, 'c2', [0.3, 0.2, 0.1, 0.65]);
    return { pub, out: join(tmp(), 'pool-x') };
  };
  const opts = (b: { pub: string; out: string }, extra: object = {}) => ({ campaigns: ['c1', 'c2'], kind: 'fighter' as const, size: 8, seed: 5, publicDir: b.pub, outDir: b.out, forbidden: [], now: () => new Date('2026-12-02T00:00:00Z'), ...extra });

  it('冻结 8 个：编号匿名、顺序随机、清单可被 loadPool 校验；manifest 去掉 author；没有 DESIGN.md', () => {
    const b = base();
    const m = buildPool(opts(b));
    expect(m.id).toBe('pool-x');
    expect(m.entries.map(e => e.id)).toEqual(Array.from({ length: 8 }, (_, i) => `practice-0${i + 1}`));
    const pool = loadPool(b.out);
    expect(pool.manifest.entries).toHaveLength(8);
    for (const e of pool.manifest.entries) {
      const d = poolEntryDir(pool, e.id);
      expect(existsSync(join(d, 'out', 'frames.json'))).toBe(true);
      expect(existsSync(join(d, 'out', 'fighter.glb'))).toBe(true);
      expect(existsSync(join(d, 'DESIGN.md'))).toBe(false);
      expect(JSON.parse(readFileSync(join(d, 'manifest.json'), 'utf8')).author).toBeUndefined();
    }
    // 编号顺序与来源顺序无关（洗过牌）：编号 01–08 对应的来源不是 c1-e1…按原顺序
    const origin = m.entries.map(e => e.origin.entryId);
    expect(origin).not.toEqual([...origin].sort());
  });
  it('同样的输入得到同样的池（清单逐字节一致，除了输出目录）', () => {
    const a = base(); const b = base();
    buildPool(opts(a)); buildPool(opts(b, { campaigns: ['c1', 'c2'] }));
    const strip = (o: string) => readFileSync(join(o, 'pool.json'), 'utf8');
    expect(strip(a.out).replace(/pool-x/g, '')).toBe(strip(b.out).replace(/pool-x/g, ''));
  });
  it('输出目录已存在：拒绝（池内容变动 = 新池 id）', () => {
    const b = base();
    buildPool(opts(b));
    expect(() => buildPool(opts(b))).toThrow(/已存在/);
  });
  it('与禁用集合相交（锚点 / 参赛作品）：拒绝，并说出是哪个条目', () => {
    const b = base();
    const probe = join(tmp(), 'probe');
    buildPool(opts(b, { outDir: probe }));
    const taken = dirIdentity('fighter', poolEntryDir(loadPool(probe), 'practice-03'));
    const b2 = { pub: b.pub, out: join(tmp(), 'pool-y') };
    expect(() => buildPool(opts(b2, { forbidden: [{ what: '锚点', ids: new Set([taken]) }] }))).toThrow(/锚点/);
    expect(existsSync(b2.out)).toBe(false);
  });
  it('brain 类型：只冻结 brain.js 与去掉 author 的 manifest', () => {
    const b = base();
    const m = buildPool(opts(b, { kind: 'brain' }));
    const pool = loadPool(b.out);
    const d = poolEntryDir(pool, m.entries[0]!.id);
    expect(existsSync(join(d, 'brain.js'))).toBe(true);
    expect(existsSync(join(d, 'moves.json'))).toBe(false);
    expect(m.entries[0]!.cost).toBeNull();
  });
});

describe('assertDisjoint / forbiddenFromDirs', () => {
  it('池里的条目与某个目录同一性相同就报错', () => {
    const b = { pub: tmp(), out: join(tmp(), 'pool-z') };
    publishedCampaign(b.pub, 'c1', [0.9, 0.5, 0.2]);
    buildPool({ campaigns: ['c1'], kind: 'brain', size: 3, seed: 1, publicDir: b.pub, outDir: b.out, forbidden: [] });
    const pool = loadPool(b.out);
    const clash = join(tmp(), 'w');
    mkdirSync(clash, { recursive: true });
    writeFileSync(join(clash, 'brain.js'), readFileSync(join(poolEntryDir(pool, 'practice-02'), 'brain.js')));
    expect(() => assertDisjoint(pool, [forbiddenFromDirs('brain', '参赛作品', [clash])])).toThrow(/practice-02.*参赛作品/);
    const other = join(tmp(), 'o');
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, 'brain.js'), '// other');
    expect(() => assertDisjoint(pool, [forbiddenFromDirs('brain', '参赛作品', [other])])).not.toThrow();
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run packages/eval/test/practice.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现 `packages/eval/src/practice.ts`**

```ts
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { entryHash, poolEntryDir, poolHash, type LoadedPool, type PoolEntry, type PoolKind, type PoolManifest } from '@arena/agent-kit';
import { loadPack } from '@arena/harness';
import { REPO_ROOT } from './anchors';
import type { Board } from './publish';

export const PRACTICE_DIR = join(REPO_ROOT, 'eval', 'practice');
export const POOL_SEED = 20261202;
export type Tier = 'strong' | 'mid' | 'weak';

const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');
const readJson = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;

export const tierOf = (rate: number): Tier => (rate >= 0.6 ? 'strong' : rate < 0.35 ? 'weak' : 'mid');
export function quotas(size: number): Record<Tier, number> {
  const strong = Math.round(size * 0.375);
  const weak = Math.round(size * 0.25);
  return { strong, mid: size - strong - weak, weak };
}

export interface Candidate { campaign: string; v: number; entryId: string; rate: number; rules: string; name: string; cost: { total: number; budget: number } | null; dir: string }

/** 已发布战役最新版本的参赛作品（不含锚点 / 基线）；dir 是发布目录里的平铺文件夹 */
export function readCandidates(campaign: string, publicDir: string): Candidate[] {
  const root = join(publicDir, 'campaigns', campaign);
  const versions = readJson<{ v: number }[]>(join(root, 'versions.json'));
  const v = Math.max(...versions.map(e => e.v));
  const board = readJson<Board>(join(root, `v${v}`, 'board.json'));
  return board.works.filter(w => w.kind === 'entry').map(w => ({
    campaign, v, entryId: w.entryId, rate: w.own.rate, rules: board.snapshot.tournament.own.rules, name: w.name,
    cost: w.cost ? { total: w.cost.total, budget: w.cost.budget } : null, dir: join(root, `v${v}`, 'fighters', w.entryId),
  }));
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled<T>(xs: readonly T[], rnd: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}

/** 按档位名额选条目；同档内先洗牌，再在各战役之间轮流取，让来源分散。同样的输入和种子 → 同样的选择 */
export function selectEntries(cands: Candidate[], size: number, seed: number): (Candidate & { tier: Tier })[] {
  if (size < 3) throw new Error('池至少 3 个条目（强中弱各 1）');
  if (cands.length < size) throw new Error(`候选只有 ${cands.length} 个，凑不够 ${size} 个`);
  const rnd = mulberry32(seed);
  const by: Record<Tier, Candidate[]> = { strong: [], mid: [], weak: [] };
  for (const c of shuffled(cands, rnd)) by[tierOf(c.rate)].push(c);
  for (const t of ['strong', 'mid', 'weak'] as const) if (!by[t].length) throw new Error(`候选里没有${{ strong: '强', mid: '中', weak: '弱' }[t]}档（得分率${t === 'strong' ? ' ≥ 0.6' : t === 'weak' ? ' < 0.35' : ' 0.35–0.6'}）的作品，不能凑出强中弱各有的池`);
  const interleave = (xs: Candidate[]) => {
    const groups = new Map<string, Candidate[]>();
    for (const x of xs) (groups.get(x.campaign) ?? groups.set(x.campaign, []).get(x.campaign)!).push(x);
    const out: Candidate[] = [];
    while (out.length < xs.length) for (const g of groups.values()) { const x = g.shift(); if (x) out.push(x); }
    return out;
  };
  const q = quotas(size);
  const ordered = { strong: interleave(by.strong), mid: interleave(by.mid), weak: interleave(by.weak) };
  const picked: (Candidate & { tier: Tier })[] = [];
  const left: (Candidate & { tier: Tier })[] = [];
  for (const t of ['strong', 'mid', 'weak'] as const) {
    ordered[t].forEach((c, i) => (i < q[t] ? picked : left).push({ ...c, tier: t }));
  }
  // 某档名额没填满：按 中 → 强 → 弱 的顺序从剩下的里补
  for (const t of ['mid', 'strong', 'weak'] as const) for (const c of left.filter(x => x.tier === t)) if (picked.length < size) picked.push(c);
  return picked;
}

/** 平铺的发布目录 → 池条目目录（fighter：根目录放源文件，out/ 放帧表和渲染文件；brain：只放 brain.js 与 manifest.json）。manifest 去掉 author */
function freezeEntry(kind: PoolKind, src: string, dst: string): void {
  mkdirSync(dst, { recursive: true });
  const copy = (name: string, to = name) => { if (existsSync(join(src, name))) { mkdirSync(join(dst, to, '..'), { recursive: true }); copyFileSync(join(src, name), join(dst, to)); } };
  const files = kind === 'fighter' ? ['moves.json', 'fx.json', 'brain.js'] : ['brain.js'];
  for (const f of files) copy(f);
  if (existsSync(join(src, 'manifest.json'))) {
    const { author: _a, ...m } = readJson<Record<string, unknown>>(join(src, 'manifest.json'));
    writeFileSync(join(dst, 'manifest.json'), JSON.stringify(m, null, 2));
  }
  if (kind === 'fighter') for (const f of ['frames.json', 'fighter.glb', 'anim.json']) copy(f, join('out', f));
}

export interface Forbidden { what: string; ids: Set<string> }
/** 条目的"同一性"：造角色池比帧表+招式（packHash），只写 AI 池比 brain.js 的哈希 */
export function dirIdentity(kind: PoolKind, dir: string): string {
  return kind === 'fighter' ? loadPack(dir).packHash : sha(readFileSync(join(dir, 'brain.js')));
}
export const forbiddenFromDirs = (kind: PoolKind, what: string, dirs: string[]): Forbidden => ({ what, ids: new Set(dirs.map(d => dirIdentity(kind, d))) });

export function assertDisjoint(pool: LoadedPool, forbidden: Forbidden[]): void {
  for (const e of pool.manifest.entries) {
    const id = dirIdentity(pool.manifest.kind, poolEntryDir(pool, e.id));
    for (const f of forbidden) if (f.ids.has(id)) throw new Error(`练习池 ${pool.manifest.id} 的 ${e.id}（来自 ${e.origin.campaign} 的 ${e.origin.entryId}）与${f.what}是同一件作品：练习池不能含有考试用的对手`);
  }
}

export interface BuildPoolOpts {
  campaigns: string[]; kind: PoolKind; size: number; seed: number; publicDir: string; outDir: string;
  /** 锚点、当前战役参赛作品等不许进池的同一性集合 */
  forbidden: Forbidden[];
  now?: () => Date;
}

export function buildPool(o: BuildPoolOpts): PoolManifest {
  if (existsSync(o.outDir) && readdirSync(o.outDir).length) throw new Error(`输出目录已存在且非空：${o.outDir}（池内容变动必须换新池 id）`);
  const cands = o.campaigns.flatMap(c => readCandidates(c, o.publicDir));
  const chosen = shuffled(selectEntries(cands, o.size, o.seed), mulberry32(o.seed ^ 0x9e3779b9));
  // 先写到临时目录，通过不相交检查后再整体拷到输出目录：检查失败不留下半成品
  const stage = join(mkdtempSync(join(tmpdir(), 'pool-')), basename(o.outDir));
  mkdirSync(stage, { recursive: true });
  const entries: PoolEntry[] = chosen.map((c, i) => {
    const id = `practice-${String(i + 1).padStart(2, '0')}`;
    const dst = join(stage, id);
    freezeEntry(o.kind, c.dir, dst);
    return { id, hash: entryHash(o.kind, dst), tier: c.tier, cost: o.kind === 'fighter' ? c.cost : null, origin: { campaign: c.campaign, v: c.v, entryId: c.entryId, rate: c.rate, rules: c.rules } };
  });
  const manifest: PoolManifest = { v: 1, id: basename(o.outDir), kind: o.kind, frozenAt: (o.now ?? (() => new Date()))().toISOString(), seed: o.seed, entries };
  assertDisjoint({ dir: stage, manifest, hash: poolHash(manifest) }, o.forbidden);
  writeFileSync(join(stage, 'pool.json'), JSON.stringify(manifest, null, 2) + '\n');
  mkdirSync(o.outDir, { recursive: true });
  cpSync(stage, o.outDir, { recursive: true });
  return manifest;
}
```

- [ ] **Step 4: CLI**

`packages/eval/src/cli.ts`：用法里加 `pnpm eval pool build <战役[,战役…]> --kind fighter|brain --out eval/practice/<池 id> [--size 8] [--seed N] [--public apps/arena/public]`；`parseArgs` options 加 `kind: { type: 'string' }, size: { type: 'string', default: '8' }, seed: { type: 'string' }, public: { type: 'string' }`；在 `main()` 里（`cmd === 'campaign'` 之前，因为 `file` 会是 `'build'`）加：

```ts
  if (cmd === 'pool' && positionals[0] === 'build') {
    const camps = positionals[1]?.split(',').filter(Boolean);
    if (!camps?.length || !values.out || (values.kind !== 'fighter' && values.kind !== 'brain')) throw new Error('用法：pnpm eval pool build <战役[,战役…]> --kind fighter|brain --out eval/practice/<池 id> [--size 8] [--seed N]');
    const kind = values.kind;
    const publicDir = join(REPO_ROOT, values.public ?? 'apps/arena/public');
    // 禁用集合：锚点（造角色池）；已提交的参赛作品由开跑前 / 发布时再查
    const anchors = kind === 'fighter' ? await ensureAnchorsBuilt() : [];
    const m = buildPool({
      campaigns: camps, kind, size: posInt(values.size, 'size'), seed: values.seed === undefined ? POOL_SEED : posInt(values.seed, 'seed'),
      publicDir, outDir: join(REPO_ROOT, values.out), forbidden: kind === 'fighter' ? [forbiddenFromDirs('fighter', '赛季锚点', anchors.map(a => a.dir))] : [],
    });
    console.log(`练习池 ${m.id}（${m.kind}）：${m.entries.length} 个条目，哈希 ${poolHash(m).slice(0, 12)}\n${m.entries.map(e => `  ${e.id}  ${e.tier}  来自 ${e.origin.campaign}/${e.origin.entryId}（得分率 ${e.origin.rate.toFixed(3)}）`).join('\n')}`);
    return 0;
  }
```
补 import：`ensureAnchorsBuilt` 来自 `./anchors`，`buildPool, forbiddenFromDirs, POOL_SEED` 来自 `./practice`，`poolHash` 来自 `@arena/agent-kit`。`packages/eval/src/index.ts` 若存在导出清单，补 `export * from './practice';`。

- [ ] **Step 5: 跑测试确认通过**

Run: `pnpm vitest run packages/eval/test/practice.test.ts && pnpm tsc -p packages/eval --noEmit`
Expected: PASS；类型检查无错（若仓库的类型检查命令不同，用 `package.json` 里的脚本）。

- [ ] **Step 6: 提交**

```bash
git add packages/eval/src/practice.ts packages/eval/src/cli.ts packages/eval/src/index.ts packages/eval/test/practice.test.ts
git commit -m "feat(eval): pnpm eval pool build：按档位选取、冻结、不相交检查"
```

---

### Task 5: 战役配置 `practice`、开跑前校验、`attempt.json` 记录

**Files:**
- Modify: `packages/eval/src/campaign-config.ts`、`packages/eval/src/campaign.ts`、`packages/eval/src/practice.ts`
- Modify: `packages/agent-kit/src/runner.ts`
- Modify: `packages/eval/test/campaign-config.test.ts`、`campaign.test.ts`、`packages/agent-kit/test/runner.test.ts`

**Interfaces:**
- Consumes: Task 2 的 `initWorkspace({ practice })`；Task 4 的 `assertDisjoint`、`forbiddenFromDirs`、`PRACTICE_DIR`、`loadPool`
- Produces:
  - `CampaignConfig.practice?: string`；`practiceId(cfg: Pick<CampaignConfig, 'practice'>): string | null`（缺省 / `"none"` → null）
  - `RunAttemptOpts.practice?: { dir: string }`；`AttemptResult.practice?: { id: string; hash: string; kind: PoolKind }`（没配池时**没有这个键**）
  - `assertPracticeReady(cfg: CampaignConfig, o?: { practiceRoot?: string; anchors?: { id: string; dir: string }[] }): Promise<LoadedPool | null>`
  - `runCampaign(cfg, { …, practiceRoot?, anchors? })`：开跑前调用 `assertPracticeReady`，给每次 `run` 传 `practice: { dir }`

- [ ] **Step 1: 写失败的测试**

`campaign-config.test.ts`（沿用该文件写临时配置文件的辅助；下面用 `write(cfg)` 指代它，按现有写法补齐）：

```ts
it('practice：写池 id 通过；"none" 等同没写；非法 id 拒绝', () => {
  expect(loadCampaign(write({ ...base, practice: 'fighter-pool-1' })).practice).toBe('fighter-pool-1');
  expect(practiceId(loadCampaign(write({ ...base, practice: 'none' })))).toBeNull();
  expect(practiceId(loadCampaign(write(base)))).toBeNull();
  expect(() => loadCampaign(write({ ...base, practice: '../x' }))).toThrow(/practice/);
});
```

`campaign.test.ts`：

```ts
describe('练习池', () => {
  const poolRoot = () => { const r = mkdtempSync(join(tmpdir(), 'cpool-')); return { r, dir: writePoolFor(r, 'fp1', 'fighter') }; };
  it('配了池：开跑前校验通过，run 收到 practice.dir；没配池：run 的参数里没有 practice 键', async () => {
    const calls: any[] = [];
    const { r } = poolRoot();
    const cfg = { ...baseCfg(), practice: 'fp1' };
    await runCampaign(cfg as never, { run: async o => { calls.push(o); return fakeResult(o); }, practiceRoot: r, anchors: [] });
    expect(calls.every(c => c.practice?.dir === join(r, 'fp1'))).toBe(true);
    const calls2: any[] = [];
    await runCampaign(baseCfg() as never, { run: async o => { calls2.push(o); return fakeResult(o); } });
    expect(calls2.every(c => !('practice' in c))).toBe(true);
  });
  it('池不存在 / 条目被改 / 类型与题型不符 / 与锚点相同：开跑前拒绝，一次尝试都没跑', async () => {
    const calls: any[] = [];
    const run = async (o: any) => { calls.push(o); return fakeResult(o); };
    const { r } = poolRoot();
    await expect(runCampaign({ ...baseCfg(), practice: 'nope' } as never, { run, practiceRoot: r, anchors: [] })).rejects.toThrow(/nope/);
    writeFileSync(join(r, 'fp1', 'practice-01', 'brain.js'), '// tampered');
    await expect(runCampaign({ ...baseCfg(), practice: 'fp1' } as never, { run, practiceRoot: r, anchors: [] })).rejects.toThrow(/practice-01/);
    const { r: r2 } = poolRoot();
    await expect(runCampaign({ ...aiCfg(), practice: 'fp1' } as never, { run, practiceRoot: r2, anchors: [] })).rejects.toThrow(/brain/);
    const { r: r3 } = poolRoot();
    const anchor = join(r3, 'anchor-x');
    cpSync(join(r3, 'fp1', 'practice-02'), anchor, { recursive: true });
    await expect(runCampaign({ ...baseCfg(), practice: 'fp1' } as never, { run, practiceRoot: r3, anchors: [{ id: 'x', dir: anchor }] })).rejects.toThrow(/practice-02.*锚点/);
    expect(calls).toHaveLength(0);
  });
});
```
这里 `writePoolFor`（造 `eval/practice/<id>` 结构的合成池，复用 agent-kit 夹具逻辑：`packages/eval/test/fixtures.ts` 加一个同样的 `writePool`，从 `@arena/agent-kit` 的 `entryHash`/`poolHash` 取值）、`baseCfg()`、`aiCfg()`、`fakeResult(o)` 按 `campaign.test.ts` 现有的辅助写法补齐（现有测试里已有构造配置和假 `run` 的写法，照用）。

`packages/agent-kit/test/runner.test.ts`：

```ts
it('配了练习池：attempt.json 里记 {id, hash, kind}（不含目录）；没配：没有 practice 键', async () => {
  // 沿用该文件现有的假 spawn 写法跑两次 runAttempt：一次带 practice: { dir }，一次不带
  const withPool = JSON.parse(readFileSync(join(a.workspace, '.arena', 'attempt.json'), 'utf8'));
  expect(withPool.practice).toEqual({ id: 'test-pool', hash: expect.stringMatching(/^[0-9a-f]{64}$/), kind: 'fighter' });
  expect(JSON.stringify(withPool.practice)).not.toContain(poolDir);
  const without = JSON.parse(readFileSync(join(b.workspace, '.arena', 'attempt.json'), 'utf8'));
  expect('practice' in without).toBe(false);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run packages/eval/test/campaign-config.test.ts packages/eval/test/campaign.test.ts packages/agent-kit/test/runner.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`campaign-config.ts`：接口加 `practice?: string`（注释：练习池 id，`eval/practice/<id>`；缺省或 `"none"` = 只有陪练和示例的旧条件）；zod 加 `practice: id.optional()`（`id` 是文件里已有的 `^[a-z0-9][a-z0-9.@_-]*$` 校验）；底部加 `export const practiceId = (cfg: Pick<CampaignConfig, 'practice'>): string | null => (cfg.practice && cfg.practice !== 'none' ? cfg.practice : null);`

`runner.ts`：`RunAttemptOpts` 加 `practice?: { dir: string }`；`initWorkspace(wsDir, { …, ...(o.practice ? { practice: { dir: o.practice.dir } } : {}) })`；`AttemptResult` 加 `practice?: { id: string; hash: string; kind: 'fighter' | 'brain' }`；构造 `result` 前取 `const pr = ws.state().practice;`，在 `result` 里加 `...(pr ? { practice: { id: pr.id, hash: pr.hash, kind: pr.kind } } : {})`。

`eval/src/practice.ts` 追加：

```ts
import { loadPool } from '@arena/agent-kit';
import { ensureAnchorsBuilt } from './anchors';
import { isAiCampaign, practiceId, type CampaignConfig } from './campaign-config';
import { planCampaign } from './campaign';
import type { AttemptResult } from '@arena/agent-kit';

/** 战役里已报名作品的目录（供不相交检查）：`<工作区>/.arena/submission/<id>` */
export function submittedDirs(cfg: CampaignConfig): string[] {
  const dirs: string[] = [];
  for (const r of planCampaign(cfg)) {
    if (r.status !== 'submitted') continue;
    const a = readJson<AttemptResult>(join(r.workspace, '.arena', 'attempt.json'));
    if (a.submission) dirs.push(join(r.workspace, '.arena', 'submission', a.submission.id));
  }
  return dirs;
}

/** 开跑前：池存在、条目没被改、类型与题型相符、与锚点和已报名作品不相交。没配池返回 null */
export async function assertPracticeReady(cfg: CampaignConfig, o: { practiceRoot?: string; anchors?: { id: string; dir: string }[] } = {}): Promise<LoadedPool | null> {
  const id = practiceId(cfg);
  if (!id) return null;
  const dir = join(o.practiceRoot ?? PRACTICE_DIR, id);
  if (!existsSync(join(dir, 'pool.json'))) throw new Error(`战役 ${cfg.name} 要用练习池 ${id}，但 ${dir} 不存在`);
  const pool = loadPool(dir);
  const want: PoolKind = isAiCampaign(cfg) ? 'brain' : 'fighter';
  if (pool.manifest.kind !== want) throw new Error(`战役 ${cfg.name} 是${want === 'brain' ? '只写 AI' : '造角色'}题，练习池 ${id} 却是 ${pool.manifest.kind} 池`);
  const forbidden: Forbidden[] = [];
  if (want === 'fighter') forbidden.push(forbiddenFromDirs('fighter', '赛季锚点', (o.anchors ?? await ensureAnchorsBuilt()).map(a => a.dir)));
  const mine = submittedDirs(cfg);
  if (mine.length) forbidden.push(forbiddenFromDirs(want, '本战役已有的参赛作品', mine));
  assertDisjoint(pool, forbidden);
  return pool;
}
```
（`submittedDirs` 用到 `planCampaign` 来自 `./campaign`，而 `campaign.ts` 要调用 `assertPracticeReady`——会形成 `practice.ts ↔ campaign.ts` 的循环导入。解决：`assertPracticeReady` 与 `submittedDirs` 放在新文件 `packages/eval/src/practice-check.ts` 里，`campaign.ts` import 它；`practice.ts` 保持无 `campaign` 依赖。测试里从 `../src/practice-check` import。）

`campaign.ts`：`runCampaign` 的选项类型加 `practiceRoot?: string; anchors?: { id: string; dir: string }[]`；在 `if (o.dryRun) return rows;` 之后、隔离检查之前加 `const pool = await assertPracticeReady(cfg, { practiceRoot: o.practiceRoot, anchors: o.anchors });`；`run({...})` 的参数里追加 `...(pool ? { practice: { dir: pool.dir } } : {})`。`dryRun` 不做池校验（它只展开计划）。

`cli.ts` 的 `campaign` 命令不用改（`runCampaign` 自己校验）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run packages/eval packages/agent-kit`
Expected: PASS（两个包全绿；这一步同时是"没有池时一切照旧"的回归）。

- [ ] **Step 5: 提交**

```bash
git add packages/eval packages/agent-kit
git commit -m "feat(eval): 战役配置 practice 字段、开跑前校验池、attempt.json 记池"
```

---

### Task 6: 账本与榜单快照里记池，发布时再查不相交

**Files:**
- Modify: `packages/eval/src/publish.ts`
- Modify: `packages/eval/src/report.ts`（报告里写明练习池是实验条件）
- Modify: `packages/eval/test/publish.test.ts`、`report` 对应测试（若有）

**Interfaces:**
- Consumes: Task 5 的 `AttemptResult.practice`、`practiceId`；Task 4 的 `assertDisjoint`、`forbiddenFromDirs`、`PRACTICE_DIR`
- Produces:
  - `Snapshot.practice?: { id: string; hash: string; kind: PoolKind; entries: number }`（没配池时**没有这个键**，所以老赛果的 `resultId` 不变）
  - `LedgerEntry.practice?`（同上）
  - `PublishOpts.practiceRoot?: string`（测试注入；缺省 `PRACTICE_DIR`）

- [ ] **Step 1: 写失败的测试**

`publish.test.ts` 追加（辅助 `tagPractice` 遍历 `c.root` 下所有 `.arena/attempt.json` 并写入 `practice` 字段；`campaign()` / `publish()` / `boardOf()` / `read()` 用文件里已有的）：

```ts
const tagPractice = (root: string, practice: object | null) => {
  for (const f of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!f.isFile() || f.name !== 'attempt.json') continue;
    const p = join(f.parentPath, f.name);
    const a = JSON.parse(readFileSync(p, 'utf8'));
    if (practice) a.practice = practice; else delete a.practice;
    writeFileSync(p, JSON.stringify(a, null, 2));
  }
};

describe('练习池记录', () => {
  it('没配池：快照和账本都没有 practice 键，赛果 id 与手工去掉该字段后重算的一致', async () => {
    const c = await campaign();
    const b = await boardOf(c);
    expect('practice' in b.snapshot).toBe(false);
    expect('practice' in read<{ versions: object[] }>(join(c.ledgerDir, 'c1.json')).versions[0]!).toBe(false);
    expect(resultId(b)).toBe(b.snapshot.id);
  });
  it('配了池：快照和账本记 {id, hash, kind, entries}；赛果 id 因此不同于没配池的同一份赛果', async () => {
    const plain = await boardOf(await campaign());
    const c = await campaign();
    const pool = writePoolFor(mkdtempSync(join(tmpdir(), 'pr-')), 'fp1', 'fighter');   // 返回 { root, dir, hash }
    tagPractice(c.root, { id: 'fp1', hash: pool.hash, kind: 'fighter' });
    const b = await boardOf(c, { practiceRoot: pool.root });
    expect(b.snapshot.practice).toEqual({ id: 'fp1', hash: pool.hash, kind: 'fighter', entries: 3 });
    expect(b.snapshot.id).not.toBe(plain.snapshot.id);
    expect(read<{ versions: { practice?: unknown }[] }>(join(c.ledgerDir, 'c1.json')).versions[0]!.practice).toEqual(b.snapshot.practice);
  });
  it('各次尝试的池不一致（有的有有的没有，或哈希不同）：拒绝发布', async () => {
    const c = await campaign();
    const pool = writePoolFor(mkdtempSync(join(tmpdir(), 'pr-')), 'fp1', 'fighter');
    tagPractice(c.root, { id: 'fp1', hash: pool.hash, kind: 'fighter' });
    const files = readdirSync(c.root, { recursive: true, withFileTypes: true }).filter(f => f.isFile() && f.name === 'attempt.json');
    const first = join(files[0]!.parentPath, files[0]!.name);
    const a = JSON.parse(readFileSync(first, 'utf8')); delete a.practice; writeFileSync(first, JSON.stringify(a));
    await expect(publish(c, { practiceRoot: pool.root })).rejects.toThrow(/练习池.*不一致/);
  });
  it('记录的池哈希与磁盘上的池对不上，或池与某件参赛作品相同：拒绝发布', async () => {
    const c = await campaign();
    const pool = writePoolFor(mkdtempSync(join(tmpdir(), 'pr-')), 'fp1', 'fighter');
    tagPractice(c.root, { id: 'fp1', hash: 'f'.repeat(64), kind: 'fighter' });
    await expect(publish(c, { practiceRoot: pool.root })).rejects.toThrow(/哈希/);
    tagPractice(c.root, { id: 'fp1', hash: pool.hash, kind: 'fighter' });
    // 让池的第一个条目的帧表与战役里某件作品相同
    const sub = readdirSync(c.root, { recursive: true, withFileTypes: true }).find(f => f.isDirectory() && f.parentPath.endsWith('submission'))!;
    cpSync(join(sub.parentPath, sub.name, 'out', 'frames.json'), join(pool.dir, 'practice-01', 'out', 'frames.json'));
    cpSync(join(sub.parentPath, sub.name, 'moves.json'), join(pool.dir, 'practice-01', 'moves.json'));
    rewritePoolHash(pool.dir);   // 重写 pool.json 里 practice-01 的条目哈希，使池自身仍然自洽
    tagPractice(c.root, { id: 'fp1', hash: loadPool(pool.dir).hash, kind: 'fighter' });
    await expect(publish(c, { practiceRoot: pool.root })).rejects.toThrow(/practice-01.*同一件作品/);
  });
});
```
`writePoolFor` 返回 `{ root, dir, hash }`（`root` 是 `eval/practice` 的替身目录，`dir = root/<id>`）；`rewritePoolHash(dir)` 重新计算每个条目的 `entryHash` 并回写 `pool.json`——两者放进 `packages/eval/test/fixtures.ts`，实现与 agent-kit 夹具 `writePool` 同构（调用 `entryHash` / `poolHash`）。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run packages/eval/test/publish.test.ts`
Expected: FAIL（新用例）；旧用例仍 PASS。

- [ ] **Step 3: 实现**

`publish.ts`：

1. `Snapshot` 加 `practice?: { id: string; hash: string; kind: PoolKind; entries: number }`；`LedgerEntry` 加同样的可选字段；`PublishOpts` 加 `practiceRoot?: string`。
2. 新函数（同文件）：

```ts
/** 各次尝试记下的练习池必须一致；返回 null 表示都没用池。有池时核对磁盘上的池（哈希一致、与全部报名作品不相交）并返回要记进快照的摘要 */
function practiceOf(cfg: CampaignConfig, works: Work[], o: PublishOpts): Snapshot['practice'] | null {
  const seen = new Map<string, AttemptResult['practice'] | null>();
  for (const r of planCampaign(cfg)) {
    const f = join(r.workspace, '.arena', 'attempt.json');
    if (!existsSync(f)) continue;
    const p = readJson<AttemptResult>(f).practice ?? null;
    seen.set(JSON.stringify(p), p);
  }
  if (seen.size > 1) throw new Error(`各次尝试的练习池不一致（${[...seen.keys()].join(' / ')}）：同一个战役里条件必须相同`);
  const p = [...seen.values()][0] ?? null;
  const want = practiceId(cfg);
  if (!p) {
    if (want) throw new Error(`战役配置写了练习池 ${want}，但尝试记录里没有池信息`);
    return null;
  }
  if (want !== p.id) throw new Error(`战役配置的练习池（${want ?? '无'}）与尝试记录（${p.id}）不一致`);
  const pool = loadPool(join(o.practiceRoot ?? PRACTICE_DIR, p.id));
  if (pool.hash !== p.hash) throw new Error(`练习池 ${p.id} 的哈希与尝试时记录的不一致（记录 ${p.hash.slice(0, 12)}，现在 ${pool.hash.slice(0, 12)}）：池在尝试之后被改过`);
  const entryWorks = works.filter(w => w.kind === 'entry').map(w => w.dir);
  assertDisjoint(pool, [forbiddenFromDirs(pool.manifest.kind, '本战役的参赛作品', entryWorks)]);
  return { id: p.id, hash: p.hash, kind: pool.manifest.kind, entries: pool.manifest.entries.length };
}
```
3. `planBoard` 里 `collectWorks` 之后调用 `const practice = practiceOf(cfg, works, o);`；`snapshot` 对象里 `...(practice ? { practice } : {})`（放在 `tournament` 之后）。`resultId` 不用改——`practice` 在 `snapshot` 里，随 `stable` 一起进哈希；没有时不出现，旧 id 不变。
4. `ledgerEntry` 里加 `...(b.snapshot.practice ? { practice: b.snapshot.practice } : {})`。
5. `report.ts`：报告头部"条件"一段里，有 `snapshot.practice` 时加一行：`练习池 <id>（<kind>，<entries> 个条目，哈希 <前 12 位>）：开发期可对战的冻结对手，属于实验条件的一部分；有池和无池的战役分数不能直接比较`。（`report.ts` 取的是 `Board` 或 `AttemptRow`，按其现有入参接入；没有池时报告与现在逐字一致，用现有报告测试断言。）

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run packages/eval`
Expected: PASS（含全部既有发布测试）。

- [ ] **Step 5: 提交**

```bash
git add packages/eval
git commit -m "feat(eval): 账本与榜单快照记录练习池，发布时核对哈希与不相交"
```

---

### Task 7: 文档与全量验证

**Files:**
- Modify: `packages/agent-kit/SKILL.md`、`SKILL-ai.md`、`packages/agent-kit/README.md`
- Modify: `eval/README.md`
- Modify: `packages/agent-kit/test/skill.test.ts`（若它校验 SKILL 里提到的工具名 / 章节）

**Interfaces:**
- Consumes: 前面全部任务

- [ ] **Step 1: 先看 `skill.test.ts` 校验什么**

Run: `pnpm vitest run packages/agent-kit/test/skill.test.ts`
Expected: PASS（基线）。读该测试，确认新增段落要满足的约束（例如：提到的工具名必须存在、不得出现某些词）。

- [ ] **Step 2: 写文档**

`SKILL.md`（造角色题）：第 15 行 `arena_list_roster` 一行改成"陪练（…）、示例角色（…），以及（如果任务给了练习池）练习对手 `practice-NN`"；第 44 行"对练迭代"一节后加一小段：

```md
**练习对手（如果 `arena_list_roster` 里有 `practice-NN`）**：它们是别的模型做的完整角色（身体 + 自带 AI），强弱和打法各不相同，编号随机，不代表强弱。`arena_list_roster` 给你名字、成本、体型和一句话招式概要；看不到它们的源码，只能通过 `arena_spar` 的回放和 `rounds[].facts` 观察。陪练已经被通用 AI 的打法限制住了，真正的差距在这些对手身上：至少每个都打一遍，别只对一个调。`arena_spar` 返回的 `byOpponent` 是你这个角色对每个对手的累计战绩，用它找出"对谁弱"。对练额度（共 50 场）和陪练共用。考试时的对手不在这些练习对手里。
```

`SKILL-ai.md`（只写 AI 题）：同样位置加：

```md
**练习对手（如果 `arena_list_roster` 里有 `practice-NN`）**：它们是别的模型为同一个公共角色写的 AI（`brain.js`），驾驶的身体和你的完全一样，所以对局里变量只有 AI。强弱和打法各不相同，编号随机。看不到它们的代码，只能通过 `arena_spar` 的回放和 `rounds[].facts` 观察它们怎么打。陪练只是通用 AI 的风格，打穿它们不说明你的 AI 好；真正的考验是这些对手。至少每个都打一遍，用 `byOpponent`（累计对每个对手的战绩）找出你的 AI 对谁弱。对练额度（共 50 场）和陪练共用。考试时的对手不在这些练习对手里。
```

`packages/agent-kit/README.md`：加"练习池"一节：池目录结构、`pnpm agent init <目录> --practice <池目录>`、`arena_list_roster` / `arena_spar` 的变化、`.arena/spar-log.jsonl` 的用途、对手源码不可读的理由。

`eval/README.md`：加"练习池"一节：`pnpm eval pool build` 用法与示例（例：`pnpm eval pool build r05-fighter,p2-first --kind fighter --out eval/practice/fighter-pool-1`）、分档与名额规则（强 ≥ 0.6、弱 < 0.35、8 个 = 3/3/2）、战役配置 `practice` 字段、"池内容变动 = 新池 id"、"有池 / 无池分数不可直接比较"、不相交规则、`eval/practice/` 进 git（冻结产物含 `out/`，理由同 `eval/anchors/`）。

- [ ] **Step 3: 全量验证**

Run: `pnpm vitest run`
Expected: PASS（含 `packages/sim` 的确定性快照，说明没碰模拟）。若有与本改动无关的既有失败，先在基线 `main` 上确认它同样失败，再在报告里点名，不要顺手修。
Run: `pnpm tsc -b`（或仓库的类型检查脚本）
Expected: 无错误。
Run: `git ls-files --eol | grep -v "i/lf" | grep -E "packages/(agent-kit|eval)|docs/plans"`
Expected: 本改动涉及的文件没有 CRLF（输出为空或只有仓库原有的例外）。

- [ ] **Step 4: 提交**

```bash
git add packages/agent-kit/SKILL.md packages/agent-kit/SKILL-ai.md packages/agent-kit/README.md eval/README.md packages/agent-kit/test/skill.test.ts
git commit -m "docs: 练习池的使用说明（SKILL、SKILL-ai、README）"
```

---

## 自检

**1. 规格覆盖（spec §8 步骤 1–4）：**

| 规格条目 | 任务 |
|---|---|
| §3.1 池结构、`kind`、匿名随机编号、连 `out/` 冻结 | Task 1（结构、校验）、Task 4（冻结、洗牌） |
| §3.2 选取：强中弱、8 个、跨战役 | Task 4（`tierOf` / `quotas` / `selectEntries`） |
| §3.3 与锚点、参赛者哈希不相交；建池 / 开跑前 / （补）发布时检查 | Task 4、5、6 |
| §3.4 `arena_list_roster` 新条目；`opponent` 运行时校验；`byOpponent`；源码不可读 | Task 3 |
| §3.5 额度共享 50 | Task 3（不动额度；测试里 `remainingSpar` 46） |
| §3.6 `practice` 字段；`attempt.json`、账本、快照记录；开跑前校验 | Task 5、6 |
| §3.7 `pnpm eval pool build` | Task 4 |
| §7(5) 一句话概要由 `moves.json` 生成 | Task 1（`summarizeMoves`） |
| `SKILL.md` / `SKILL-ai.md` 补"练习池怎么用" | Task 7 |
| 报告里写明"练习池是实验条件的一部分" | Task 6（`report.ts`） |

**与规格的偏差（需要在评审时知道）：**
- 规格 §3.2 "强（约 0.8 以上）／中 0.4–0.7／弱 0.3 以下"在实现里改成连续的三档（强 ≥ 0.6、弱 < 0.35、其余中），因为候选里 0.7–0.8、0.3–0.4 之间有作品（如 r05-fighter 的 0.35、p2-first 的 0.325），留空档会让它们无处可去。阈值是 `tierOf` 里的两个常量，改它不影响别的接口。
- 规格 §3.3 写"与当前战役参赛者最终作品的哈希不相交"，实现里除了开跑前（已有作品）还在**发布时**再查一次（Task 6），因为开跑时作品还不存在。
- 不相交比较的是 `packHash`（造角色池）/ `brain.js` 的哈希（只写 AI 池），不是报名哈希（报名哈希含 `build.py`，已发布的平铺目录里没有 `build.py`）。

**2. 占位符扫描：** 计划里没有 TBD / TODO。Task 5 里把 `assertPracticeReady` 放进 `practice-check.ts` 是为了避开 `practice.ts ↔ campaign.ts` 的循环导入，是明确的文件划分，不是占位。

**3. 类型一致性：** `PoolKind`、`PoolManifest`、`PoolEntry`、`LoadedPool`、`poolEntryDir`、`verifyPoolEntry`、`loadPoolBrain`、`practiceEntries`（Task 1）在 Task 2–6 中用名一致；`Workspace.pool()`（Task 2）在 Task 3 的 `resolveOpponent` / `listRoster` 里使用；`AttemptResult.practice` / `RunAttemptOpts.practice`（Task 5）在 Task 6 的 `practiceOf` 里使用；`assertDisjoint` / `forbiddenFromDirs` / `PRACTICE_DIR`（Task 4）在 Task 5、6 里使用。

**4. Review Focus 覆盖：** 1 → Task 4（`与禁用集合相交`、`assertDisjoint`）、Task 5（锚点相同）、Task 6（发布时相同）；2 → Task 2（无 `practice` 键）、Task 5（run 参数无 practice 键）、Task 6（`resultId` 回归）；3 → Task 1（`条目文件被改`）、Task 2（`池在尝试中途被改`）、Task 3（`池条目被改`）；4 → Task 2（类型不符、保留编号）、Task 3（非池编号）；5 → Task 1、3（`SECRET-SOURCE`、`orig-campaign`、`author`）。
