# P1a 战斗 AI 沙箱与无画面批量对战 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让角色带着自己的 `brain.js`（或者通用陪练 AI）在 Node 里无画面地自动对打：AI 跑在确定性的 QuickJS 沙箱里，对局可复现、可回放验证，每局产出战报。一条命令跑完千局级循环赛，没有错误。

**Architecture:** 新增两个包。
- `packages/ai-runtime`：
  - 延迟观测（对手和飞行道具看到的是 D 帧前的状态）；
  - 语义化招式表；
  - QuickJS 沙箱：每个 AI 独占一个 WASM 实例，按解释器中断回调的次数限预算，内置带种子的随机数，去掉 `Date`；
  - `BrainPlayer`：把 AI 输出的相对方向换算成屏幕方向；
  - 通用陪练 AI `brains/generic.js`，带 4 种风格。
- `packages/harness`：
  - 角色包加载；
  - 单场对局，产出 `MatchRecord`（含 sim 的 `Replay`）；
  - 单局战报 `RoundTelemetry`；
  - 循环赛排程，用 worker 线程池并行；
  - 命令行 `pnpm fight match | batch | verify`。

`@arena/spec` 增加 `manifest.json` 的 Schema（策略旋钮）。

**Tech Stack:** `quickjs-emscripten` 0.32、Node 24（`worker_threads`、`node:util` 的 `parseArgs`）、TypeScript 5、Vitest 3、tsx、Zod 3。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（重点 §6 战斗 AI、§8.2 标准陪练、§10 分期、§11 开放问题 1 和 6）。sim 接口在 `packages/sim/src/index.ts`（`runMatch`、`playReplay`、`relDir`、`Replay`、`InputSource`），协议类型在 `packages/spec/src/types.ts`。

## P1 拆分

spec §10 的 P1 交付内容太多，放在一份计划里不现实，所以和 P0 一样拆成 4 段，每段单独出计划：

| 段 | 内容 | 依赖 |
|---|---|---|
| **P1a（本计划）** | `ai-runtime`（沙箱、延迟观测、预算、随机数、策略旋钮）、`harness`（无画面对战、回放记录、单局战报、循环赛、命令行）、通用陪练 AI 及 4 种风格、`manifest.json` Schema | P0 |
| P1b | P1 的 4 种积木（`counter`、`command_grab`、`teleport`、`buff`），贯穿 spec、sim、bake 和校验器；3 个标准陪练角色（压制型、控距型、防反型），用 Blender 制作，搭配通用 AI 的对应风格 | P1a |
| P1c | 渲染层的新模式：人机对战、AI 对 AI 实时观看、回放观看（暂停、逐帧、拖动、命中来源说明）；`fx.json` 特效 | P1a（P1b 的积木需要动画表现时再补） |
| P1d | 自动平衡探测：生成预算内的随机角色和极端角色，用陪练跑批量对战；确定反应延迟 D；校准最小帧数公式和预算的系数，发布 `bal-1` | P1a、P1b |

## 已经实测确认的事实（2026-11-26 探针，quickjs-emscripten 0.32.0）

- `vm.evalCode(src, 'brain.js', { type: 'module' })` 返回模块命名空间对象，`vm.getProp(ns, 'decide')` 能拿到导出的函数。
- 沙箱里**没有** `require`、`process`、`fetch`、`WebAssembly`、`performance`、`setTimeout`、`console`；**有** `Date`、`Math.random`、`eval`、`Function`。所以 `Date` 必须删除，`Math.random` 必须替换。
- `import fs from 'fs'` 在模块求值时报 `ReferenceError: could not load module 'fs'`，加载失败；动态 `import()` 只会得到一个永远不会完成的 promise（我们不执行待办任务队列）。
- 中断回调的粒度比较粗：循环 10 次一次都不触发，循环 5000 次大约触发 1 次。计数是确定的：同样的源码、同样的调用序列跑两遍，每次调用的触发次数完全一样（含垃圾回收）。
- 死循环被中断后报 `InternalError: interrupted`；超出内存上限报 `InternalError: out of memory`。两种情况下，上下文之后都还能继续调用。
- 一次 `decide`（参数和返回值都用 JSON 字符串传递）约 **14 µs**。
- 每次 `newQuickJSWASMModule()` 约 2.3 ms，得到的是互相隔离的 WASM 实例。
- **所有宿主侧句柄都必须 `dispose()`**，否则 `runtime.dispose()` 会以 `Assertion failed: list_empty(&rt->gc_obj_list)` 中止，而且整个 WASM 实例会作废。沙箱内部的 promise、循环引用、`async` 函数都不影响释放。

## 与 spec 的差异（本计划的裁定）

- **AI 输出的方向是相对方向**：`6` = 朝自己面对的方向前进，`4` = 后退（也就是防御）。由运行时按角色当前朝向换算成屏幕方向，换边对 AI 透明。spec §6.1 没有说明是哪种方向，相对方向对 AI 更公平，也更好写。
- **反应延迟 D 暂定 10 帧**（spec 给的范围是 8–12），由 P1d 用数据最终确定。D 是 `ObsHistory` 的参数，所以不改代码就能调。
- **预算单位是"中断回调次数"**：`decide` 每帧 20 次，`init` 2000 次，内存 16 MB，栈 512 KB。中断计数在调用之间延续（QuickJS 的内部计数器不清零），这依然是确定的。被中断时 AI 的 `memory` 可能只改了一半，后果由 AI 自己承担。
- **每个 AI 独占一个 WASM 实例**：一个 AI 把沙箱弄坏了，不会波及对手或下一场对局。
- **`init` 可以不导出**；`decide` 必须导出。`init` 失败（含加载失败）判这场比赛负；双方都失败则判平局。
- **`decide` 的返回值**：`{ dir: 1..9 的整数, buttons?: ('L'|'H'|'SP'|'G')[] }`。其他任何值（含 `Promise`、`undefined`）都记为 `invalid`，这一帧按中立输入处理。
- **评分**：P1a 只出胜、平、负和胜率。Elo 和置信区间留到 P2 的评测协议里做。
- **"被惩罚的位置"**：指自己在收招中被打中时的 x 坐标（模拟单位）。
- **P1a 不改渲染层**：通用 AI 在浏览器里跑，属于 P1c。

## Global Constraints

- `quickjs-emscripten` 固定 `~0.32.0`；每个 `BrainSandbox` 用独立的 `newQuickJSWASMModule()`。
- 预算常量 `BUDGET = { initTicks: 2000, decideTicks: 20, memoryBytes: 16 * 1024 * 1024, stackBytes: 512 * 1024 }`；反应延迟 `REACTION_DELAY = 10`。
- 沙箱内部：删除 `Date`；`Math.random` 与 `rng.next` 共用同一条带种子的 mulberry32 序列；不执行待办任务队列；不提供模块加载器。
- 随机种子：每场对局一个 `seed`（32 位无符号整数），P1 的 AI 用 `mixSeed(seed, 1)`，P2 的用 `mixSeed(seed, 2)`；批量对战第 k 场用 `mixSeed(batchSeed, k)`。
- AI 只能通过 `decide` 的返回值影响对局；渲染层、harness 和 sim 都不读 AI 的内部状态。
- 同一个 `MatchSpec` 跑两次，`replay.inputs`、`replay.checkpoints` 和双方的 `BrainStats` 必须完全一致；任何 `MatchRecord.replay` 都能用 `playReplay` 复现出相同的检查点哈希。
- 文本、错误信息、战报事实一律中文。
- 角色包的产物路径：`<角色目录>/out/frames.json`（由 `pnpm fg build` 生成）；`brain.js`、`manifest.json` 都在角色目录下，可选。
- 提交时不要带上 `docs/project-memory/` 下的任何文件。

## Review Focus

1. **AI 每一帧都死循环**：整场比赛仍然要在有限时间内跑完，每帧都记为超时，对手正常获胜。测试在 Task 7（用很小的预算）。
2. **AI 返回奇怪的东西**（`Promise`、`undefined`、字符串、`dir: 5.5`、未知按键、带原型属性名的按键 `'toString'`）：一律记为 `invalid`，这一帧按中立输入处理，不抛异常。测试在 Task 4。
3. **两个 AI 互相干扰**（同一份源码的两份实例共享 `memory` 或随机数）：每一侧要有独立的沙箱和种子。测试在 Task 5。
4. **只拿回放、不跑 AI 也能复现对局**：`playReplay(record.replay)` 的检查点必须等于原对局的检查点。测试在 Task 7。
5. **批量对战中某一场出错**（比如某个角色缺 `frames.json`）：这一场记录为错误，其他场照常跑完，排名表照常输出。测试在 Task 9。

---

## 文件结构

```
packages/spec/src/manifest.ts            manifest.json Schema 与策略旋钮默认值
packages/ai-runtime/
  package.json
  brains/generic.js                      通用陪练 AI（在沙箱里运行的纯 JS）
  src/
    index.ts                             导出（浏览器也能用的部分）
    node.ts                              Node 专用：从磁盘读内置 AI 源码
    types.ts                             Observation、FighterObs、MoveInfo、GameInfo
    seed.ts                              mixSeed
    observe.ts                           fighterObs、ObsHistory（延迟观测）
    movelist.ts                          moveInfo、gameInfo（语义化招式表）
    sandbox.ts                           BrainSandbox（QuickJS）
    player.ts                            BrainPlayer、brainInputs
    styles.ts                            通用 AI 的旋钮定义与 4 种风格
  test/
    observe.test.ts  movelist.test.ts  sandbox.test.ts  player.test.ts  generic.test.ts
packages/harness/
  package.json
  src/
    index.ts
    pack.ts                              loadPack、resolveBrain
    telemetry.ts                         TelemetryTracker、RoundTelemetry、事实解说
    match.ts                             runBrainMatch、MatchRecord
    batch.ts                             planBatch、runJob、runBatch、standings
    worker.ts                            批量对战的 worker 入口
    cli.ts                               pnpm fight match | batch | verify
  test/
    fixtures.ts  pack.test.ts  telemetry.test.ts  match.test.ts  batch.test.ts
```

修改：`packages/spec/src/index.ts`、根 `package.json`（加 `fight` 脚本）、`.gitignore`（加 `runs/`）。

---

### Task 1: `manifest.json` Schema 与策略旋钮

**Files:**
- Create: `packages/spec/src/manifest.ts`
- Modify: `packages/spec/src/index.ts`
- Test: `packages/spec/test/manifest.test.ts`

**Interfaces:**
- Consumes: `@arena/spec` 的 `ValidationError`（`{ path: string; actual: unknown; allowed: string; hint?: string }`）。
- Produces:
  - `knobSchema`、`manifestSchema`（Zod，strict）
  - `type Knob = { value: number; min: number; max: number; description: string }`
  - `type Manifest = { specVersion: '0.3'; name: string; author?: { model: string; host: string }; color?: string; strategy?: Record<string, Knob> }`
  - `validateManifest(raw: unknown): { ok: boolean; errors: ValidationError[]; manifest: Manifest | null }`——错误路径格式 `manifest.json#<字段路径>`。
  - `strategyDefaults(m: Manifest | null): Record<string, number>`
  - `MAX_KNOBS = 16`

- [ ] **Step 1: 写失败测试**

`packages/spec/test/manifest.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { strategyDefaults, validateManifest } from '../src/manifest';

const base = { specVersion: '0.3', name: '纸鹤' };

describe('validateManifest', () => {
  it('接受最小清单', () => {
    expect(validateManifest(base).ok).toBe(true);
  });
  it('接受作者、主题色和策略旋钮', () => {
    const r = validateManifest({
      ...base, author: { model: 'm', host: 'h' }, color: '#aa3300',
      strategy: { aggression: { value: 0.5, min: 0, max: 1, description: '进攻欲望' } },
    });
    expect(r.ok).toBe(true);
    expect(strategyDefaults(r.manifest)).toEqual({ aggression: 0.5 });
  });
  it('旋钮默认值超出范围时报错，并指出路径', () => {
    const r = validateManifest({ ...base, strategy: { a: { value: 2, min: 0, max: 1, description: '' } } });
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.path).toBe('manifest.json#strategy.a');
  });
  it('旋钮名必须是标识符', () => {
    const r = validateManifest({ ...base, strategy: { 'bad name': { value: 0, min: 0, max: 1, description: '' } } });
    expect(r.ok).toBe(false);
  });
  it('旋钮最多 16 个', () => {
    const strategy = Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`k${i}`, { value: 0, min: 0, max: 1, description: '' }]));
    expect(validateManifest({ ...base, strategy }).ok).toBe(false);
  });
  it('拒绝未知字段', () => {
    const r = validateManifest({ ...base, brainUrl: 'http://x' });
    expect(r.ok).toBe(false);
  });
  it('没有清单时策略为空对象', () => {
    expect(strategyDefaults(null)).toEqual({});
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/spec/test/manifest.test.ts`
Expected: FAIL，找不到 `../src/manifest`。

- [ ] **Step 3: 实现**

`packages/spec/src/manifest.ts`：

```ts
import { z } from 'zod';
import type { ValidationError } from './validate';

export const MAX_KNOBS = 16;

export const knobSchema = z.object({
  value: z.number().finite(),
  min: z.number().finite(),
  max: z.number().finite(),
  description: z.string().max(200),
}).strict().refine(k => k.min <= k.value && k.value <= k.max, { message: '需要 min ≤ value ≤ max' });

export const manifestSchema = z.object({
  specVersion: z.literal('0.3'),
  name: z.string().min(1).max(40),
  author: z.object({ model: z.string().max(80), host: z.string().max(80) }).strict().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  strategy: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,31}$/), knobSchema)
    .refine(r => Object.keys(r).length <= MAX_KNOBS, { message: `策略旋钮最多 ${MAX_KNOBS} 个` })
    .optional(),
}).strict();

export type Knob = z.infer<typeof knobSchema>;
export type Manifest = z.infer<typeof manifestSchema>;

export function validateManifest(raw: unknown): { ok: boolean; errors: ValidationError[]; manifest: Manifest | null } {
  const r = manifestSchema.safeParse(raw);
  if (r.success) return { ok: true, errors: [], manifest: r.data };
  const errors = r.error.issues.map(i => ({
    path: `manifest.json#${i.path.join('.')}`,
    actual: i.path.reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string | number, unknown>)[k] : undefined), raw),
    allowed: i.message,
  }));
  return { ok: false, errors, manifest: null };
}

export const strategyDefaults = (m: Manifest | null): Record<string, number> =>
  Object.fromEntries(Object.entries(m?.strategy ?? {}).map(([k, v]) => [k, v.value]));
```

（`ValidationError` 定义在 `packages/spec/src/validate.ts:8`，所以从 `./validate` 导入；这里只导入类型，不会形成运行时循环依赖。）

`packages/spec/src/index.ts` 末尾追加：

```ts
export * from './manifest';
```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm vitest run packages/spec/test/manifest.test.ts && pnpm typecheck`
Expected: 7 个 PASS，typecheck 无错误。

- [ ] **Step 5: 提交**

```bash
git add packages/spec
git commit -m "feat(spec): manifest.json schema with bounded strategy knobs

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: `ai-runtime` 脚手架与延迟观测

**Files:**
- Create: `packages/ai-runtime/package.json`、`packages/ai-runtime/src/index.ts`、`packages/ai-runtime/src/types.ts`、`packages/ai-runtime/src/seed.ts`、`packages/ai-runtime/src/observe.ts`
- Test: `packages/ai-runtime/test/observe.test.ts`

**Interfaces:**
- Consumes: `@arena/sim` 的 `World`、`Fighter`、`Side`、`Mode`、`RULES`、`moveOf`；`@arena/spec/testing` 的 `makeTestFighter`。
- Produces:
  - `type Phase = 'startup' | 'active' | 'recovery'`
  - `interface FighterObs { x: number; y: number; vx: number; vy: number; facing: 1 | -1; hp: number; meter: number; mode: Mode; move: Slot | 'throw' | null; phase: Phase | null; phaseFrame: number; air: boolean; crouching: boolean; combo: number }`——`phaseFrame` 是阶段内帧号（从 1 开始）；不在出招或投技时 `phase = null`，`phaseFrame = f.t`。
  - `interface ProjectileObs { mine: boolean; x: number; y: number; vx: number; r: number }`
  - `interface Observation { frame: number; round: number; timeLeft: number; delay: number; self: FighterObs; opponent: FighterObs; projectiles: ProjectileObs[]; distance: number; wallFront: number; wallBack: number }`——`timeLeft` 是剩余帧数；`distance = |opponent.x − self.x|`（用延迟后的对手位置）；`wallFront`/`wallBack` 是自己到前方/后方墙的距离（u）。
  - `REACTION_DELAY = 10`
  - `fighterObs(f: Fighter): FighterObs`
  - `class ObsHistory { constructor(delay?: number); readonly delay: number; push(w: World): void; observe(w: World, side: Side): Observation }`——每帧先 `push` 一次，再给双方 `observe`。
  - `mixSeed(a: number, b: number): number`（32 位无符号）

- [ ] **Step 1: 建包**

`packages/ai-runtime/package.json`：

```json
{
  "name": "@arena/ai-runtime",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts",
    "./node": "./src/node.ts",
    "./brains/*": "./brains/*"
  },
  "dependencies": {
    "@arena/sim": "workspace:*",
    "@arena/spec": "workspace:*",
    "quickjs-emscripten": "~0.32.0"
  }
}
```

`packages/ai-runtime/src/index.ts`：

```ts
export * from './types';
export * from './seed';
export * from './observe';
```

Run: `pnpm install`
Expected: 成功，`packages/ai-runtime/node_modules/quickjs-emscripten` 存在。

- [ ] **Step 2: 写失败测试**

`packages/ai-runtime/test/observe.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { createWorld, RULES, type World } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { fighterObs, mixSeed, ObsHistory, REACTION_DELAY } from '../src/index';

const world = (): World => createWorld(makeTestFighter('a'), makeTestFighter('b'));

describe('fighterObs', () => {
  it('站立时没有阶段，phaseFrame 是状态内帧数', () => {
    const w = world();
    w.fighters[0].t = 7;
    expect(fighterObs(w.fighters[0])).toMatchObject({ x: -1500, y: 0, facing: 1, hp: 1000, mode: 'stand', move: null, phase: null, phaseFrame: 7, air: false });
  });
  it('出招时给出槽位、阶段和阶段内帧号', () => {
    const w = world();
    const f = w.fighters[0];
    const m = f.def.moves['5H']!;
    Object.assign(f, { mode: 'attack', move: '5H', mf: 1 });
    expect(fighterObs(f)).toMatchObject({ move: '5H', phase: 'startup', phaseFrame: 1 });
    f.mf = m.startup + 1;
    expect(fighterObs(f)).toMatchObject({ phase: 'active', phaseFrame: 1 });
    f.mf = m.startup + m.active + 2;
    expect(fighterObs(f)).toMatchObject({ phase: 'recovery', phaseFrame: 2 });
  });
  it('投技也报告阶段', () => {
    const w = world();
    Object.assign(w.fighters[1], { mode: 'throw', mf: RULES.throw.startup + 1 });
    expect(fighterObs(w.fighters[1])).toMatchObject({ move: 'throw', phase: 'active', phaseFrame: 1 });
  });
});

describe('ObsHistory', () => {
  it('默认延迟 10 帧', () => {
    expect(new ObsHistory().delay).toBe(REACTION_DELAY);
  });
  it('自己是当前帧，对手是 delay 帧之前', () => {
    const w = world();
    const h = new ObsHistory(3);
    for (let i = 0; i < 6; i++) {
      w.fighters[1].x = 1500 - i * 10;
      w.fighters[0].x = -1500 + i * 10;
      w.frame = i;
      h.push(w);
    }
    const o = h.observe(w, 0);
    expect(o.self.x).toBe(-1450);
    expect(o.opponent.x).toBe(1500 - 2 * 10);
    expect(o.distance).toBe(1480 - -1450);
    expect(o.delay).toBe(3);
  });
  it('开局不足 delay 帧时，对手用最早的快照', () => {
    const w = world();
    const h = new ObsHistory(10);
    h.push(w);
    w.fighters[1].x = 900;
    h.push(w);
    expect(h.observe(w, 0).opponent.x).toBe(1500);
  });
  it('观察者视角：P2 看到的 self 是自己，墙距按自己的朝向', () => {
    const w = world();
    const h = new ObsHistory(0);
    h.push(w);
    const o = h.observe(w, 1);
    expect(o.self.x).toBe(1500);
    expect(o.self.facing).toBe(-1);
    expect(o.wallFront).toBe(1500 + RULES.stageHalf);
    expect(o.wallBack).toBe(RULES.stageHalf - 1500);
  });
  it('飞行道具也延迟，并标出是不是自己的', () => {
    const w = world();
    const h = new ObsHistory(1);
    w.projectiles.push({ owner: 1, slot: '5SP', x: 500, y: 1200, vx: -60, r: 150, life: 50, hits: 1, cooldown: 0 });
    h.push(w);
    w.projectiles[0]!.x = 440;
    h.push(w);
    const o = h.observe(w, 0);
    expect(o.projectiles).toEqual([{ mine: false, x: 500, y: 1200, vx: -60, r: 150 }]);
    expect(h.observe(w, 1).projectiles[0]!.mine).toBe(true);
  });
  it('快照是拷贝，之后修改世界不影响已记录的历史', () => {
    const w = world();
    const h = new ObsHistory(1);
    h.push(w);
    w.fighters[1].x = 0;
    h.push(w);
    expect(h.observe(w, 0).opponent.x).toBe(1500);
  });
});

describe('mixSeed', () => {
  it('确定、32 位无符号、不同输入结果不同', () => {
    expect(mixSeed(1, 2)).toBe(mixSeed(1, 2));
    expect(mixSeed(1, 2)).not.toBe(mixSeed(1, 3));
    expect(mixSeed(1, 2)).not.toBe(mixSeed(2, 1));
    expect(Number.isInteger(mixSeed(7, 9)) && mixSeed(7, 9) >= 0 && mixSeed(7, 9) < 2 ** 32).toBe(true);
  });
});
```

- [ ] **Step 3: 运行，确认失败**

Run: `pnpm vitest run packages/ai-runtime/test/observe.test.ts`
Expected: FAIL，导出不存在。

- [ ] **Step 4: 实现**

`packages/ai-runtime/src/types.ts`：

```ts
import type { Mode } from '@arena/sim';
import type { BlockType, Guard, Knockdown, Slot } from '@arena/spec';

export type Phase = 'startup' | 'active' | 'recovery';

export interface FighterObs {
  x: number; y: number; vx: number; vy: number;
  facing: 1 | -1;
  hp: number; meter: number;
  mode: Mode;
  move: Slot | 'throw' | null;
  phase: Phase | null;
  /** 阶段内帧号（从 1 开始）；不在出招或投技时等于状态内帧数 */
  phaseFrame: number;
  air: boolean;
  crouching: boolean;
  combo: number;
}

export interface ProjectileObs { mine: boolean; x: number; y: number; vx: number; r: number }

export interface Observation {
  frame: number;
  round: number;
  /** 本局剩余帧数 */
  timeLeft: number;
  /** 对手和飞行道具的观测延迟（帧） */
  delay: number;
  self: FighterObs;
  opponent: FighterObs;
  projectiles: ProjectileObs[];
  distance: number;
  wallFront: number;
  wallBack: number;
}

export type ButtonName = 'L' | 'H' | 'SP' | 'G';

export interface MoveInfo {
  slot: Slot;
  block: BlockType;
  startup: number; active: number; recovery: number; total: number;
  damage: number;
  guard: Guard;
  knockdown: Knockdown;
  /** 攻击最远能打到离原点多远（u），即 lEff */
  reach: number;
  /** 攻击圆覆盖的高度范围（u）；没有攻击圆时为 null */
  reachY: [number, number] | null;
  /** 第一个生效帧命中 / 被防后的帧数优势（负数 = 攻方吃亏） */
  onHit: number;
  onBlock: number;
  meterCost: number;
  invuln: { kind: 'air' | 'all'; frames: number } | null;
  cancel: string[];
  /** 突进距离（u），非突进为 0 */
  travel: number;
  /** 对空上升高度（u），非对空为 0 */
  rise: number;
  projectile: { speed: number; radius: number; lifetime: number } | null;
  /** 出这一招的输入（相对方向） */
  input: { dir: number; buttons: ButtonName[] };
}

export interface FighterInfo { id: string; moves: Partial<Record<Slot, MoveInfo>> }

export interface GameInfo {
  side: 0 | 1;
  delay: number;
  self: FighterInfo;
  opponent: FighterInfo;
  rules: Record<string, unknown>;
}
```

`packages/ai-runtime/src/seed.ts`：

```ts
/** 把两个整数混合成一个 32 位无符号种子（murmur3 风格的终混） */
export function mixSeed(a: number, b: number): number {
  let h = ((a >>> 0) ^ Math.imul(b >>> 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}
```

`packages/ai-runtime/src/observe.ts`：

```ts
import { moveOf, RULES, type Fighter, type Side, type World } from '@arena/sim';
import type { FighterObs, Observation, Phase, ProjectileObs } from './types';

export const REACTION_DELAY = 10;

function phaseOf(f: Fighter): { phase: Phase | null; phaseFrame: number } {
  const seg = (mf: number, s: number, a: number) =>
    mf <= s ? { phase: 'startup' as const, phaseFrame: mf }
      : mf <= s + a ? { phase: 'active' as const, phaseFrame: mf - s }
        : { phase: 'recovery' as const, phaseFrame: mf - s - a };
  if (f.mode === 'attack') { const m = moveOf(f); if (m) return seg(f.mf, m.startup, m.active); }
  if (f.mode === 'throw') return seg(f.mf, RULES.throw.startup, RULES.throw.active);
  return { phase: null, phaseFrame: f.t };
}

export function fighterObs(f: Fighter): FighterObs {
  return {
    x: f.x, y: f.y, vx: f.vx, vy: f.vy, facing: f.facing, hp: f.hp, meter: f.meter, mode: f.mode,
    move: f.mode === 'attack' ? f.move : f.mode === 'throw' ? 'throw' : null,
    ...phaseOf(f),
    air: f.air || f.y > 0,
    crouching: f.crouching || f.mode === 'crouch',
    combo: f.combo,
  };
}

interface Snap { f: [FighterObs, FighterObs]; proj: { owner: Side; x: number; y: number; vx: number; r: number }[] }

/** 记录每帧快照；对手和飞行道具按 delay 帧之前的快照给出，自己用当前帧 */
export class ObsHistory {
  private readonly hist: Snap[] = [];
  constructor(readonly delay: number = REACTION_DELAY) {}

  push(w: World): void {
    this.hist.push({
      f: [fighterObs(w.fighters[0]), fighterObs(w.fighters[1])],
      proj: w.projectiles.map(p => ({ owner: p.owner, x: p.x, y: p.y, vx: p.vx, r: p.r })),
    });
    if (this.hist.length > this.delay + 1) this.hist.shift();
  }

  observe(w: World, side: Side): Observation {
    const me = fighterObs(w.fighters[side]);
    const old = this.hist[0] ?? { f: [fighterObs(w.fighters[0]), fighterObs(w.fighters[1])], proj: [] };
    const op = old.f[1 - side]!;
    const projectiles: ProjectileObs[] = old.proj.map(p => ({ mine: p.owner === side, x: p.x, y: p.y, vx: p.vx, r: p.r }));
    const front = me.facing === 1 ? RULES.stageHalf - me.x : me.x + RULES.stageHalf;
    return {
      frame: w.frame, round: w.round, timeLeft: w.timer, delay: this.delay,
      self: me, opponent: op, projectiles,
      distance: Math.abs(op.x - me.x),
      wallFront: front,
      wallBack: 2 * RULES.stageHalf - front,
    };
  }
}
```

（`hist[0]` 在长度等于 `delay + 1` 时正好是 delay 帧之前；长度不足时是最早的快照。）

- [ ] **Step 5: 运行，确认通过**

Run: `pnpm vitest run packages/ai-runtime/test/observe.test.ts && pnpm typecheck`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add packages/ai-runtime pnpm-lock.yaml
git commit -m "feat(ai-runtime): delayed observations and seed mixing

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: 语义化招式表

**Files:**
- Create: `packages/ai-runtime/src/movelist.ts`
- Modify: `packages/ai-runtime/src/index.ts`
- Test: `packages/ai-runtime/test/movelist.test.ts`

**Interfaces:**
- Consumes: `@arena/spec` 的 `CompiledMove`、`CompiledFighter`、`ALL_SLOTS`、`frameAdvantage`；`@arena/sim` 的 `RULES`。
- Produces:
  - `SLOT_INPUT: Record<Slot, { dir: number; buttons: ButtonName[] }>`——`5L {5,[L]}`、`5H {5,[H]}`、`2L {2,[L]}`、`j.H {5,[H]}`（空中）、`5SP {5,[SP]}`、`6SP {6,[SP]}`、`2SP {2,[SP]}`、`super {5,[SP,H]}`。
  - `moveInfo(m: CompiledMove): MoveInfo`
  - `fighterInfo(f: CompiledFighter): FighterInfo`
  - `gameInfo(self: CompiledFighter, opponent: CompiledFighter, side: 0 | 1, delay: number): GameInfo`——`rules` 是 `RULES` 的深拷贝。

- [ ] **Step 1: 写失败测试**

`packages/ai-runtime/test/movelist.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { RULES } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { fighterInfo, gameInfo, moveInfo, SLOT_INPUT } from '../src/movelist';

const F = makeTestFighter('a');

describe('moveInfo', () => {
  it('打击技：帧数、射程、帧数优势、输入', () => {
    const m = F.moves['5H']!;
    const i = moveInfo(m);
    expect(i).toMatchObject({ slot: '5H', block: 'strike', startup: m.startup, active: m.active, recovery: m.recovery, damage: 100, guard: 'mid', reach: m.lEff, travel: 0, rise: 0, projectile: null, meterCost: 0 });
    expect(i.total).toBe(m.startup + m.active + m.recovery);
    expect(i.onBlock).toBe(m.blockstun - m.active - m.recovery);
    expect(i.onHit).toBe(m.hitstun - m.active - m.recovery);
    expect(i.input).toEqual({ dir: 5, buttons: ['H'] });
    const c = m.hit[0]![0]!;
    expect(i.reachY).toEqual([c.y - c.r, c.y + c.r]);
  });
  it('飞行道具：参数与生成高度', () => {
    const i = moveInfo(F.moves['5SP']!);
    expect(i.projectile).toEqual({ speed: 60, radius: 150, lifetime: 90 });
    expect(i.reachY).toEqual([1200 - 150, 1200 + 150]);
  });
  it('突进和超必杀', () => {
    expect(moveInfo(F.moves['6SP']!).travel).toBe(1500);
    const s = moveInfo(F.moves.super!);
    expect(s.meterCost).toBe(RULES.meter.max);
    expect(s.invuln).toEqual({ kind: 'all', frames: 10 });
    expect(s.input).toEqual({ dir: 5, buttons: ['SP', 'H'] });
  });
  it('对空技给出上升高度和 2SP 输入', () => {
    const i = moveInfo(F.moves['2SP']!);
    expect(i.rise).toBe(800);
    expect(i.input).toEqual(SLOT_INPUT['2SP']);
  });
});

describe('gameInfo', () => {
  it('包含双方招式表、侧别、延迟和规则拷贝', () => {
    const g = gameInfo(F, makeTestFighter('b'), 1, 10);
    expect(g.side).toBe(1);
    expect(g.delay).toBe(10);
    expect(Object.keys(g.self.moves)).toEqual(Object.keys(fighterInfo(F).moves));
    expect(g.opponent.id).toBe('b');
    expect((g.rules as typeof RULES).throw.range).toBe(RULES.throw.range);
    expect(() => JSON.stringify(g)).not.toThrow();
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/ai-runtime/test/movelist.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`packages/ai-runtime/src/movelist.ts`：

```ts
import { RULES } from '@arena/sim';
import { frameAdvantage, type CompiledFighter, type CompiledMove, type Slot } from '@arena/spec';
import type { ButtonName, FighterInfo, GameInfo, MoveInfo } from './types';

export const SLOT_INPUT: Record<Slot, { dir: number; buttons: ButtonName[] }> = {
  '5L': { dir: 5, buttons: ['L'] },
  '5H': { dir: 5, buttons: ['H'] },
  '2L': { dir: 2, buttons: ['L'] },
  'j.H': { dir: 5, buttons: ['H'] },
  '5SP': { dir: 5, buttons: ['SP'] },
  '6SP': { dir: 6, buttons: ['SP'] },
  '2SP': { dir: 2, buttons: ['SP'] },
  super: { dir: 5, buttons: ['SP', 'H'] },
};

export function moveInfo(m: CompiledMove): MoveInfo {
  const circles = m.hit.flat();
  let reachY: [number, number] | null = circles.length
    ? [Math.min(...circles.map(c => c.y - c.r)), Math.max(...circles.map(c => c.y + c.r))]
    : null;
  if (m.block === 'projectile' && m.spawn) reachY = [m.spawn.y - m.projectile.radius, m.spawn.y + m.projectile.radius];
  return {
    slot: m.slot, block: m.block,
    startup: m.startup, active: m.active, recovery: m.recovery, total: m.startup + m.active + m.recovery,
    damage: m.damage, guard: m.guard, knockdown: m.knockdown,
    reach: m.lEff, reachY,
    onHit: frameAdvantage(m.hitstun, m),
    onBlock: frameAdvantage(m.blockstun, m),
    meterCost: m.slot === 'super' ? RULES.meter.max : 0,
    invuln: m.invuln ? { ...m.invuln } : null,
    cancel: [...(m.cancel ?? [])],
    travel: m.block === 'rush' ? m.rush.distance : 0,
    rise: m.block === 'anti_air' ? m.antiAir.rise : 0,
    projectile: m.block === 'projectile' ? { speed: m.projectile.speed, radius: m.projectile.radius, lifetime: m.projectile.lifetime } : null,
    input: { dir: SLOT_INPUT[m.slot].dir, buttons: [...SLOT_INPUT[m.slot].buttons] },
  };
}

export function fighterInfo(f: CompiledFighter): FighterInfo {
  const moves: FighterInfo['moves'] = {};
  for (const [slot, m] of Object.entries(f.moves) as [Slot, CompiledMove][]) moves[slot] = moveInfo(m);
  return { id: f.id, moves };
}

export const gameInfo = (self: CompiledFighter, opponent: CompiledFighter, side: 0 | 1, delay: number): GameInfo => ({
  side, delay, self: fighterInfo(self), opponent: fighterInfo(opponent),
  rules: JSON.parse(JSON.stringify(RULES)) as Record<string, unknown>,
});
```

`packages/ai-runtime/src/index.ts` 追加：

```ts
export * from './movelist';
```

- [ ] **Step 4: 运行，确认通过，提交**

Run: `pnpm vitest run packages/ai-runtime/test/movelist.test.ts && pnpm typecheck`
Expected: PASS。

```bash
git add packages/ai-runtime
git commit -m "feat(ai-runtime): semantic move table with frame advantage and input hints

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: QuickJS 沙箱 `BrainSandbox`

**Files:**
- Create: `packages/ai-runtime/src/sandbox.ts`
- Modify: `packages/ai-runtime/src/index.ts`
- Test: `packages/ai-runtime/test/sandbox.test.ts`

**Interfaces:**
- Consumes: `quickjs-emscripten` 的 `newQuickJSWASMModule`、`QuickJSContext`、`QuickJSRuntime`、`QuickJSHandle`。
- Produces:
  - `BUDGET`、`interface Budget { initTicks: number; decideTicks: number; memoryBytes: number; stackBytes: number }`
  - `type DecideStatus = 'ok' | 'timeout' | 'error' | 'invalid'`
  - `interface BrainOutput { dir: number; buttons: number }`——`dir` 是相对方向 1–9，`buttons` 是 `BTN` 位掩码。
  - `interface DecideResult { out: BrainOutput; status: DecideStatus; message?: string }`
  - `interface BrainStats { frames: number; timeouts: number; errors: number; invalid: number; firstProblem: string | null }`
  - `parseOutput(json: string): BrainOutput | null`
  - `class BrainSandbox`：
    - `static create(source: string, o: { seed: number; budget?: Partial<Budget> }): Promise<BrainSandbox>`——加载失败不抛异常，记在 `loadError`。
    - `readonly loadError: string | null`、`readonly stats: BrainStats`
    - `init(info: unknown, strategy: Record<string, number>): { ok: true } | { ok: false; error: string }`
    - `setStrategy(strategy: Record<string, number>): void`（为 P3 回合间教练预留）
    - `decide(obs: unknown): DecideResult`——永不抛异常；失败时 `out = { dir: 5, buttons: 0 }`。
    - `dispose(): void`——幂等，永不抛异常。

- [ ] **Step 1: 写失败测试**

`packages/ai-runtime/test/sandbox.test.ts`：

```ts
import { afterEach, describe, it, expect } from 'vitest';
import { BrainSandbox, parseOutput } from '../src/sandbox';

const live: BrainSandbox[] = [];
afterEach(() => { while (live.length) live.pop()!.dispose(); });
async function make(src: string, seed = 1, budget = {}) {
  const s = await BrainSandbox.create(src, { seed, budget });
  live.push(s);
  return s;
}
async function ready(src: string, seed = 1, strategy: Record<string, number> = {}, budget = {}) {
  const s = await make(src, seed, budget);
  expect(s.init({ side: 0 }, strategy)).toEqual({ ok: true });
  return s;
}

describe('parseOutput', () => {
  it('合法输出转成位掩码', () => {
    expect(parseOutput('{"dir":6,"buttons":["L","SP"]}')).toEqual({ dir: 6, buttons: 1 | 4 });
    expect(parseOutput('{"dir":2}')).toEqual({ dir: 2, buttons: 0 });
  });
  it('非法输出返回 null', () => {
    for (const s of ['null', '"hi"', '{}', '{"dir":0}', '{"dir":10}', '{"dir":5.5}', '{"dir":"5"}',
      '{"dir":5,"buttons":["X"]}', '{"dir":5,"buttons":["toString"]}', '{"dir":5,"buttons":"L"}', 'not json']) {
      expect(parseOutput(s), s).toBeNull();
    }
  });
});

describe('BrainSandbox：正常路径', () => {
  it('调用 decide 并返回相对方向与按键', async () => {
    const s = await ready(`export function decide(obs){ return { dir: obs.want, buttons: ['H'] }; }`);
    expect(s.decide({ want: 6 })).toEqual({ out: { dir: 6, buttons: 2 }, status: 'ok' });
  });
  it('init 收到 info；memory 跨帧保留；strategy 可读', async () => {
    const s = await ready(`let side; export function init(i){ side = i.side; }
      export function decide(o, mem, st){ mem.n = (mem.n || 0) + 1; return { dir: mem.n === 2 ? st.d : 5 + side }; }`, 1, { d: 3 });
    expect(s.decide({}).out.dir).toBe(5);
    expect(s.decide({}).out.dir).toBe(3);
  });
  it('init 可以不导出', async () => {
    await ready(`export function decide(){ return { dir: 5 }; }`);
  });
  it('同一种子的随机序列相同，不同种子不同；Math.random 走同一条序列', async () => {
    const src = `export function decide(o, m, s, rng){ return { dir: 1 + (o.k % 2 ? rng.int(9) : Math.floor(Math.random() * 9)) }; }`;
    const seq = async (seed: number) => { const s = await ready(src, seed); return Array.from({ length: 50 }, (_, k) => s.decide({ k }).out.dir); };
    const a = await seq(7);
    expect(await seq(7)).toEqual(a);
    expect(await seq(8)).not.toEqual(a);
  });
  it('沙箱里没有时钟、网络、文件、宿主对象', async () => {
    const s = await ready(`export function decide(){
      const names = ['Date', 'performance', 'require', 'process', 'fetch', 'WebAssembly', 'setTimeout'];
      return { dir: names.every(n => typeof globalThis[n] === 'undefined') ? 6 : 4 }; }`);
    expect(s.decide({}).out.dir).toBe(6);
  });
});

describe('BrainSandbox：预算与异常', () => {
  it('死循环被中断：这一帧中立并记一次超时，下一帧照常', async () => {
    const s = await ready(`export function decide(o, mem){ if (!mem.done) { mem.done = true; for(;;){} } return { dir: 6 }; }`);
    const r = s.decide({});
    expect(r.status).toBe('timeout');
    expect(r.out).toEqual({ dir: 5, buttons: 0 });
    expect(s.decide({}).out.dir).toBe(6);
    expect(s.stats).toMatchObject({ frames: 2, timeouts: 1, errors: 0 });
    expect(s.stats.firstProblem).toMatch(/第 1 帧 timeout/);
  });
  it('抛出异常：中立并记错误', async () => {
    const s = await ready(`export function decide(){ throw new Error('坏了'); }`);
    const r = s.decide({});
    expect(r.status).toBe('error');
    expect(r.message).toContain('坏了');
    expect(s.stats.errors).toBe(1);
  });
  it('内存超限：中立并记错误，之后沙箱仍可用', async () => {
    const s = await ready(`export function decide(o, mem){ if (!mem.hog) { mem.hog = true; const a = []; for(;;) a.push(new Array(1e5).fill(1)); } return { dir: 6 }; }`, 1, {}, { decideTicks: 1e9 });
    expect(s.decide({}).status).toBe('error');
    expect(s.decide({}).out.dir).toBe(6);
  });
  it('无限递归：报错而不是让宿主崩溃', async () => {
    const s = await ready(`function f(){ return f() + 1; } export function decide(){ return { dir: f() }; }`);
    expect(s.decide({}).status).toBe('error');
  });
  it('返回 Promise、undefined 或非法值：记为 invalid', async () => {
    const s = await ready(`export function decide(o){ return [Promise.resolve({dir:6}), undefined, 'x', { dir: 5, buttons: ['toString'] }][o.k]; }`);
    for (let k = 0; k < 4; k++) expect(s.decide({ k }).status).toBe('invalid');
    expect(s.stats.invalid).toBe(4);
  });
  it('超时计数是确定的：同样的源码和调用序列，状态序列完全相同', async () => {
    const src = `export function decide(o){ let s = 0; for (let i = 0; i < (o.k % 5) * 4000; i++) s += i; return { dir: 5 + (s % 2) }; }`;
    const run = async () => { const s = await ready(src, 1, {}, { decideTicks: 1 }); return Array.from({ length: 200 }, (_, k) => s.decide({ k }).status).join(','); };
    const a = await run();
    expect(a).toContain('timeout');
    expect(a).toContain('ok');
    expect(await run()).toBe(a);
  });
  it('连续 2000 次调用后释放不抛异常（宿主句柄没有泄漏）', async () => {
    const s = await make(`export function decide(o, m){ m.x = [o.k, { a: o }]; return { dir: 5, buttons: ['L'] }; }`);
    s.init({}, {});
    for (let k = 0; k < 2000; k++) s.decide({ k, pad: 'x'.repeat(200) });
    live.pop();
    expect(() => s.dispose()).not.toThrow();
    expect(() => s.dispose()).not.toThrow();
  });
});

describe('BrainSandbox：加载与 init 失败', () => {
  const cases: [string, string, RegExp][] = [
    ['语法错误', 'export function decide( {', /SyntaxError/],
    ['没有导出 decide', 'export function init(){}', /decide/],
    ['import 外部模块', `import fs from 'fs'; export function decide(){ return { dir: 5 }; }`, /fs/],
    ['顶层死循环', 'for(;;){} export function decide(){}', /interrupted|超时/],
    ['init 抛异常', `export function init(){ throw new Error('初始化失败'); } export function decide(){}`, /初始化失败/],
  ];
  for (const [name, src, msg] of cases) {
    it(name, async () => {
      const s = await make(src);
      const r = s.init({}, {});
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(msg);
      expect(s.decide({}).status).toBe('error');
    });
  }
  it('一个沙箱坏掉不影响新建的沙箱', async () => {
    await make('for(;;){} export function decide(){}');
    await ready(`export function decide(){ return { dir: 6 }; }`);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/ai-runtime/test/sandbox.test.ts`
Expected: FAIL，找不到 `../src/sandbox`。

- [ ] **Step 3: 实现**

`packages/ai-runtime/src/sandbox.ts`：

```ts
import { newQuickJSWASMModule, type QuickJSContext, type QuickJSHandle, type QuickJSRuntime } from 'quickjs-emscripten';

export interface Budget { initTicks: number; decideTicks: number; memoryBytes: number; stackBytes: number }
/** 预算按 QuickJS 中断回调的次数计（约每几千个操作一次），计数是确定的 */
export const BUDGET: Budget = { initTicks: 2000, decideTicks: 20, memoryBytes: 16 * 1024 * 1024, stackBytes: 512 * 1024 };

export type DecideStatus = 'ok' | 'timeout' | 'error' | 'invalid';
export interface BrainOutput { dir: number; buttons: number }
export interface DecideResult { out: BrainOutput; status: DecideStatus; message?: string }
export interface BrainStats { frames: number; timeouts: number; errors: number; invalid: number; firstProblem: string | null }

const NEUTRAL_OUT: BrainOutput = { dir: 5, buttons: 0 };
const BTN_BITS: Record<string, number> = { L: 1, H: 2, SP: 4, G: 8 };

export function parseOutput(json: string): BrainOutput | null {
  let v: unknown;
  try { v = JSON.parse(json); } catch { return null; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const { dir, buttons } = v as { dir?: unknown; buttons?: unknown };
  if (typeof dir !== 'number' || !Number.isInteger(dir) || dir < 1 || dir > 9) return null;
  if (buttons !== undefined && !Array.isArray(buttons)) return null;
  let bits = 0;
  for (const b of (buttons ?? []) as unknown[]) {
    if (typeof b !== 'string' || !Object.hasOwn(BTN_BITS, b)) return null;
    bits |= BTN_BITS[b]!;
  }
  return { dir, buttons: bits };
}

/** 沙箱前置脚本：带种子的随机数（mulberry32），替换 Math.random，删除 Date */
const prelude = (seed: number) => `(() => {
  let s = ${seed >>> 0};
  const next = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng = Object.freeze({ next, int: n => Math.floor(next() * n), chance: p => next() < p });
  Object.defineProperty(globalThis, '__rng', { value: rng });
  Math.random = next;
  delete globalThis.Date;
})();`;

/** 宿主与 AI 之间的胶水：参数和返回值都走 JSON 字符串 */
const GLUE = `
globalThis.__mem = {};
globalThis.__strategy = Object.freeze({});
globalThis.__setStrategy = j => { globalThis.__strategy = Object.freeze(JSON.parse(j)); };
globalThis.__init = j => {
  if (typeof __brain.decide !== 'function') throw new Error('brain.js 必须导出 decide 函数');
  if (typeof __brain.init === 'function') __brain.init(JSON.parse(j));
};
globalThis.__decide = j => {
  const r = __brain.decide(JSON.parse(j), __mem, __strategy, __rng);
  return JSON.stringify(r === undefined ? null : r);
};`;

const clip = (s: string, n = 300) => (s.length > n ? s.slice(0, n) + '…' : s);

function errText(vm: QuickJSContext, h: QuickJSHandle): string {
  const d = vm.dump(h) as unknown;
  if (d && typeof d === 'object') {
    const e = d as { name?: string; message?: string };
    return clip(`${e.name ?? 'Error'}: ${e.message ?? ''}`);
  }
  return clip(String(d));
}

type CallResult = { ok: true; value: string } | { ok: false; timeout: boolean; message: string };

export class BrainSandbox {
  readonly stats: BrainStats = { frames: 0, timeouts: 0, errors: 0, invalid: 0, firstProblem: null };
  loadError: string | null = null;
  private ticks = 0;
  private limit = Infinity;
  private fns: { init: QuickJSHandle; decide: QuickJSHandle; strategy: QuickJSHandle } | null = null;
  private initialized = false;
  private disposed = false;

  private constructor(private readonly rt: QuickJSRuntime, private readonly vm: QuickJSContext, private readonly budget: Budget) {}

  static async create(source: string, o: { seed: number; budget?: Partial<Budget> }): Promise<BrainSandbox> {
    const budget = { ...BUDGET, ...o.budget };
    // 每个 AI 独占一个 WASM 实例：一个沙箱被弄坏，不会波及对手或下一场
    const Q = await newQuickJSWASMModule();
    const rt = Q.newRuntime();
    rt.setMemoryLimit(budget.memoryBytes);
    rt.setMaxStackSize(budget.stackBytes);
    const sb = new BrainSandbox(rt, rt.newContext(), budget);
    rt.setInterruptHandler(() => ++sb.ticks > sb.limit);
    sb.load(source, o.seed);
    return sb;
  }

  private load(source: string, seed: number): void {
    this.ticks = 0;
    this.limit = this.budget.initTicks;
    const run = (code: string, name: string, module: boolean): QuickJSHandle => {
      const r = this.vm.evalCode(code, name, module ? { type: 'module' } : undefined);
      if (r.error) {
        const m = errText(this.vm, r.error);
        r.error.dispose();
        throw new Error(this.ticks > this.limit ? `加载超时（${m}）` : m);
      }
      return r.value;
    };
    try {
      run(prelude(seed), 'prelude.js', false).dispose();
      const ns = run(source, 'brain.js', true);
      this.vm.setProp(this.vm.global, '__brain', ns);
      ns.dispose();
      run(GLUE, 'glue.js', false).dispose();
      this.fns = {
        init: this.vm.getProp(this.vm.global, '__init'),
        decide: this.vm.getProp(this.vm.global, '__decide'),
        strategy: this.vm.getProp(this.vm.global, '__setStrategy'),
      };
    } catch (e) {
      this.loadError = (e as Error).message;
    } finally {
      this.limit = Infinity;
    }
  }

  private call(fn: QuickJSHandle, arg: string, limit: number): CallResult {
    this.ticks = 0;
    this.limit = limit;
    const a = this.vm.newString(arg);
    const r = this.vm.callFunction(fn, this.vm.undefined, a);
    a.dispose();
    const timeout = this.ticks > limit;
    this.limit = Infinity;
    if (r.error) {
      const message = errText(this.vm, r.error);
      r.error.dispose();
      return { ok: false, timeout, message };
    }
    const value = this.vm.typeof(r.value) === 'string' ? this.vm.getString(r.value) : '';
    r.value.dispose();
    return { ok: true, value };
  }

  init(info: unknown, strategy: Record<string, number>): { ok: true } | { ok: false; error: string } {
    if (!this.fns) return { ok: false, error: this.loadError ?? '沙箱未加载' };
    const s = this.call(this.fns.strategy, JSON.stringify(strategy), this.budget.initTicks);
    if (!s.ok) return { ok: false, error: s.message };
    const r = this.call(this.fns.init, JSON.stringify(info), this.budget.initTicks);
    if (!r.ok) return { ok: false, error: r.timeout ? `init 超时（${r.message}）` : r.message };
    this.initialized = true;
    return { ok: true };
  }

  setStrategy(strategy: Record<string, number>): void {
    if (this.fns) this.call(this.fns.strategy, JSON.stringify(strategy), this.budget.initTicks);
  }

  decide(obs: unknown): DecideResult {
    this.stats.frames++;
    if (!this.fns || !this.initialized) return this.fail('error', this.loadError ?? 'init 没有成功');
    const r = this.call(this.fns.decide, JSON.stringify(obs), this.budget.decideTicks);
    if (!r.ok) return this.fail(r.timeout ? 'timeout' : 'error', r.message);
    const out = parseOutput(r.value);
    return out ? { out, status: 'ok' } : this.fail('invalid', `非法输出：${clip(r.value, 120)}`);
  }

  private fail(status: Exclude<DecideStatus, 'ok'>, message: string): DecideResult {
    if (status === 'timeout') this.stats.timeouts++;
    else if (status === 'error') this.stats.errors++;
    else this.stats.invalid++;
    this.stats.firstProblem ??= `第 ${this.stats.frames} 帧 ${status}：${message}`;
    return { out: NEUTRAL_OUT, status, message };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try {
      if (this.fns) { this.fns.init.dispose(); this.fns.decide.dispose(); this.fns.strategy.dispose(); }
      this.vm.dispose();
      this.rt.dispose();
    } catch {
      // 实例已损坏：它是独占的，直接丢弃即可
    }
  }
}
```

`packages/ai-runtime/src/index.ts` 追加：

```ts
export * from './sandbox';
```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm vitest run packages/ai-runtime/test/sandbox.test.ts`
Expected: 全部 PASS。
- 若"内存超限"那条用例超时，确认它把 `decideTicks` 设成了 `1e9`（要让内存先耗尽）。
- 若"无限递归"报的是超时而不是错误也可以接受，但不能让测试进程崩溃。如果进程崩溃，把 `stackBytes` 调小，不要删测试。

- [ ] **Step 5: 全量与类型检查，提交**

Run: `pnpm test && pnpm typecheck`
Expected: PASS。

```bash
git add packages/ai-runtime
git commit -m "feat(ai-runtime): QuickJS brain sandbox with deterministic tick budget, seeded rng and per-brain wasm isolation

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: `BrainPlayer` 与对局输入源

**Files:**
- Create: `packages/ai-runtime/src/player.ts`
- Modify: `packages/ai-runtime/src/index.ts`
- Test: `packages/ai-runtime/test/player.test.ts`

**Interfaces:**
- Consumes: Task 2 的 `ObsHistory`、Task 3 的 `gameInfo`、Task 4 的 `BrainSandbox`、`Budget`、`BrainStats`；Task 2 的 `mixSeed`；`@arena/sim` 的 `relDir`、`runMatch`、`InputSource`、`World`、`FrameInput`、`Side`。
- Produces:
  - `class BrainPlayer`：
    - `static create(source: string, o: { side: Side; seed: number; budget?: Partial<Budget> }): Promise<BrainPlayer>`——内部用 `mixSeed(seed, side + 1)` 作为沙箱种子。
    - `init(self: CompiledFighter, opponent: CompiledFighter, delay: number, strategy: Record<string, number>): { ok: true } | { ok: false; error: string }`
    - `input(w: World, hist: ObsHistory): FrameInput`——绝对方向。
    - `readonly side: Side`、`get stats(): BrainStats`、`dispose(): void`
  - `brainInputs(players: readonly [BrainPlayer, BrainPlayer], delay: number): { source: InputSource; history: ObsHistory }`——`source` 每次调用先 `history.push(w)`，再让双方各自决策。

- [ ] **Step 1: 写失败测试**

`packages/ai-runtime/test/player.test.ts`：

```ts
import { afterEach, describe, it, expect } from 'vitest';
import { createWorld, runMatch } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { BrainPlayer, brainInputs } from '../src/player';
import { ObsHistory } from '../src/observe';

const A = makeTestFighter('a');
const B = makeTestFighter('b');
const live: BrainPlayer[] = [];
afterEach(() => { while (live.length) live.pop()!.dispose(); });
async function player(src: string, side: 0 | 1, seed = 1) {
  const p = await BrainPlayer.create(src, { side, seed });
  live.push(p);
  expect(p.init(side === 0 ? A : B, side === 0 ? B : A, 10, {})).toEqual({ ok: true });
  return p;
}

describe('BrainPlayer', () => {
  it('相对方向按自己的朝向换算成屏幕方向', async () => {
    const fwd = `export function decide(){ return { dir: 6 }; }`;
    const p1 = await player(fwd, 0);
    const p2 = await player(fwd, 1);
    const w = createWorld(A, B);
    const h = new ObsHistory(10);
    h.push(w);
    expect(p1.input(w, h).dir).toBe(6); // P1 朝右：前 = 屏幕右
    expect(p2.input(w, h).dir).toBe(4); // P2 朝左：前 = 屏幕左
  });
  it('init 收到自己的侧别和双方招式表', async () => {
    const p = await player(`let ok = false; export function init(i){ ok = i.side === 1 && i.self.id === 'b' && i.opponent.id === 'a' && !!i.self.moves['5L']; }
      export function decide(){ return { dir: ok ? 6 : 4 }; }`, 1);
    const w = createWorld(A, B);
    const h = new ObsHistory(10);
    h.push(w);
    expect(p.input(w, h).dir).toBe(4); // 相对 6 → P2 朝左 → 屏幕 4
  });
  it('同一份源码的两个实例各有各的 memory 和随机数', async () => {
    const src = `export function decide(o, mem, st, rng){ mem.n = (mem.n || 0) + 1; return { dir: mem.n === 1 ? 1 + rng.int(9) : 5 }; }`;
    const a = await player(src, 0, 42);
    const b = await player(src, 1, 42);
    const w = createWorld(A, B);
    const h = new ObsHistory(10);
    h.push(w);
    const da = a.input(w, h).dir;
    a.input(w, h);
    const db = b.input(w, h).dir; // b 的第一帧：不受 a 已经调用两次的影响
    expect(db).not.toBe(5);
    expect(a.stats.frames).toBe(2);
    expect(b.stats.frames).toBe(1);
    // 两侧种子不同（mixSeed(seed, side+1)），首帧方向一般不同；至少要能各自独立给出
    expect([da, db].every(d => d >= 1 && d <= 9)).toBe(true);
  });
});

describe('brainInputs', () => {
  it('驱动 runMatch：一方一直前进，最终两人相遇', async () => {
    const p1 = await player(`export function decide(){ return { dir: 6 }; }`, 0);
    const p2 = await player(`export function decide(){ return { dir: 5 }; }`, 1);
    const { source } = brainInputs([p1, p2], 10);
    const { world } = runMatch(A, B, source, { maxFrames: 200 });
    expect(world.fighters[0].x).toBeGreaterThan(-1500 + 1000);
  });
  it('同样的 AI 和种子跑两遍，回放完全一致', async () => {
    const src = `export function decide(o, m, s, rng){ return { dir: 1 + rng.int(9), buttons: rng.chance(0.1) ? ['L'] : [] }; }`;
    const once = async () => {
      const ps = [await player(src, 0, 9), await player(src, 1, 9)] as const;
      return runMatch(A, B, brainInputs(ps, 10).source, { maxFrames: 600 }).replay;
    };
    const r1 = await once();
    const r2 = await once();
    expect(r2.inputs).toEqual(r1.inputs);
    expect(r2.checkpoints).toEqual(r1.checkpoints);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/ai-runtime/test/player.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`packages/ai-runtime/src/player.ts`：

```ts
import { relDir, type FrameInput, type InputSource, type Side, type World } from '@arena/sim';
import type { CompiledFighter } from '@arena/spec';
import { gameInfo } from './movelist';
import { ObsHistory } from './observe';
import { BrainSandbox, type BrainStats, type Budget } from './sandbox';
import { mixSeed } from './seed';

export class BrainPlayer {
  private constructor(readonly side: Side, private readonly sandbox: BrainSandbox) {}

  static async create(source: string, o: { side: Side; seed: number; budget?: Partial<Budget> }): Promise<BrainPlayer> {
    const sb = await BrainSandbox.create(source, { seed: mixSeed(o.seed, o.side + 1), budget: o.budget });
    return new BrainPlayer(o.side, sb);
  }

  init(self: CompiledFighter, opponent: CompiledFighter, delay: number, strategy: Record<string, number>) {
    return this.sandbox.init(gameInfo(self, opponent, this.side, delay), strategy);
  }

  /** AI 给出相对方向（6 = 前），按自己当前朝向换算成屏幕方向（relDir 是自反的） */
  input(w: World, hist: ObsHistory): FrameInput {
    const r = this.sandbox.decide(hist.observe(w, this.side));
    return { dir: relDir(r.out.dir, w.fighters[this.side].facing), buttons: r.out.buttons };
  }

  get stats(): BrainStats { return this.sandbox.stats; }

  dispose(): void { this.sandbox.dispose(); }
}

export function brainInputs(players: readonly [BrainPlayer, BrainPlayer], delay: number): { source: InputSource; history: ObsHistory } {
  const history = new ObsHistory(delay);
  const source: InputSource = w => {
    history.push(w);
    return [players[0].input(w, history), players[1].input(w, history)];
  };
  return { source, history };
}
```

`packages/ai-runtime/src/index.ts` 追加：

```ts
export * from './player';
```

- [ ] **Step 4: 运行，确认通过，提交**

Run: `pnpm vitest run packages/ai-runtime/test/player.test.ts && pnpm typecheck`
Expected: PASS。

```bash
git add packages/ai-runtime
git commit -m "feat(ai-runtime): brain player with facing-relative directions and match input source

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: 通用陪练 AI 与 4 种风格

**Files:**
- Create: `packages/ai-runtime/brains/generic.js`、`packages/ai-runtime/src/styles.ts`、`packages/ai-runtime/src/node.ts`
- Modify: `packages/ai-runtime/src/index.ts`
- Test: `packages/ai-runtime/test/generic.test.ts`

**Interfaces:**
- Consumes: Task 5 的 `BrainPlayer`、`brainInputs`；`@arena/sim` 的 `runMatch`；`@arena/spec` 的 `Knob`。
- Produces:
  - `GENERIC_KNOBS: Record<string, Knob>`——`aggression`(0–1)、`range`(600–3500 u)、`block`(0–1)、`antiAir`(0–1)、`zoning`(0–1)、`throwRate`(0–1)、`jump`(0–0.2)。
  - `type GenericStyle = 'balanced' | 'pressure' | 'zoner' | 'counter'`、`GENERIC_STYLES: Record<GenericStyle, Record<string, number>>`（每种都是完整的旋钮取值）
  - `isGenericStyle(s: string): s is GenericStyle`
  - Node 专用（`@arena/ai-runtime/node`）：`readGenericBrain(): string`

- [ ] **Step 1: 写失败测试**

`packages/ai-runtime/test/generic.test.ts`：

```ts
import { afterEach, describe, it, expect } from 'vitest';
import { runMatch } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { BrainPlayer, brainInputs } from '../src/player';
import { GENERIC_KNOBS, GENERIC_STYLES } from '../src/styles';
import { readGenericBrain } from '../src/node';

const A = makeTestFighter('a');
const B = makeTestFighter('b');
const GENERIC = readGenericBrain();
const PASSIVE = `export function decide(){ return { dir: 5 }; }`;
const live: BrainPlayer[] = [];
afterEach(() => { while (live.length) live.pop()!.dispose(); });

async function play(src1: string, st1: Record<string, number>, src2: string, st2: Record<string, number>, seed: number) {
  const p1 = await BrainPlayer.create(src1, { side: 0, seed });
  const p2 = await BrainPlayer.create(src2, { side: 1, seed });
  live.push(p1, p2);
  expect(p1.init(A, B, 10, st1)).toEqual({ ok: true });
  expect(p2.init(B, A, 10, st2)).toEqual({ ok: true });
  const { world } = runMatch(A, B, brainInputs([p1, p2], 10).source);
  return { world, s1: p1.stats, s2: p2.stats };
}

describe('风格定义', () => {
  it('每种风格都给出全部旋钮，且都在范围内', () => {
    for (const [name, st] of Object.entries(GENERIC_STYLES)) {
      expect(Object.keys(st).sort(), name).toEqual(Object.keys(GENERIC_KNOBS).sort());
      for (const [k, v] of Object.entries(st)) {
        expect(v, `${name}.${k}`).toBeGreaterThanOrEqual(GENERIC_KNOBS[k]!.min);
        expect(v, `${name}.${k}`).toBeLessThanOrEqual(GENERIC_KNOBS[k]!.max);
      }
    }
  });
});

describe('通用陪练 AI', () => {
  it('打不还手的对手：每种风格都能赢下比赛，并且全程没有超时、异常和非法输出', async () => {
    for (const [name, st] of Object.entries(GENERIC_STYLES)) {
      const { world, s1 } = await play(GENERIC, st, PASSIVE, {}, 3);
      expect(world.phase, name).toBe('matchEnd');
      expect(world.result?.winner, name).toBe(0);
      expect(s1, name).toMatchObject({ timeouts: 0, errors: 0, invalid: 0 });
    }
  }, 60_000);
  it('站在 P2 一侧也能赢（相对方向正确）', async () => {
    const { world } = await play(PASSIVE, {}, GENERIC, GENERIC_STYLES.pressure, 4);
    expect(world.result?.winner).toBe(1);
  }, 30_000);
  it('通用 AI 互打：整场无错误，同种子结果可复现', async () => {
    const a = await play(GENERIC, GENERIC_STYLES.pressure, GENERIC, GENERIC_STYLES.zoner, 5);
    const b = await play(GENERIC, GENERIC_STYLES.pressure, GENERIC, GENERIC_STYLES.zoner, 5);
    expect(a.world.phase).toBe('matchEnd');
    expect(a.s1).toMatchObject({ timeouts: 0, errors: 0, invalid: 0 });
    expect(a.s2).toMatchObject({ timeouts: 0, errors: 0, invalid: 0 });
    expect(b.world.frame).toBe(a.world.frame);
    expect(b.world.wins).toEqual(a.world.wins);
  }, 60_000);
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/ai-runtime/test/generic.test.ts`
Expected: FAIL，找不到 `../src/styles`。

- [ ] **Step 3: 实现风格与读取**

`packages/ai-runtime/src/styles.ts`：

```ts
import type { Knob } from '@arena/spec';

export const GENERIC_KNOBS: Record<string, Knob> = {
  aggression: { value: 0.5, min: 0, max: 1, description: '进攻欲望：主动出招和突进的频率' },
  range: { value: 1000, min: 600, max: 3500, description: '理想距离（u）：远了就前进，近了就后退' },
  block: { value: 0.7, min: 0, max: 1, description: '看到对手出招时防御的概率' },
  antiAir: { value: 0.7, min: 0, max: 1, description: '对手跳起时用对空技的概率' },
  zoning: { value: 0.3, min: 0, max: 1, description: '远距离放飞行道具的频率' },
  throwRate: { value: 0.2, min: 0, max: 1, description: '贴身时投技的频率' },
  jump: { value: 0.03, min: 0, max: 0.2, description: '中距离跳入的概率（每帧）' },
};

export type GenericStyle = 'balanced' | 'pressure' | 'zoner' | 'counter';

const defaults = Object.fromEntries(Object.entries(GENERIC_KNOBS).map(([k, v]) => [k, v.value]));

/** spec §8.2 的三种陪练风格（压制、控距、防反），外加均衡默认 */
export const GENERIC_STYLES: Record<GenericStyle, Record<string, number>> = {
  balanced: { ...defaults },
  pressure: { ...defaults, aggression: 0.85, range: 800, block: 0.5, zoning: 0.1, throwRate: 0.35, jump: 0.05 },
  zoner: { ...defaults, aggression: 0.35, range: 2600, block: 0.75, antiAir: 0.9, zoning: 0.8, throwRate: 0.1, jump: 0.01 },
  counter: { ...defaults, aggression: 0.25, range: 1300, block: 0.9, antiAir: 0.9, zoning: 0.2, throwRate: 0.15, jump: 0.01 },
};

export const isGenericStyle = (s: string): s is GenericStyle => Object.hasOwn(GENERIC_STYLES, s);
```

`packages/ai-runtime/src/node.ts`：

```ts
import { readFileSync } from 'node:fs';

/** 通用陪练 AI 的源码（Node 专用；浏览器用 `@arena/ai-runtime/brains/generic.js?raw`） */
export const readGenericBrain = (): string => readFileSync(new URL('../brains/generic.js', import.meta.url), 'utf8');
```

`packages/ai-runtime/src/index.ts` 追加：

```ts
export * from './styles';
```

- [ ] **Step 4: 实现通用 AI**

`packages/ai-runtime/brains/generic.js`：

```js
// 通用陪练 AI（generic）：只读语义化招式表，能驱动任意角色（spec §8.2）。
// 风格由策略旋钮决定：aggression、range、block、antiAir、zoning、throwRate、jump（见 styles.ts）。
// 输出相对方向：6 = 前进，4 = 后退 / 立防，1 = 蹲防。所有随机都来自 rng，同种子可复现。

let I = null;
const NEUTRAL = ['stand', 'crouch', 'walk_f', 'walk_b'];

export function init(info) { I = info; }

const all = () => Object.values(I.self.moves);

/** 想按的键上一帧还按着：这一帧先全部松开，下一帧才是新的一次按下（sim 只认按下的边沿） */
function out(mem, dir, buttons) {
  const held = mem.held || [];
  const btns = buttons.some(b => held.includes(b)) ? [] : buttons;
  mem.held = btns;
  return { dir, buttons: btns };
}
const use = (mem, m) => out(mem, m.input.dir, m.input.buttons);

export function decide(obs, mem, st, rng) {
  const me = obs.self;
  const op = obs.opponent;
  const dist = obs.distance;
  const moves = I.self.moves;

  // 空中：下落时够得着就出 j.H，每次跳跃只出一次
  if (me.mode === 'air') {
    const jh = moves['j.H'];
    if (jh && !mem.airAtk && me.vy <= 0 && dist <= jh.reach + 250) { mem.airAtk = true; return out(mem, 5, ['H']); }
    return out(mem, 5, []);
  }
  mem.airAtk = false;

  const opMove = op.move && op.move !== 'throw' ? I.opponent.moves[op.move] : null;
  const threat = op.mode === 'attack' && op.phase !== 'recovery' && opMove && dist <= opMove.reach + opMove.travel + 400;
  const shot = obs.projectiles.some(p => !p.mine && (me.x - p.x) * p.vx > 0 && Math.abs(me.x - p.x) < 1800);
  const guardDir = opMove && opMove.guard === 'low' ? 1 : 4;

  // 不能行动时（硬直、出招中、倒地……）：有威胁就按住防御方向，否则中立
  if (!NEUTRAL.includes(me.mode)) return out(mem, threat || shot ? guardDir : 5, []);

  // 对空
  const aa = moves['2SP'];
  if (aa && aa.block === 'anti_air' && op.air && dist < 1500 && rng.chance(st.antiAir)) return use(mem, aa);

  // 防御
  if ((threat || shot) && rng.chance(st.block)) return out(mem, guardDir, []);

  // 确反：对手在收招里，挑来得及打到的伤害最高的招（扣掉观测延迟）
  if (op.mode === 'attack' && op.phase === 'recovery' && opMove) {
    const left = opMove.recovery - op.phaseFrame - obs.delay;
    const ok = all().filter(m => m.slot !== 'j.H' && m.block !== 'projectile' && m.startup <= left
      && m.reach + m.travel >= dist && (m.slot !== 'super' || me.meter >= m.meterCost));
    if (ok.length) return use(mem, ok.reduce((a, b) => (b.damage > a.damage ? b : a)));
  }

  // 投
  if (dist < I.rules.throw.range - 150 && rng.chance(st.throwRate * 0.1)) return out(mem, 5, ['G']);

  // 远程牵制：场上没有自己的飞行道具时才放
  const proj = all().find(m => m.block === 'projectile' && m.slot !== 'super');
  if (proj && dist > 2200 && !obs.projectiles.some(p => p.mine) && rng.chance(st.zoning * 0.1)) return use(mem, proj);

  // 突进
  const rush = all().find(m => m.block === 'rush' && m.slot !== 'super');
  if (rush && dist > 1200 && dist <= rush.travel + rush.reach && rng.chance(st.aggression * 0.03)) return use(mem, rush);

  // 地面牵制：射程够得着的普通技
  const pokes = all().filter(m => (m.slot === '5L' || m.slot === '5H' || m.slot === '2L') && m.reach >= dist - 50);
  if (pokes.length && rng.chance(st.aggression * 0.15)) return use(mem, pokes[rng.int(pokes.length)]);

  // 跳入
  if (dist > 1600 && dist < 2600 && rng.chance(st.jump)) return out(mem, 9, []);

  // 走位：保持理想距离
  if (dist > st.range + 250) return out(mem, 6, []);
  if (dist < st.range - 250 && obs.wallBack > 600) return out(mem, 4, []);
  return out(mem, 5, []);
}
```

- [ ] **Step 5: 运行，确认通过**

Run: `pnpm vitest run packages/ai-runtime/test/generic.test.ts`
Expected: PASS。如果某种风格打不赢站着不动的对手，先打印 `world.fighters[1].hp` 看它到底有没有造成伤害：
- 没有造成伤害，多半是按键没有松开、sim 认不到按下，检查 `out()`；
- 造成了伤害但没有打完，看是不是 `range` 太大、够不着。

只能调风格数值，不要放宽测试。

- [ ] **Step 6: 全量与类型检查，提交**

Run: `pnpm test && pnpm typecheck`
Expected: PASS。

```bash
git add packages/ai-runtime
git commit -m "feat(ai-runtime): generic sparring brain driven by semantic move table, with balanced/pressure/zoner/counter styles

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: 角色包加载与单场对局 `runBrainMatch`

**Files:**
- Create: `packages/harness/package.json`、`packages/harness/src/index.ts`、`packages/harness/src/pack.ts`、`packages/harness/src/match.ts`、`packages/harness/test/fixtures.ts`
- Test: `packages/harness/test/pack.test.ts`、`packages/harness/test/match.test.ts`

**Interfaces:**
- Consumes: `@arena/ai-runtime` 的 `BrainPlayer`、`brainInputs`、`BrainStats`、`GENERIC_STYLES`、`isGenericStyle`、`REACTION_DELAY`、`Budget`；`@arena/ai-runtime/node` 的 `readGenericBrain`；`@arena/spec` 的 `compileFighter`、`validateManifest`、`strategyDefaults`、`BALANCE_VERSION`、`Manifest`、`CompiledFighter`；`@arena/sim` 的 `runMatch`、`RULES_VERSION`、`Replay`、`Side`、`InputSource`、`World`；`@arena/spec/testing` 的 `makeTestPack`。Task 8 的 `TelemetryTracker` 在 Task 8 再接入（本任务先留 `telemetry: []`）。
- Produces:
  - `interface BrainRef { name: string; source: string; hash: string; strategy: Record<string, number> }`
  - `interface FighterPack { id: string; dir: string; fighter: CompiledFighter; manifest: Manifest | null; packHash: string; brain: BrainRef }`
  - `loadPack(dir: string): FighterPack`——读 `moves.json`、`out/frames.json`（缺失时报 `角色 <id> 没有构建产物：先运行 pnpm fg build <dir>`）、可选的 `manifest.json`（不合法时抛错，列出路径）、可选的 `brain.js`（没有时用通用 AI 均衡风格）。`packHash = sha256(moves.json 原文 + "\n" + frames.json 原文)`。
  - `resolveBrain(pack: FighterPack, spec?: string): BrainRef`——`undefined` 用角色自带的；`'generic'` 或 `'generic:<风格>'` 用通用 AI；其他字符串当作 `brain.js` 文件路径。未知风格抛错。
  - `interface Entrant { pack: FighterPack; brain?: BrainRef }`
  - `interface MatchSpec { p1: Entrant; p2: Entrant; seed: number; startX?: number; delay?: number; budget?: Partial<Budget>; maxFrames?: number }`
  - `interface SideMeta { id: string; packHash: string; brain: string; brainHash: string; strategy: Record<string, number> }`
  - `type MatchReason = 'match' | 'forfeit' | 'frame_limit'`
  - `interface MatchRecord { version: 1; rules: string; balance: string; seed: number; delay: number; startX: number; p1: SideMeta; p2: SideMeta; result: { winner: Side | null; reason: MatchReason; wins: [number, number]; draws: number; frames: number; initErrors: [string | null, string | null] }; stats: [BrainStats, BrainStats]; telemetry: RoundTelemetry[]; replay: Replay | null }`
  - `runBrainMatch(spec: MatchSpec): Promise<MatchRecord>`——不论成功失败都会释放两个沙箱。
  - 测试辅助 `writePack(root: string, id: string, o?: { brain?: string; manifest?: unknown; noFrames?: boolean }): string`

- [ ] **Step 1: 建包**

`packages/harness/package.json`：

```json
{
  "name": "@arena/harness",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./src/index.ts" },
  "dependencies": {
    "@arena/ai-runtime": "workspace:*",
    "@arena/sim": "workspace:*",
    "@arena/spec": "workspace:*"
  }
}
```

`packages/harness/src/index.ts`：

```ts
export * from './pack';
export * from './match';
```

根 `package.json` 的 `scripts` 追加：

```json
"fight": "tsx packages/harness/src/cli.ts"
```

`.gitignore` 追加：

```
runs/
```

Run: `pnpm install`
Expected: 成功。

- [ ] **Step 2: 测试辅助**

`packages/harness/test/fixtures.ts`：

```ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTestPack } from '@arena/spec/testing';

/** 在 root 下生成一个用合成帧表的角色包，返回角色目录 */
export function writePack(root: string, id: string, o: { brain?: string; manifest?: unknown; noFrames?: boolean } = {}): string {
  const dir = join(root, id);
  mkdirSync(join(dir, 'out'), { recursive: true });
  const { moves, frames } = makeTestPack();
  writeFileSync(join(dir, 'moves.json'), JSON.stringify(moves));
  if (!o.noFrames) writeFileSync(join(dir, 'out', 'frames.json'), JSON.stringify(frames));
  if (o.brain !== undefined) writeFileSync(join(dir, 'brain.js'), o.brain);
  if (o.manifest !== undefined) writeFileSync(join(dir, 'manifest.json'), JSON.stringify(o.manifest));
  return dir;
}

export const PASSIVE = `export function decide(){ return { dir: 5 }; }`;
```

- [ ] **Step 3: 写失败测试**

`packages/harness/test/pack.test.ts`：

```ts
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it, expect } from 'vitest';
import { GENERIC_STYLES } from '@arena/ai-runtime';
import { loadPack, resolveBrain } from '../src/pack';
import { PASSIVE, writePack } from './fixtures';

const root = mkdtempSync(join(tmpdir(), 'arena-pack-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('loadPack', () => {
  it('没有 brain.js 时用通用 AI 均衡风格', () => {
    const p = loadPack(writePack(root, 'plain'));
    expect(p.id).toBe('plain');
    expect(p.brain.name).toBe('generic:balanced');
    expect(p.brain.strategy).toEqual(GENERIC_STYLES.balanced);
    expect(p.fighter.moves['5L']).toBeDefined();
    expect(p.packHash).toMatch(/^[0-9a-f]{64}$/);
  });
  it('有 brain.js 时用它，策略取 manifest 的默认值', () => {
    const p = loadPack(writePack(root, 'own', {
      brain: PASSIVE,
      manifest: { specVersion: '0.3', name: '自带', strategy: { k: { value: 0.3, min: 0, max: 1, description: '' } } },
    }));
    expect(p.brain.name).toBe('brain.js');
    expect(p.brain.source).toBe(PASSIVE);
    expect(p.brain.strategy).toEqual({ k: 0.3 });
    expect(p.brain.hash).toMatch(/^[0-9a-f]{64}$/);
  });
  it('缺少构建产物时提示先构建', () => {
    expect(() => loadPack(writePack(root, 'nobuild', { noFrames: true }))).toThrow(/pnpm fg build/);
  });
  it('manifest 不合法时报出路径', () => {
    expect(() => loadPack(writePack(root, 'badman', { manifest: { specVersion: '0.3', name: '' } }))).toThrow(/manifest\.json#name/);
  });
  it('帧表被改坏时校验失败', () => {
    const dir = writePack(root, 'tampered');
    writeFileSync(join(dir, 'out', 'frames.json'), '{"specVersion":"0.3","glbHash":"x","moves":{}}');
    expect(() => loadPack(dir)).toThrow(/校验失败/);
  });
});

describe('resolveBrain', () => {
  const p = () => loadPack(writePack(root, `r${Math.random().toString(36).slice(2)}`, { brain: PASSIVE }));
  it('generic:<风格>', () => {
    const b = resolveBrain(p(), 'generic:zoner');
    expect(b.name).toBe('generic:zoner');
    expect(b.strategy).toEqual(GENERIC_STYLES.zoner);
  });
  it('generic 等于 generic:balanced', () => {
    expect(resolveBrain(p(), 'generic').name).toBe('generic:balanced');
  });
  it('未知风格报错', () => {
    expect(() => resolveBrain(p(), 'generic:ninja')).toThrow(/ninja/);
  });
  it('文件路径', () => {
    const f = join(root, 'x.js');
    writeFileSync(f, PASSIVE);
    expect(resolveBrain(p(), f).source).toBe(PASSIVE);
  });
  it('不传时用角色自带的', () => {
    expect(resolveBrain(p()).name).toBe('brain.js');
  });
});
```

`packages/harness/test/match.test.ts`：

```ts
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it, expect } from 'vitest';
import { playReplay } from '@arena/sim';
import { loadPack, resolveBrain } from '../src/pack';
import { runBrainMatch, type MatchSpec } from '../src/match';
import { PASSIVE, writePack } from './fixtures';

const root = mkdtempSync(join(tmpdir(), 'arena-match-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const gen = loadPack(writePack(root, 'gen'));
const passive = loadPack(writePack(root, 'passive', { brain: PASSIVE }));
const spec = (o: Partial<MatchSpec> = {}): MatchSpec => ({ p1: { pack: gen }, p2: { pack: passive }, seed: 11, ...o });

describe('runBrainMatch', () => {
  it('打完一整场，记录元数据，回放可复现', async () => {
    const r = await runBrainMatch(spec());
    expect(r.result).toMatchObject({ winner: 0, reason: 'match', initErrors: [null, null] });
    expect(r.p1).toMatchObject({ id: 'gen', brain: 'generic:balanced', packHash: gen.packHash });
    expect(r.p2.brain).toBe('brain.js');
    expect(r.delay).toBe(10);
    expect(r.stats[0]).toMatchObject({ timeouts: 0, errors: 0, invalid: 0 });
    const re = playReplay(gen.fighter, passive.fighter, r.replay!);
    expect(re.checkpoints).toEqual(r.replay!.checkpoints);
  }, 30_000);

  it('同一个 MatchSpec 跑两遍完全一致；换种子输入不同', async () => {
    const a = await runBrainMatch(spec());
    const b = await runBrainMatch(spec());
    expect(b.replay!.checkpoints).toEqual(a.replay!.checkpoints);
    expect(b.stats).toEqual(a.stats);
    const c = await runBrainMatch(spec({ seed: 12 }));
    expect(c.replay!.inputs).not.toEqual(a.replay!.inputs);
  }, 60_000);

  it('init 失败判负；双方都失败判平', async () => {
    const bad = { pack: passive, brain: { ...resolveBrain(passive), source: 'export function decide( {', name: 'bad' } };
    const r = await runBrainMatch(spec({ p1: bad }));
    expect(r.result).toMatchObject({ winner: 1, reason: 'forfeit' });
    expect(r.result.initErrors[0]).toMatch(/SyntaxError/);
    expect(r.replay).toBeNull();
    const both = await runBrainMatch(spec({ p1: bad, p2: bad }));
    expect(both.result).toMatchObject({ winner: null, reason: 'forfeit' });
  });

  it('每帧都死循环的 AI：比赛照常打完，每帧记为超时，对手获胜', async () => {
    const loop = { pack: passive, brain: { ...resolveBrain(passive), source: 'export function decide(){ for(;;){} }', name: 'loop' } };
    const r = await runBrainMatch(spec({ p2: loop, budget: { decideTicks: 2 } }));
    expect(r.result.winner).toBe(0);
    expect(r.stats[1].timeouts).toBe(r.stats[1].frames);
    expect(r.stats[1].frames).toBeGreaterThan(100);
  }, 60_000);

  it('起始距离和延迟可以指定', async () => {
    const r = await runBrainMatch(spec({ startX: 2500, delay: 8, maxFrames: 300 }));
    expect(r.startX).toBe(2500);
    expect(r.delay).toBe(8);
    expect(r.result.reason).toBe('frame_limit');
  });
});
```

- [ ] **Step 4: 运行，确认失败**

Run: `pnpm vitest run packages/harness/test`
Expected: FAIL，找不到 `../src/pack`。

- [ ] **Step 5: 实现角色包加载**

`packages/harness/src/pack.ts`：

```ts
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { GENERIC_STYLES, isGenericStyle } from '@arena/ai-runtime';
import { readGenericBrain } from '@arena/ai-runtime/node';
import { compileFighter, strategyDefaults, validateManifest, type CompiledFighter, type Manifest } from '@arena/spec';

export interface BrainRef { name: string; source: string; hash: string; strategy: Record<string, number> }
export interface FighterPack { id: string; dir: string; fighter: CompiledFighter; manifest: Manifest | null; packHash: string; brain: BrainRef }

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export function genericBrain(style = 'balanced'): BrainRef {
  if (!isGenericStyle(style)) throw new Error(`未知的通用 AI 风格 "${style}"，可选：${Object.keys(GENERIC_STYLES).join('、')}`);
  const source = readGenericBrain();
  return { name: `generic:${style}`, source, hash: sha(source), strategy: { ...GENERIC_STYLES[style] } };
}

export function loadPack(dirIn: string): FighterPack {
  const dir = resolve(dirIn);
  const id = basename(dir);
  const framesPath = join(dir, 'out', 'frames.json');
  if (!existsSync(framesPath)) throw new Error(`角色 ${id} 没有构建产物：先运行 pnpm fg build ${dirIn}`);
  const movesText = readFileSync(join(dir, 'moves.json'), 'utf8');
  const framesText = readFileSync(framesPath, 'utf8');
  const fighter = compileFighter(id, JSON.parse(movesText), JSON.parse(framesText));

  let manifest: Manifest | null = null;
  const mPath = join(dir, 'manifest.json');
  if (existsSync(mPath)) {
    const v = validateManifest(JSON.parse(readFileSync(mPath, 'utf8')));
    if (!v.ok) throw new Error(`角色 ${id} 的清单不合法：\n` + v.errors.map(e => `${e.path}: ${e.allowed}`).join('\n'));
    manifest = v.manifest;
  }

  const bPath = join(dir, 'brain.js');
  const brain = existsSync(bPath)
    ? (() => { const source = readFileSync(bPath, 'utf8'); return { name: 'brain.js', source, hash: sha(source), strategy: strategyDefaults(manifest) }; })()
    : genericBrain('balanced');

  return { id, dir, fighter, manifest, packHash: sha(movesText + '\n' + framesText), brain };
}

/** undefined → 角色自带；'generic' / 'generic:<风格>' → 通用 AI；其他 → brain.js 文件路径 */
export function resolveBrain(pack: FighterPack, spec?: string): BrainRef {
  if (spec === undefined) return pack.brain;
  if (spec === 'generic' || spec.startsWith('generic:')) return genericBrain(spec.split(':')[1] ?? 'balanced');
  const source = readFileSync(spec, 'utf8');
  return { name: basename(spec), source, hash: sha(source), strategy: strategyDefaults(pack.manifest) };
}
```

- [ ] **Step 6: 实现单场对局**

`packages/harness/src/match.ts`：

```ts
import { BrainPlayer, brainInputs, REACTION_DELAY, type BrainStats, type Budget } from '@arena/ai-runtime';
import { RULES, RULES_VERSION, runMatch, type Replay, type Side } from '@arena/sim';
import { BALANCE_VERSION } from '@arena/spec';
import type { BrainRef, FighterPack } from './pack';
import type { RoundTelemetry } from './telemetry';

export interface Entrant { pack: FighterPack; brain?: BrainRef }
export interface MatchSpec { p1: Entrant; p2: Entrant; seed: number; startX?: number; delay?: number; budget?: Partial<Budget>; maxFrames?: number }
export interface SideMeta { id: string; packHash: string; brain: string; brainHash: string; strategy: Record<string, number> }
export type MatchReason = 'match' | 'forfeit' | 'frame_limit';
export interface MatchRecord {
  version: 1;
  rules: string;
  balance: string;
  seed: number;
  delay: number;
  startX: number;
  p1: SideMeta;
  p2: SideMeta;
  result: { winner: Side | null; reason: MatchReason; wins: [number, number]; draws: number; frames: number; initErrors: [string | null, string | null] };
  stats: [BrainStats, BrainStats];
  telemetry: RoundTelemetry[];
  replay: Replay | null;
}

const meta = (e: Entrant): SideMeta => {
  const b = e.brain ?? e.pack.brain;
  return { id: e.pack.id, packHash: e.pack.packHash, brain: b.name, brainHash: b.hash, strategy: b.strategy };
};

export async function runBrainMatch(spec: MatchSpec): Promise<MatchRecord> {
  const delay = spec.delay ?? REACTION_DELAY;
  const startX = spec.startX ?? RULES.startX;
  const entrants = [spec.p1, spec.p2] as const;
  const players = await Promise.all(entrants.map((e, side) =>
    BrainPlayer.create((e.brain ?? e.pack.brain).source, { side: side as Side, seed: spec.seed, budget: spec.budget })));
  try {
    const initErrors = players.map((p, i) => {
      const self = entrants[i]!.pack.fighter;
      const opp = entrants[1 - i]!.pack.fighter;
      const r = p.init(self, opp, delay, (entrants[i]!.brain ?? entrants[i]!.pack.brain).strategy);
      return r.ok ? null : r.error;
    }) as [string | null, string | null];

    const base = { version: 1 as const, rules: RULES_VERSION, balance: BALANCE_VERSION, seed: spec.seed, delay, startX, p1: meta(spec.p1), p2: meta(spec.p2) };
    if (initErrors[0] || initErrors[1]) {
      const winner: Side | null = initErrors[0] && initErrors[1] ? null : initErrors[0] ? 1 : 0;
      return {
        ...base,
        result: { winner, reason: 'forfeit', wins: [0, 0], draws: 0, frames: 0, initErrors },
        stats: [players[0]!.stats, players[1]!.stats], telemetry: [], replay: null,
      };
    }

    const { source } = brainInputs([players[0]!, players[1]!], delay);
    const { world, replay } = runMatch(spec.p1.pack.fighter, spec.p2.pack.fighter, source, { startX, maxFrames: spec.maxFrames });
    const done = world.phase === 'matchEnd';
    const winner: Side | null = done
      ? world.result?.winner ?? null
      : world.wins[0] === world.wins[1] ? null : world.wins[0] > world.wins[1] ? 0 : 1;
    return {
      ...base,
      result: { winner, reason: done ? 'match' : 'frame_limit', wins: [world.wins[0], world.wins[1]], draws: world.draws, frames: world.frame, initErrors },
      stats: [{ ...players[0]!.stats }, { ...players[1]!.stats }],
      telemetry: [],
      replay,
    };
  } finally {
    for (const p of players) p.dispose();
  }
}
```

本任务里 `RoundTelemetry` 还不存在，先建一个占位文件，Task 8 再替换成完整实现。

`packages/harness/src/telemetry.ts`：

```ts
export interface RoundTelemetry { round: number }
```

- [ ] **Step 7: 运行，确认通过**

Run: `pnpm vitest run packages/harness/test && pnpm typecheck`
Expected: PASS。

- [ ] **Step 8: 提交**

```bash
git add packages/harness package.json .gitignore pnpm-lock.yaml
git commit -m "feat(harness): fighter pack loading, brain resolution and deterministic headless brain matches

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: 单局战报 `RoundTelemetry`

**Files:**
- Modify: `packages/harness/src/telemetry.ts`（替换占位）、`packages/harness/src/match.ts`、`packages/harness/src/index.ts`
- Test: `packages/harness/test/telemetry.test.ts`；`packages/harness/test/match.test.ts`（追加一条）

**Interfaces:**
- Consumes: `@arena/sim` 的 `World`、`Side`、`Mode`、`moveOf`、`RULES`；`@arena/spec` 的 `ALL_SLOTS`、`Slot`。
- Produces:
  - `interface SlotStats { uses: number; hit: number; block: number; whiff: number; damage: number }`
  - `interface SideTelemetry { slots: Partial<Record<Slot | 'throw', SlotStats>>; damageDealt: number; damageTaken: number; punished: number[] }`
  - `interface RoundTelemetry { round: number; winner: Side | null; reason: 'ko' | 'time'; frames: number; sides: [SideTelemetry, SideTelemetry]; facts: string[] }`
  - `class TelemetryTracker { observe(w: World): void; readonly rounds: RoundTelemetry[] }`——每次 `step` 之后调用一次（在 `runMatch` 的输入源开头调用，最后再对终局世界调用一次）。
  - 统计口径：
    - 出招：进入 `attack`（或换招、`mf` 回退）记一次 `uses`；进入 `throw` 记 `throw` 的 `uses`。
    - 挥空：从 `attack` 回到 `stand/crouch/walk_f/walk_b/air/landing`，且这一招 `contact` 为假、不是飞行道具；投技从 `throw` 进入 `recover`。
    - 命中/被防：来自 `hit`、`block` 事件。
    - 被惩罚：被打中时，自己上一帧正处于招式收招段，记下自己的 x。
  - 事实解说（`facts`），按下面顺序生成，只在条件成立时输出：
    1. `P<n> 伤害主要来自 <槽位>（<伤害>）`
    2. `P<n> 的 <槽位> 挥空 <k> 次`（k ≥ 3）
    3. `P<n> 在收招中被打 <k> 次`（k ≥ 1）
    4. `P<n> 的 <槽位> 被防 <k> 次`（k ≥ 3）

- [ ] **Step 1: 写失败测试**

`packages/harness/test/telemetry.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { createWorld, type World } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { TelemetryTracker } from '../src/telemetry';

const world = (): World => createWorld(makeTestFighter('a'), makeTestFighter('b'));
const endRound = (w: World, t: TelemetryTracker) => {
  w.events = [{ type: 'round_end', winner: 0, reason: 'ko' }];
  w.timer = 3000;
  t.observe(w);
  return t.rounds.at(-1)!;
};

describe('TelemetryTracker', () => {
  it('出招一次、挥空一次', () => {
    const w = world(); const t = new TelemetryTracker();
    t.observe(w);
    Object.assign(w.fighters[0], { mode: 'attack', move: '5H', mf: 1, contact: false });
    t.observe(w);
    Object.assign(w.fighters[0], { mf: 5 });
    t.observe(w);
    Object.assign(w.fighters[0], { mode: 'stand', move: null, mf: 0 });
    t.observe(w);
    const r = endRound(w, t);
    expect(r.sides[0].slots['5H']).toEqual({ uses: 1, hit: 0, block: 0, whiff: 1, damage: 0 });
  });
  it('被打断不算挥空', () => {
    const w = world(); const t = new TelemetryTracker();
    t.observe(w);
    Object.assign(w.fighters[0], { mode: 'attack', move: '5H', mf: 1, contact: false });
    t.observe(w);
    Object.assign(w.fighters[0], { mode: 'hitstun', move: null, mf: 0 });
    t.observe(w);
    expect(endRound(w, t).sides[0].slots['5H']!.whiff).toBe(0);
  });
  it('命中、被防、伤害与承伤', () => {
    const w = world(); const t = new TelemetryTracker();
    t.observe(w);
    w.events = [{ type: 'hit', attacker: 0, slot: '5H', damage: 100, counter: false, combo: 1 }];
    t.observe(w);
    w.events = [{ type: 'block', attacker: 0, slot: '5H', chip: 0 }];
    t.observe(w);
    w.events = [{ type: 'hit', attacker: 1, slot: 'throw', damage: 120, counter: false, combo: 1 }];
    t.observe(w);
    const r = endRound(w, t);
    expect(r.sides[0].slots['5H']).toMatchObject({ hit: 1, block: 1, damage: 100 });
    expect(r.sides[0].damageDealt).toBe(100);
    expect(r.sides[0].damageTaken).toBe(120);
    expect(r.sides[1].slots.throw).toMatchObject({ hit: 1, damage: 120 });
  });
  it('收招中被打记为被惩罚，并记下位置', () => {
    const w = world(); const t = new TelemetryTracker();
    const m = w.fighters[1].def.moves['5H']!;
    Object.assign(w.fighters[1], { mode: 'attack', move: '5H', mf: m.startup + m.active + 1, x: 900 });
    t.observe(w);
    Object.assign(w.fighters[1], { mode: 'hitstun', move: null, mf: 0 });
    w.events = [{ type: 'hit', attacker: 0, slot: '5L', damage: 40, counter: false, combo: 1 }];
    t.observe(w);
    expect(endRound(w, t).sides[1].punished).toEqual([900]);
  });
  it('局结束时产出战报和事实解说，下一局重新计数', () => {
    const w = world(); const t = new TelemetryTracker();
    t.observe(w);
    w.events = [{ type: 'hit', attacker: 0, slot: '5H', damage: 100, counter: false, combo: 1 }];
    t.observe(w);
    const r = endRound(w, t);
    expect(r).toMatchObject({ round: 1, winner: 0, reason: 'ko', frames: 600 });
    expect(r.facts).toContain('P1 伤害主要来自 5H（100）');
    w.round = 2;
    w.events = [];
    t.observe(w);
    w.events = [{ type: 'round_end', winner: null, reason: 'time' }];
    w.timer = 0;
    t.observe(w);
    expect(t.rounds).toHaveLength(2);
    expect(t.rounds[1]!.sides[0].damageDealt).toBe(0);
  });
  it('挥空 3 次以上才写进事实', () => {
    const w = world(); const t = new TelemetryTracker();
    t.observe(w);
    for (let k = 0; k < 3; k++) {
      Object.assign(w.fighters[1], { mode: 'attack', move: '2L', mf: 1, contact: false });
      t.observe(w);
      Object.assign(w.fighters[1], { mode: 'crouch', move: null, mf: 0 });
      t.observe(w);
    }
    expect(endRound(w, t).facts).toContain('P2 的 2L 挥空 3 次');
  });
});
```

在 `packages/harness/test/match.test.ts` 的 `describe('runBrainMatch', …)` 里追加：

```ts
  it('每一局都有战报，回合数与比分一致', async () => {
    const r = await runBrainMatch(spec());
    expect(r.telemetry).toHaveLength(r.result.wins[0] + r.result.wins[1] + r.result.draws);
    expect(r.telemetry[0]!.sides[0].damageDealt).toBeGreaterThan(0);
    expect(r.telemetry[0]!.facts.length).toBeGreaterThan(0);
  }, 30_000);
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/harness/test/telemetry.test.ts`
Expected: FAIL，`TelemetryTracker` 不存在。

- [ ] **Step 3: 实现**

`packages/harness/src/telemetry.ts`（整个文件替换）：

```ts
import { moveOf, RULES, type Mode, type Side, type World } from '@arena/sim';
import { ALL_SLOTS, type Slot } from '@arena/spec';

export interface SlotStats { uses: number; hit: number; block: number; whiff: number; damage: number }
export interface SideTelemetry { slots: Partial<Record<Slot | 'throw', SlotStats>>; damageDealt: number; damageTaken: number; punished: number[] }
export interface RoundTelemetry { round: number; winner: Side | null; reason: 'ko' | 'time'; frames: number; sides: [SideTelemetry, SideTelemetry]; facts: string[] }

interface Prev { mode: Mode; move: Slot | null; mf: number; contact: boolean; inRecovery: boolean; x: number }

const WHIFF_TO: readonly Mode[] = ['stand', 'crouch', 'walk_f', 'walk_b', 'air', 'landing'];
const KEYS: readonly (Slot | 'throw')[] = [...ALL_SLOTS, 'throw'];
const newSide = (): SideTelemetry => ({ slots: {}, damageDealt: 0, damageTaken: 0, punished: [] });

export class TelemetryTracker {
  readonly rounds: RoundTelemetry[] = [];
  private sides: [SideTelemetry, SideTelemetry] = [newSide(), newSide()];
  private prev: [Prev, Prev] | null = null;

  private slot(side: Side, k: Slot | 'throw'): SlotStats {
    return (this.sides[side].slots[k] ??= { uses: 0, hit: 0, block: 0, whiff: 0, damage: 0 });
  }

  observe(w: World): void {
    const prev = this.prev;
    for (const side of [0, 1] as const) {
      const f = w.fighters[side];
      const p = prev?.[side];
      if (f.mode === 'attack' && f.move && (!p || p.mode !== 'attack' || p.move !== f.move || f.mf < p.mf)) this.slot(side, f.move).uses++;
      if (f.mode === 'throw' && p?.mode !== 'throw') this.slot(side, 'throw').uses++;
      if (p?.mode === 'attack' && p.move && !p.contact && WHIFF_TO.includes(f.mode)
        && f.def.moves[p.move]?.block !== 'projectile') this.slot(side, p.move).whiff++;
      if (p?.mode === 'throw' && f.mode === 'recover') this.slot(side, 'throw').whiff++;
    }
    for (const e of w.events) {
      if (e.type === 'hit' || e.type === 'block') {
        const d = (1 - e.attacker) as Side;
        const s = this.slot(e.attacker, e.slot);
        if (e.type === 'hit') {
          s.hit++;
          s.damage += e.damage;
          this.sides[e.attacker].damageDealt += e.damage;
          this.sides[d].damageTaken += e.damage;
          if (prev?.[d].inRecovery) this.sides[d].punished.push(prev[d].x);
        } else s.block++;
      }
      if (e.type === 'round_end') this.finish(w, e.winner, e.reason);
    }
    this.prev = [this.snap(w, 0), this.snap(w, 1)];
  }

  private snap(w: World, side: Side): Prev {
    const f = w.fighters[side];
    const m = f.mode === 'attack' ? moveOf(f) : null;
    return { mode: f.mode, move: f.move, mf: f.mf, contact: f.contact, inRecovery: !!m && f.mf > m.startup + m.active, x: f.x };
  }

  private finish(w: World, winner: Side | null, reason: 'ko' | 'time'): void {
    this.rounds.push({ round: w.round, winner, reason, frames: RULES.roundFrames - w.timer, sides: this.sides, facts: facts(this.sides) });
    this.sides = [newSide(), newSide()];
  }
}

function facts(sides: [SideTelemetry, SideTelemetry]): string[] {
  const out: string[] = [];
  sides.forEach((s, i) => {
    const P = `P${i + 1}`;
    const used = KEYS.filter(k => s.slots[k]);
    const top = used.reduce<(Slot | 'throw') | null>((a, k) => (s.slots[k]!.damage > (a ? s.slots[a]!.damage : 0) ? k : a), null);
    if (top) out.push(`${P} 伤害主要来自 ${top}（${s.slots[top]!.damage}）`);
    for (const k of used) if (s.slots[k]!.whiff >= 3) out.push(`${P} 的 ${k} 挥空 ${s.slots[k]!.whiff} 次`);
    if (s.punished.length) out.push(`${P} 在收招中被打 ${s.punished.length} 次`);
    for (const k of used) if (s.slots[k]!.block >= 3) out.push(`${P} 的 ${k} 被防 ${s.slots[k]!.block} 次`);
  });
  return out;
}
```

在 `packages/harness/src/match.ts` 里接入：

1. 文件顶部 import 改为

```ts
import { TelemetryTracker, type RoundTelemetry } from './telemetry';
```

2. 把

```ts
    const { source } = brainInputs([players[0]!, players[1]!], delay);
    const { world, replay } = runMatch(spec.p1.pack.fighter, spec.p2.pack.fighter, source, { startX, maxFrames: spec.maxFrames });
```

替换为

```ts
    const { source } = brainInputs([players[0]!, players[1]!], delay);
    const tracker = new TelemetryTracker();
    // 输入源在每次 step 之前调用，此时 w.events 是上一次 step 的事件
    const { world, replay } = runMatch(spec.p1.pack.fighter, spec.p2.pack.fighter, w => { tracker.observe(w); return source(w); }, { startX, maxFrames: spec.maxFrames });
    tracker.observe(world); // 最后一次 step 的事件
```

3. 返回值里的 `telemetry: []` 改为 `telemetry: tracker.rounds`（forfeit 分支保持 `[]`）。

`packages/harness/src/index.ts` 追加：

```ts
export * from './telemetry';
```

- [ ] **Step 4: 运行，确认通过，提交**

Run: `pnpm vitest run packages/harness/test && pnpm typecheck`
Expected: PASS。

```bash
git add packages/harness
git commit -m "feat(harness): per-round telemetry with move usage, whiffs, punishes and factual commentary

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: 循环赛排程、并行执行与排名

**Files:**
- Create: `packages/harness/src/batch.ts`、`packages/harness/src/worker.ts`
- Modify: `packages/harness/src/index.ts`
- Test: `packages/harness/test/batch.test.ts`

**Interfaces:**
- Consumes: Task 7 的 `loadPack`、`resolveBrain`、`runBrainMatch`、`FighterPack`、`MatchReason`；`@arena/ai-runtime` 的 `mixSeed`、`REACTION_DELAY`、`BrainStats`。
- Produces:
  - `interface BatchEntrant { key: string; dir: string; brain?: string }`——`brain` 的写法同 `resolveBrain`。
  - `interface BatchPlan { entrants: BatchEntrant[]; startXs: number[]; repeats: number; seed: number; delay?: number }`
  - `interface MatchJob { index: number; p1: BatchEntrant; p2: BatchEntrant; seed: number; startX: number; delay: number }`
  - `planBatch(plan: BatchPlan): MatchJob[]`——所有有序对 (a, b)（a ≠ b，天然包含换边）× `startXs` × `repeats`；第 k 场种子 `mixSeed(plan.seed, k)`。
  - `interface MatchSummary { index: number; p1: string; p2: string; winner: 0 | 1 | null; reason: MatchReason | 'error'; wins: [number, number]; frames: number; stats: [BrainStats, BrainStats] | null; error: string | null; replayFile: string | null }`
  - `runJob(job: MatchJob, opts?: { outDir?: string; cache?: Map<string, FighterPack> }): Promise<MatchSummary>`——任何异常都收进 `error`，不抛出；有 `outDir` 时把 `MatchRecord` 写到 `<outDir>/matches/<index>.json`。
  - `interface Standing { key: string; played: number; wins: number; draws: number; losses: number; errors: number; winRate: number }`——`winRate = (wins + draws/2) / played`（`played` 不含出错的场次）。
  - `standings(entrants: BatchEntrant[], results: MatchSummary[]): Standing[]`——按 `winRate` 降序，同分按 `key` 升序。
  - `runBatch(plan: BatchPlan, opts?: { workers?: number; outDir?: string; onProgress?: (done: number, total: number) => void }): Promise<{ results: MatchSummary[]; standings: Standing[] }>`——`workers` 为 0（默认）时在当前线程顺序执行；大于 0 时用 `worker_threads`，worker 以 `execArgv: ['--import', 'tsx']` 启动。结果按 `index` 排序。

- [ ] **Step 1: 写失败测试**

`packages/harness/test/batch.test.ts`：

```ts
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it, expect } from 'vitest';
import { planBatch, runBatch, standings, type BatchEntrant, type MatchSummary } from '../src/batch';
import { PASSIVE, writePack } from './fixtures';

const root = mkdtempSync(join(tmpdir(), 'arena-batch-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const genDir = writePack(root, 'gen');
const pasDir = writePack(root, 'pas', { brain: PASSIVE });
const E: BatchEntrant[] = [
  { key: 'gen@pressure', dir: genDir, brain: 'generic:pressure' },
  { key: 'pas', dir: pasDir },
];

describe('planBatch', () => {
  it('有序对 × 起始距离 × 重复次数，种子各不相同且确定', () => {
    const three = [...E, { key: 'gen@zoner', dir: genDir, brain: 'generic:zoner' }];
    const jobs = planBatch({ entrants: three, startXs: [1500, 2500], repeats: 2, seed: 1 });
    expect(jobs).toHaveLength(3 * 2 * 2 * 2);
    expect(new Set(jobs.map(j => j.seed)).size).toBe(jobs.length);
    expect(planBatch({ entrants: three, startXs: [1500, 2500], repeats: 2, seed: 1 })).toEqual(jobs);
    expect(jobs.filter(j => j.p1.key === 'pas' && j.p2.key === 'gen@pressure')).toHaveLength(4);
    expect(jobs.every(j => j.delay === 10)).toBe(true);
  });
});

describe('standings', () => {
  it('胜 1、平 0.5；出错的场次不计入', () => {
    const s = (p1: string, p2: string, winner: 0 | 1 | null, error: string | null = null): MatchSummary =>
      ({ index: 0, p1, p2, winner, reason: error ? 'error' : 'match', wins: [0, 0], frames: 0, stats: null, error, replayFile: null });
    const table = standings(E, [s('gen@pressure', 'pas', 0), s('pas', 'gen@pressure', null), s('pas', 'gen@pressure', null, '坏了')]);
    expect(table[0]).toMatchObject({ key: 'gen@pressure', played: 2, wins: 1, draws: 1, losses: 0, errors: 1, winRate: 0.75 });
    expect(table[1]).toMatchObject({ key: 'pas', played: 2, wins: 0, draws: 1, losses: 1, winRate: 0.25 });
  });
});

describe('runBatch', () => {
  it('在当前线程跑完，写出每场记录，结果确定', async () => {
    const plan = { entrants: E, startXs: [1500], repeats: 1, seed: 3 };
    const out = join(root, 'run1');
    const a = await runBatch(plan, { outDir: out });
    expect(a.results.map(r => r.error)).toEqual([null, null]);
    expect(a.standings[0]!.key).toBe('gen@pressure');
    expect(existsSync(join(out, 'matches', '0.json'))).toBe(true);
    const b = await runBatch(plan);
    expect(b.results.map(r => [r.winner, r.frames])).toEqual(a.results.map(r => [r.winner, r.frames]));
  }, 60_000);

  it('某一场出错（角色缺产物）：记为错误，其余照常', async () => {
    const broken = writePack(root, 'broken', { noFrames: true });
    const r = await runBatch({ entrants: [...E, { key: 'broken', dir: broken }], startXs: [1500], repeats: 1, seed: 4 });
    const bad = r.results.filter(x => x.error);
    expect(bad).toHaveLength(4);
    expect(bad[0]!.error).toMatch(/pnpm fg build/);
    expect(r.results.filter(x => !x.error)).toHaveLength(2);
    expect(r.standings.find(s => s.key === 'broken')).toMatchObject({ played: 0, errors: 4 });
  }, 60_000);

  it('worker 线程并行，结果与单线程一致', async () => {
    const plan = { entrants: E, startXs: [1500, 2500], repeats: 1, seed: 5 };
    const seq = await runBatch(plan);
    const par = await runBatch(plan, { workers: 2 });
    expect(par.results.map(r => [r.index, r.winner, r.frames, r.error])).toEqual(seq.results.map(r => [r.index, r.winner, r.frames, r.error]));
  }, 120_000);
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/harness/test/batch.test.ts`
Expected: FAIL，找不到 `../src/batch`。

- [ ] **Step 3: 实现**

`packages/harness/src/batch.ts`：

```ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { mixSeed, REACTION_DELAY, type BrainStats } from '@arena/ai-runtime';
import { runBrainMatch, type MatchReason } from './match';
import { loadPack, resolveBrain, type FighterPack } from './pack';

export interface BatchEntrant { key: string; dir: string; brain?: string }
export interface BatchPlan { entrants: BatchEntrant[]; startXs: number[]; repeats: number; seed: number; delay?: number }
export interface MatchJob { index: number; p1: BatchEntrant; p2: BatchEntrant; seed: number; startX: number; delay: number }
export interface MatchSummary {
  index: number; p1: string; p2: string;
  winner: 0 | 1 | null; reason: MatchReason | 'error'; wins: [number, number]; frames: number;
  stats: [BrainStats, BrainStats] | null; error: string | null; replayFile: string | null;
}
export interface Standing { key: string; played: number; wins: number; draws: number; losses: number; errors: number; winRate: number }

export function planBatch(plan: BatchPlan): MatchJob[] {
  const jobs: MatchJob[] = [];
  for (const a of plan.entrants) for (const b of plan.entrants) {
    if (a === b) continue;
    for (const startX of plan.startXs) for (let r = 0; r < plan.repeats; r++) {
      const index = jobs.length;
      jobs.push({ index, p1: a, p2: b, seed: mixSeed(plan.seed, index), startX, delay: plan.delay ?? REACTION_DELAY });
    }
  }
  return jobs;
}

export async function runJob(job: MatchJob, opts: { outDir?: string; cache?: Map<string, FighterPack> } = {}): Promise<MatchSummary> {
  const base = { index: job.index, p1: job.p1.key, p2: job.p2.key };
  try {
    const pack = (dir: string) => {
      const hit = opts.cache?.get(dir);
      if (hit) return hit;
      const p = loadPack(dir);
      opts.cache?.set(dir, p);
      return p;
    };
    const a = pack(job.p1.dir);
    const b = pack(job.p2.dir);
    const rec = await runBrainMatch({
      p1: { pack: a, brain: resolveBrain(a, job.p1.brain) },
      p2: { pack: b, brain: resolveBrain(b, job.p2.brain) },
      seed: job.seed, startX: job.startX, delay: job.delay,
    });
    let replayFile: string | null = null;
    if (opts.outDir) {
      mkdirSync(join(opts.outDir, 'matches'), { recursive: true });
      replayFile = join(opts.outDir, 'matches', `${job.index}.json`);
      writeFileSync(replayFile, JSON.stringify({ job, record: rec }));
    }
    return { ...base, winner: rec.result.winner, reason: rec.result.reason, wins: rec.result.wins, frames: rec.result.frames, stats: rec.stats, error: null, replayFile };
  } catch (e) {
    return { ...base, winner: null, reason: 'error', wins: [0, 0], frames: 0, stats: null, error: (e as Error).message, replayFile: null };
  }
}

export function standings(entrants: BatchEntrant[], results: MatchSummary[]): Standing[] {
  const t = new Map(entrants.map(e => [e.key, { key: e.key, played: 0, wins: 0, draws: 0, losses: 0, errors: 0, winRate: 0 }]));
  for (const r of results) {
    const sides = [t.get(r.p1)!, t.get(r.p2)!];
    if (r.error) { for (const s of sides) s.errors++; continue; }
    sides.forEach((s, i) => {
      s.played++;
      if (r.winner === null) s.draws++;
      else if (r.winner === i) s.wins++;
      else s.losses++;
    });
  }
  for (const s of t.values()) s.winRate = s.played ? (s.wins + s.draws / 2) / s.played : 0;
  return [...t.values()].sort((a, b) => b.winRate - a.winRate || a.key.localeCompare(b.key));
}

export async function runBatch(
  plan: BatchPlan,
  opts: { workers?: number; outDir?: string; onProgress?: (done: number, total: number) => void } = {},
): Promise<{ results: MatchSummary[]; standings: Standing[] }> {
  const jobs = planBatch(plan);
  const results: MatchSummary[] = [];
  const done = (r: MatchSummary) => { results.push(r); opts.onProgress?.(results.length, jobs.length); };
  const workers = Math.min(opts.workers ?? 0, jobs.length);
  if (workers <= 0) {
    const cache = new Map<string, FighterPack>();
    for (const j of jobs) done(await runJob(j, { outDir: opts.outDir, cache }));
  } else {
    await new Promise<void>((resolveAll, reject) => {
      let next = 0;
      let alive = workers;
      for (let k = 0; k < workers; k++) {
        const w = new Worker(new URL('./worker.ts', import.meta.url), { execArgv: ['--import', 'tsx'], workerData: { outDir: opts.outDir ?? null } });
        const feed = () => {
          if (next < jobs.length) w.postMessage(jobs[next++]);
          else { void w.terminate(); if (--alive === 0) resolveAll(); }
        };
        w.on('message', (r: MatchSummary) => { done(r); feed(); });
        w.on('error', reject);
        feed();
      }
    });
  }
  results.sort((a, b) => a.index - b.index);
  return { results, standings: standings(plan.entrants, results) };
}
```

`packages/harness/src/worker.ts`：

```ts
import { parentPort, workerData } from 'node:worker_threads';
import { runJob, type MatchJob } from './batch';
import type { FighterPack } from './pack';

const cache = new Map<string, FighterPack>();
const outDir = (workerData as { outDir: string | null }).outDir ?? undefined;
parentPort!.on('message', async (job: MatchJob) => {
  parentPort!.postMessage(await runJob(job, { outDir, cache }));
});
```

`packages/harness/src/index.ts` 追加：

```ts
export * from './batch';
```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm vitest run packages/harness/test/batch.test.ts`
Expected: PASS。

如果 worker 那条报 `ERR_UNKNOWN_FILE_EXTENSION ".ts"`，说明 tsx 没能加载：
1. 确认根目录 `node_modules/tsx` 存在；
2. 确认测试的当前目录是仓库根目录；
3. 把 `execArgv` 改成 `['--import', import.meta.resolve('tsx')]`，用绝对 URL 再试。

不要删掉这条测试。

- [ ] **Step 5: 全量与类型检查，提交**

Run: `pnpm test && pnpm typecheck`
Expected: PASS。

```bash
git add packages/harness
git commit -m "feat(harness): round-robin batch planning, worker-thread execution and standings

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: 命令行与千局验收

**Files:**
- Create: `packages/harness/src/cli.ts`、`packages/harness/README.md`

**Interfaces:**
- Consumes: Task 7–9 的全部导出；`@arena/sim` 的 `playReplay`、`unpackInput`。
- Produces（命令行）：
  - `pnpm fight match <角色目录A> <角色目录B> [--brain1 S] [--brain2 S] [--seed N] [--startX U] [--delay D] [--out 文件]`：打印比分、终局原因、双方 AI 的统计和每局事实；`--out` 写出 `MatchRecord`。
  - `pnpm fight batch <角色目录…> [--styles a,b,…] [--repeats N] [--startX U1,U2] [--seed N] [--delay D] [--workers K] [--out 目录]`：每个角色 × 每种风格是一个参赛者（`<id>@<风格>`）；不给 `--styles` 时用角色自带的 AI。打印进度、排名表、出错场次、超时/异常/非法输出总数和吞吐量（场/秒）；`--out` 写出 `summary.json`（plan、results、standings）。存在出错场次或任何 AI 统计非零时，退出码为 1。
  - `pnpm fight verify <MatchRecord 或 matches/<k>.json 文件>`：重新加载双方角色包（文件里记录的 `packHash` 必须与当前一致），用 `playReplay` 复现，逐个比较检查点，一致时退出码 0。

- [ ] **Step 1: 实现命令行**

`packages/harness/src/cli.ts`：

```ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { playReplay } from '@arena/sim';
import { runBatch, type BatchEntrant } from './batch';
import { runBrainMatch, type MatchRecord } from './match';
import { loadPack, resolveBrain } from './pack';

const [cmd, ...rest] = process.argv.slice(2);
const num = (v: string | undefined, d: number) => (v === undefined ? d : Number(v));
const sumStats = (rs: { stats: MatchRecord['stats'] | null }[]) =>
  rs.reduce((a, r) => { for (const s of r.stats ?? []) { a.timeouts += s.timeouts; a.errors += s.errors; a.invalid += s.invalid; } return a; },
    { timeouts: 0, errors: 0, invalid: 0 });

async function match(): Promise<number> {
  const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: {
    brain1: { type: 'string' }, brain2: { type: 'string' }, seed: { type: 'string' }, startX: { type: 'string' }, delay: { type: 'string' }, out: { type: 'string' },
  } });
  if (positionals.length !== 2) { console.error('用法: pnpm fight match <角色目录A> <角色目录B> [--brain1 S] [--brain2 S] [--seed N] [--startX U] [--delay D] [--out 文件]'); return 2; }
  const [a, b] = positionals.map(p => loadPack(p));
  const rec = await runBrainMatch({
    p1: { pack: a!, brain: resolveBrain(a!, values.brain1) }, p2: { pack: b!, brain: resolveBrain(b!, values.brain2) },
    seed: num(values.seed, 1), startX: values.startX ? Number(values.startX) : undefined, delay: values.delay ? Number(values.delay) : undefined,
  });
  const r = rec.result;
  console.log(`${rec.p1.id}（${rec.p1.brain}） vs ${rec.p2.id}（${rec.p2.brain}）：${r.wins[0]} - ${r.wins[1]}，平 ${r.draws}，${r.frames} 帧，${r.reason}，胜者 ${r.winner === null ? '无' : `P${r.winner + 1}`}`);
  r.initErrors.forEach((e, i) => e && console.log(`  P${i + 1} init 失败：${e}`));
  rec.stats.forEach((s, i) => console.log(`  P${i + 1} AI：${s.frames} 帧，超时 ${s.timeouts}，异常 ${s.errors}，非法 ${s.invalid}${s.firstProblem ? `；首个问题：${s.firstProblem}` : ''}`));
  for (const t of rec.telemetry) console.log(`  第 ${t.round} 局（${t.reason}，胜者 ${t.winner === null ? '无' : `P${t.winner + 1}`}）：${t.facts.join('；') || '（无）'}`);
  if (values.out) { writeFileSync(values.out, JSON.stringify(rec)); console.log(`记录已写入 ${values.out}`); }
  return 0;
}

async function batch(): Promise<number> {
  const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: {
    styles: { type: 'string' }, repeats: { type: 'string' }, startX: { type: 'string' }, seed: { type: 'string' },
    delay: { type: 'string' }, workers: { type: 'string' }, out: { type: 'string' },
  } });
  if (positionals.length < 1) { console.error('用法: pnpm fight batch <角色目录…> [--styles a,b] [--repeats N] [--startX U1,U2] [--seed N] [--delay D] [--workers K] [--out 目录]'); return 2; }
  const styles = values.styles?.split(',').filter(Boolean);
  const entrants: BatchEntrant[] = positionals.flatMap(d => {
    const id = loadPack(d).id;
    return styles ? styles.map(s => ({ key: `${id}@${s}`, dir: resolve(d), brain: `generic:${s}` })) : [{ key: id, dir: resolve(d) }];
  });
  const plan = {
    entrants, repeats: num(values.repeats, 1), seed: num(values.seed, 1),
    startXs: (values.startX ?? '1500').split(',').map(Number), delay: values.delay ? Number(values.delay) : undefined,
  };
  const t0 = performance.now();
  let lastPct = -1;
  const { results, standings } = await runBatch(plan, {
    workers: num(values.workers, 0), outDir: values.out,
    onProgress: (d, n) => { const p = Math.floor((d * 10) / n); if (p !== lastPct) { lastPct = p; console.log(`进度 ${d}/${n}`); } },
  });
  const secs = (performance.now() - t0) / 1000;
  console.log('\n排名（胜率 = (胜 + 平/2) / 场次）');
  for (const s of standings) console.log(`  ${s.key.padEnd(28)} ${(s.winRate * 100).toFixed(1).padStart(5)}%  胜 ${s.wins} 平 ${s.draws} 负 ${s.losses}${s.errors ? ` 出错 ${s.errors}` : ''}`);
  const errs = results.filter(r => r.error);
  const ai = sumStats(results);
  console.log(`\n共 ${results.length} 场，用时 ${secs.toFixed(1)} 秒（${(results.length / secs).toFixed(1)} 场/秒）`);
  console.log(`出错场次 ${errs.length}；AI 超时 ${ai.timeouts}、异常 ${ai.errors}、非法输出 ${ai.invalid}`);
  for (const e of errs.slice(0, 5)) console.log(`  #${e.index} ${e.p1} vs ${e.p2}：${e.error}`);
  if (values.out) {
    mkdirSync(values.out, { recursive: true });
    writeFileSync(join(values.out, 'summary.json'), JSON.stringify({ plan, results, standings }, null, 2));
    console.log(`汇总已写入 ${join(values.out, 'summary.json')}`);
  }
  return errs.length || ai.timeouts || ai.errors || ai.invalid ? 1 : 0;
}

function verify(): number {
  const [file] = rest;
  if (!file) { console.error('用法: pnpm fight verify <记录文件>'); return 2; }
  const raw = JSON.parse(readFileSync(file, 'utf8')) as { record?: MatchRecord; job?: { p1: { dir: string }; p2: { dir: string } } } & Partial<MatchRecord>;
  const rec = (raw.record ?? raw) as MatchRecord;
  if (!rec.replay) { console.log('这场是弃权局，没有回放'); return 0; }
  const dirs = raw.job ? [raw.job.p1.dir, raw.job.p2.dir] : [join('fighters', rec.p1.id), join('fighters', rec.p2.id)];
  const packs = dirs.map(d => loadPack(d));
  packs.forEach((p, i) => {
    const want = (i === 0 ? rec.p1 : rec.p2).packHash;
    if (p.packHash !== want) throw new Error(`角色 ${p.id} 的内容哈希与记录不一致（记录 ${want.slice(0, 12)}…，当前 ${p.packHash.slice(0, 12)}…）`);
  });
  const re = playReplay(packs[0]!.fighter, packs[1]!.fighter, rec.replay);
  const bad = re.checkpoints.findIndex((c, i) => c !== rec.replay!.checkpoints[i]);
  if (bad >= 0 || re.checkpoints.length !== rec.replay.checkpoints.length) {
    console.log(`✗ 第 ${bad} 个检查点不一致`);
    return 1;
  }
  console.log(`✓ 回放一致（${re.checkpoints.length} 个检查点，${rec.replay.inputs.length} 帧）`);
  return 0;
}

const run: Record<string, () => number | Promise<number>> = { match, batch, verify };
if (!cmd || !run[cmd]) {
  console.error('用法: pnpm fight <match | batch | verify> …');
  process.exit(2);
}
process.exit(await run[cmd]!());
```

- [ ] **Step 2: 类型检查**

Run: `pnpm typecheck`
Expected: 无错误。

- [ ] **Step 3: 单场冒烟（真实示例角色）**

先确认示例角色已构建（`fighters/*/out/frames.json` 存在；没有就运行 `pnpm fg build fighters/paper-crane` 和 `pnpm fg build fighters/brass-ram`）。

Run: `pnpm fight match fighters/paper-crane fighters/brass-ram --brain1 generic:zoner --brain2 generic:pressure --seed 7 --out runs/smoke.json`
Expected: 打印比分、两行 AI 统计（超时、异常、非法都是 0）以及每局的事实解说。

Run: `pnpm fight verify runs/smoke.json`
Expected: `✓ 回放一致（… 个检查点，… 帧）`。

- [ ] **Step 4: 千局验收（spec §10 P1 通过条件"千局级批量对战无错误"）**

Run: `pnpm fight batch fighters/paper-crane fighters/brass-ram --styles balanced,pressure,zoner,counter --repeats 9 --startX 1500,2500 --workers 4 --seed 1 --out runs/p1a-1k`
Expected:
- 一共 8 个参赛者 × 7 个对手 × 2 种起始距离 × 9 次重复 = **1008 场**；
- 出错场次 0，AI 超时、异常、非法输出都是 0，退出码 0；
- 打印吞吐量（参考值：按每次 decide 14 µs 估算，4 个 worker 应该在几分钟内跑完）。

把实际吞吐量写进 README。

再抽查一场：

Run: `pnpm fight verify runs/p1a-1k/matches/517.json`
Expected: `✓ 回放一致`。

- [ ] **Step 5: README**

`packages/harness/README.md`：

```markdown
# @arena/harness —— 无画面对战

## 命令

- 单场：`pnpm fight match fighters/paper-crane fighters/brass-ram --brain1 generic:zoner --brain2 generic:pressure --seed 7 --out runs/one.json`
- 循环赛：`pnpm fight batch fighters/paper-crane fighters/brass-ram --styles balanced,pressure,zoner,counter --repeats 9 --startX 1500,2500 --workers 4 --out runs/batch`
- 复现：`pnpm fight verify runs/one.json`（或 `runs/batch/matches/<k>.json`）

`--brain` 的写法：不写 = 角色自带的 `brain.js`（没有就用通用 AI 均衡风格）；`generic` / `generic:<balanced|pressure|zoner|counter>`；或者一个 `.js` 文件路径。

## AI 接口（摘要，完整见 spec §6）

    export function init(info) {}              // 可选；info = { side, delay, self, opponent, rules }
    export function decide(obs, memory, strategy, rng) {
      return { dir: 6, buttons: ['L'] };       // dir 是相对方向：6 前进、4 后退/立防、1 蹲防
    }

- `obs.self` 是当前帧；`obs.opponent` 和 `obs.projectiles` 是 `obs.delay`（默认 10）帧之前的。
- 每帧预算 20 个中断计数（约几万次简单操作），超出这一帧按中立处理；内存 16 MB。
- 没有 `Date`、网络、文件；`Math.random` 与 `rng.next()` 是同一条带种子的序列。
- sim 只认按键"按下"的那一帧：想连续出同一招，中间要松开一帧。

## 千局验收记录

（Task 10 Step 4 跑完后填：日期、场数、用时、吞吐量、出错与超时计数。）
```

把 Step 4 的实际数字填进"千局验收记录"。

- [ ] **Step 6: 提交**

```bash
git add packages/harness
git commit -m "feat(harness): fight CLI (match, batch, verify) with 1k-match acceptance run

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: 全量回归

**Files:** 无新增。

- [ ] **Step 1: 全部测试**

Run: `pnpm test && pnpm typecheck && pnpm test:blender`
Expected: 单元测试全绿（原 244 个 + 本计划新增约 80 个）；typecheck 无错误；Blender 集成 7 个全绿。

- [ ] **Step 2: 确认工作区干净**

Run: `git status --short`
Expected: 只剩别的会话写的 `docs/project-memory/` 改动；`runs/` 已被忽略。
