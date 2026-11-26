# P1b 四种新机制积木与三个标准陪练角色 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 spec §4.4 中 P1 期的 4 种积木——当身 `counter`、指令投 `command_grab`、瞬移 `teleport`、增益 `buff`——贯穿协议、平衡、校验、模拟、烘焙和通用 AI 全部实现。再用 Blender 做出 spec §8.2 的 3 个标准陪练角色（压制型、控距型、防反型），让它们和两个示例角色一起跑通批量对战。

**Architecture:**
- **协议**：
  - 4 种积木加进 `MoveDef` 联合类型。
  - 指令投、瞬移、增益是"非打击积木"（`NON_STRIKING`），它们的打击字段在 Schema 里有固定默认值，可以省略。
  - `compileFighter` 改为编译**解析后**的数据，所以编译结果总是带完整的打击字段，现有 67 处读取这些字段的代码都不用改。
- **平衡**：
  - 新增词条附加帧、成本公式和每种积木的硬性下限。
  - 组合检查不把这 4 种积木当作连段的目标。
- **模拟**：
  - 新增三个状态：`caught`（当身成立）、`parried`（自己的招被当住）、`buff`（增益）。它们只在非默认值时进入哈希，所以现有的金样快照不变。
  - 每帧新增一个"机制阶段"（瞬移、增益生效、危险信号），排在 `act` 之后、左右顺序计算之前。
  - 当身和指令投接进 `collectHits` / `resolveHits`。
- **烘焙**：非打击积木不产出攻击圆和受击延伸，`lEff` 对指令投取投技距离、对瞬移和增益取 0。
- **通用 AI**：会用这 4 种积木。
- **陪练角色**：3 个角色用 `build.py` 制作，清单里的策略旋钮就是通用 AI 的对应风格；没有 `brain.js` 时 harness 用"通用 AI + 清单旋钮"驱动它们。

**Tech Stack:** TypeScript 5、Zod 3、Vitest 3、Blender 4.5 LTS（`arena_kit`）、Node 24、pnpm 11。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§4.4 机制积木、§5 平衡、§8.2 标准陪练）。上一段计划 `docs/plans/2026-11-26-p1a-ai-harness.md`（通用 AI、harness 的接口）。

## 与 spec 的差异（本计划的裁定）

- **当身**：
  - 窗口 `counter: { from, to }` 必须落在前摇内。
  - 窗口内被对手的**近身打击**碰到时，这一击作废，不造成伤害，也不算被防；双方冻结 6 帧（与被防相同）。当身方随后跳到本招的生效段，打出反击。
  - 当身**不接**飞行道具和投技（投技本来就克当身）。
  - 窗口落空时，本招的生效段不出判定，整招当作挥空。
  - 被当住的一方这一招算作"已接触"（不会再打中），但**不能借此取消**。
- **指令投**：
  - 生效段内对手在 `grab.range` 之内并且可以被投（判断规则同普通投），就成立；不能防，也**不能拆**。
  - 成立后造成伤害，对手硬倒地，冻结 8 帧。
  - 双方同帧都成立投（普通投或指令投都算）时，按拆投处理，双方弹开。
  - spec 说的"统一危险闪光"：模拟在指令投起手那一帧发出 `danger` 事件，画面上的闪光由 P1c 实现。
- **瞬移**：
  - 在第一个生效帧换位：
    - `anchor: 'self'`：`x += 朝向 × offset`，offset 为负数就是向后；
    - `anchor: 'opponent'`：落在对手身后（offset > 0）或身前（offset < 0），距对手 |offset|。
  - 落点按墙边钳住。
  - 瞬移在左右顺序计算之前生效，所以推挤解算不会把"绕到身后"还原回来。
  - 没有攻击判定，没有无敌；生效段之后的收招 ≥ 12 帧。
- **增益**：
  - 在第一个生效帧生效。种类只有 `damage`（自己造成的伤害 ×pct%）和 `defense`（自己受到的伤害 ÷pct%）。
  - `pct` 取 101–120，`duration` ≤ 300 有效帧。
  - 同时只能有一个：已有增益时，增益招式不能出（与飞行道具"场上只能有 1 个"同样处理）。
  - 增益跨越受击保留，每局开始清空。
- **非打击积木的打击字段**：
  - 指令投、瞬移、增益可以省略打击字段，Schema 会填固定值：`attackParts: []`、`hitstun: 1`、`blockstun: 1`、`guard: 'mid'`、`knockdown: 'none'`、`pushback: 0`、`juggle: 0`；瞬移和增益另外固定 `damage: 0`。
  - 写了别的值会被拒绝。
  - 这三种积木不能带 `cancel`。
- **平衡系数（bal-0 暂定，P1d 校准）**：
  - **词条附加帧**（单位：帧）：

    | 积木 | 前摇 | 收招 |
    |---|---|---|
    | 当身 | — | +4 |
    | 指令投 | +3 | +8 |
    | 瞬移（对手锚点） | +9 | +4 |
    | 瞬移（自身锚点） | +4 | +4 |
    | 增益 | — | +10 |

  - **成本**：
    - 当身 = 打击成本 + 3 × 窗口长度 + 15；
    - 指令投 = ⌊伤害/2⌋ + ⌊lEff × 3/100⌋ + 2 × 生效帧数 + 2 × max(0, 15 − 前摇) + 40；
    - 瞬移 = 30 + ⌊|offset|/50⌋ + （对手锚点 +30）+ 2 × max(0, 15 − 前摇)；
    - 增益 = 20 + 4 × (pct − 100) + ⌊duration/10⌋。
  - **硬性下限**：

    | 积木 | 规则 |
    |---|---|
    | 当身 | 收招 ≥ 20，窗口 ≤ 12 帧 |
    | 指令投 | 前摇 ≥ 6，收招 ≥ 30，投技距离 500–1200 u |
    | 瞬移 | 收招 ≥ 12；对手锚点 \|offset\| ≥ 600，自身锚点 \|offset\| ≥ 300 |

- **陪练角色的 AI**：
  - 没有 `brain.js` 的角色，用通用 AI 驱动。如果清单里写了策略旋钮，就用"均衡风格 + 清单旋钮"，名字记为 `generic:manifest`。
  - 3 个陪练角色的清单旋钮分别等于通用 AI 的 `pressure`、`zoner`、`counter` 风格。

## Global Constraints

- 协议版本仍为 `specVersion: '0.3'`；平衡版本仍为 `bal-0`（系数暂定，P1d 发布 `bal-1`）。
- 普通技仍只能用 `strike`；新积木只用于必杀槽位（`5SP`、`6SP`、`2SP`）和超必杀。
- 模拟只用整数；新增状态进哈希的方式：`caught`、`parried` 为真时，分别追加标记整数 `7001`、`7002`；有增益时追加 `7003, kind(1=damage, 2=defense), pct, left`。默认状态不追加任何东西，现有金样快照必须原样通过。
- 新事件：`{ type: 'counter_catch'; side: Side; slot: Slot }`（side = 当身方）和 `{ type: 'danger'; side: Side; slot: Slot }`。
- 帧内顺序：

  ```
  tick → 投技结算 → act → 机制阶段（utility）→ 计算左右顺序 → physics → separate → 飞行道具
       → 收集命中（当身、打击、投、指令投）→ 结算（当身 → 打击 → 投）→ …
  ```

- 陪练角色目录：`fighters/spar-pressure`、`fighters/spar-zoner`、`fighters/spar-counter`，各含 `build.py`、`moves.json`、`manifest.json`、`DESIGN.md`；预算 ≤ 1000；用 `pnpm fg build` 首次或少量调整后构建通过。
- 错误信息一律中文，路径格式 `<文件>#<路径>`。
- 提交时不要带上 `docs/project-memory/` 下的任何文件。

## Review Focus

1. **加了新状态后，旧对局的哈希变了**：所有现有的 sim 金样快照和确定性测试必须原样通过，不能重新生成快照。测试即现有的 `packages/sim/test/determinism.test.ts`，在 Task 3、4、5 的全量测试里跑。
2. **瞬移绕到对手身后，被推挤解算拉回原侧**：测试在 Task 3。
3. **被当住的一方借"已接触"取消成必杀**：测试在 Task 4。
4. **作者给瞬移或增益写了 `damage: 100`、`attackParts`、`cancel`**：应该被 Schema 拒绝并给出路径，不能悄悄忽略。测试在 Task 1。
5. **通用 AI 拿到带新积木的角色时出错或永远不用新招**：测试在 Task 7（对局全程没有超时、异常、非法输出，并且新招的使用次数 > 0）。

---

## 文件结构

```
packages/spec/src/types.ts        + 4 种积木的参数类型、NON_STRIKING
packages/spec/src/schema.ts       + 4 种积木的 Schema（非打击积木的固定默认值）
packages/spec/src/balance.ts      + LIMITS、词条、成本
packages/spec/src/validate.ts     + 每种积木的校验；compileFighter 用解析后的数据
packages/spec/src/combo.ts        新积木不作为连段目标
packages/spec/src/testing.ts      + EXTRA_MOVES；bakeFor 支持新积木
packages/spec/test/blocks-p1.test.ts
packages/sim/src/types.ts         + caught / parried / buff、新事件
packages/sim/src/world.ts         初始化、每局清空增益
packages/sim/src/fighter.ts       setMode 清 caught/parried；buffed()
packages/sim/src/hash.ts          新状态按需进哈希
packages/sim/src/tick.ts          增益计时
packages/sim/src/utility.ts       新：瞬移、增益生效、危险信号
packages/sim/src/step.ts          插入机制阶段
packages/sim/src/act.ts           增益期间不能再出增益招；被当住不能取消
packages/sim/src/combat.ts        当身、指令投、增益伤害
packages/sim/src/throw.ts         普通投也吃增益伤害
packages/sim/test/blocks-p1.test.ts
packages/bake/src/moves.ts        非打击积木的烘焙
packages/bake/test/blocks-p1.test.ts
packages/ai-runtime/src/types.ts、movelist.ts、observe.ts   新字段
packages/ai-runtime/brains/generic.js                        使用新积木
packages/harness/src/telemetry.ts  瞬移、增益不算挥空
packages/harness/src/pack.ts       清单旋钮驱动通用 AI
packages/harness/test/fixtures.ts  writePack 支持招式覆盖
packages/harness/test/blocks-p1.test.ts
fighters/spar-pressure/  fighters/spar-zoner/  fighters/spar-counter/
packages/bake/test/integration/fighters.test.ts   FIGHTERS 加 3 个
```

---

### Task 1: 协议类型与 Schema

**Files:**
- Modify: `packages/spec/src/types.ts`、`packages/spec/src/schema.ts`
- Test: `packages/spec/test/blocks-p1.test.ts`

**Interfaces:**
- Produces:
  - `interface CounterParams { from: number; to: number }`、`interface GrabParams { range: number }`、`interface TeleportParams { anchor: 'self' | 'opponent'; offset: number }`、`type BuffKind = 'damage' | 'defense'`、`interface BuffParams { kind: BuffKind; pct: number; duration: number }`
  - `MoveDef` 新增 4 个成员：`({ block: 'counter'; counter: CounterParams } & StrikeData)`、`({ block: 'command_grab'; grab: GrabParams } & StrikeData)`、`({ block: 'teleport'; teleport: TeleportParams } & StrikeData)`、`({ block: 'buff'; buff: BuffParams } & StrikeData)`
  - `NON_STRIKING: readonly BlockType[] = ['command_grab', 'teleport', 'buff']`
  - `moveDefSchema` 新增对应 4 个分支；非打击积木的打击字段有固定默认值。

- [ ] **Step 1: 写失败测试**

`packages/spec/test/blocks-p1.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { moveDefSchema } from '../src/schema';
import { NON_STRIKING } from '../src/types';

const strike = { attackParts: [{ from: 'foreArm_R', to: 'hand_R', radius: 120 }], damage: 100, hitstun: 20, blockstun: 14, guard: 'mid', knockdown: 'soft', pushback: 400, juggle: 1 };
const ok = (v: unknown) => moveDefSchema.safeParse(v);
const pathOf = (v: unknown) => { const r = ok(v); return r.success ? null : r.error.issues[0]!.path.join('.'); };

describe('P1 积木 Schema', () => {
  it('非打击积木列表', () => {
    expect(NON_STRIKING).toEqual(['command_grab', 'teleport', 'buff']);
  });
  it('当身：完整的打击字段 + 窗口', () => {
    expect(ok({ block: 'counter', ...strike, counter: { from: 2, to: 10 } }).success).toBe(true);
    expect(ok({ block: 'counter', ...strike }).success).toBe(false);
  });
  it('瞬移可以只写积木参数，打击字段由默认值补齐', () => {
    const r = ok({ block: 'teleport', teleport: { anchor: 'opponent', offset: 900 } });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).toMatchObject({ attackParts: [], damage: 0, hitstun: 1, blockstun: 1, guard: 'mid', knockdown: 'none', pushback: 0, juggle: 0 });
  });
  it('瞬移写了伤害、攻击部位或取消：拒绝并给出路径', () => {
    expect(pathOf({ block: 'teleport', damage: 100, teleport: { anchor: 'self', offset: -1500 } })).toBe('damage');
    expect(pathOf({ block: 'teleport', attackParts: strike.attackParts, teleport: { anchor: 'self', offset: -1500 } })).toBe('attackParts');
    expect(ok({ block: 'teleport', cancel: ['super'], teleport: { anchor: 'self', offset: -1500 } }).success).toBe(false);
  });
  it('瞬移参数范围', () => {
    expect(ok({ block: 'teleport', teleport: { anchor: 'self', offset: 3001 } }).success).toBe(false);
    expect(ok({ block: 'teleport', teleport: { anchor: 'behind', offset: 900 } }).success).toBe(false);
  });
  it('增益：种类、倍率 101–120、持续 ≤ 300', () => {
    expect(ok({ block: 'buff', buff: { kind: 'damage', pct: 115, duration: 240 } }).success).toBe(true);
    expect(pathOf({ block: 'buff', buff: { kind: 'damage', pct: 121, duration: 240 } })).toBe('buff.pct');
    expect(pathOf({ block: 'buff', buff: { kind: 'defense', pct: 110, duration: 301 } })).toBe('buff.duration');
    expect(ok({ block: 'buff', buff: { kind: 'speed', pct: 110, duration: 100 } }).success).toBe(false);
  });
  it('指令投：必须写伤害，距离 500–1200，不能带攻击部位', () => {
    expect(ok({ block: 'command_grab', damage: 150, grab: { range: 900 } }).success).toBe(true);
    expect(pathOf({ block: 'command_grab', grab: { range: 900 } })).toBe('damage');
    expect(pathOf({ block: 'command_grab', damage: 150, grab: { range: 1300 } })).toBe('grab.range');
    expect(ok({ block: 'command_grab', damage: 150, grab: { range: 900 }, attackParts: strike.attackParts }).success).toBe(false);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/spec/test/blocks-p1.test.ts`
Expected: FAIL（`NON_STRIKING` 不存在）。

- [ ] **Step 3: 实现类型**

`packages/spec/src/types.ts`：在 `AntiAirParams` 之后加入

```ts
export interface CounterParams { from: number; to: number }
export interface GrabParams { range: number }
export interface TeleportParams { anchor: 'self' | 'opponent'; offset: number }
export type BuffKind = 'damage' | 'defense';
export interface BuffParams { kind: BuffKind; pct: number; duration: number }
```

把 `MoveDef` 改为

```ts
export type MoveDef =
  | ({ block: 'strike' } & StrikeData)
  | ({ block: 'projectile'; projectile: ProjectileParams } & StrikeData)
  | ({ block: 'rush'; rush: RushParams } & StrikeData)
  | ({ block: 'anti_air'; antiAir: AntiAirParams } & StrikeData)
  | ({ block: 'counter'; counter: CounterParams } & StrikeData)
  | ({ block: 'command_grab'; grab: GrabParams } & StrikeData)
  | ({ block: 'teleport'; teleport: TeleportParams } & StrikeData)
  | ({ block: 'buff'; buff: BuffParams } & StrikeData);
export type BlockType = MoveDef['block'];

/** 没有攻击圆的积木：烘焙不出攻击圆和受击延伸，校验不要求攻击部位 */
export const NON_STRIKING: readonly BlockType[] = ['command_grab', 'teleport', 'buff'];
```

- [ ] **Step 4: 实现 Schema**

`packages/spec/src/schema.ts`：在 `const strike = { … };` 之后加入

```ts
/** 非打击积木：打击字段固定，可以省略，写了别的值就拒绝 */
const fixed = {
  attackParts: z.array(attackPart).max(0).default([]),
  hitstun: z.literal(1).default(1),
  blockstun: z.literal(1).default(1),
  guard: z.literal('mid').default('mid'),
  knockdown: z.literal('none').default('none'),
  pushback: z.literal(0).default(0),
  juggle: z.literal(0).default(0),
  invuln: strike.invuln,
};
```

在 `moveDefSchema` 的数组末尾（`anti_air` 分支之后）加入

```ts
  z.object({
    block: z.literal('counter'), ...strike,
    counter: z.object({ from: int.min(1), to: int.min(1) }).strict(),
  }).strict(),
  z.object({
    block: z.literal('command_grab'), ...fixed, damage: int.min(1),
    grab: z.object({ range: int.min(500).max(1200) }).strict(),
  }).strict(),
  z.object({
    block: z.literal('teleport'), ...fixed, damage: z.literal(0).default(0),
    teleport: z.object({ anchor: z.enum(['self', 'opponent']), offset: int.min(-3000).max(3000) }).strict(),
  }).strict(),
  z.object({
    block: z.literal('buff'), ...fixed, damage: z.literal(0).default(0),
    buff: z.object({ kind: z.enum(['damage', 'defense']), pct: int.min(101).max(120), duration: int.min(1).max(300) }).strict(),
  }).strict(),
```

- [ ] **Step 5: 运行，确认通过；全量与类型检查**

Run: `pnpm vitest run packages/spec/test/blocks-p1.test.ts && pnpm test && pnpm typecheck`
Expected: 全部 PASS。

typecheck 若在 `switch (m.block)` 一类穷举处报错，说明有代码对积木做了穷举；按"新积木走默认分支"补上，不要改变已有积木的行为。

- [ ] **Step 6: 提交**

```bash
git add packages/spec
git commit -m "feat(spec): counter, command_grab, teleport and buff blocks in the move protocol

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: 平衡、校验、组合检查与测试角色

**Files:**
- Modify: `packages/spec/src/balance.ts`、`packages/spec/src/validate.ts`、`packages/spec/src/combo.ts`、`packages/spec/src/testing.ts`
- Test: `packages/spec/test/blocks-p1.test.ts`（追加）

**Interfaces:**
- Consumes: Task 1 的类型与 `NON_STRIKING`。
- Produces:
  - `LIMITS` 新增 `counter: { minRecovery: 20, maxWindow: 12 }`、`commandGrab: { minStartup: 6, minRecovery: 30 }`、`teleport: { minRecovery: 12, minOpponentOffset: 600, minSelfOffset: 300 }`
  - `minFrames` 与 `moveCost` 按"与 spec 的差异"一节的系数支持新积木。
  - `validateFighter` 新增的错误路径：
    - `moves.json#moves.<槽>.counter`（窗口越界或过长）
    - `moves.json#moves.<槽>.teleport.offset`
    - `frames.json#moves.<槽>.recovery`（当身、指令投、瞬移的收招下限）
    - `frames.json#moves.<槽>.startup`（指令投前摇下限）
    - `frames.json#moves.<槽>.lEff`（指令投 lEff < 投技距离）
  - `compileFighter` 编译解析后的数据（会补上默认值）。
  - `findInfiniteCombo`：瞬移、增益不作为连段起点；当身、指令投、瞬移、增益不作为连段目标。
  - `@arena/spec/testing`：
    - `EXTRA_MOVES: { counter; cgrab; teleportBehind; teleportBack; buff }`，类型均为 `MoveSrc`；
    - `bakeFor` 支持新积木：非打击积木的 `hit` 与 `hurtExt` 为空，`lEff` 对指令投取 `grab.range`、对瞬移和增益取 0，并套用各自的硬性下限。

- [ ] **Step 1: 写失败测试**

在 `packages/spec/test/blocks-p1.test.ts` 末尾追加：

```ts
import { compileFighter, validateFighter } from '../src/validate';
import { EXTRA_MOVES, makeTestPack, bakeFor } from '../src/testing';
import { LIMITS, minFrames, moveCost } from '../src/balance';
import { findInfiniteCombo } from '../src/combo';
import { compileMoves } from '../src/compile';
import type { MoveDef } from '../src/types';

const err = (path: string) => expect.objectContaining({ path });
const packWith = (o: Parameters<typeof makeTestPack>[0]) => makeTestPack({ '5SP': null, '6SP': null, '2SP': null, super: null, ...o });

describe('P1 积木：校验与平衡', () => {
  it('带全部 4 种新积木的测试角色通过校验', () => {
    const a = packWith({ '5SP': EXTRA_MOVES.counter, '6SP': EXTRA_MOVES.teleportBehind, '2SP': EXTRA_MOVES.cgrab });
    expect(validateFighter(a.moves, a.frames).errors).toEqual([]);
    const b = packWith({ '5SP': EXTRA_MOVES.buff, '6SP': EXTRA_MOVES.teleportBack });
    expect(validateFighter(b.moves, b.frames).errors).toEqual([]);
  });
  it('当身窗口必须落在前摇内，且不超过 12 帧', () => {
    const p = packWith({ '5SP': EXTRA_MOVES.counter });
    const m = p.moves.moves['5SP'] as Extract<MoveDef, { block: 'counter' }>;
    m.counter = { from: 2, to: p.frames.moves['5SP']!.startup + 1 };
    expect(validateFighter(p.moves, p.frames).errors).toContainEqual(err('moves.json#moves.5SP.counter'));
    m.counter = { from: 1, to: 13 };
    p.frames.moves['5SP']!.startup = 20;
    expect(validateFighter(p.moves, p.frames).errors).toContainEqual(err('moves.json#moves.5SP.counter'));
  });
  it('当身落空的收招 ≥ 20', () => {
    const p = packWith({ '5SP': EXTRA_MOVES.counter });
    const b = p.frames.moves['5SP']!;
    b.recovery = 19;
    b.hurtExt = b.hurtExt.slice(0, b.startup + b.active + 19); // 总帧数跟着收招缩短，否则先报长度错误
    expect(validateFighter(p.moves, p.frames).errors).toContainEqual(err('frames.json#moves.5SP.recovery'));
  });
  it('指令投：前摇 ≥ 6、收招 ≥ 30、lEff ≥ 投技距离', () => {
    const p = packWith({ '2SP': EXTRA_MOVES.cgrab });
    const b = p.frames.moves['2SP']!;
    b.startup = 5; b.recovery = 29; b.lEff = 100;
    b.hurtExt = Array.from({ length: b.startup + b.active + b.recovery }, () => []);
    const errs = validateFighter(p.moves, p.frames).errors;
    expect(errs).toContainEqual(err('frames.json#moves.2SP.startup'));
    expect(errs).toContainEqual(err('frames.json#moves.2SP.recovery'));
    expect(errs).toContainEqual(err('frames.json#moves.2SP.lEff'));
  });
  it('瞬移：对手锚点 |offset| ≥ 600，自身锚点 ≥ 300，收招 ≥ 12', () => {
    const p = packWith({ '6SP': EXTRA_MOVES.teleportBehind });
    (p.moves.moves['6SP'] as Extract<MoveDef, { block: 'teleport' }>).teleport.offset = 500;
    expect(validateFighter(p.moves, p.frames).errors).toContainEqual(err('moves.json#moves.6SP.teleport.offset'));
    const q = packWith({ '6SP': EXTRA_MOVES.teleportBack });
    (q.moves.moves['6SP'] as Extract<MoveDef, { block: 'teleport' }>).teleport.offset = -200;
    const b = q.frames.moves['6SP']!;
    b.recovery = 11;
    b.hurtExt = Array.from({ length: b.startup + b.active + b.recovery }, () => []);
    const errs = validateFighter(q.moves, q.frames).errors;
    expect(errs).toContainEqual(err('moves.json#moves.6SP.teleport.offset'));
    expect(errs).toContainEqual(err('frames.json#moves.6SP.recovery'));
  });
  it('词条附加帧', () => {
    expect(minFrames('6SP', EXTRA_MOVES.teleportBehind.def, 0).startup).toBe(7);
    expect(minFrames('6SP', EXTRA_MOVES.teleportBack.def, 0).startup).toBe(3);
    expect(minFrames('5SP', EXTRA_MOVES.buff.def, 0).recovery).toBe(10);
  });
  it('成本公式', () => {
    const buff = bakeFor('5SP', EXTRA_MOVES.buff.def, EXTRA_MOVES.buff.geo);
    expect(moveCost('5SP', EXTRA_MOVES.buff.def, buff)).toBe(20 + 4 * 20 + 12);
    const behind = bakeFor('6SP', EXTRA_MOVES.teleportBehind.def, EXTRA_MOVES.teleportBehind.geo);
    const back = bakeFor('6SP', EXTRA_MOVES.teleportBack.def, EXTRA_MOVES.teleportBack.geo);
    expect(moveCost('6SP', EXTRA_MOVES.teleportBehind.def, behind)).toBeGreaterThan(moveCost('6SP', EXTRA_MOVES.teleportBack.def, back));
    const cg = bakeFor('2SP', EXTRA_MOVES.cgrab.def, EXTRA_MOVES.cgrab.geo);
    expect(cg.lEff).toBe(900);
    expect(cg.hit.every(h => h.length === 0)).toBe(true);
    expect(moveCost('2SP', EXTRA_MOVES.cgrab.def, cg)).toBe(75 + 27 + 2 * cg.active + 2 * Math.max(0, 15 - cg.startup) + 40);
  });
  it('组合检查能处理全部新积木（瞬移、增益不作为起点，新积木都不作为目标）', () => {
    const p = packWith({ '5SP': EXTRA_MOVES.counter, '6SP': EXTRA_MOVES.teleportBehind, '2SP': EXTRA_MOVES.cgrab, super: EXTRA_MOVES.buff });
    expect(findInfiniteCombo(compileMoves(p.moves.moves, p.frames.moves))).toBeNull();
  });
  it('compileFighter 用解析后的数据：省略的打击字段被补齐', () => {
    const p = packWith({ '6SP': EXTRA_MOVES.teleportBehind });
    const raw = JSON.parse(JSON.stringify(p.moves));
    raw.moves['6SP'] = { block: 'teleport', teleport: { anchor: 'opponent', offset: 900 } };
    const f = compileFighter('t', raw, p.frames);
    expect(f.moves['6SP']).toMatchObject({ damage: 0, attackParts: [], guard: 'mid', knockdown: 'none' });
  });
  it('硬性下限常量', () => {
    expect(LIMITS.counter).toEqual({ minRecovery: 20, maxWindow: 12 });
    expect(LIMITS.commandGrab).toEqual({ minStartup: 6, minRecovery: 30 });
    expect(LIMITS.teleport).toEqual({ minRecovery: 12, minOpponentOffset: 600, minSelfOffset: 300 });
  });
});
```

（受击延伸的长度必须等于总帧数，所以改收招时要一起截短 `hurtExt`，否则只会先报长度错误。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/spec/test/blocks-p1.test.ts`
Expected: FAIL（`EXTRA_MOVES` 不存在）。

- [ ] **Step 3: 平衡**

`packages/spec/src/balance.ts`：

1. 在 `LIMITS` 末尾（`maxRushPerFrame` 之后）加入：

```ts
  counter: { minRecovery: 20, maxWindow: 12 },
  commandGrab: { minStartup: 6, minRecovery: 30 },
  teleport: { minRecovery: 12, minOpponentOffset: 600, minSelfOffset: 300 },
```

2. 在 `tagMilli` 里 `if (m.block === 'anti_air') …` 之后加入：

```ts
  if (m.block === 'counter') r += 4000;
  if (m.block === 'command_grab') { s += 3000; r += 8000; }
  if (m.block === 'teleport') { s += m.teleport.anchor === 'opponent' ? 9000 : 4000; r += 4000; }
  if (m.block === 'buff') r += 10000;
```

3. 把 `moveCost` 整个替换为：

```ts
function strikeCost(slot: Slot, m: MoveDef, b: BakedMove): number {
  let c = Math.floor(m.damage / 2);
  c += Math.floor((b.lEff * 3) / 100);
  c += 2 * b.active;
  c += 3 * Math.max(0, frameAdvantage(m.blockstun, b) + 10);
  const hitAdv = m.knockdown === 'none' ? frameAdvantage(m.hitstun, b) : m.knockdown === 'soft' ? 20 : 30;
  c += Math.floor((3 * Math.max(0, hitAdv)) / 2);
  c += 2 * Math.max(0, 15 - b.startup);
  const air = slot === 'j.H';
  if (!air && m.guard === 'low') c += 10;
  if (!air && m.guard === 'high') c += 15;
  if (m.cancel?.includes('special')) c += 15;
  if (m.cancel?.includes('super')) c += 5;
  if (m.invuln) c += m.invuln.kind === 'air' ? 20 : 35;
  if (m.block === 'projectile') c += 40 + Math.floor(m.projectile.speed / 5) + Math.floor(m.projectile.lifetime / 10) + 10 * (m.projectile.hits - 1);
  if (m.block === 'rush') c += Math.floor(m.rush.distance / 50);
  if (m.block === 'anti_air') c += Math.floor(m.antiAir.rise / 100);
  if (m.block === 'counter') c += 3 * (m.counter.to - m.counter.from + 1) + 15;
  return c;
}

export function moveCost(slot: Slot, m: MoveDef, b: BakedMove): number {
  let c: number;
  if (m.block === 'teleport') {
    c = 30 + Math.floor(Math.abs(m.teleport.offset) / 50) + (m.teleport.anchor === 'opponent' ? 30 : 0) + 2 * Math.max(0, 15 - b.startup);
  } else if (m.block === 'buff') {
    c = 20 + 4 * (m.buff.pct - 100) + Math.floor(m.buff.duration / 10);
  } else if (m.block === 'command_grab') {
    c = Math.floor(m.damage / 2) + Math.floor((b.lEff * 3) / 100) + 2 * b.active + 2 * Math.max(0, 15 - b.startup) + 40;
  } else {
    c = strikeCost(slot, m, b);
  }
  if (m.invuln && NON_STRIKING.includes(m.block)) c += m.invuln.kind === 'air' ? 20 : 35;
  const cls = slotClass(slot);
  const floor = cls === 'normal' ? 30 : cls === 'special' ? 50 : 80;
  return Math.max(floor, cls === 'super' ? Math.floor(c / 2) : c);
}
```

文件顶部的 import 改为：

```ts
import { isNormal, type Slot } from './slots';
import { NON_STRIKING, type BakedMove, type MoveDef } from './types';
```

- [ ] **Step 4: 校验**

`packages/spec/src/validate.ts`：

1. 顶部 import 增加 `NON_STRIKING`：`import { NON_STRIKING, type BakedMove, type CompiledFighter, type FramesFile, type MoveDef, type MovesFile } from './types';`
2. `checkMove` 开头（`const total = …` 之后）加一行：`const striking = m.block !== 'projectile' && !NON_STRIKING.includes(m.block);`
3. 把 `if (m.block !== 'projectile' && m.attackParts.length === 0) add(…)` 改为 `if (striking && m.attackParts.length === 0) add(p('attackParts'), m.attackParts, '至少 1 个攻击部位');`
4. 把 `if (m.block !== 'projectile') {`（受击延伸覆盖检查）改为 `if (striking) {`。
5. 把蓄力检查的条件改为 `if (striking && b.startup >= L.windupFrames && b.windup.angleDeg < L.windupAngle && b.windup.travel < L.windupTravel) {`（飞行道具原先也参与蓄力检查：改成 `(striking || m.block === 'projectile') && …`，保持飞行道具的现有行为不变）。
6. 在 `if (m.block === 'rush') { … }` 之后加入：

```ts
  if (m.block === 'counter') {
    const c = m.counter;
    if (c.from > c.to || c.to > b.startup) add(p('counter'), c, `1 ≤ from ≤ to ≤ 前摇（${b.startup}）`, '当身窗口必须落在前摇内');
    else if (c.to - c.from + 1 > L.counter.maxWindow) add(p('counter'), c, `窗口 ≤ ${L.counter.maxWindow} 帧`);
    if (b.recovery < L.counter.minRecovery) add(q('recovery'), b.recovery, `≥ ${L.counter.minRecovery}（当身落空的收招）`);
  }
  if (m.block === 'command_grab') {
    if (b.startup < L.commandGrab.minStartup) add(q('startup'), b.startup, `≥ ${L.commandGrab.minStartup}（指令投）`);
    if (b.recovery < L.commandGrab.minRecovery) add(q('recovery'), b.recovery, `≥ ${L.commandGrab.minRecovery}（指令投落空的收招）`);
    if (b.lEff < m.grab.range) add(q('lEff'), b.lEff, `≥ ${m.grab.range}（投技距离）`, 'lEff 必须由烘焙器按投技距离给出');
  }
  if (m.block === 'teleport') {
    const t = m.teleport;
    const min = t.anchor === 'opponent' ? L.teleport.minOpponentOffset : L.teleport.minSelfOffset;
    if (Math.abs(t.offset) < min) add(p('teleport.offset'), t.offset, `|offset| ≥ ${min}`);
    if (b.recovery < L.teleport.minRecovery) add(q('recovery'), b.recovery, `≥ ${L.teleport.minRecovery}（瞬移出现后的硬直）`);
  }
```

7. 把 `compileFighter` 改为编译解析后的数据：

```ts
export function compileFighter(id: string, movesRaw: unknown, framesRaw: unknown): CompiledFighter {
  const r = validateFighter(movesRaw, framesRaw);
  if (!r.ok) {
    throw new Error(`角色 ${id} 校验失败：\n` + r.errors.map(e => `${e.path}: ${JSON.stringify(e.actual)}（允许：${e.allowed}）`).join('\n'));
  }
  // 用解析后的数据编译：非打击积木省略的打击字段由 Schema 默认值补齐
  const mv = movesFileSchema.parse(movesRaw) as MovesFile;
  const fr = framesFileSchema.parse(framesRaw) as FramesFile;
  return { id, moves: compileMoves(mv.moves, fr.moves) };
}
```

- [ ] **Step 5: 组合检查**

`packages/spec/src/combo.ts`：

1. import 增加 `import type { BlockType, CompiledMove } from './types';`（替换原来只导入 `CompiledMove` 的那行）。
2. 在 `HITSTUN_FLOOR` 之后加入：

```ts
/** 不会打中人的积木不作为连段起点；需要对手主动出招或可被投的积木不作为连段目标 */
const NO_HIT: readonly BlockType[] = ['teleport', 'buff'];
const NOT_TARGET: readonly BlockType[] = ['counter', 'command_grab', 'teleport', 'buff'];
```

3. `const slots = …filter(s => s !== 'j.H')` 改为 `filter(s => s !== 'j.H' && !NO_HIT.includes(moves[s]!.block))`。
4. 内层循环开头（`const B = moves[b]!;` 之后）加：`if (NOT_TARGET.includes(B.block)) continue;`

- [ ] **Step 6: 测试角色**

`packages/spec/src/testing.ts`：

1. import 改为：

```ts
import { LIMITS, minFrames } from './balance';
import { compileMoves } from './compile';
import type { Slot } from './slots';
import { NON_STRIKING, type BakedMove, type Circle, type CompiledFighter, type FramesFile, type MoveDef, type MovesFile, type StrikeData } from './types';
```

2. `bakeFor` 整个替换为：

```ts
export function bakeFor(slot: Slot, m: MoveDef, g: Geo): BakedMove {
  const proj = m.block === 'projectile';
  const util = NON_STRIKING.includes(m.block);
  const lEff = proj && g.spawn ? g.spawn.x + m.projectile.radius
    : m.block === 'command_grab' ? m.grab.range
      : util ? 0 : g.reach;
  const mf = minFrames(slot, m, lEff);
  let startup = mf.startup + (g.extraStartup ?? 0);
  let recovery = mf.recovery + (g.extraRecovery ?? 0);
  if (proj) {
    startup = Math.max(startup, LIMITS.projectile.minStartup);
    recovery = Math.max(recovery, LIMITS.projectile.minRecovery);
  }
  if (m.block === 'anti_air' && m.invuln) recovery = Math.max(recovery, LIMITS.invulnRecovery);
  if (m.block === 'counter') recovery = Math.max(recovery, LIMITS.counter.minRecovery);
  if (m.block === 'command_grab') {
    startup = Math.max(startup, LIMITS.commandGrab.minStartup);
    recovery = Math.max(recovery, LIMITS.commandGrab.minRecovery);
  }
  if (m.block === 'teleport') recovery = Math.max(recovery, LIMITS.teleport.minRecovery);
  const total = startup + g.active + recovery;
  const noCircles = proj || util;
  const c: Circle = { x: g.reach - g.r, y: g.y, r: g.r };
  const ext: Circle = { x: c.x, y: c.y, r: Math.floor((c.r * 6) / 5) };
  const baked: BakedMove = {
    startup,
    active: g.active,
    recovery,
    hit: Array.from({ length: g.active }, () => (noCircles ? [] : [c])),
    hurtExt: Array.from({ length: total }, (_, i) => (!noCircles && i + 1 >= startup - 3 ? [ext] : [])),
    lEff,
    windup: util ? { angleDeg: 0, travel: 0 } : { angleDeg: 90, travel: 500 },
  };
  if (proj) baked.spawn = { frame: startup + 1, x: g.spawn!.x, y: g.spawn!.y };
  return baked;
}
```

3. 在 `DUMMY_MOVES` 之后加入：

```ts
/** 非打击积木的固定打击字段（与 Schema 默认值一致） */
const UTIL: Omit<StrikeData, 'damage'> = { attackParts: [], hitstun: 1, blockstun: 1, guard: 'mid', knockdown: 'none', pushback: 0, juggle: 0 };
const NO_GEO: Geo = { reach: 0, y: 0, r: 0, active: 1 };

/** P1 积木的测试招式，用法：makeTestFighter('a', { '5SP': EXTRA_MOVES.counter }) */
export const EXTRA_MOVES = {
  counter: {
    def: { block: 'counter', attackParts: part('foreArm_R', 'hand_R', 130), damage: 100, hitstun: 20, blockstun: 14, guard: 'mid', knockdown: 'soft', pushback: 400, juggle: 1, counter: { from: 2, to: 10 } },
    geo: { reach: 800, y: 1200, r: 130, active: 4 },
  },
  cgrab: { def: { block: 'command_grab', ...UTIL, damage: 150, grab: { range: 900 } }, geo: { ...NO_GEO, active: 3 } },
  teleportBehind: { def: { block: 'teleport', ...UTIL, damage: 0, teleport: { anchor: 'opponent', offset: 900 } }, geo: NO_GEO },
  teleportBack: { def: { block: 'teleport', ...UTIL, damage: 0, teleport: { anchor: 'self', offset: -1500 } }, geo: NO_GEO },
  buff: { def: { block: 'buff', ...UTIL, damage: 0, buff: { kind: 'damage', pct: 120, duration: 120 } }, geo: NO_GEO },
} satisfies Record<string, MoveSrc>;
```

（当身的 `from: 2, to: 10` 需要前摇 ≥ 10：伤害 100、lEff 800 时最小前摇是 11，满足。）

- [ ] **Step 7: 运行，确认通过；全量与类型检查**

Run: `pnpm vitest run packages/spec/test && pnpm test && pnpm typecheck`
Expected: 全部 PASS；现有的 spec、sim 测试和金样快照不变。

- [ ] **Step 8: 提交**

```bash
git add packages/spec
git commit -m "feat(spec): balance, validation and combo rules for counter, command_grab, teleport and buff

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: 模拟——新状态、增益与瞬移

**Files:**
- Create: `packages/sim/src/utility.ts`
- Modify: `packages/sim/src/types.ts`、`world.ts`、`fighter.ts`、`hash.ts`、`tick.ts`、`step.ts`、`act.ts`、`combat.ts`、`throw.ts`、`index.ts`
- Test: `packages/sim/test/blocks-p1.test.ts`

**Interfaces:**
- Consumes: Task 2 的 `EXTRA_MOVES`。
- Produces:
  - `Fighter` 新增 `caught: boolean`、`parried: boolean`、`buff: { kind: BuffKind; pct: number; left: number } | null`
  - `SimEvent` 新增 `counter_catch` 和 `danger` 两种事件。
  - `buffed(dmg: number, A: Fighter, D: Fighter): number`（从 `fighter.ts` 导出）
  - `utility(w: World, i: Side): void`（从 `utility.ts` 导出）

- [ ] **Step 1: 写失败测试**

`packages/sim/test/blocks-p1.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { EXTRA_MOVES, makeTestFighter } from '@arena/spec/testing';
import { IN, N, duel, hitEvent, run, until } from './helpers';
import { hashWorld } from '../src/hash';
import { wallLimit } from '../src/motion';

const withMoves = (id: string, o: Parameters<typeof makeTestFighter>[1]) => makeTestFighter(id, o);

describe('增益 buff', () => {
  it('第一个生效帧获得增益，按有效帧倒计时，到期消失', () => {
    const w = duel(3000, withMoves('p1', { '5SP': EXTRA_MOVES.buff }));
    const f = w.fighters[0];
    const m = f.def.moves['5SP']!;
    run(w, 1, IN(5, 'SP'));
    run(w, m.startup);
    expect(f.buff).toEqual({ kind: 'damage', pct: 120, left: 120 });
    run(w, 10);
    expect(f.buff!.left).toBe(110);
    run(w, 110);
    expect(f.buff).toBeNull();
  });
  it('已有增益时不能再出增益招式', () => {
    const w = duel(3000, withMoves('p1', { '5SP': EXTRA_MOVES.buff }));
    const f = w.fighters[0];
    f.buff = { kind: 'damage', pct: 110, left: 200 };
    run(w, 1, IN(5, 'SP'));
    expect(f.mode).not.toBe('attack');
  });
  it('攻击增益提高造成的伤害，防御增益降低受到的伤害', () => {
    const atk = duel(350);
    atk.fighters[0].buff = { kind: 'damage', pct: 120, left: 300 };
    until(atk, hitEvent, IN(5, 'L'));
    expect(atk.events.find(e => e.type === 'hit')).toMatchObject({ damage: 48 }); // 40 × 120%
    const def = duel(350);
    def.fighters[1].buff = { kind: 'defense', pct: 120, left: 300 };
    until(def, hitEvent, IN(5, 'L'));
    expect(def.events.find(e => e.type === 'hit')).toMatchObject({ damage: 33 }); // 40 ÷ 120%
  });
  it('新的一局开始时清空增益', () => {
    const w = duel();
    w.fighters[0].buff = { kind: 'damage', pct: 120, left: 300 };
    w.fighters[1].hp = 0;
    until(w, x => x.round === 2);
    expect(w.fighters[0].buff).toBeNull();
  });
  it('增益进入哈希；没有新状态时哈希与旧版本一致（金样快照不变）', () => {
    const a = duel();
    const b = duel();
    b.fighters[0].buff = { kind: 'damage', pct: 120, left: 300 };
    expect(hashWorld(a)).not.toBe(hashWorld(b));
  });
});

describe('瞬移 teleport', () => {
  it('对手锚点：第一个生效帧落到对手身后 offset 处，推挤解算不会拉回原侧', () => {
    const w = duel(1500, withMoves('p1', { '6SP': EXTRA_MOVES.teleportBehind }));
    const [f, o] = w.fighters;
    const m = f.def.moves['6SP']!;
    run(w, 1, IN(6, 'SP'));
    run(w, m.startup - 1);
    expect(f.x).toBe(-1500);
    run(w, 1);
    expect(f.x).toBe(1500 + 900);
    expect(f.x).toBeGreaterThan(o.x);
    run(w, m.active + m.recovery);
    expect(f.mode).toBe('stand');
    expect(f.facing).toBe(-1);
    expect(o.facing).toBe(1);
  });
  it('自身锚点：offset 为负数时向后瞬移，落点按墙边钳住', () => {
    const w = duel(1500, withMoves('p1', { '6SP': EXTRA_MOVES.teleportBack }));
    const f = w.fighters[0];
    const m = f.def.moves['6SP']!;
    run(w, 1, IN(6, 'SP'));
    run(w, m.startup);
    expect(f.x).toBe(-3000);
    const v = duel(1500, withMoves('p1', { '6SP': EXTRA_MOVES.teleportBack }));
    v.fighters[0].x = -4000;
    run(v, 1, IN(6, 'SP'));
    run(v, m.startup);
    expect(v.fighters[0].x).toBe(-wallLimit);
  });
  it('瞬移没有攻击判定', () => {
    const w = duel(350, withMoves('p1', { '6SP': EXTRA_MOVES.teleportBehind }));
    const m = w.fighters[0].def.moves['6SP']!;
    run(w, 1, IN(6, 'SP'));
    for (let k = 0; k < m.startup + m.active + m.recovery; k++) {
      run(w, 1);
      expect(hitEvent(w)).toBe(false);
    }
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/sim/test/blocks-p1.test.ts`
Expected: FAIL（`buff` 字段不存在等）。

- [ ] **Step 3: 状态与事件**

`packages/sim/src/types.ts`：

1. 顶部 import 改为 `import type { BuffKind, CompiledFighter, Slot } from '@arena/spec';`
2. `Fighter` 接口在 `inp: InputState;` 之前加：

```ts
  /** 当身成立：本招的反击段才会出判定 */
  caught: boolean;
  /** 自己这一招被对手当住：不能借此取消 */
  parried: boolean;
  /** 增益：同时只能有一个，left 为剩余有效帧 */
  buff: { kind: BuffKind; pct: number; left: number } | null;
```

3. `SimEvent` 增加两种：

```ts
  | { type: 'counter_catch'; side: Side; slot: Slot }
  | { type: 'danger'; side: Side; slot: Slot }
```

`packages/sim/src/world.ts`：
- `newFighter` 的对象里加 `caught: false, parried: false, buff: null,`
- `place()` 里在 `f.inp = newInputState();` 之前加 `f.buff = null;`

`packages/sim/src/fighter.ts`：
- `setMode` 里在 `f.crouching = false;` 之后加：`f.caught = false;` 和 `f.parried = false;`
- 文件末尾加：

```ts
/** 增益修正后的伤害：攻方的攻击增益乘 pct%，守方的防御增益除以 pct% */
export function buffed(dmg: number, A: Fighter, D: Fighter): number {
  let d = dmg;
  if (A.buff?.kind === 'damage') d = idiv(d * A.buff.pct, 100);
  if (D.buff?.kind === 'defense') d = idiv(d * 100, D.buff.pct);
  return d;
}
```

（`fighter.ts` 顶部加 `import { idiv } from './math';`。）

`packages/sim/src/hash.ts`：在每名角色的输入缓冲那一段（`for (const k of BUTTON_ORDER) …`）之后加：

```ts
    // P1 新状态只在非默认值时进入哈希，旧对局的哈希保持不变
    if (f.caught) ints.push(7001);
    if (f.parried) ints.push(7002);
    if (f.buff) ints.push(7003, f.buff.kind === 'damage' ? 1 : 2, f.buff.pct, f.buff.left);
```

`packages/sim/src/tick.ts`：`f.t++;` 之后加：

```ts
  if (f.buff && --f.buff.left <= 0) f.buff = null;
```

- [ ] **Step 4: 机制阶段**

`packages/sim/src/utility.ts`：

```ts
import { clamp } from './math';
import { moveOf } from './fighter';
import { wallLimit } from './motion';
import type { Side, World } from './types';

/**
 * 机制阶段：在 act 之后、计算左右顺序之前执行。
 * - 指令投起手那一帧发出危险信号（画面闪光由渲染层实现）；
 * - 瞬移、增益在第一个生效帧生效。瞬移放在这里，推挤解算会以瞬移后的左右关系为准。
 */
export function utility(w: World, i: Side): void {
  const f = w.fighters[i];
  if (f.mode !== 'attack') return;
  const m = moveOf(f)!;
  if (f.mf === 1 && m.block === 'command_grab') w.events.push({ type: 'danger', side: i, slot: f.move! });
  if (f.mf !== m.startup + 1) return;
  if (m.block === 'teleport') {
    const o = w.fighters[1 - i]!;
    const t = m.teleport;
    const dir = o.x !== f.x ? Math.sign(o.x - f.x) : f.facing;
    const x = t.anchor === 'self' ? f.x + f.facing * t.offset : o.x + dir * t.offset;
    f.x = clamp(x, -wallLimit, wallLimit);
  }
  if (m.block === 'buff') f.buff = { kind: m.buff.kind, pct: m.buff.pct, left: m.buff.duration };
}
```

`packages/sim/src/step.ts`：
- import 加 `import { utility } from './utility';`
- 在 `act(w, 0); act(w, 1);` 之后、`const order = …` 之前加：`utility(w, 0); utility(w, 1);`

- [ ] **Step 5: 增益限制与伤害**

`packages/sim/src/act.ts`：

1. `trySuper` 里 `if (!f.def.moves.super || f.meter < RULES.meter.max) return false;` 之后加：

```ts
  if (f.def.moves.super.block === 'buff' && f.buff) return false;
```

2. `trySpecial` 里 `if (m.block === 'projectile' && …) return false;` 之后加：

```ts
  if (m.block === 'buff' && f.buff) return false;
```

`packages/sim/src/combat.ts`：
- import 改为 `import { buffed, gain, moveOf, setMode } from './fighter';`
- `applyStrike` 里：
  - 把 `const chip = isNormal(h.slot) ? 0 : idiv(m.damage * RULES.chipPct, 100);` 改为 `const chip = isNormal(h.slot) ? 0 : buffed(idiv(m.damage * RULES.chipPct, 100), A, D);`
  - 在 `if (counter) dmg = …;` 之后加：`dmg = buffed(dmg, A, D);`

`packages/sim/src/throw.ts`：
- import 改为 `import { buffed, gain, moveOf, setMode, toNeutral } from './fighter';`
- `tickThrown` 里把 `const dmg = RULES.throw.damage;` 改为 `const dmg = buffed(RULES.throw.damage, A, D);`

`packages/sim/src/index.ts`：把 `export { moveOf, totalFrames } from './fighter';` 改为 `export { buffed, moveOf, totalFrames } from './fighter';`

- [ ] **Step 6: 运行，确认通过；全量（含金样快照）**

Run: `pnpm vitest run packages/sim/test/blocks-p1.test.ts && pnpm test && pnpm typecheck`
Expected: 全部 PASS。

如果 `determinism` 或快照测试失败，说明有新状态在默认值时也进了哈希，或者改动影响了旧积木的行为。逐项检查，**不要**用 `-u` 更新快照。

- [ ] **Step 7: 提交**

```bash
git add packages/sim
git commit -m "feat(sim): buff and teleport blocks via a utility phase before push ordering; new state hashed only when set

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: 模拟——当身

**Files:**
- Modify: `packages/sim/src/combat.ts`、`packages/sim/src/act.ts`
- Test: `packages/sim/test/blocks-p1.test.ts`（追加）

**Interfaces:**
- Consumes: Task 3 的 `caught`、`parried`、`counter_catch` 事件。
- Produces:
  - `HitCheck` 新增 `{ kind: 'catch'; attacker: Side }`（attacker = 被当住的打击方）。
  - `catching(o: Fighter): boolean`——o 正处于当身窗口内。

- [ ] **Step 1: 写失败测试**

在 `packages/sim/test/blocks-p1.test.ts` 末尾追加：

```ts
import { startMove } from '../src/fighter';

describe('当身 counter', () => {
  const setup = () => duel(350, withMoves('p1', { '5SP': EXTRA_MOVES.counter }));
  it('窗口内被近身打击碰到：这一击作废，当身方随后打出反击', () => {
    const w = setup();
    // P1 出当身（窗口 2..10），P2 同帧出 5L（第 9 帧生效）
    run(w, 1, IN(5, 'SP'), IN(5, 'L'));
    let caught = false;
    for (let k = 0; k < 20 && !caught; k++) {
      run(w, 1);
      if (w.events.some(e => e.type === 'counter_catch')) caught = true;
      expect(w.events.some(e => e.type === 'hit' && e.attacker === 1)).toBe(false);
    }
    expect(caught).toBe(true);
    expect(w.events.find(e => e.type === 'counter_catch')).toMatchObject({ side: 0, slot: '5SP' });
    expect(w.hitstop).toBeGreaterThan(0);
    until(w, x => x.events.some(e => e.type === 'hit'));
    expect(w.events.find(e => e.type === 'hit')).toMatchObject({ attacker: 0, slot: '5SP' });
  });
  it('窗口落空：反击段不出判定，整招结束回到中立', () => {
    const w = setup();
    const m = w.fighters[0].def.moves['5SP']!;
    run(w, 1, IN(5, 'SP'));
    for (let k = 0; k < m.startup + m.active + m.recovery; k++) {
      run(w, 1);
      expect(hitEvent(w)).toBe(false);
    }
    expect(w.fighters[0].mode).toBe('stand');
  });
  it('被当住的一方不能借"已接触"取消成必杀', () => {
    const w = setup();
    run(w, 1, IN(5, 'SP'), IN(5, 'L'));
    until(w, x => x.events.some(e => e.type === 'counter_catch'));
    const p2 = w.fighters[1];
    expect(p2.parried).toBe(true);
    // 让 P1 退出当身、跳过冻结，只观察 P2 这一帧的 act：没有修复时，P2 会在这一帧取消成 6SP
    Object.assign(w.fighters[0], { mode: 'stand', move: null, mf: 0, caught: false });
    w.hitstop = 0;
    run(w, 1, N, IN(4, 'SP')); // P2 朝左：屏幕 4 = 相对 6
    expect(p2.move).toBe('5L');
  });
  it('当身不接飞行道具', () => {
    const w = setup();
    const f = w.fighters[0];
    startMove(f, '5SP');
    f.mf = 3;
    w.projectiles.push({ owner: 1, slot: '5SP', x: f.x + 300, y: 1200, vx: -60, r: 150, life: 50, hits: 1, cooldown: 0 });
    run(w, 1);
    expect(w.events.some(e => e.type === 'counter_catch')).toBe(false);
    expect(w.events.some(e => e.type === 'hit' && e.attacker === 1)).toBe(true);
  });
  it('投技克当身', () => {
    const w = setup();
    run(w, 1, IN(5, 'SP'), IN(5, 'G'));
    until(w, x => x.fighters[0].mode === 'thrown');
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/sim/test/blocks-p1.test.ts -t 当身`
Expected: FAIL（没有 `counter_catch` 事件）。

- [ ] **Step 3: 实现**

`packages/sim/src/combat.ts`：

1. `HitCheck` 改为：

```ts
export type HitCheck =
  | { kind: 'strike'; attacker: Side; slot: Slot; projectile?: Projectile }
  | { kind: 'grab'; attacker: Side }
  | { kind: 'catch'; attacker: Side };
```

2. 在 `collectHits` 之前加：

```ts
/** o 正处于当身窗口内（尚未当住任何东西） */
export function catching(o: Fighter): boolean {
  if (o.mode !== 'attack' || o.caught) return false;
  const m = moveOf(o);
  return !!m && m.block === 'counter' && o.mf >= m.counter.from && o.mf <= m.counter.to;
}
```

3. `collectHits` 里打击部分改为：

```ts
    if (f.mode !== 'attack' || f.contact) continue;
    const m = moveOf(f)!;
    if (m.block === 'counter' && !f.caught) continue; // 当身没成立：反击段不出判定
    const k = f.mf - m.startup - 1;
    if (k < 0 || k >= m.active) continue;
    const circles = m.hit[k]!.map(c => toWorld(f, c));
    if (circles.length && !invulnerableTo(o, f.y > 0, false) && circles.some(c => circleTouchesFighter(c, o))) {
      out.push(catching(o) ? { kind: 'catch', attacker: i } : { kind: 'strike', attacker: i, slot: f.move! });
    }
```

（飞行道具那一段不变：当身不接飞行道具。）

4. `resolveHits` 里在打击循环之前加一行当身结算：

```ts
  for (const h of hits) if (h.kind === 'catch') stop = Math.max(stop, applyCatch(w, h.attacker));
```

5. 在 `applyStrike` 之前加：

```ts
/** 当身成立：打击方这一招作废（算已接触、不能取消），当身方下一帧进入反击段 */
function applyCatch(w: World, i: Side): number {
  const A = w.fighters[i];
  const D = w.fighters[1 - i]!;
  A.contact = true;
  A.parried = true;
  const m = moveOf(D)!;
  D.caught = true;
  D.mf = m.startup;
  w.events.push({ type: 'counter_catch', side: (1 - i) as Side, slot: D.move! });
  return RULES.hitstop.block;
}
```

`packages/sim/src/act.ts`：`act()` 第一行改为

```ts
  if (f.mode === 'attack') { if (f.contact && !f.parried && !f.air) tryCancel(w, i); return; }
```

- [ ] **Step 4: 运行，确认通过；全量**

Run: `pnpm vitest run packages/sim/test/blocks-p1.test.ts && pnpm test && pnpm typecheck`
Expected: 全部 PASS（金样快照不变）。

如果"窗口内被打击碰到"那条没有触发当身，打印每帧 P1 的 `mf` 和 P2 的 `mf`，确认 P2 的 5L 生效帧落在 P1 的 2..10 之间。若 5L 的前摇和预想不同，调整测试里 P2 出招的那一帧，不要改窗口规则。

- [ ] **Step 5: 提交**

```bash
git add packages/sim
git commit -m "feat(sim): counter block — catch melee strikes in the window, then counterattack; caught strikes cannot cancel

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: 模拟——指令投

**Files:**
- Modify: `packages/sim/src/combat.ts`、`packages/sim/src/throw.ts`
- Test: `packages/sim/test/blocks-p1.test.ts`（追加）

**Interfaces:**
- Consumes: Task 3 的 `buffed`、`danger` 事件；`canBeThrown`、`techThrow`。
- Produces:
  - `HitCheck` 新增 `{ kind: 'cgrab'; attacker: Side; slot: Slot }`
  - `commandGrab(w: World, i: Side, slot: Slot): void`（`throw.ts`）

- [ ] **Step 1: 写失败测试**

在 `packages/sim/test/blocks-p1.test.ts` 末尾追加：

```ts
describe('指令投 command_grab', () => {
  const cg = (startX = 350) => duel(startX, withMoves('p1', { '2SP': EXTRA_MOVES.cgrab }));
  it('起手发出危险信号；生效段内抓到站立的对手：造成伤害、硬倒地、不能拆', () => {
    const w = cg();
    run(w, 1, IN(2, 'SP'));
    expect(w.events).toContainEqual({ type: 'danger', side: 0, slot: '2SP' });
    until(w, hitEvent); // 指令投不经过防御判定，也没有拆投窗口
    expect(w.events.find(e => e.type === 'hit')).toMatchObject({ attacker: 0, slot: '2SP', damage: 150 });
    expect(w.fighters[1].mode).toBe('knockdown');
    expect(w.fighters[1].kd).toBe('hard');
    expect(w.events.some(e => e.type === 'throw_tech')).toBe(false);
  });
  it('距离不够时落空，没有伤害', () => {
    const w = cg(1500);
    const m = w.fighters[0].def.moves['2SP']!;
    run(w, 1, IN(2, 'SP'));
    for (let k = 0; k < m.startup + m.active + m.recovery; k++) {
      run(w, 1);
      expect(hitEvent(w)).toBe(false);
    }
  });
  it('抓不到空中的对手', () => {
    const w = cg();
    const [f, o] = w.fighters;
    startMove(f, '2SP');
    f.mf = f.def.moves['2SP']!.startup;
    Object.assign(o, { mode: 'air', air: true, y: 500, vy: 0 });
    run(w, 1);
    expect(hitEvent(w)).toBe(false);
  });
  it('前摇中被打中就作废', () => {
    const w = cg();
    run(w, 1, IN(2, 'SP'), IN(5, 'L'));
    until(w, hitEvent);
    expect(w.events.find(e => e.type === 'hit')).toMatchObject({ attacker: 1 });
    run(w, 40);
    expect(w.fighters[1].mode).not.toBe('knockdown');
  });
  it('双方同帧都成立投：按拆投处理，双方弹开', () => {
    const w = duel(350, withMoves('p1', { '2SP': EXTRA_MOVES.cgrab }), withMoves('p2', { '2SP': EXTRA_MOVES.cgrab }));
    run(w, 1, IN(2, 'SP'), IN(2, 'SP'));
    until(w, x => x.events.some(e => e.type === 'throw_tech'));
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/sim/test/blocks-p1.test.ts -t 指令投`
Expected: FAIL。

- [ ] **Step 3: 实现**

`packages/sim/src/throw.ts` 末尾加：

```ts
/** 指令投成立：不能防、不能拆，直接造成伤害并让对手硬倒地 */
export function commandGrab(w: World, i: Side, slot: Slot): void {
  const A = w.fighters[i];
  const D = w.fighters[1 - i]!;
  const m = A.def.moves[slot]!;
  A.contact = true;
  const dmg = buffed(m.damage, A, D);
  D.hp -= dmg;
  setMode(D, 'knockdown', RULES.knockdown.hard);
  D.kd = 'hard';
  gain(A, dmg);
  gain(D, idiv(dmg, 2));
  w.hitstop = Math.max(w.hitstop, RULES.hitstop.hit);
  w.events.push({ type: 'hit', attacker: i, slot, damage: dmg, counter: false, combo: 1 });
}
```

（`throw.ts` 顶部加 `import type { Slot } from '@arena/spec';`）

`packages/sim/src/combat.ts`：

1. `HitCheck` 再加一种：`| { kind: 'cgrab'; attacker: Side; slot: Slot }`
2. import 改为 `import { canBeThrown, commandGrab, grab, techThrow } from './throw';`
3. `collectHits` 里，在 `if (m.block === 'counter' && !f.caught) continue;` 之前加：

```ts
    if (m.block === 'command_grab') {
      const k = f.mf - m.startup - 1;
      if (k >= 0 && k < m.active && canBeThrown(o) && Math.abs(o.x - f.x) <= m.grab.range) {
        out.push({ kind: 'cgrab', attacker: i, slot: f.move! });
      }
      continue;
    }
```

4. `resolveHits` 末尾的投技结算改为：

```ts
  // 投技（普通投、指令投）放在打击之后结算：投的一方如果在本帧被打中或被防住，就不再处于投的状态，投自然作废
  const grabs = hits.filter((h): h is Extract<HitCheck, { kind: 'grab' | 'cgrab' }> => {
    const A = w.fighters[h.attacker];
    const ok = h.kind === 'grab' ? A.mode === 'throw' : h.kind === 'cgrab' && A.mode === 'attack' && A.move === h.slot;
    return ok && canBeThrown(w.fighters[1 - h.attacker]!);
  });
  if (grabs.length === 2) techThrow(w);
  else if (grabs.length === 1) {
    const g = grabs[0]!;
    if (g.kind === 'cgrab') commandGrab(w, g.attacker, g.slot);
    else grab(w, g.attacker);
  }
```

- [ ] **Step 4: 运行，确认通过；全量**

Run: `pnpm vitest run packages/sim/test/blocks-p1.test.ts && pnpm test && pnpm typecheck`
Expected: 全部 PASS（金样快照不变）。

- [ ] **Step 5: 提交**

```bash
git add packages/sim
git commit -m "feat(sim): command grab — unblockable, untechable, danger signal on startup, mutual grabs bounce

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: 烘焙器支持新积木

**Files:**
- Modify: `packages/bake/src/moves.ts`
- Test: `packages/bake/test/blocks-p1.test.ts`

**Interfaces:**
- Consumes: `@arena/spec` 的 `NON_STRIKING`、新 `MoveDef` 成员；`test/fixtures.ts` 的 `makeRigGlb`、`metaFor`、`swingBy`。
- Produces：`bakeMove` 对非打击积木不再要求攻击部位，`hit` 每帧为空、`hurtExt` 全空、`windup = { angleDeg: 0, travel: 0 }`；`lEff` 对指令投取 `grab.range`、对瞬移和增益取 0；当身按打击积木烘焙。

- [ ] **Step 1: 写失败测试**

`packages/bake/test/blocks-p1.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import type { MoveDef, ValidationError } from '@arena/spec';
import { readRig } from '../src/gltf';
import { bakeMove } from '../src/moves';
import { makeRigGlb, metaFor, swingBy } from './fixtures';

const UTIL = { attackParts: [], hitstun: 1, blockstun: 1, guard: 'mid', knockdown: 'none', pushback: 0, juggle: 0 } as const;
const rig = async (name: string) => readRig(await makeRigGlb({ actions: [{ name, frames: 40, rot: { upperArm_R: swingBy(90) } }] }));
const meta = (name: string) => metaFor([{ name, frames: 40, markers: { active_start: 20, active_end: 22 } }]);

describe('bakeMove：P1 积木', () => {
  it('指令投：没有攻击圆和受击延伸，lEff = 投技距离', async () => {
    const def = { block: 'command_grab', ...UTIL, damage: 150, grab: { range: 900 } } as MoveDef;
    const errors: ValidationError[] = [];
    const b = bakeMove('2SP', def, await rig('move_2SP'), meta('move_2SP'), errors)!;
    expect(errors).toEqual([]);
    expect([b.startup, b.active, b.recovery]).toEqual([19, 3, 18]);
    expect(b.hit).toEqual([[], [], []]);
    expect(b.hurtExt.every(h => h.length === 0)).toBe(true);
    expect(b.lEff).toBe(900);
    expect(b.windup).toEqual({ angleDeg: 0, travel: 0 });
  });
  it('瞬移、增益：lEff = 0，不报缺少攻击部位', async () => {
    for (const def of [
      { block: 'teleport', ...UTIL, damage: 0, teleport: { anchor: 'opponent', offset: 900 } },
      { block: 'buff', ...UTIL, damage: 0, buff: { kind: 'defense', pct: 110, duration: 200 } },
    ] as MoveDef[]) {
      const errors: ValidationError[] = [];
      const b = bakeMove('6SP', def, await rig('move_6SP'), meta('move_6SP'), errors)!;
      expect(errors, def.block).toEqual([]);
      expect(b.lEff, def.block).toBe(0);
    }
  });
  it('当身按打击积木烘焙：有攻击圆和受击延伸', async () => {
    const def = { block: 'counter', attackParts: [{ from: 'hand_R', to: 'hand_R_tip', radius: 100 }], damage: 100, hitstun: 20, blockstun: 14, guard: 'mid', knockdown: 'soft', pushback: 400, juggle: 1, counter: { from: 2, to: 10 } } as MoveDef;
    const b = bakeMove('5SP', def, await rig('move_5SP'), meta('move_5SP'), [])!;
    expect(b.hit[0]!.length).toBeGreaterThan(0);
    expect(b.hurtExt[b.startup]!.length).toBeGreaterThan(0);
    expect(b.lEff).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/bake/test/blocks-p1.test.ts`
Expected: FAIL（指令投报"至少 1 个攻击部位"，或者访问 `attackParts[0]` 时抛异常）。

- [ ] **Step 3: 实现**

`packages/bake/src/moves.ts`：

1. 第一行 import 加入 `NON_STRIKING`：`import { ALL_SLOTS, NON_STRIKING, type AttackPart, … } from '@arena/spec';`
2. `const proj = def.block === 'projectile';` 之后加：`const util = NON_STRIKING.includes(def.block);`
3. 把 `if (!proj && def.attackParts.length === 0)` 改为 `if (!proj && !util && def.attackParts.length === 0)`。
4. 把 `hit`、`hurtExt` 两行改为：

```ts
  const noCircles = proj || util;
  const hit = Array.from({ length: active }, (_, k) => (noCircles ? [] : circles(startup + 1 + k, false)));
  const hurtExt = Array.from({ length: total }, (_, i) => (!noCircles && i + 1 >= startup - 3 ? circles(i + 1, true) : []));
```

5. 蓄力那一段，把 `const toNode = projFrom ?? def.attackParts[0]!.to;` 到 `const windup = …;` 整段改为：

```ts
  let windup = { angleDeg: 0, travel: 0 };
  const toNode = projFrom ?? def.attackParts[0]?.to;
  if (toNode) {
    // 飞行道具用"生成点的父骨骼 → 生成点"这一段量摆角；生成点是根骨（pelvis）时没有这一段，摆角记 0，只看位移
    const fromNode = projFrom ? SKELETON.bones.find(b => b.name === projFrom)!.parent : def.attackParts[0]!.from;
    const dir = (pose: WorldPose): V3 | null => {
      if (!fromNode) return null;
      const a = pose.pos.get(fromNode)!, b = pose.pos.get(toNode)!;
      return [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    };
    const d1 = dir(poses[0]!);
    const p1 = toSim(poses[0]!.pos.get(toNode)!);
    let maxAngle = 0;
    let maxTravel = 0;
    for (let f = 2; f <= startup; f++) {
      const df = dir(poses[f - 1]!);
      if (d1 && df) maxAngle = Math.max(maxAngle, angleBetween(d1, df));
      const pf = toSim(poses[f - 1]!.pos.get(toNode)!);
      maxTravel = Math.max(maxTravel, Math.hypot(pf.x - p1.x, pf.y - p1.y));
    }
    windup = { angleDeg: Math.round(maxAngle * 10) / 10, travel: Math.round(maxTravel) };
  }
```

（非打击积木没有攻击部位，`toNode` 为 `undefined`，蓄力记 0；保留原来的"在整个前摇窗口里取最大值"注释。）

6. `lEff` 的 else 分支改为：

```ts
  } else if (def.block === 'command_grab') {
    lEff = def.grab.range;
  } else if (util) {
    lEff = 0;
  } else {
    lEff = Math.max(0, ...hit.flat().map(c => Math.abs(c.x) + c.r)); // 向前、向后都算
  }
```

- [ ] **Step 4: 运行，确认通过；全量**

Run: `pnpm vitest run packages/bake/test && pnpm test && pnpm typecheck`
Expected: 全部 PASS（原有烘焙测试不变）。

- [ ] **Step 5: 提交**

```bash
git add packages/bake
git commit -m "feat(bake): bake counter like a strike; command_grab, teleport and buff without circles

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: AI 运行时、通用 AI 与 harness 适配

**Files:**
- Modify: `packages/ai-runtime/src/types.ts`、`movelist.ts`、`observe.ts`、`brains/generic.js`；`packages/harness/src/telemetry.ts`、`pack.ts`；`packages/harness/test/fixtures.ts`
- Test: `packages/ai-runtime/test/movelist.test.ts`（追加）、`packages/harness/test/blocks-p1.test.ts`

**Interfaces:**
- Consumes: Task 2 的 `EXTRA_MOVES`；Task 3 的 `Fighter.buff`。
- Produces:
  - `MoveInfo` 新增 `counterWindow: [number, number] | null`、`grabRange: number`、`teleport: { anchor: 'self' | 'opponent'; offset: number } | null`、`buff: { kind: 'damage' | 'defense'; pct: number; duration: number } | null`
  - `FighterObs` 新增 `buff: { kind: 'damage' | 'defense'; pct: number; left: number } | null`
  - `loadPack`：没有 `brain.js` 但清单里有策略旋钮时，用 `{ ...GENERIC_STYLES.balanced, ...清单旋钮 }`，名字记为 `generic:manifest`。
  - 战报：瞬移、增益（和飞行道具一样）不计挥空。
  - 测试辅助：`writePack(root, id, { …, moves?: Parameters<typeof makeTestPack>[0] })`

- [ ] **Step 1: 写失败测试**

在 `packages/ai-runtime/test/movelist.test.ts` 末尾追加：

```ts
import { EXTRA_MOVES } from '@arena/spec/testing';
import { fighterObs } from '../src/observe';
import { createWorld } from '@arena/sim';

describe('P1 积木的招式表与观测', () => {
  const G = makeTestFighter('g', { '5SP': EXTRA_MOVES.counter, '6SP': EXTRA_MOVES.teleportBehind, '2SP': EXTRA_MOVES.cgrab, super: EXTRA_MOVES.buff });
  it('当身窗口、投技距离、瞬移与增益参数', () => {
    expect(moveInfo(G.moves['5SP']!)).toMatchObject({ block: 'counter', counterWindow: [2, 10], grabRange: 0, teleport: null, buff: null });
    expect(moveInfo(G.moves['2SP']!)).toMatchObject({ block: 'command_grab', grabRange: 900, reach: 900 });
    expect(moveInfo(G.moves['6SP']!).teleport).toEqual({ anchor: 'opponent', offset: 900 });
    expect(moveInfo(G.moves.super!).buff).toEqual({ kind: 'damage', pct: 120, duration: 120 });
  });
  it('观测里能看到自己的增益', () => {
    const w = createWorld(G, G);
    w.fighters[0].buff = { kind: 'damage', pct: 120, left: 50 };
    expect(fighterObs(w.fighters[0]).buff).toEqual({ kind: 'damage', pct: 120, left: 50 });
    expect(fighterObs(w.fighters[1]).buff).toBeNull();
  });
});
```

`packages/harness/test/blocks-p1.test.ts`：

```ts
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it, expect } from 'vitest';
import { createWorld } from '@arena/sim';
import { EXTRA_MOVES, makeTestFighter } from '@arena/spec/testing';
import { GENERIC_STYLES } from '@arena/ai-runtime';
import { loadPack, resolveBrain } from '../src/pack';
import { runBrainMatch } from '../src/match';
import { TelemetryTracker } from '../src/telemetry';
import { PASSIVE, writePack } from './fixtures';

const root = mkdtempSync(join(tmpdir(), 'arena-p1b-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const sum = (recs: Awaited<ReturnType<typeof runBrainMatch>>[], side: 0 | 1, slot: string) =>
  recs.flatMap(r => r.telemetry).reduce((a, t) => a + ((t.sides[side].slots as Record<string, { uses: number }>)[slot]?.uses ?? 0), 0);

describe('通用 AI 会用 P1 积木', () => {
  const tools = loadPack(writePack(root, 'tools', { moves: { '5SP': EXTRA_MOVES.buff, '6SP': EXTRA_MOVES.teleportBehind, '2SP': EXTRA_MOVES.cgrab, super: null } }));
  const ctr = loadPack(writePack(root, 'ctr', { moves: { '5SP': EXTRA_MOVES.counter, '6SP': null, super: null } }));
  const passive = loadPack(writePack(root, 'passive', { brain: PASSIVE }));
  const gen = loadPack(writePack(root, 'gen'));

  it('增益、瞬移、指令投都会用到，全程没有超时、异常、非法输出', async () => {
    const recs = [];
    for (const seed of [1, 2, 3]) recs.push(await runBrainMatch({ p1: { pack: tools, brain: resolveBrain(tools, 'generic:pressure') }, p2: { pack: passive }, seed }));
    for (const r of recs) expect(r.stats[0]).toMatchObject({ timeouts: 0, errors: 0, invalid: 0 });
    expect(sum(recs, 0, '5SP')).toBeGreaterThan(0);
    expect(sum(recs, 0, '6SP')).toBeGreaterThan(0);
    expect(sum(recs, 0, '2SP')).toBeGreaterThan(0);
  }, 120_000);

  it('面对会出招的对手，当身会用到', async () => {
    const recs = [];
    for (const seed of [1, 2, 3]) recs.push(await runBrainMatch({ p1: { pack: ctr, brain: resolveBrain(ctr, 'generic:counter') }, p2: { pack: gen, brain: resolveBrain(gen, 'generic:pressure') }, seed }));
    for (const r of recs) expect(r.stats[0]).toMatchObject({ timeouts: 0, errors: 0, invalid: 0 });
    expect(sum(recs, 0, '5SP')).toBeGreaterThan(0);
  }, 120_000);
});

describe('战报与清单', () => {
  it('瞬移、增益结束不算挥空', () => {
    const w = createWorld(makeTestFighter('a', { '6SP': EXTRA_MOVES.teleportBehind, '5SP': EXTRA_MOVES.buff }), makeTestFighter('b'));
    const t = new TelemetryTracker();
    t.observe(w);
    for (const slot of ['6SP', '5SP'] as const) {
      Object.assign(w.fighters[0], { mode: 'attack', move: slot, mf: 1, contact: false });
      t.observe(w);
      Object.assign(w.fighters[0], { mode: 'stand', move: null, mf: 0 });
      t.observe(w);
    }
    w.events = [{ type: 'round_end', winner: 0, reason: 'ko' }];
    t.observe(w);
    const s = t.rounds[0]!.sides[0].slots;
    expect(s['6SP']).toMatchObject({ uses: 1, whiff: 0 });
    expect(s['5SP']).toMatchObject({ uses: 1, whiff: 0 });
  });
  it('没有 brain.js、清单里有策略旋钮：用通用 AI + 清单旋钮', () => {
    const p = loadPack(writePack(root, 'spar', { manifest: { specVersion: '0.3', name: '陪练', strategy: { range: { value: 2600, min: 600, max: 3500, description: '理想距离' } } } }));
    expect(p.brain.name).toBe('generic:manifest');
    expect(p.brain.strategy).toEqual({ ...GENERIC_STYLES.balanced, range: 2600 });
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/ai-runtime/test/movelist.test.ts packages/harness/test/blocks-p1.test.ts`
Expected: FAIL。

- [ ] **Step 3: 测试辅助**

`packages/harness/test/fixtures.ts`：`writePack` 的选项增加 `moves?: Parameters<typeof makeTestPack>[0]`，并把 `const { moves, frames } = makeTestPack();` 改为 `const { moves, frames } = makeTestPack(o.moves);`。

- [ ] **Step 4: AI 运行时**

`packages/ai-runtime/src/types.ts`：
- `FighterObs` 在 `combo: number;` 之后加 `buff: { kind: 'damage' | 'defense'; pct: number; left: number } | null;`
- `MoveInfo` 在 `input` 之前加：

```ts
  /** 当身窗口（招式帧号），非当身为 null */
  counterWindow: [number, number] | null;
  /** 指令投距离（u），非指令投为 0 */
  grabRange: number;
  teleport: { anchor: 'self' | 'opponent'; offset: number } | null;
  buff: { kind: 'damage' | 'defense'; pct: number; duration: number } | null;
```

`packages/ai-runtime/src/movelist.ts` 的 `moveInfo` 返回对象里，`input` 之前加：

```ts
    counterWindow: m.block === 'counter' ? [m.counter.from, m.counter.to] : null,
    grabRange: m.block === 'command_grab' ? m.grab.range : 0,
    teleport: m.block === 'teleport' ? { ...m.teleport } : null,
    buff: m.block === 'buff' ? { ...m.buff } : null,
```

`packages/ai-runtime/src/observe.ts` 的 `fighterObs` 返回对象里，`combo: f.combo,` 之后加：`buff: f.buff ? { ...f.buff } : null,`

- [ ] **Step 5: 通用 AI**

`packages/ai-runtime/brains/generic.js` 改 4 处：

1. "确反"里的候选过滤，把 `m.block !== 'projectile'` 改为 `!['projectile', 'teleport', 'buff', 'counter'].includes(m.block)`。
2. 在"防御"那一行**之前**加：

```js
  // 当身：看到威胁时，有一部分概率用当身代替防御
  const ctr = all().find(m => m.block === 'counter' && m.slot !== 'super');
  if (ctr && threat && rng.chance(st.block * 0.4)) return use(mem, ctr);
```

3. 在"投"那一行**之后**加：

```js
  // 指令投：贴身时按投技频率使用（超必杀版需要满能量）
  const cg = all().find(m => m.block === 'command_grab' && (m.slot !== 'super' || me.meter >= m.meterCost));
  if (cg && dist <= cg.grabRange - 100 && rng.chance(st.throwRate * 0.15)) return use(mem, cg);
```

4. 在"突进"那一段**之后**加：

```js
  // 瞬移：绕到对手身后（进攻型），或者向后拉开距离（被逼近时）
  const tp = all().find(m => m.block === 'teleport' && m.slot !== 'super');
  if (tp && tp.teleport.anchor === 'opponent' && dist > 1800 && rng.chance(st.aggression * 0.03)) return use(mem, tp);
  if (tp && tp.teleport.anchor === 'self' && tp.teleport.offset < 0 && dist < 900 && obs.wallBack > -tp.teleport.offset
    && rng.chance((1 - st.aggression) * 0.03)) return use(mem, tp);
  // 增益：拉开距离、身上没有增益时使用
  const bf = all().find(m => m.block === 'buff' && m.slot !== 'super');
  if (bf && !me.buff && dist > 2000 && rng.chance(0.04)) return use(mem, bf);
```

- [ ] **Step 6: harness**

`packages/harness/src/telemetry.ts`：把挥空判断里的 `&& f.def.moves[p.move]?.block !== 'projectile'` 改为

```ts
        && !['projectile', 'teleport', 'buff'].includes(f.def.moves[p.move]?.block ?? '')
```

`packages/harness/src/pack.ts`：把 `loadPack` 里 `const brain = …` 整段改为：

```ts
  const bPath = join(dir, 'brain.js');
  let brain: BrainRef;
  if (existsSync(bPath)) {
    const source = readFileSync(bPath, 'utf8');
    brain = { name: 'brain.js', source, hash: sha(source), strategy: strategyDefaults(manifest) };
  } else {
    // 没有自带 AI：用通用 AI；清单里写了策略旋钮（例如陪练角色）就叠加上去
    const g = genericBrain('balanced');
    const custom = strategyDefaults(manifest);
    brain = Object.keys(custom).length ? { ...g, name: 'generic:manifest', strategy: { ...g.strategy, ...custom } } : g;
  }
```

- [ ] **Step 7: 运行，确认通过；全量**

Run: `pnpm vitest run packages/ai-runtime/test packages/harness/test && pnpm test && pnpm typecheck`
Expected: 全部 PASS。

某个新积木的使用次数为 0 时，先打印那几场每帧的 `obs.distance` 和 `me.mode`，确认触发条件（距离、是否中立状态）确实出现过。确认无误后，可以调高对应的概率系数（例如当身的 `st.block * 0.4` → `0.6`），但不要删测试。

- [ ] **Step 8: 提交**

```bash
git add packages/ai-runtime packages/harness
git commit -m "feat(ai-runtime,harness): expose P1 block parameters and buffs to brains; generic brain uses counter, command grab, teleport and buff; manifest knobs drive generic brain

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: 陪练角色·压制型 `spar-pressure`（铁犀）

**Files:**
- Create: `fighters/spar-pressure/build.py`、`fighters/spar-pressure/moves.json`、`fighters/spar-pressure/manifest.json`、`fighters/spar-pressure/DESIGN.md`

**Interfaces:**
- Consumes: `arena_kit`（`kit.STANCE`、`kit.CROUCH`、`kit.pose_with`、`kit.material`、`kit.add_part`、`kit.make_action`）；Task 1–7 的全部积木。
- Produces: 可构建的陪练角色；清单旋钮 = `GENERIC_STYLES.pressure`。

招式与帧数（帧数按 bal-0 最小帧数估算，留 2–3 帧余量）：

| 槽 | 积木 | 前摇 / 生效 / 收招 | 动作长度 | active |
|---|---|---|---|---|
| 5L | strike | 12 / 3 / 16 | 31 | 13–15 |
| 5H | strike | 16 / 4 / 24 | 44 | 17–20 |
| 2L | strike | 13 / 3 / 18 | 34 | 14–16 |
| j.H | strike | 12 / 5 / 19 | 36 | 13–17 |
| 6SP | rush | 14 / 4 / 23 | 41 | 15–18 |
| 2SP | command_grab | 18 / 3 / 32 | 53 | 19–21 |
| 5SP | buff | 8 / 1 / 14 | 23 | 9–9 |
| super | rush | 22 / 5 / 40 | 67 | 23–27 |

- [ ] **Step 1: 写 `moves.json`**

```json
{
  "specVersion": "0.3",
  "moves": {
    "5L": { "block": "strike", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 100 }], "damage": 45, "hitstun": 16, "blockstun": 12, "guard": "mid", "knockdown": "none", "pushback": 350, "juggle": 1, "cancel": ["special"] },
    "5H": { "block": "strike", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 120 }], "damage": 110, "hitstun": 22, "blockstun": 16, "guard": "mid", "knockdown": "none", "pushback": 450, "juggle": 1, "cancel": ["special"] },
    "2L": { "block": "strike", "attackParts": [{ "from": "shin_R", "to": "foot_R_tip", "radius": 90 }], "damage": 35, "hitstun": 15, "blockstun": 11, "guard": "low", "knockdown": "none", "pushback": 300, "juggle": 1 },
    "j.H": { "block": "strike", "attackParts": [{ "from": "thigh_R", "to": "shin_R", "radius": 140 }], "damage": 85, "hitstun": 18, "blockstun": 14, "guard": "high", "knockdown": "none", "pushback": 300, "juggle": 1 },
    "6SP": { "block": "rush", "attackParts": [{ "from": "head", "to": "head_tip", "radius": 150 }], "damage": 100, "hitstun": 20, "blockstun": 14, "guard": "mid", "knockdown": "soft", "pushback": 600, "juggle": 1, "rush": { "distance": 1600, "fromFrame": 4, "toFrame": 12 } },
    "2SP": { "block": "command_grab", "damage": 150, "grab": { "range": 800 } },
    "5SP": { "block": "buff", "buff": { "kind": "damage", "pct": 115, "duration": 240 } },
    "super": { "block": "rush", "attackParts": [{ "from": "head", "to": "head_tip", "radius": 170 }], "damage": 260, "hitstun": 30, "blockstun": 20, "guard": "mid", "knockdown": "hard", "pushback": 700, "juggle": 2, "invuln": { "kind": "all", "frames": 8 }, "rush": { "distance": 2400, "fromFrame": 6, "toFrame": 20 } }
  }
}
```

- [ ] **Step 2: 写 `build.py`**

```python
# 铁犀：深灰铸铁重甲，额前一只弯角，肩上宽大护甲，腰间橙色警示条。
# 打法（压制型陪练）：角冲撞贴身，近身用指令投"犀抱"和低扫二择，开局先蓄力（攻击增益）。
S = kit.STANCE
W = kit.pose_with

IRON = kit.material('iron', color=(0.30, 0.32, 0.35), metallic=0.85, roughness=0.5)
DARK = kit.material('dark', color=(0.14, 0.14, 0.16), metallic=0.6, roughness=0.6)
HORN = kit.material('horn', color=(0.85, 0.80, 0.68), roughness=0.4)
WARN = kit.material('warn', color=(0.95, 0.45, 0.05), emissive=(1.0, 0.45, 0.05), emissive_strength=2.0)

# 外形
kit.add_part('pelvis', 'box', (0.38, 0.30, 0.20), offset=(0, 0, 0.04), material=DARK)
kit.add_part('pelvis', 'box', (0.40, 0.32, 0.04), offset=(0, 0, 0.13), material=WARN)
kit.add_part('spine', 'cylinder', (0.15, 0.22), offset=(0, 0, 0.10), material=DARK)
kit.add_part('chest', 'box', (0.46, 0.40, 0.32), offset=(0.02, 0, 0.10), material=IRON)
kit.add_part('neck', 'cylinder', (0.08, 0.10), offset=(0, 0, 0.05), material=DARK)
kit.add_part('head', 'box', (0.24, 0.20, 0.18), offset=(0.03, 0, 0.08), material=IRON)
kit.add_part('head', 'cone', (0.06, 0.20), offset=(0.15, 0, 0.16), rotation=(0, 60, 0), material=HORN)
for side, y in (('L', 1), ('R', -1)):
    kit.add_part('chest', 'box', (0.24, 0.16, 0.10), offset=(0, 0.26 * y, 0.22), material=IRON)
    kit.add_part('upperArm_' + side, 'cylinder', (0.07, 0.28), offset=(0, 0, -0.15), material=DARK)
    kit.add_part('foreArm_' + side, 'cylinder', (0.085, 0.26), offset=(0, 0, -0.13), material=IRON)
    kit.add_part('hand_' + side, 'box', (0.13, 0.12, 0.12), offset=(0, 0, -0.05), material=DARK)
    kit.add_part('thigh_' + side, 'cylinder', (0.08, 0.40), offset=(0, 0, -0.21), material=DARK)
    kit.add_part('shin_' + side, 'cylinder', (0.09, 0.40), offset=(0, 0, -0.21), material=IRON)
    kit.add_part('foot_' + side, 'box', (0.24, 0.13, 0.07), offset=(0.07, 0, -0.06), material=DARK)

# 姿势
PULL = W(S, upperArm_R={'pitch': 20}, foreArm_R={'pitch': 120})
JAB = W(S, upperArm_R={'pitch': 85}, foreArm_R={'pitch': 10})
WIND_H = W(S, spine={'pitch': -12}, upperArm_R={'pitch': -35}, foreArm_R={'pitch': 100})
SMASH = W(S, spine={'pitch': 18}, chest={'pitch': 10}, upperArm_R={'pitch': 70}, foreArm_R={'pitch': 0},
          thigh_L={'pitch': 35}, shin_L={'pitch': -20})
CHAMBER = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': -90})
SWEEP = W(S, pelvis={'loc': (0, 0, -0.25)}, spine={'pitch': 10}, thigh_R={'pitch': 50}, shin_R={'pitch': 20},
          foot_R={'pitch': -20}, thigh_L={'pitch': 60}, shin_L={'pitch': -90})
KNEE = W(S, thigh_R={'pitch': 95}, shin_R={'pitch': -100}, thigh_L={'pitch': 30}, shin_L={'pitch': -60})
GORE = W(S, spine={'pitch': 35}, chest={'pitch': 10}, head={'pitch': 25}, upperArm_R={'pitch': -20}, upperArm_L={'pitch': -20})
REACH = W(S, spine={'pitch': 20}, upperArm_R={'pitch': 75}, foreArm_R={'pitch': 20}, upperArm_L={'pitch': 75}, foreArm_L={'pitch': 20})
HUG = W(S, spine={'pitch': -10}, upperArm_R={'pitch': 100}, foreArm_R={'pitch': 70}, upperArm_L={'pitch': 100}, foreArm_L={'pitch': 70})
FLEX = W(S, spine={'pitch': -8}, upperArm_R={'pitch': 90, 'roll': 60}, foreArm_R={'pitch': 110},
         upperArm_L={'pitch': 90, 'roll': -60}, foreArm_L={'pitch': 110})
LOW_CHARGE = W(kit.CROUCH, spine={'pitch': 30}, head={'pitch': 20})
STAMPEDE = W(GORE, spine={'pitch': 45}, thigh_L={'pitch': 40}, shin_L={'pitch': -30})

# 招式动作：(帧, 姿势)；前摇 = active 开始帧 − 1
kit.make_action('move_5L', 31, [(1, S), (6, PULL), (13, JAB), (15, JAB), (31, S)], active=(13, 15))
kit.make_action('move_5H', 44, [(1, S), (10, WIND_H), (17, SMASH), (20, SMASH), (44, S)], active=(17, 20))
kit.make_action('move_2L', 34, [(1, S), (8, CHAMBER), (14, SWEEP), (16, SWEEP), (34, S)], active=(14, 16))
kit.make_action('move_j.H', 36, [(1, S), (7, KNEE), (13, KNEE), (17, KNEE), (36, S)], active=(13, 17))
kit.make_action('move_6SP', 41, [(1, S), (4, GORE), (18, GORE), (41, S)], active=(15, 18))
kit.make_action('move_2SP', 53, [(1, S), (12, REACH), (19, REACH), (21, HUG), (40, HUG), (53, S)], active=(19, 21))
kit.make_action('move_5SP', 23, [(1, S), (9, FLEX), (16, FLEX), (23, S)], active=(9, 9))
kit.make_action('move_super', 67, [(1, S), (12, LOW_CHARGE), (23, STAMPEDE), (27, STAMPEDE), (67, S)], active=(23, 27))
```

- [ ] **Step 3: 写 `manifest.json` 与 `DESIGN.md`**

`manifest.json`（旋钮取值 = `GENERIC_STYLES.pressure`）：

```json
{
  "specVersion": "0.3",
  "name": "铁犀",
  "color": "#4d5259",
  "strategy": {
    "aggression": { "value": 0.85, "min": 0, "max": 1, "description": "进攻欲望" },
    "range": { "value": 800, "min": 600, "max": 3500, "description": "理想距离（u）" },
    "block": { "value": 0.5, "min": 0, "max": 1, "description": "看到对手出招时防御的概率" },
    "antiAir": { "value": 0.7, "min": 0, "max": 1, "description": "对空概率" },
    "zoning": { "value": 0.1, "min": 0, "max": 1, "description": "远程牵制频率" },
    "throwRate": { "value": 0.35, "min": 0, "max": 1, "description": "贴身投与指令投频率" },
    "jump": { "value": 0.05, "min": 0, "max": 0.2, "description": "跳入概率" }
  }
}
```

`DESIGN.md`：

```markdown
# 铁犀 spar-pressure（标准陪练·压制型）

- **形象**：深灰铸铁重甲，额前弯角，宽肩甲，腰间橙色警示条。
- **定位**：压制型陪练（spec §8.2），检验参赛角色的防守与拆投。
- **预期打法**：
  - 开局拉开距离时用 `5SP` 蓄力（攻击增益 115%，240 帧）；
  - 用 `6SP` 角冲撞贴身，近身在 `2L` 低扫与 `2SP` 指令投"犀抱"之间二择；
  - 能量满后用超必杀"万犀奔腾"（全身无敌 8 帧的长距离冲撞）。
- **弱点**：指令投落空收招 32 帧；冲撞被防后吃亏；没有飞行道具，被远程牵制时只能硬冲。
```

- [ ] **Step 4: 构建与调整**

Run: `pnpm fg build fighters/spar-pressure`
Expected: `✓ 构建通过`，预算 ≤ 1000，`defaultBody` 为假。

如果失败，按报告处理，只允许下面这些调整：
- `frames.json#moves.X.startup` 不足 N：把该动作的 `active` 两端和之后的关键帧整体后移 N − 实际值，动作长度同样加长；
- `recovery` 不足：只加长动作长度，最后一个关键帧（回到 `S`）同步后移；
- `windup` 不足：在前摇中段加一个摆幅更大的关键帧（`pitch` 加 30 左右）；
- 预算超出：先降超必杀伤害（每次 −20），再降 `5H` 伤害；
- 外观尺寸越界：按报告缩放对应部件。

每次调整后重新构建，直到通过。把最终帧数同步回 `DESIGN.md`（如有变化）。

- [ ] **Step 5: 上场冒烟**

Run: `pnpm fight match fighters/spar-pressure fighters/paper-crane --seed 3`
Expected: 打完一场；P1 的 AI 名为 `generic:manifest`；超时、异常、非法都为 0；事实解说里能看到 `2SP`、`6SP` 中至少一个。

- [ ] **Step 6: 提交**

```bash
git add fighters/spar-pressure
git commit -m "feat(fighters): spar-pressure (Iron Rhino) standard sparring partner with command grab and damage buff

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: 陪练角色·控距型 `spar-zoner`（灯笼术士）

**Files:**
- Create: `fighters/spar-zoner/build.py`、`moves.json`、`manifest.json`、`DESIGN.md`

**Interfaces:** 同 Task 8；清单旋钮 = `GENERIC_STYLES.zoner`。

| 槽 | 积木 | 前摇 / 生效 / 收招 | 动作长度 | active |
|---|---|---|---|---|
| 5L | strike | 10 / 3 / 16 | 29 | 11–13 |
| 5H | strike | 16 / 4 / 24 | 44 | 17–20 |
| 2L | strike | 12 / 3 / 18 | 33 | 13–15 |
| j.H | strike | 12 / 5 / 18 | 35 | 13–17 |
| 5SP | projectile | 18 / 2 / 26 | 46 | 19–20，spawn 19 |
| 6SP | teleport（自身，−1500） | 6 / 1 / 14 | 21 | 7–7 |
| 2SP | anti_air | 14 / 6 / 32 | 52 | 15–20 |
| super | projectile | 23 / 2 / 35 | 60 | 24–25，spawn 24 |

- [ ] **Step 1: 写 `moves.json`**

```json
{
  "specVersion": "0.3",
  "moves": {
    "5L": { "block": "strike", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 90 }], "damage": 40, "hitstun": 16, "blockstun": 12, "guard": "mid", "knockdown": "none", "pushback": 300, "juggle": 1 },
    "5H": { "block": "strike", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 110 }], "damage": 90, "hitstun": 20, "blockstun": 15, "guard": "mid", "knockdown": "none", "pushback": 450, "juggle": 1 },
    "2L": { "block": "strike", "attackParts": [{ "from": "shin_R", "to": "foot_R_tip", "radius": 90 }], "damage": 30, "hitstun": 15, "blockstun": 11, "guard": "low", "knockdown": "none", "pushback": 300, "juggle": 1 },
    "j.H": { "block": "strike", "attackParts": [{ "from": "shin_R", "to": "foot_R_tip", "radius": 110 }], "damage": 75, "hitstun": 18, "blockstun": 14, "guard": "high", "knockdown": "none", "pushback": 300, "juggle": 1 },
    "5SP": { "block": "projectile", "attackParts": [], "damage": 60, "hitstun": 18, "blockstun": 14, "guard": "mid", "knockdown": "none", "pushback": 400, "juggle": 1, "projectile": { "speed": 55, "radius": 140, "lifetime": 110, "hits": 1, "from": "hand_R_tip" } },
    "6SP": { "block": "teleport", "teleport": { "anchor": "self", "offset": -1500 } },
    "2SP": { "block": "anti_air", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 140 }], "damage": 100, "hitstun": 20, "blockstun": 12, "guard": "mid", "knockdown": "hard", "pushback": 300, "juggle": 2, "invuln": { "kind": "air", "frames": 8 }, "antiAir": { "rise": 900 } },
    "super": { "block": "projectile", "attackParts": [], "damage": 200, "hitstun": 28, "blockstun": 18, "guard": "mid", "knockdown": "hard", "pushback": 500, "juggle": 2, "projectile": { "speed": 80, "radius": 220, "lifetime": 120, "hits": 3, "from": "hand_R_tip" } }
  }
}
```

- [ ] **Step 2: 写 `build.py`**

```python
# 灯笼术士：深蓝长袍、宽檐纸帽，右手提一盏暖黄灯笼，袍摆垂到膝下。
# 打法（控距型陪练）：灯火弹远程牵制，对手跳进就升灯对空，被逼近就向后瞬移拉开。
S = kit.STANCE
W = kit.pose_with

ROBE = kit.material('robe', color=(0.10, 0.16, 0.35), roughness=0.8)
TRIM = kit.material('trim', color=(0.80, 0.70, 0.35), metallic=0.6, roughness=0.4)
SKIN = kit.material('skin', color=(0.85, 0.72, 0.60), roughness=0.7)
LAMP = kit.material('lamp', color=(1.0, 0.75, 0.30), emissive=(1.0, 0.65, 0.2), emissive_strength=5.0)

# 外形
kit.add_part('pelvis', 'lathe', None, profile=[(0.0, -0.40), (0.24, -0.40), (0.19, 0.12), (0.0, 0.14)], segments=8, material=ROBE)
kit.add_part('spine', 'cylinder', (0.13, 0.24), offset=(0, 0, 0.10), material=ROBE)
kit.add_part('chest', 'box', (0.30, 0.30, 0.28), offset=(0, 0, 0.10), material=ROBE)
kit.add_part('chest', 'box', (0.04, 0.32, 0.26), offset=(0.15, 0, 0.10), material=TRIM)
kit.add_part('neck', 'cylinder', (0.05, 0.10), offset=(0, 0, 0.05), material=SKIN)
kit.add_part('head', 'sphere', (0.10, 0.09, 0.11), offset=(0, 0, 0.10), material=SKIN)
kit.add_part('head', 'cone', (0.24, 0.10), offset=(0, 0, 0.21), material=TRIM)
for side in ('L', 'R'):
    kit.add_part('upperArm_' + side, 'cone', (0.08, 0.28), offset=(0, 0, -0.15), rotation=(180, 0, 0), material=ROBE)
    kit.add_part('foreArm_' + side, 'cone', (0.10, 0.26), offset=(0, 0, -0.13), rotation=(180, 0, 0), material=ROBE)
    kit.add_part('hand_' + side, 'box', (0.07, 0.05, 0.08), offset=(0, 0, -0.05), material=SKIN)
    kit.add_part('thigh_' + side, 'capsule', (0.06, 0.30), offset=(0, 0, -0.21), material=ROBE)
    kit.add_part('shin_' + side, 'cylinder', (0.05, 0.40), offset=(0, 0, -0.21), material=ROBE)
    kit.add_part('foot_' + side, 'box', (0.17, 0.08, 0.05), offset=(0.07, 0, -0.06), material=TRIM)
kit.add_part('hand_R', 'sphere', (0.08, 0.08, 0.10), offset=(0, 0, -0.16), material=LAMP)

# 姿势
PULL = W(S, upperArm_R={'pitch': 10}, foreArm_R={'pitch': 120})
JAB = W(S, upperArm_R={'pitch': 90}, foreArm_R={'pitch': 0})
WIND_H = W(S, spine={'pitch': -10}, upperArm_R={'pitch': -40}, foreArm_R={'pitch': 90})
SWING = W(S, spine={'pitch': 15}, upperArm_R={'pitch': 80}, foreArm_R={'pitch': -10}, thigh_L={'pitch': 30}, shin_L={'pitch': -20})
CHAMBER = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': -90})
SWEEP = W(S, pelvis={'loc': (0, 0, -0.25)}, spine={'pitch': 10}, thigh_R={'pitch': 50}, shin_R={'pitch': 20},
          foot_R={'pitch': -20}, thigh_L={'pitch': 60}, shin_L={'pitch': -90})
TUCK = W(S, thigh_R={'pitch': 80}, shin_R={'pitch': -100}, thigh_L={'pitch': 60}, shin_L={'pitch': -100})
AIRKICK = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': 10}, thigh_L={'pitch': 40}, shin_L={'pitch': -100})
LAMP_BACK = W(S, spine={'pitch': -10}, upperArm_R={'pitch': -60}, foreArm_R={'pitch': 80})
LAMP_THROW = W(S, chest={'pitch': 12}, upperArm_R={'pitch': 75}, foreArm_R={'pitch': 0})
FADE = W(kit.CROUCH, spine={'pitch': 25}, upperArm_R={'pitch': 30}, upperArm_L={'pitch': 30})
PREP = W(S, pelvis={'loc': (0, 0, -0.15)}, thigh_L={'pitch': 45}, shin_L={'pitch': -80},
         thigh_R={'pitch': 30}, shin_R={'pitch': -70}, upperArm_R={'pitch': 20}, foreArm_R={'pitch': 60})
RISE = W(S, spine={'pitch': -5}, upperArm_R={'pitch': 160}, foreArm_R={'pitch': 0}, thigh_L={'pitch': 30}, shin_L={'pitch': -60})
GATHER = W(S, spine={'pitch': -15}, upperArm_R={'pitch': -70}, foreArm_R={'pitch': 100}, upperArm_L={'pitch': -40}, foreArm_L={'pitch': 90})
BLOOM = W(S, chest={'pitch': 15}, upperArm_R={'pitch': 85}, foreArm_R={'pitch': 0}, upperArm_L={'pitch': 85}, foreArm_L={'pitch': 0})

# 招式动作
kit.make_action('move_5L', 29, [(1, S), (5, PULL), (11, JAB), (13, JAB), (29, S)], active=(11, 13))
kit.make_action('move_5H', 44, [(1, S), (10, WIND_H), (17, SWING), (20, SWING), (44, S)], active=(17, 20))
kit.make_action('move_2L', 33, [(1, S), (8, CHAMBER), (13, SWEEP), (15, SWEEP), (33, S)], active=(13, 15))
kit.make_action('move_j.H', 35, [(1, S), (7, TUCK), (13, AIRKICK), (17, AIRKICK), (35, S)], active=(13, 17))
kit.make_action('move_5SP', 46, [(1, S), (11, LAMP_BACK), (19, LAMP_THROW), (20, LAMP_THROW), (46, S)], active=(19, 20), spawn=19)
kit.make_action('move_6SP', 21, [(1, S), (6, FADE), (7, FADE), (14, FADE), (21, S)], active=(7, 7))
kit.make_action('move_2SP', 52, [(1, S), (7, PREP), (15, RISE), (20, RISE), (52, S)], active=(15, 20))
kit.make_action('move_super', 60, [(1, S), (14, GATHER), (24, BLOOM), (25, BLOOM), (60, S)], active=(24, 25), spawn=24)
```

- [ ] **Step 3: 写 `manifest.json` 与 `DESIGN.md`**

`manifest.json`（旋钮 = `GENERIC_STYLES.zoner`）：

```json
{
  "specVersion": "0.3",
  "name": "灯笼术士",
  "color": "#1b2a5a",
  "strategy": {
    "aggression": { "value": 0.35, "min": 0, "max": 1, "description": "进攻欲望" },
    "range": { "value": 2600, "min": 600, "max": 3500, "description": "理想距离（u）" },
    "block": { "value": 0.75, "min": 0, "max": 1, "description": "看到对手出招时防御的概率" },
    "antiAir": { "value": 0.9, "min": 0, "max": 1, "description": "对空概率" },
    "zoning": { "value": 0.8, "min": 0, "max": 1, "description": "远程牵制频率" },
    "throwRate": { "value": 0.1, "min": 0, "max": 1, "description": "贴身投频率" },
    "jump": { "value": 0.01, "min": 0, "max": 0.2, "description": "跳入概率" }
  }
}
```

`DESIGN.md`：

```markdown
# 灯笼术士 spar-zoner（标准陪练·控距型）

- **形象**：深蓝长袍、宽檐纸帽，右手提一盏暖黄灯笼。
- **定位**：控距型陪练（spec §8.2），检验参赛角色的接近手段与对空。
- **预期打法**：
  - 保持约 2.6 m 距离，用 `5SP` 灯火弹牵制；
  - 对手跳进就用 `2SP` 升灯（前 8 帧对空中无敌）；
  - 被逼近时用 `6SP` 向后瞬移 1.5 m；
  - 能量满后用超必杀"千灯"（大半径、可命中 3 次的慢速光球）。
- **弱点**：近身普通技伤害低；瞬移出现后有 14 帧硬直；灯火弹收招 26 帧，被跳过来时很难受。
```

- [ ] **Step 4: 构建与调整**

Run: `pnpm fg build fighters/spar-zoner`
Expected: `✓ 构建通过`，预算 ≤ 1000。失败时按 Task 8 Step 4 的规则调整。

- [ ] **Step 5: 上场冒烟**

Run: `pnpm fight match fighters/spar-zoner fighters/brass-ram --seed 3`
Expected: 打完一场；超时、异常、非法都为 0；事实解说里能看到 `5SP`。

- [ ] **Step 6: 提交**

```bash
git add fighters/spar-zoner
git commit -m "feat(fighters): spar-zoner (Lantern Sage) standard sparring partner with backward teleport

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: 陪练角色·防反型 `spar-counter`（竹影）

**Files:**
- Create: `fighters/spar-counter/build.py`、`moves.json`、`manifest.json`、`DESIGN.md`

**Interfaces:** 同 Task 8；清单旋钮 = `GENERIC_STYLES.counter`。

| 槽 | 积木 | 前摇 / 生效 / 收招 | 动作长度 | active |
|---|---|---|---|---|
| 5L | strike | 11 / 3 / 16 | 30 | 12–14 |
| 5H | strike | 15 / 4 / 23 | 42 | 16–19 |
| 2L | strike | 12 / 3 / 18 | 33 | 13–15 |
| j.H | strike | 11 / 5 / 18 | 34 | 12–16 |
| 5SP | counter（窗口 2–10） | 15 / 4 / 25 | 44 | 16–19 |
| 6SP | teleport（对手身后 900） | 10 / 1 / 14 | 25 | 11–11 |
| 2SP | anti_air | 14 / 6 / 32 | 52 | 15–20 |
| super | command_grab（280，1000 u） | 20 / 3 / 34 | 57 | 21–23 |

- [ ] **Step 1: 写 `moves.json`**

```json
{
  "specVersion": "0.3",
  "moves": {
    "5L": { "block": "strike", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 90 }], "damage": 40, "hitstun": 16, "blockstun": 12, "guard": "mid", "knockdown": "none", "pushback": 300, "juggle": 1, "cancel": ["special"] },
    "5H": { "block": "strike", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 110 }], "damage": 100, "hitstun": 22, "blockstun": 16, "guard": "mid", "knockdown": "none", "pushback": 450, "juggle": 1 },
    "2L": { "block": "strike", "attackParts": [{ "from": "shin_R", "to": "foot_R_tip", "radius": 90 }], "damage": 30, "hitstun": 15, "blockstun": 11, "guard": "low", "knockdown": "none", "pushback": 300, "juggle": 1 },
    "j.H": { "block": "strike", "attackParts": [{ "from": "thigh_R", "to": "shin_R", "radius": 130 }], "damage": 80, "hitstun": 18, "blockstun": 14, "guard": "high", "knockdown": "none", "pushback": 300, "juggle": 1 },
    "5SP": { "block": "counter", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 130 }], "damage": 120, "hitstun": 24, "blockstun": 14, "guard": "mid", "knockdown": "soft", "pushback": 450, "juggle": 1, "counter": { "from": 2, "to": 10 } },
    "6SP": { "block": "teleport", "teleport": { "anchor": "opponent", "offset": 900 } },
    "2SP": { "block": "anti_air", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 140 }], "damage": 100, "hitstun": 20, "blockstun": 12, "guard": "mid", "knockdown": "hard", "pushback": 300, "juggle": 2, "invuln": { "kind": "air", "frames": 8 }, "antiAir": { "rise": 900 } },
    "super": { "block": "command_grab", "damage": 280, "grab": { "range": 1000 } }
  }
}
```

- [ ] **Step 2: 写 `build.py`**

```python
# 竹影：清瘦的竹编斗篷剑客，墨绿竹甲，背负一束竹简，头戴竹笠。
# 打法（防反型陪练）：等对手出手，用"竹影当身"接住后反击；对手不出手就瞬移到身后。
S = kit.STANCE
W = kit.pose_with

BAMBOO = kit.material('bamboo', color=(0.42, 0.55, 0.25), roughness=0.7)
DEEP = kit.material('deep', color=(0.14, 0.24, 0.12), roughness=0.8)
STRAW = kit.material('straw', color=(0.78, 0.68, 0.42), roughness=0.9)
SKIN = kit.material('skin', color=(0.80, 0.68, 0.56), roughness=0.7)

# 外形
kit.add_part('pelvis', 'box', (0.26, 0.24, 0.18), offset=(0, 0, 0.04), material=DEEP)
kit.add_part('spine', 'cylinder', (0.11, 0.22), offset=(0, 0, 0.10), material=DEEP)
kit.add_part('chest', 'box', (0.28, 0.30, 0.28), offset=(0, 0, 0.10), material=BAMBOO)
kit.add_part('chest', 'lathe', None, profile=[(0.0, 0.10), (0.30, -0.25), (0.26, -0.30), (0.0, 0.02)], segments=8, material=STRAW)
kit.add_part('chest', 'cylinder', (0.05, 0.55), offset=(-0.16, 0.08, 0.12), rotation=(0, 20, 0), material=BAMBOO)
kit.add_part('neck', 'cylinder', (0.045, 0.10), offset=(0, 0, 0.05), material=SKIN)
kit.add_part('head', 'sphere', (0.09, 0.09, 0.11), offset=(0, 0, 0.10), material=SKIN)
kit.add_part('head', 'cone', (0.22, 0.09), offset=(0, 0, 0.20), material=STRAW)
for side in ('L', 'R'):
    kit.add_part('upperArm_' + side, 'capsule', (0.045, 0.24), offset=(0, 0, -0.15), material=BAMBOO)
    kit.add_part('foreArm_' + side, 'cylinder', (0.05, 0.26), offset=(0, 0, -0.13), material=DEEP)
    kit.add_part('hand_' + side, 'box', (0.07, 0.05, 0.08), offset=(0, 0, -0.05), material=SKIN)
    kit.add_part('thigh_' + side, 'capsule', (0.06, 0.32), offset=(0, 0, -0.21), material=DEEP)
    kit.add_part('shin_' + side, 'cylinder', (0.05, 0.40), offset=(0, 0, -0.21), material=BAMBOO)
    kit.add_part('foot_' + side, 'box', (0.17, 0.07, 0.04), offset=(0.07, 0, -0.06), material=STRAW)

# 姿势
PULL = W(S, upperArm_R={'pitch': 10}, foreArm_R={'pitch': 120})
JAB = W(S, upperArm_R={'pitch': 90}, foreArm_R={'pitch': 0})
WIND_H = W(S, spine={'pitch': -10}, upperArm_R={'pitch': -35}, foreArm_R={'pitch': 100})
CUT = W(S, spine={'pitch': 15}, chest={'pitch': 10}, upperArm_R={'pitch': 70}, foreArm_R={'pitch': -5},
        thigh_L={'pitch': 35}, shin_L={'pitch': -20})
CHAMBER = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': -90})
SWEEP = W(S, pelvis={'loc': (0, 0, -0.25)}, spine={'pitch': 10}, thigh_R={'pitch': 50}, shin_R={'pitch': 20},
          foot_R={'pitch': -20}, thigh_L={'pitch': 60}, shin_L={'pitch': -90})
KNEE = W(S, thigh_R={'pitch': 95}, shin_R={'pitch': -100}, thigh_L={'pitch': 30}, shin_L={'pitch': -60})
GUARD = W(S, spine={'pitch': -5}, upperArm_R={'pitch': 60}, foreArm_R={'pitch': 100}, upperArm_L={'pitch': 50}, foreArm_L={'pitch': 110})
RIPOSTE = W(S, spine={'pitch': 20}, chest={'pitch': 10}, upperArm_R={'pitch': 85}, foreArm_R={'pitch': 0},
            thigh_L={'pitch': 40}, shin_L={'pitch': -25})
VANISH = W(kit.CROUCH, spine={'pitch': 35}, upperArm_R={'pitch': -30}, upperArm_L={'pitch': -30})
PREP = W(S, pelvis={'loc': (0, 0, -0.15)}, thigh_L={'pitch': 45}, shin_L={'pitch': -80},
         thigh_R={'pitch': 30}, shin_R={'pitch': -70}, upperArm_R={'pitch': 20}, foreArm_R={'pitch': 60})
RISE = W(S, spine={'pitch': -5}, upperArm_R={'pitch': 160}, foreArm_R={'pitch': 0}, thigh_L={'pitch': 30}, shin_L={'pitch': -60})
REACH = W(S, spine={'pitch': 25}, upperArm_R={'pitch': 80}, foreArm_R={'pitch': 10}, upperArm_L={'pitch': 80}, foreArm_L={'pitch': 10})
BIND = W(S, spine={'pitch': -15}, upperArm_R={'pitch': 120}, foreArm_R={'pitch': 60}, upperArm_L={'pitch': 120}, foreArm_L={'pitch': 60})

# 招式动作
kit.make_action('move_5L', 30, [(1, S), (5, PULL), (12, JAB), (14, JAB), (30, S)], active=(12, 14))
kit.make_action('move_5H', 42, [(1, S), (9, WIND_H), (16, CUT), (19, CUT), (42, S)], active=(16, 19))
kit.make_action('move_2L', 33, [(1, S), (8, CHAMBER), (13, SWEEP), (15, SWEEP), (33, S)], active=(13, 15))
kit.make_action('move_j.H', 34, [(1, S), (6, KNEE), (12, KNEE), (16, KNEE), (34, S)], active=(12, 16))
kit.make_action('move_5SP', 44, [(1, S), (3, GUARD), (15, GUARD), (16, RIPOSTE), (19, RIPOSTE), (44, S)], active=(16, 19))
kit.make_action('move_6SP', 25, [(1, S), (8, VANISH), (11, VANISH), (18, VANISH), (25, S)], active=(11, 11))
kit.make_action('move_2SP', 52, [(1, S), (7, PREP), (15, RISE), (20, RISE), (52, S)], active=(15, 20))
kit.make_action('move_super', 57, [(1, S), (12, REACH), (21, REACH), (23, BIND), (45, BIND), (57, S)], active=(21, 23))
```

- [ ] **Step 3: 写 `manifest.json` 与 `DESIGN.md`**

`manifest.json`（旋钮 = `GENERIC_STYLES.counter`）：

```json
{
  "specVersion": "0.3",
  "name": "竹影",
  "color": "#4b6b2a",
  "strategy": {
    "aggression": { "value": 0.25, "min": 0, "max": 1, "description": "进攻欲望" },
    "range": { "value": 1300, "min": 600, "max": 3500, "description": "理想距离（u）" },
    "block": { "value": 0.9, "min": 0, "max": 1, "description": "看到对手出招时防御（或当身）的概率" },
    "antiAir": { "value": 0.9, "min": 0, "max": 1, "description": "对空概率" },
    "zoning": { "value": 0.2, "min": 0, "max": 1, "description": "远程牵制频率" },
    "throwRate": { "value": 0.15, "min": 0, "max": 1, "description": "贴身投与指令投频率" },
    "jump": { "value": 0.01, "min": 0, "max": 0.2, "description": "跳入概率" }
  }
}
```

`DESIGN.md`：

```markdown
# 竹影 spar-counter（标准陪练·防反型）

- **形象**：清瘦的竹编斗篷剑客，墨绿竹甲，背负竹简，头戴竹笠。
- **定位**：防反型陪练（spec §8.2），检验参赛角色会不会无脑出招、懂不懂用投技破防守。
- **预期打法**：
  - 中距离等待，看到对手出招就用 `5SP` 竹影当身（第 2–10 帧接住近身打击后反击）；
  - 对手龟缩时用 `6SP` 瞬移到对手身后 0.9 m 制造择；
  - 对手跳进就用 `2SP` 对空；
  - 能量满后用超必杀"竹缚"（1 m 距离的指令投，伤害 280）。
- **弱点**：当身不接飞行道具和投技；当身落空收招 25 帧；进攻手段少。
```

- [ ] **Step 4: 构建与调整**

Run: `pnpm fg build fighters/spar-counter`
Expected: `✓ 构建通过`，预算 ≤ 1000。失败时按 Task 8 Step 4 的规则调整。

注意：当身窗口 `to = 10` 要求前摇 ≥ 10。如果调整后前摇变了，窗口不必改；但如果前摇被压到 10 以下（不应该发生），要同步缩短窗口。

- [ ] **Step 5: 上场冒烟**

Run: `pnpm fight match fighters/spar-counter fighters/spar-pressure --seed 3`
Expected: 打完一场；双方超时、异常、非法都为 0。

- [ ] **Step 6: 提交**

```bash
git add fighters/spar-counter
git commit -m "feat(fighters): spar-counter (Bamboo Shade) standard sparring partner with counter, cross-up teleport and command-grab super

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: 集成测试、批量验收与全量回归

**Files:**
- Modify: `packages/bake/test/integration/fighters.test.ts`、`packages/harness/README.md`

- [ ] **Step 1: 集成测试加入 3 个陪练**

`packages/bake/test/integration/fighters.test.ts`：

```ts
export const FIGHTERS = ['paper-crane', 'brass-ram', 'spar-pressure', 'spar-zoner', 'spar-counter'];
```

Run: `pnpm test:blender`
Expected: 5 个角色都通过"构建通过、自制外形、两次构建帧表一致（±1 u）、能上场对战"；其余 Blender 集成测试不变。

- [ ] **Step 2: 批量验收**

Run: `pnpm fight batch fighters/paper-crane fighters/brass-ram fighters/spar-pressure fighters/spar-zoner fighters/spar-counter --repeats 6 --startX 1500,2500 --workers 4 --seed 1 --out runs/p1b`

（PowerShell 下带逗号的参数要加引号：`--startX '1500,2500'`。）

Expected:
- 5 × 4 × 2 × 6 = **240 场**；出错 0，AI 超时、异常、非法输出都为 0，退出码 0；
- 记下排名表。

抽查回放：

Run: `pnpm fight verify runs/p1b/matches/120.json`
Expected: `✓ 回放一致`。

- [ ] **Step 3: 新积木在真实角色上确实被用到**

Run: `pnpm fight match fighters/spar-counter fighters/spar-pressure --seed 11`
Expected: 输出的事实解说或统计里，`spar-counter` 的 `5SP`（当身）或 `6SP`（瞬移）、`spar-pressure` 的 `2SP`（指令投）或 `5SP`（增益）至少各出现一次。

若单个种子没覆盖到，换 `--seed 12`、`--seed 13` 再看；三个种子都没有，就回到 Task 7 检查通用 AI 的触发条件。

- [ ] **Step 4: README**

在 `packages/harness/README.md` 末尾追加：

```markdown
## 标准陪练（P1b）

`fighters/spar-pressure`（铁犀，压制型）、`fighters/spar-zoner`（灯笼术士，控距型）、`fighters/spar-counter`（竹影，防反型）。
它们没有 `brain.js`，由通用 AI 驱动，风格写在各自 `manifest.json` 的策略旋钮里（AI 名显示为 `generic:manifest`）。

## P1b 批量验收记录

（Step 2 跑完后填：日期、场数、用时、出错与超时计数、排名表。）
```

把 Step 2 的实际结果填进去。

- [ ] **Step 5: 全量回归**

Run: `pnpm test && pnpm typecheck && pnpm test:blender`
Expected: 全部 PASS；sim 金样快照没有被更新过（`git diff --stat packages/sim/test/__snapshots__` 为空）。

- [ ] **Step 6: 提交**

```bash
git add packages/bake/test/integration/fighters.test.ts packages/harness/README.md
git commit -m "test(fighters): sparring partners in Blender integration; P1b batch acceptance record

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 7: 确认工作区干净**

Run: `git status --short`
Expected: 只剩别的会话写的 `docs/project-memory/` 改动；`runs/`、`fighters/*/out/` 已被忽略。
