# S3 跳跃与控制距离 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 rules-0.6 里加入中跳和“收招中被打算 counter”，实现 bal-3（飞行道具计价、对空计价、高度与上升限值），把跳跃轨迹、逐帧攻击范围和飞行道具躲避方式算好交给 AI，并加上打法多样性的遥测指标，最后用探针 AI 和旧 AI 回测验证。

**Architecture:** 规则改动全部用 `isV6` 隔离，rules-0.5 逐帧不变；新状态只在非默认值时进入哈希。bal-3 注册但不设为生效版本（切换留到 S3 发布）。AI 沙箱不能 import，所以新数据在 `gameInfo()` 里预先算好放进 `GameInfo` / `MoveInfo`。打法指标放进对局遥测，`pnpm eval spacing` 输出新列。

**Tech Stack:** TypeScript、Vitest、pnpm monorepo（`@arena/sim`、`@arena/spec`、`@arena/ai-runtime`、`@arena/harness`、`@arena/eval`）。

**Spec:** [docs/specs/2026-12-08-s3-jump-spacing-design.md](../../specs/2026-12-08-s3-jump-spacing-design.md)；bal-3 飞行道具计价部分来自 [docs/specs/2026-12-08-s3-bal3-projectile-cost-design.md](../../specs/2026-12-08-s3-bal3-projectile-cost-design.md)。

## 执行结果（2026-12-08）

Task 1 的前摇松开方案是首轮候选。旧 AI 回测有四件作品超过误触停止线，最高 5.63 次/分。按 Task 7 预定分支改为起跳时按上方向并在同一有效帧新按 L，再用同一赛程复测。最终 1,632 场误触归零。下方原方案保留作 r06e 的复现参考，最终输入见设计 §3a。[第五轮记录](../../balance/2026-12-05-s3-backtest.md#第五轮中跳与收招-counter2026-12-08)

## Global Constraints

- rules-0.5 必须逐帧不变：`packages/sim/test/replay-compat.test.ts`、`determinism.test.ts` 的快照不许更新。
- 新的 Fighter 状态只在非默认值时进入 `hashWorld`（沿用 `7xxx` 标记的写法），编号用 7106 起。
- 中跳初值：`R06.hop.vy = 98`（大跳仍是 `RULES.jumpVy = 140`）。
- bal-3 初值：`projHitW 0`、多段伤害按 `hits × damage`、`projRadiusW 150`（100 以下免费）、`aaW 60`、`aaTopFree 2200`、`aaTopW 100`、限值 `antiAirMaxRise 1000`、`projectileMaxBottom 1600`。
- `ACTIVE_BALANCE` 保持 `BAL_2`，本计划不切换。
- 参赛模型可见的规格文字（v0.3 规格 §3、§5、§6）不在本计划修改，留到提示词冻结；`packages/ai-runtime/src/types.ts` 的类型和注释会被原样展示给模型，注释用中文写清楚。
- 注释、提交说明用中文；文件 LF 换行；`git add` 只加具体文件；不 push。
- 在工作树 `E:/fightinggame-s3jump`（分支 `feat/s3-jump-spacing`，从 main 拉出）里做，首次进入先 `pnpm install --frozen-lockfile`。
- 单个测试文件从仓库根运行：`pnpm exec vitest run <路径>`。

## Review Focus

1. 被打断的起跳：前摇中被打进硬直，`hop` 标记不能残留到下一次跳（Task 1 测试“前摇被打断后再跳是大跳”）。
2. 旧回放：rules-0.5 下在前摇里松开方向，仍然是大跳，哈希不变（Task 1 测试）。
3. 体型不同：`evade` 要按**对手**的体型算，矮个子蹲下更容易躲（Task 4 测试“矮体型蹲下能躲”）。
4. 旧对局记录没有新遥测字段：`spacingReport` 读到旧记录时新列按 0 计，不报错（Task 5 测试）。
5. 对空技的攻击圆在上升途中：`zone` 必须和模拟器里实际判定位置一致，而不是静态圆（Task 4 测试用真实模拟逐帧对照）。

---

### Task 1: 中跳（rules-0.6）

**Files:**
- Modify: `packages/sim/src/rules06.ts`（`R06` 加 `hop`）
- Modify: `packages/sim/src/types.ts`（`Fighter` 加 `hop`）
- Modify: `packages/sim/src/world.ts:15,25`（初值与重置）
- Modify: `packages/sim/src/act.ts:76-79`（进入前摇时清标记）
- Modify: `packages/sim/src/tick.ts:39-46`（前摇判定与起跳速度）
- Modify: `packages/sim/src/motion.ts:43-44`（落地清标记）
- Modify: `packages/sim/src/hash.ts`（非默认值入哈希）
- Test: `packages/sim/test/rules06-hop.test.ts`

**Interfaces:**
- Produces: `R06.hop.vy: number`（98）；`Fighter.hop: boolean`（本次跳跃是中跳；进入前摇时置 false，落地时置 false）。Task 4、Task 5 读取。

- [x] **Step 1: 写失败测试**

```ts
// packages/sim/test/rules06-hop.test.ts
import { describe, it, expect } from 'vitest';
import { IN, N, duel, duel6, run } from './helpers';
import { hashWorld } from '../src/hash';
import { R06 } from '../src/rules06';
import { RULES } from '../src/rules';
import type { World } from '../src/types';

/** 第 1 帧按 first 起跳，之后 4 帧（前摇）按 rest；返回离地帧数与脚底最高点 */
function jump(w: World, first: number, rest: number) {
  run(w, 1, IN(first));
  run(w, RULES.prejump, IN(rest));
  const f = w.fighters[0];
  let air = 0, peak = 0;
  while (f.air) { air++; peak = Math.max(peak, f.y); run(w, 1, N); }
  return { air, peak };
}

describe('rules-0.6 中跳', () => {
  it('前摇里松开上方向：中跳，起跳速度 R06.hop.vy', () => {
    const w = duel6(1500);
    run(w, 1, IN(9));
    run(w, RULES.prejump, IN(6));
    const f = w.fighters[0];
    expect(f.mode).toBe('air');
    expect(f.hop).toBe(true);
    expect(f.y).toBe(R06.hop.vy);
    expect(f.vy).toBe(R06.hop.vy - RULES.gravity);
  });
  it('中跳 28 帧离地、最高 735；按住不放是大跳 40 帧、最高 1470', () => {
    expect(jump(duel6(1500), 9, 6)).toMatchObject({ air: 28, peak: 735 });
    expect(jump(duel6(1500), 9, 9)).toMatchObject({ air: 40, peak: 1470 });
  });
  it('落地后标记清零，哈希回到没有中跳时的形式', () => {
    const w = duel6(1500);
    jump(w, 9, 6);
    expect(w.fighters[0].hop).toBe(false);
  });
  it('前摇被打断后再跳是大跳', () => {
    const w = duel6(1500);
    run(w, 1, IN(9));
    run(w, 1, IN(6));
    expect(w.fighters[0].hop).toBe(true);
    Object.assign(w.fighters[0], { mode: 'stand', t: 0 }); // 模拟前摇被打断后回到中立
    expect(jump(w, 9, 9)).toMatchObject({ air: 40, peak: 1470 });
  });
  it('rules-0.5：前摇里松开仍是大跳，hop 始终为 false', () => {
    const w = duel(1500);
    run(w, 1, IN(9));
    run(w, RULES.prejump, IN(6));
    expect(w.fighters[0].hop).toBe(false);
    expect(w.fighters[0].y).toBe(RULES.jumpVy);
  });
  it('hop 只在为 true 时改变哈希', () => {
    const w = duel6(1500);
    const h0 = hashWorld(w);
    w.fighters[0].hop = false;
    expect(hashWorld(w)).toBe(h0);
    w.fighters[0].hop = true;
    expect(hashWorld(w)).not.toBe(h0);
  });
});
```

- [x] **Step 2: 运行测试，确认失败**

Run: `pnpm exec vitest run packages/sim/test/rules06-hop.test.ts`
Expected: FAIL（`R06.hop` 未定义、`f.hop` 为 undefined）

- [x] **Step 3: 实现**

`packages/sim/src/rules06.ts` 的 `R06` 里加一行（放在 `pushblock` 之后）：

```ts
  /** 中跳：起跳前摇里松开上方向；只改起跳速度，水平速度和重力同大跳 */
  hop: { vy: 98 },
```

`packages/sim/src/types.ts` 的 `Fighter` 里，`rollDir` 之后加：

```ts
  /** rules-0.6：本次跳跃是中跳（前摇里松开了上方向）；进入前摇和落地时清零 */
  hop: boolean;
```

`packages/sim/src/world.ts`：第 15 行的初值里加 `hop: false`（写在 `rollDir: 0,` 之后）；第 25 行的重置里加 `f.hop = false;`。

`packages/sim/src/act.ts` 的 `moveByStick`：

```ts
  if (s.dir >= 7) {
    setMode(f, 'prejump');
    f.airDir = s.dir === 7 ? -1 : s.dir === 9 ? 1 : 0;
    f.hop = false;
    return;
  }
```

`packages/sim/src/tick.ts` 的 `case 'prejump'`：

```ts
    case 'prejump':
      // rules-0.6：前摇里任何一帧没按住上方向，就是中跳
      if (isV6(f) && f.inp.dir < 7) f.hop = true;
      if (f.t >= RULES.prejump) {
        setMode(f, 'air');
        f.air = true;
        f.airAtk = false;
        f.vy = f.hop ? R06.hop.vy : RULES.jumpVy;
        f.vx = f.airDir * f.facing * RULES.jumpVx;
      }
      break;
```

`packages/sim/src/motion.ts` 的 `land`：

```ts
export function land(f: Fighter): void {
  f.y = 0; f.vy = 0; f.vx = 0; f.air = false; f.hop = false;
```

`packages/sim/src/hash.ts`，在 `if (f.rollDir) ...` 之后：

```ts
    if (f.hop) ints.push(7106);
```

如果 `tick.ts` 还没有 import `isV6` / `R06`，从 `./rules06` 补上。

- [x] **Step 4: 运行测试与 sim 全部测试**

Run: `pnpm exec vitest run packages/sim`
Expected: 全部 PASS，快照无变化（不许用 `-u`）

- [x] **Step 5: 提交**

```bash
git add packages/sim/src/rules06.ts packages/sim/src/types.ts packages/sim/src/world.ts packages/sim/src/act.ts packages/sim/src/tick.ts packages/sim/src/motion.ts packages/sim/src/hash.ts packages/sim/test/rules06-hop.test.ts
git commit -m "feat(sim): rules-0.6 中跳（前摇里松开上方向）"
```

---

### Task 2: 收招中被打算 counter（rules-0.6）

**Files:**
- Modify: `packages/sim/src/combat.ts:88-96`（快照加 `inRecovery`）、`:191`（counter 判定）
- Test: `packages/sim/test/rules06-counter.test.ts`

**Interfaces:**
- Produces: `hit` 事件的 `counter` 在 rules-0.6 下对“收招中被打”也为 true。Task 5 用它统计挥空反击。

- [x] **Step 1: 写失败测试**

```ts
// packages/sim/test/rules06-counter.test.ts
import { describe, it, expect } from 'vitest';
import { DUMMY_MOVES, makeTestFighter } from '@arena/spec/testing';
import { IN, N, duel, duel6, run } from './helpers';
import type { SimEvent, World } from '../src/types';

// P1 的 5L 加长到 1450，能在 P2 的 5H（射程 1000）够不到的距离上打到 P2
const L5 = DUMMY_MOVES['5L'];
const longPoke = makeTestFighter('p1', { '5L': { def: L5.def, geo: { ...L5.geo, reach: 1450 } } });

/** P2 在 1400 的距离上挥空 5H；P1 等它进入收招再出 5L，返回第一次命中事件 */
function whiffPunish(mk: typeof duel): Extract<SimEvent, { type: 'hit' }> {
  const w: World = mk(700, longPoke);
  const H = w.fighters[1].def.moves['5H']!;
  const L = w.fighters[0].def.moves['5L']!;
  // 前提：P1 的 5L 来得及在 P2 收招结束前打到
  expect(L.startup + 1).toBeLessThan(H.recovery);
  run(w, 1, N, IN(5, 'H'));
  for (let k = 0; k < 200; k++) {
    const p2 = w.fighters[1];
    const inRecovery = p2.mode === 'attack' && p2.mf > H.startup + H.active;
    run(w, 1, inRecovery && w.fighters[0].mode !== 'attack' ? IN(5, 'L') : N, N);
    const hit = w.events.find((e): e is Extract<SimEvent, { type: 'hit' }> => e.type === 'hit');
    if (hit) return hit;
  }
  throw new Error('没有打中');
}

describe('rules-0.6 挥空反击', () => {
  it('收招中被打：0.6 算 counter，0.5 不算', () => {
    expect(whiffPunish(duel6).counter).toBe(true);
    expect(whiffPunish(duel).counter).toBe(false);
  });
});
```

- [x] **Step 2: 运行测试，确认失败**

Run: `pnpm exec vitest run packages/sim/test/rules06-counter.test.ts`
Expected: FAIL（0.6 下 `counter` 为 false）

- [x] **Step 3: 实现**

`packages/sim/src/combat.ts`：

```ts
interface Snap { mode: Mode; y: number; air: boolean; crouch: boolean; stance: Stance; inStartup: boolean; inRecovery: boolean }
function snap(f: Fighter): Snap {
  const m = moveOf(f);
  return {
    mode: f.mode, y: f.y, air: f.air,
    crouch: f.mode === 'crouch' || f.crouching,
    stance: blockStance(f),
    inStartup: (f.mode === 'attack' && !!m && f.mf <= m.startup) || (f.mode === 'throw' && f.mf <= RULES.throw.startup),
    inRecovery: f.mode === 'attack' && !!m && f.mf > m.startup + m.active,
  };
}
```

`applyStrike` 里：

```ts
  // rules-0.6：收招中被打也算 counter，奖励看准挥空再反击
  const counter = sd.inStartup || (isV6(D) && sd.inRecovery);
```

`isV6` 若未 import，从 `./rules06` 补上。

- [x] **Step 4: 运行 sim 全部测试**

Run: `pnpm exec vitest run packages/sim`
Expected: 全部 PASS，快照无变化

- [x] **Step 5: 提交**

```bash
git add packages/sim/src/combat.ts packages/sim/test/rules06-counter.test.ts
git commit -m "feat(sim): rules-0.6 收招中被打算 counter"
```

---

### Task 3: bal-3（飞行道具计价、对空计价、限值）

**Files:**
- Modify: `packages/spec/src/balance.ts`（`Limits`、`CostCoeffs`、`BAL_0.cost`、新增 `BAL_3`、`BALANCES`、`strikeCost`）
- Modify: `packages/spec/src/validate.ts`（两条限值）
- Modify: `packages/spec/test/balance-params.test.ts:11`（注册表多了 bal-3）
- Test: `packages/spec/test/bal3.test.ts`

**Interfaces:**
- Produces: `BAL_3: BalanceParams`，`BALANCES['bal-3']`。`ACTIVE_BALANCE` 仍为 `BAL_2`。
- `Limits` 新增可选字段 `antiAirMaxRise?: number`、`projectileMaxBottom?: number`。
- `CostCoeffs` 新增 `projDmgByHits`、`projRadiusW`、`projRadiusFree`、`aaTopFree`、`aaTopW`（都是 number）。

- [x] **Step 1: 写失败测试**

```ts
// packages/spec/test/bal3.test.ts
import { describe, it, expect } from 'vitest';
import { BAL_2, BAL_3, BALANCES, moveCost } from '../src/balance';
import { validateFighter } from '../src/validate';
import { bakeFor, DUMMY_MOVES, makeTestPack, type MoveSrc } from '../src/testing';
import type { Slot } from '../src/slots';

const cost = (slot: Slot, src: MoveSrc, bal = BAL_3) => moveCost(slot, src.def, bakeFor(slot, src.def, src.geo, bal), bal);
const delta = (slot: Slot, src: MoveSrc) => cost(slot, src, BAL_3) - cost(slot, src, BAL_2);

describe('bal-3', () => {
  it('注册但不生效', () => {
    expect(BALANCES['bal-3']).toBe(BAL_3);
    expect(BAL_3.version).toBe('bal-3');
  });
  it('单段火球只多半径费：半径 150 → ⌊50 × 0.15⌋ = 7', () => {
    expect(delta('5SP', DUMMY_MOVES['5SP'])).toBe(7);
  });
  it('5 段火球按 hits × damage 计伤害，段数不再另收费', () => {
    const p = DUMMY_MOVES['5SP'];
    const multi: MoveSrc = { def: { ...p.def, projectile: { ...p.def.projectile!, hits: 5 } }, geo: p.geo };
    // bal-2：⌊60×0.5⌋ + 10×4 = 70；bal-3：⌊300×0.5⌋ + 7 = 157
    expect(delta('5SP', multi)).toBe(87);
  });
  it('对空：上升 800 从 8 点变 48 点，覆盖顶边 1850 + 800 超出 2200 的 450 收 45 点', () => {
    expect(delta('2SP', DUMMY_MOVES['2SP'])).toBe(85);
  });
  it('普通技成本不变', () => {
    for (const s of ['5L', '5H', '2L', 'j.H', '6SP', 'super'] as const) expect(delta(s, DUMMY_MOVES[s]), s).toBe(0);
  });
  it('限值：对空上升 > 1000、飞行道具下沿 > 1600 在 bal-3 报错，bal-2 不报', () => {
    const aa = DUMMY_MOVES['2SP'];
    const pr = DUMMY_MOVES['5SP'];
    const over = {
      '2SP': { def: { ...aa.def, antiAir: { rise: 1200 } }, geo: aa.geo },
      '5SP': { def: pr.def, geo: { ...pr.geo, spawn: { x: 600, y: 1800 } } },
    };
    const paths = (bal: typeof BAL_3) => {
      const { moves, frames } = makeTestPack(over, bal);
      return validateFighter(moves, frames, bal).errors.map(e => e.path);
    };
    const p3 = paths(BAL_3);
    expect(p3.some(p => p.includes('antiAir.rise'))).toBe(true);
    expect(p3.some(p => p.includes('spawn.y'))).toBe(true);
    const p2 = paths(BAL_2);
    expect(p2.some(p => p.includes('antiAir.rise'))).toBe(false);
    expect(p2.some(p => p.includes('spawn.y'))).toBe(false);
  });
});
```

- [x] **Step 2: 运行测试，确认失败**

Run: `pnpm exec vitest run packages/spec/test/bal3.test.ts`
Expected: FAIL（`BAL_3` 未导出）

- [x] **Step 3: 实现**

`packages/spec/src/balance.ts`：

`Limits` 末尾加：

```ts
  /** bal-3：对空技上升高度上限（u）；旧版本没有 */
  antiAirMaxRise?: number;
  /** bal-3：飞行道具下沿（生成点 y − 半径）上限（u），保证能打到站立的标准体型；旧版本没有 */
  projectileMaxBottom?: number;
```

`CostCoeffs` 的飞行道具、对空那两行改为：

```ts
  projBase: number; projSpeedW: number; projLifeW: number; projHitW: number;
  /** 1 = 飞行道具伤害项按 hits × damage 计（bal-3）；0 = 只算一段 */
  projDmgByHits: number; projRadiusW: number; projRadiusFree: number;
  rushW: number; aaW: number; counterWinW: number; counterBase: number; cgrabBase: number;
  /** 对空覆盖顶边（攻击圆最高点 + 上升高度）超过 aaTopFree 的部分按 aaTopW 收费 */
  aaTopFree: number; aaTopW: number;
```

`BAL_0.cost` 里对应补上（旧版本成本不变）：

```ts
    projBase: 40, projSpeedW: 200, projLifeW: 100, projHitW: 10,
    projDmgByHits: 0, projRadiusW: 0, projRadiusFree: 100,
    rushW: 20, aaW: 10, counterWinW: 3, counterBase: 15, cgrabBase: 40,
    aaTopFree: 2200, aaTopW: 0,
```

在 `BAL_2` 之后新增，并注册：

```ts
/** bal-3（S3）：多段飞行道具按 hits × damage 计价、半径计费；对空按上升和覆盖高度计价；对空上升、飞行道具高度设上限。
 *  见 docs/specs/2026-12-08-s3-bal3-projectile-cost-design.md、docs/specs/2026-12-08-s3-jump-spacing-design.md §3c、§4 */
export const BAL_3: BalanceParams = {
  ...BAL_2,
  version: 'bal-3',
  limits: { ...BAL_2.limits, antiAirMaxRise: 1000, projectileMaxBottom: 1600 },
  cost: { ...BAL_2.cost, projHitW: 0, projDmgByHits: 1, projRadiusW: 150, aaW: 60, aaTopW: 100 },
};
export const BALANCES: Record<string, BalanceParams> = { 'bal-0': BAL_0, 'bal-2': BAL_2, 'bal-3': BAL_3 };
```

`strikeCost` 改为：

```ts
function strikeCost(slot: Slot, m: MoveDef, b: BakedMove, C: CostCoeffs): number {
  const dmgUnits = m.block === 'projectile' && C.projDmgByHits ? m.damage * m.projectile.hits : m.damage;
  let c = pm(dmgUnits, C.dmgW) + pm(b.lEff, C.lEffW) + pm(b.active, C.activeW);
  c += pm(Math.max(0, frameAdvantage(m.blockstun, b) + C.blockAdvOffset), C.blockAdvW);
  const hitAdv = m.knockdown === 'none' ? frameAdvantage(m.hitstun, b) : m.knockdown === 'soft' ? C.softAdv : C.hardAdv;
  c += pm(Math.max(0, hitAdv), C.hitAdvW);
  c += pm(Math.max(0, C.startupRef - b.startup), C.startupW);
  const air = slot === 'j.H';
  if (!air && m.guard === 'low') c += C.low;
  if (!air && m.guard === 'high') c += C.high;
  if (m.cancel?.includes('special')) c += C.cancelSpecial;
  if (m.cancel?.includes('super')) c += C.cancelSuper;
  if (m.invuln) c += m.invuln.kind === 'air' ? C.invAir : C.invAll;
  if (m.block === 'projectile') {
    const p = m.projectile;
    c += C.projBase + pm(p.speed, C.projSpeedW) + pm(p.lifetime, C.projLifeW) + C.projHitW * (p.hits - 1)
      + pm(Math.max(0, p.radius - C.projRadiusFree), C.projRadiusW);
  }
  if (m.block === 'rush') c += pm(m.rush.distance, C.rushW);
  if (m.block === 'anti_air') {
    const top = Math.max(0, ...b.hit.flat().map(x => x.y + x.r)) + m.antiAir.rise;
    c += pm(m.antiAir.rise, C.aaW) + pm(Math.max(0, top - C.aaTopFree), C.aaTopW);
  }
  if (m.block === 'counter') c += C.counterWinW * (m.counter.to - m.counter.from + 1) + C.counterBase;
  return c;
}
```

`packages/spec/src/validate.ts`：在 `if (m.block === 'anti_air' && m.cancel?.length) ...` 之后加：

```ts
  if (m.block === 'anti_air' && L.antiAirMaxRise !== undefined && m.antiAir.rise > L.antiAirMaxRise) {
    add(p('antiAir.rise'), m.antiAir.rise, `≤ ${L.antiAirMaxRise}`, '降低上升高度；覆盖越高越贵');
  }
```

在飞行道具分支 `if (projReach > L.maxLEff) ...` 之后加：

```ts
      if (L.projectileMaxBottom !== undefined && b.spawn.y - m.projectile.radius > L.projectileMaxBottom) {
        add(q('spawn.y'), b.spawn.y, `生成点 y − 弹体半径 ≤ ${L.projectileMaxBottom}（要能打到站立的对手）`, '把出手点放低');
      }
```

`packages/spec/test/balance-params.test.ts` 第 11 行改为：

```ts
    expect(Object.keys(BALANCES)).toEqual(['bal-0', 'bal-2', 'bal-3']);
```

- [x] **Step 4: 运行 spec 测试和全仓测试**

Run: `pnpm exec vitest run packages/spec` → Expected: 全部 PASS（`EXPECTED_BAL0_COSTS` 不变）
Run: `pnpm exec vitest run` → Expected: 全部 PASS

- [x] **Step 5: 算一下 S2 作品在 bal-3 下的成本**

在仓库外写一次性脚本（不提交），对 `E:/arena-runs/runs/campaigns/s2-backtest-r06c/tournament-own/summary.json` 里 17 件作品逐件用 `validateFighter(moves, frames, BAL_3)` 和 `BAL_2` 各算一次 `total`，列出 bal-3 超出预算 1000 的作品、超出多少、新报的限值错误。结果写进 Task 7 的回测报告。

- [x] **Step 6: 提交**

```bash
git add packages/spec/src/balance.ts packages/spec/src/validate.ts packages/spec/test/balance-params.test.ts packages/spec/test/bal3.test.ts
git commit -m "feat(spec): bal-3 飞行道具与对空计价、高度与上升限值（注册，未生效）"
```

---

### Task 4: 交给 AI 的数据（跳跃轨迹、逐帧攻击范围、飞行道具躲法）

**Files:**
- Modify: `packages/ai-runtime/src/types.ts`（新类型、`MoveInfo.zone`、`MoveInfo.projectile` 扩展、`GameInfo.rulesVersion` / `jumps`）
- Modify: `packages/ai-runtime/src/movelist.ts`（计算）
- Modify: `packages/ai-runtime/src/player.ts:16-18`（`init` 带规则版本）
- Modify: `packages/harness/src/match.ts:42`（传规则版本）
- Modify: `packages/ai-runtime/test/movelist.test.ts:22-24`（飞行道具断言扩展）
- Test: `packages/ai-runtime/test/movelist-s3.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `R06.hop.vy`。
- Produces:
  - `jumpArc(vy: number, hurt: { w: number; h: number }): JumpArc`
  - `zoneOf(m: CompiledMove): ZoneFrame[]`
  - `evadeOf(m: CompiledMove, vs: BodyStats, peaks: { hop: number | null; jump: number }): ProjectileEvade | null`
  - `gameInfo(self, opponent, side, delay, rules: RulesId = 'rules-0.5'): GameInfo`
  - `BrainPlayer.init(self, opponent, delay, strategy, rules: RulesId = 'rules-0.5')`

- [x] **Step 1: 写失败测试**

```ts
// packages/ai-runtime/test/movelist-s3.test.ts
import { describe, it, expect } from 'vitest';
import { BTN, createWorld, R06, RULES, step, type FrameInput } from '@arena/sim';
import { bodyStats, STANDARD_BODY } from '@arena/spec';
import { makeTestFighter } from '@arena/spec/testing';
import { gameInfo, jumpArc, zoneOf } from '../src/movelist';

const A = makeTestFighter('a');
const B = makeTestFighter('b');
const N: FrameInput = { dir: 5, buttons: 0 };

describe('S3 AI 数据', () => {
  it('跳跃轨迹：中跳 28 帧离地、最高 735；大跳 40 帧、最高 1470；水平每帧 jumpVx', () => {
    const hurt = { w: 600, h: 1400 };
    const hop = jumpArc(R06.hop.vy, hurt);
    const full = jumpArc(RULES.jumpVy, hurt);
    expect([hop.air.length, hop.peak]).toEqual([28, 735]);
    expect([full.air.length, full.peak]).toEqual([40, 1470]);
    expect(full.prejump).toBe(RULES.prejump);
    expect(full.air[0]).toEqual({ dx: RULES.jumpVx, y: RULES.jumpVy });
  });
  it('gameInfo：0.5 没有中跳，0.6 有；记录规则版本', () => {
    const g5 = gameInfo(A, B, 0, 10);
    const g6 = gameInfo(A, B, 0, 10, 'rules-0.6');
    expect(g5.rulesVersion).toBe('rules-0.5');
    expect(g5.jumps.hop).toBeNull();
    expect(g6.rulesVersion).toBe('rules-0.6');
    expect(g6.jumps.hop!.peak).toBe(735);
    expect(g6.jumps.jump.hurt).toEqual(bodyStats(STANDARD_BODY).hurt.air);
  });
  it('zone 与模拟器逐帧一致：对空技的攻击圆随上升抬高', () => {
    const m = A.moves['2SP']!;
    const zone = zoneOf(m);
    expect(zone.map(z => z.frame)).toEqual(Array.from({ length: m.active }, (_, k) => m.startup + 1 + k));
    const w = createWorld(A, B, { startX: 1500 });
    step(w, [{ dir: 2, buttons: BTN.SP }, N]); // 2 + SP
    const f = w.fighters[0];
    for (let k = 0; k < 200 && f.mode === 'attack'; k++) {
      const z = zone.find(x => x.frame === f.mf);
      if (z) {
        const c = m.hit[f.mf - m.startup - 1]![0]!;
        expect(z.circles[0]).toEqual({ x: c.x + Math.abs(f.x - -1500), y: c.y + f.y, r: c.r });
      }
      step(w, [N, N]);
    }
  });
  it('飞行道具 evade：标准体型下 1200 高的火球蹲不过、大跳能越过、中跳不能', () => {
    const g = gameInfo(A, B, 0, 10, 'rules-0.6');
    const p = g.opponent.moves['5SP']!.projectile!;
    expect(p.y).toBe(1200);
    expect(p.evade).toEqual({ hitsStanding: true, crouch: false, hop: false, jump: true });
  });
  it('矮体型蹲下能躲：对手身高 0.8 时 1200 高的火球蹲下就过', () => {
    const short = { ...makeTestFighter('s'), body: { ...STANDARD_BODY, height: 800 } };
    const g = gameInfo(short, B, 0, 10, 'rules-0.6');
    expect(g.opponent.moves['5SP']!.projectile!.evade!.crouch).toBe(true);
    expect(g.self.moves['5SP']!.projectile!.evade!.crouch).toBe(false);
  });
});
```

说明：`zone` 的 `x` 是相对出招起点的向前距离；P1 从 `-1500` 出发朝右，所以 `Math.abs(f.x - -1500)` 就是已移动的距离（对空技不移动时为 0，突进技会增长）。

- [x] **Step 2: 运行测试，确认失败**

Run: `pnpm exec vitest run packages/ai-runtime/test/movelist-s3.test.ts`
Expected: FAIL（`jumpArc` 未导出）

- [x] **Step 3: 实现类型**

`packages/ai-runtime/src/types.ts`，在 `MoveInfo` 之前加：

```ts
/** 一次跳跃的轨迹（不含前摇）。向前跳时 dx 为正；原地跳把 dx 当 0，后跳取负 */
export interface JumpArc {
  /** 起跳前摇帧数：这几帧还在地上，对手只看到 prejump，分不出中跳还是大跳 */
  prejump: number;
  /** 离地后每帧（从第 1 帧起）的位置：dx 相对起跳点的水平位移，y 脚底高度 */
  air: { dx: number; y: number }[];
  /** 脚底最高点 */
  peak: number;
  /** 空中受击框（宽、高，从脚底算起） */
  hurt: { w: number; h: number };
}

/** 一招某个生效帧的攻击圆，坐标相对出招时的站位：x 向前为正，y 从地面算起；已含对空上升和突进位移 */
export interface ZoneFrame { frame: number; circles: { x: number; y: number; r: number }[] }

/** 飞行道具对某个体型的躲法（只看高度；什么时候起跳要配合 jumps 自己算） */
export interface ProjectileEvade {
  /** 站着会被打到 */
  hitsStanding: boolean;
  /** 蹲下能躲过（下沿高于蹲姿受击框） */
  crouch: boolean;
  /** 中跳最高点能越过（脚底高于顶边）；rules-0.5 没有中跳，恒为 false */
  hop: boolean;
  /** 大跳最高点能越过 */
  jump: boolean;
}
```

`MoveInfo` 里把 `projectile` 一行换成下面两行，并在 `counterWindow` 之前加 `zone`：

```ts
  /** 飞行道具：y 是出手高度（离地）；evade 按对方体型算（自己的招按对手体型，对手的招按自己体型） */
  projectile: { speed: number; radius: number; lifetime: number; y: number; evade: ProjectileEvade | null } | null;
  /** 逐个生效帧的攻击圆（飞行道具、非打击积木为空数组） */
  zone: ZoneFrame[];
```

`GameInfo` 加：

```ts
  /** 规则版本：'rules-0.5' 或 'rules-0.6'（中跳、收招 counter 等只在 0.6 有效） */
  rulesVersion: string;
  /** 自己的两种跳。按住上方向 RULES.prejump 帧是大跳；前摇里任何一帧松开就是中跳（只在 rules-0.6） */
  jumps: { jump: JumpArc; hop: JumpArc | null };
```

- [x] **Step 4: 实现计算**

`packages/ai-runtime/src/movelist.ts` 改为（保留 `SLOT_INPUT` 原样）：

```ts
import { R06, RULES, type RulesId } from '@arena/sim';
import { bodyStats, frameAdvantage, STANDARD_BODY, type BodyStats, type CompiledFighter, type CompiledMove, type Slot } from '@arena/spec';
import type { ButtonName, FighterInfo, GameInfo, JumpArc, MoveInfo, ProjectileEvade, ZoneFrame } from './types';

// SLOT_INPUT 保持不变

const statsFor = (f: CompiledFighter): BodyStats => f.stats ?? bodyStats(f.body ?? STANDARD_BODY);

/** 与模拟器相同的离散积分：每帧 y += vy、vy -= gravity，y ≤ 0 时落地 */
export function jumpArc(vy0: number, hurt: { w: number; h: number }): JumpArc {
  const air: { dx: number; y: number }[] = [];
  let y = 0, vy = vy0, dx = 0, peak = 0;
  for (;;) {
    y += vy; vy -= RULES.gravity; dx += RULES.jumpVx;
    if (y <= 0) break;
    air.push({ dx, y });
    peak = Math.max(peak, y);
  }
  return { prejump: RULES.prejump, air, peak, hurt: { ...hurt } };
}

/** 生效帧 k（0 起）时已累计的位移：模拟器在判定前先移动，所以含当帧这一份 */
const moved = (total: number, n: number, done: number) => Math.floor((total * Math.min(n, Math.max(0, done))) / n);

export function zoneOf(m: CompiledMove): ZoneFrame[] {
  return m.hit.map((cs, k) => {
    const mf = m.startup + 1 + k;
    const rise = m.block === 'anti_air' ? moved(m.antiAir.rise, m.active, k + 1) : 0;
    const dx = m.block === 'rush' ? moved(m.rush.distance, m.rush.toFrame - m.rush.fromFrame + 1, mf - m.rush.fromFrame + 1) : 0;
    return { frame: mf, circles: cs.map(c => ({ x: c.x + dx, y: c.y + rise, r: c.r })) };
  });
}

export function evadeOf(m: CompiledMove, vs: BodyStats, peaks: { hop: number | null; jump: number }): ProjectileEvade | null {
  if (m.block !== 'projectile' || !m.spawn) return null;
  const bottom = m.spawn.y - m.projectile.radius;
  const top = m.spawn.y + m.projectile.radius;
  return {
    hitsStanding: bottom < vs.hurt.stand.h,
    crouch: bottom >= vs.hurt.crouch.h,
    hop: peaks.hop !== null && peaks.hop > top,
    jump: peaks.jump > top,
  };
}

interface Vs { stats: BodyStats; peaks: { hop: number | null; jump: number } }

export function moveInfo(m: CompiledMove, vs?: Vs): MoveInfo {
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
    projectile: m.block === 'projectile'
      ? { speed: m.projectile.speed, radius: m.projectile.radius, lifetime: m.projectile.lifetime, y: m.spawn?.y ?? 0, evade: vs ? evadeOf(m, vs.stats, vs.peaks) : null }
      : null,
    zone: zoneOf(m),
    counterWindow: m.block === 'counter' ? [m.counter.from, m.counter.to] : null,
    grabRange: m.block === 'command_grab' ? m.grab.range : 0,
    teleport: m.block === 'teleport' ? { ...m.teleport } : null,
    buff: m.block === 'buff' ? { ...m.buff } : null,
    input: { dir: SLOT_INPUT[m.slot].dir, buttons: [...SLOT_INPUT[m.slot].buttons] },
  };
}

export function fighterInfo(f: CompiledFighter, vs?: Vs): FighterInfo {
  const moves: FighterInfo['moves'] = {};
  for (const [slot, m] of Object.entries(f.moves) as [Slot, CompiledMove][]) moves[slot] = moveInfo(m, vs);
  return { id: f.id, moves };
}

const jumpsOf = (f: CompiledFighter, rules: RulesId) => {
  const hurt = statsFor(f).hurt.air;
  return { jump: jumpArc(RULES.jumpVy, hurt), hop: rules === 'rules-0.6' ? jumpArc(R06.hop.vy, hurt) : null };
};
const vsOf = (target: CompiledFighter, rules: RulesId): Vs => {
  const j = jumpsOf(target, rules);
  return { stats: statsFor(target), peaks: { hop: j.hop?.peak ?? null, jump: j.jump.peak } };
};

export const gameInfo = (self: CompiledFighter, opponent: CompiledFighter, side: 0 | 1, delay: number, rules: RulesId = 'rules-0.5'): GameInfo => ({
  side, delay,
  self: fighterInfo(self, vsOf(opponent, rules)),
  opponent: fighterInfo(opponent, vsOf(self, rules)),
  rules: JSON.parse(JSON.stringify(RULES)) as Record<string, unknown>,
  rulesVersion: rules,
  jumps: jumpsOf(self, rules),
});
```

若 `@arena/spec` 没有从入口导出 `bodyStats` / `BodyStats`，在 `packages/spec/src/index.ts` 补 `export { bodyStats, type BodyStats } from './body'`（先 `grep -n "body" packages/spec/src/index.ts` 确认）。

- [x] **Step 5: 传规则版本**

`packages/ai-runtime/src/player.ts`：

```ts
import { relDir, type FrameInput, type InputSource, type RulesId, type Side, type World } from '@arena/sim';
// ...
  init(self: CompiledFighter, opponent: CompiledFighter, delay: number, strategy: Record<string, number>, rules: RulesId = 'rules-0.5') {
    return this.sandbox.init(gameInfo(self, opponent, this.side, delay, rules), strategy);
  }
```

`packages/harness/src/match.ts:42`：

```ts
      const r = p.init(self, opp, delay, (entrants[i]!.brain ?? entrants[i]!.pack.brain).strategy, rules);
```

`apps/arena/src/duel-model.ts:47`、`apps/arena/src/play.ts:77` 的网页调用：先看这两处能否拿到当前对局的规则版本（`grep -n "rules" apps/arena/src/duel-model.ts apps/arena/src/play.ts`）。拿得到就作为第 5 个参数传入；拿不到就保持不传（默认 0.5），在提交说明里写明。

- [x] **Step 6: 更新旧断言**

`packages/ai-runtime/test/movelist.test.ts` 的飞行道具用例：

```ts
  it('飞行道具：参数与生成高度', () => {
    const i = moveInfo(F.moves['5SP']!);
    expect(i.projectile).toEqual({ speed: 60, radius: 150, lifetime: 90, y: 1200, evade: null });
    expect(i.reachY).toEqual([1200 - 150, 1200 + 150]);
    expect(i.zone).toEqual(F.moves['5SP']!.hit.map((cs, k) => ({ frame: F.moves['5SP']!.startup + 1 + k, circles: cs })));
  });
```

- [x] **Step 7: 运行测试**

Run: `pnpm exec vitest run packages/ai-runtime packages/harness packages/agent-kit`
Expected: 全部 PASS。`packages/agent-kit/test/spec-sections.test.ts` 会检查 `ai` 分节含 `interface MoveInfo` 等字样，类型文件改了也应通过。

Run: `pnpm exec vitest run`
Expected: 全部 PASS

- [x] **Step 8: 提交**

```bash
git add packages/ai-runtime/src/types.ts packages/ai-runtime/src/movelist.ts packages/ai-runtime/src/player.ts packages/harness/src/match.ts packages/ai-runtime/test/movelist.test.ts packages/ai-runtime/test/movelist-s3.test.ts
git commit -m "feat(ai-runtime): GameInfo 给出跳跃轨迹、逐帧攻击范围和飞行道具躲法"
```

（Step 4、5 若改了 `packages/spec/src/index.ts` 或 `apps/arena/src/*.ts`，一并 `git add` 这些具体文件。）

---

### Task 5: 打法多样性遥测与报告

**Files:**
- Modify: `packages/harness/src/telemetry.ts`（`SideTelemetry.style`）
- Modify: `packages/eval/src/spacing.ts`（新列）
- Modify: `packages/eval/src/cli.ts:95-99`（输出新列）
- Test: `packages/harness/test/telemetry.test.ts`（追加用例）、`packages/eval/test/spacing.test.ts`（追加用例）

**Interfaces:**
- Consumes: Task 1 的 `Fighter.hop`；Task 2 的 `hit.counter`。
- Produces:
  - `interface StyleStats { hops: number; jumps: number; airAttacks: number; normals: number; midNormals: number; recoveryCounters: number; projJumped: number }`
  - `SideTelemetry.style?: StyleStats`（旧记录没有）
  - `SpacingRow` 新增 `hopsPerMin`、`jumpsPerMin`、`midNormalPct`、`recoveryCounters`、`projJumped`

定义（写进代码注释）：

- `hops` / `jumps`：从 `prejump` 进入 `air` 时按 `f.hop` 计中跳 / 大跳。
- `airAttacks`：`j.H` 出招次数。
- `normals`：`5L` / `2L` / `5H` 出招次数；`midNormals`：其中出招时双方距离在 [1500, 2200) 的次数。
- `recoveryCounters`：自己打出的 `counter` 命中里，对手前一帧处于收招的次数。
- `projJumped`：对手的飞行道具从自己身下穿过（前后两帧飞行道具相对自己的左右发生翻转，且自己在空中）的次数。

- [x] **Step 1: 写失败测试**

在 `packages/harness/test/telemetry.test.ts` 的 `describe` 里追加：

```ts
  it('打法指标：中跳、大跳、中距离普通技、收招被 counter', () => {
    const w = world(); const t = new TelemetryTracker();
    t.observe(w);
    // 中跳一次、大跳一次
    Object.assign(w.fighters[0], { mode: 'prejump' }); t.observe(w);
    Object.assign(w.fighters[0], { mode: 'air', air: true, hop: true }); t.observe(w);
    Object.assign(w.fighters[0], { mode: 'stand', air: false, hop: false }); t.observe(w);
    Object.assign(w.fighters[0], { mode: 'prejump' }); t.observe(w);
    Object.assign(w.fighters[0], { mode: 'air', air: true, hop: false }); t.observe(w);
    Object.assign(w.fighters[0], { mode: 'stand', air: false }); t.observe(w);
    // 1800 距离出 5H
    w.fighters[0].x = -900; w.fighters[1].x = 900;
    Object.assign(w.fighters[0], { mode: 'attack', move: '5H', mf: 1 }); t.observe(w);
    Object.assign(w.fighters[0], { mode: 'stand', move: null, mf: 0 }); t.observe(w);
    // 对手在收招时被 counter
    const H = w.fighters[1].def.moves['5H']!;
    Object.assign(w.fighters[1], { mode: 'attack', move: '5H', mf: H.startup + H.active + 1 }); t.observe(w);
    w.events = [{ type: 'hit', attacker: 0, slot: '5L', damage: 48, counter: true, combo: 1 }];
    t.observe(w);
    w.events = [];
    const s = endRound(w, t).sides[0].style!;
    expect(s).toMatchObject({ hops: 1, jumps: 1, normals: 1, midNormals: 1, recoveryCounters: 1 });
  });
```

在 `packages/eval/test/spacing.test.ts` 追加：

```ts
  it('旧记录没有 style：新列按 0 计', () => {
    const dir = makeDir();
    const rec = (telemetry: unknown) => {
      const f = join(dir, `${Math.random()}.json`);
      writeFileSync(f, JSON.stringify({ record: { telemetry } }));
      return f;
    };
    writeFileSync(join(dir, 'summary.json'), JSON.stringify({
      works: [{ key: 'a', dir: 'A' }, { key: 'b', dir: 'B' }],
      results: [{ p1: 'a', p2: 'b', replayFile: rec([round(3600, 3600 * 1000, 0, {}, {})]) }],
    }));
    const [a] = spacingReport(dir, () => new Set());
    expect(a).toMatchObject({ hopsPerMin: 0, jumpsPerMin: 0, midNormalPct: 0, recoveryCounters: 0, projJumped: 0 });
  });
```

- [x] **Step 2: 运行测试，确认失败**

Run: `pnpm exec vitest run packages/harness/test/telemetry.test.ts packages/eval/test/spacing.test.ts`
Expected: FAIL（`style` 未定义、新列不存在）

- [x] **Step 3: 实现遥测**

`packages/harness/src/telemetry.ts`：

```ts
export interface StyleStats { hops: number; jumps: number; airAttacks: number; normals: number; midNormals: number; recoveryCounters: number; projJumped: number }
export interface SideTelemetry { slots: Partial<Record<Slot | 'throw', SlotStats>>; damageDealt: number; damageTaken: number; punished: number[]; style?: StyleStats }

interface Prev { mode: Mode; move: Slot | null; mf: number; contact: boolean; inRecovery: boolean; x: number }

const NORMALS: readonly Slot[] = ['5L', '2L', '5H'];
const newStyle = (): StyleStats => ({ hops: 0, jumps: 0, airAttacks: 0, normals: 0, midNormals: 0, recoveryCounters: 0, projJumped: 0 });
const newSide = (): SideTelemetry => ({ slots: {}, damageDealt: 0, damageTaken: 0, punished: [], style: newStyle() });
```

类里加字段 `private projSide: [number | null, number | null] = [null, null];`（第 i 项：i 号的飞行道具在对手哪一侧，+1 / −1）。`observe` 里，在出招统计的 `for (const side ...)` 循环中追加：

```ts
      const st = this.sides[side].style!;
      if (p?.mode === 'prejump' && f.mode === 'air') { if (f.hop) st.hops++; else st.jumps++; }
      const started = f.mode === 'attack' && f.move && (!p || p.mode !== 'attack' || p.move !== f.move || f.mf < p.mf);
      if (started && f.move === 'j.H') st.airAttacks++;
      if (started && NORMALS.includes(f.move!)) {
        st.normals++;
        const d = Math.abs(w.fighters[1].x - w.fighters[0].x);
        if (d >= 1500 && d < 2200) st.midNormals++;
      }
```

（`uses++` 那一行的条件与 `started` 相同，可改成 `if (started) this.slot(side, f.move!).uses++;`。）

在 `for (const side ...)` 之后加飞行道具穿过的统计：

```ts
    for (const owner of [0, 1] as const) {
      const D = w.fighters[1 - owner]!;
      const p = w.projectiles.find(q => q.owner === owner);
      const now = p ? Math.sign(p.x - D.x) || null : null;
      const before = this.projSide[owner];
      if (p && before !== null && now !== null && now !== before && (D.air || D.y > 0)) this.sides[1 - owner]!.style!.projJumped++;
      this.projSide[owner] = now;
    }
```

`hit` 事件处理里，在 `if (prev?.[d].inRecovery) this.sides[d].punished.push(prev[d].x);` 之后加：

```ts
          if (e.counter && prev?.[d].inRecovery) this.sides[e.attacker].style!.recoveryCounters++;
```

`finish` 里重置时也把 `this.projSide = [null, null];`。

- [x] **Step 4: 实现报告新列**

`packages/eval/src/spacing.ts`：

```ts
export interface SpacingRow {
  key: string; avgDist: number; farPct: number; projDamagePct: number;
  /** 每 60 秒（3600 帧）中跳 / 大跳次数 */
  hopsPerMin: number; jumpsPerMin: number;
  /** 普通技（5L/2L/5H）里在 1.5–2.2 m 出手的比例 */
  midNormalPct: number;
  /** 打出的“收招中被打”counter 次数、跳过对手飞行道具次数（合计） */
  recoveryCounters: number; projJumped: number;
}
```

累加器加 `hops: 0, jumps: 0, normals: 0, mid: 0, rc: 0, pj: 0`；在 `for (const t of record.telemetry)` 循环里：

```ts
        const st = t.sides[side].style;
        if (st) { a.hops += st.hops; a.jumps += st.jumps; a.normals += st.normals; a.mid += st.midNormals; a.rc += st.recoveryCounters; a.pj += st.projJumped; }
```

返回值补：

```ts
    hopsPerMin: a.frames ? (a.hops * 3600) / a.frames : 0,
    jumpsPerMin: a.frames ? (a.jumps * 3600) / a.frames : 0,
    midNormalPct: a.normals ? a.mid / a.normals : 0,
    recoveryCounters: a.rc,
    projJumped: a.pj,
```

（`a.frames` 是双方都在的交战帧，作品每场都在，所以按它折算每分钟次数。）

`packages/eval/src/cli.ts` 的 spacing 输出改为：

```ts
    console.log(['作品 | 平均距离 | >2m 占比 | 飞行道具伤害占比 | 中跳/分 | 大跳/分 | 中距离普通技 | 收招被反击 | 跳过飞行道具', ...rows.map(r =>
      `${r.key} | ${r.avgDist} | ${(r.farPct * 100).toFixed(1)}% | ${(r.projDamagePct * 100).toFixed(1)}% | ${r.hopsPerMin.toFixed(1)} | ${r.jumpsPerMin.toFixed(1)} | ${(r.midNormalPct * 100).toFixed(1)}% | ${r.recoveryCounters} | ${r.projJumped}`)].join('\n'));
```

- [x] **Step 5: 运行测试**

Run: `pnpm exec vitest run packages/harness packages/eval`
Expected: 全部 PASS（原有 telemetry 用例对 `slots` 用 `toEqual`，不受新增 `style` 影响；如有对整个 `SideTelemetry` 的 `toEqual`，按新形状补 `style`）

- [x] **Step 6: 提交**

```bash
git add packages/harness/src/telemetry.ts packages/eval/src/spacing.ts packages/eval/src/cli.ts packages/harness/test/telemetry.test.ts packages/eval/test/spacing.test.ts
git commit -m "feat(eval): 遥测与距离报告加中跳、大跳、中距离出招、挥空反击、跳过飞行道具"
```

---

### Task 6: 探针 AI（会用中跳、蹲躲、跳过飞行道具的丝影狐）

锚点是冻结的（`eval/anchors/anchors.json` 记录哈希），不改。新写一个探针大脑，套在丝影狐的角色包上，和原版丝影狐对比。

**Files:**
- Create: `eval/probes/silk-fox-hop/brain.js`（复制 `eval/anchors/silk-fox/brain.js` 后修改）
- Create: `packages/eval/scripts/probe-brain.ts`

**Interfaces:**
- Consumes: Task 4 的 `info.jumps`、`MoveInfo.projectile.evade`；Task 1 的中跳；Task 5 的 `style`。

- [x] **Step 1: 写探针大脑**

```bash
mkdir -p eval/probes/silk-fox-hop
cp eval/anchors/silk-fox/brain.js eval/probes/silk-fox-hop/brain.js
```

修改 `eval/probes/silk-fox-hop/brain.js`：

1. 第一行注释改为 `// 探针：丝影狐 + 中跳接近、按高度蹲躲或跳过飞行道具（S3 跳跃验证用，不参赛）`。
2. `init` 末尾加：

```js
  I.jumps = info.jumps || null;
  I.oppProj = null;
  for (const k in moves) if (moves[k] && moves[k].projectile) { I.oppProj = moves[k].projectile; break; }
```

3. `decide` 里，在 `if (me.move && me.phase) {` 之前加：

```js
  // 起跳前摇：要中跳就松开上方向，要大跳就一直按住
  if (me.mode === 'prejump') return memory.hop ? fwd() : { dir: memory.jumpDir || 9, buttons: [] };
  if (!me.air) memory.hop = false;
```

4. 把“来弹：站住防，不跳”整段（从 `// 来弹` 到 `if (px < 2400) return back();` 所在的 `if (threatProj) {...}`）替换为：

```js
  // 来弹：按高度选择蹲躲、跳过或防
  if (threatProj) {
    const px = Math.abs(threatProj.x - me.x);
    const ev = I.oppProj && I.oppProj.evade;
    if (ev && ev.crouch && px < 2400) return { dir: 1, buttons: [] };
    if (ev && ev.jump && I.jumps) {
      const arc = I.jumps.jump.air;
      const top = threatProj.y + threatProj.r;
      let up = -1, down = -1;
      for (let i = 0; i < arc.length; i++) if (arc[i].y > top) { if (up < 0) up = i; down = i; }
      const reach = (me.body.hurtW || 600) / 2 + threatProj.r;
      const t = (px - reach) / Math.max(1, Math.abs(threatProj.vx));
      const t0 = I.jumps.jump.prejump + up;
      const t1 = I.jumps.jump.prejump + down;
      if (up >= 0 && t >= t0 && t <= t1 - 4) { memory.hop = false; memory.jumpDir = 9; return { dir: 9, buttons: [] }; }
    }
    if (px < 2400) return back();
  }
```

5. 在 `const sweet = ...` 之前加中跳接近：

```js
  // 中距离：偶尔中跳接近，落地前出 j.H
  if (I.jumps && I.jumps.hop && d > 1200 && d < 1700 && !swinging && rng.chance(0.06 + agr * 0.08)) {
    memory.hop = true;
    memory.jumpDir = 9;
    return { dir: 9, buttons: [] };
  }
```

- [x] **Step 2: 写探针脚本**

```ts
// packages/eval/scripts/probe-brain.ts
// 用法：pnpm exec tsx packages/eval/scripts/probe-brain.ts <角色包目录> <探针 brain.js> [rules-0.6]
// 探针大脑和角色包原大脑各打一遍 5 个锚点（双方换边 × 起始半距 1500 / 2500 × 种子 1..3），比较得分率和打法指标。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadPack, runBrainMatch, type BrainRef, type Entrant } from '@arena/harness';
import type { RulesId } from '@arena/sim';
import { ANCHORS_DIR, ensureAnchorsBuilt } from '../src/anchors';

const [packDir, brainFile, rulesArg] = process.argv.slice(2);
if (!packDir || !brainFile) throw new Error('用法：probe-brain.ts <角色包目录> <brain.js> [rules-0.6]');
const rules = (rulesArg ?? 'rules-0.6') as RulesId;
const pack = loadPack(resolve(packDir));
const src = readFileSync(resolve(brainFile), 'utf8');
const probe: BrainRef = { name: 'probe', source: src, hash: createHash('sha256').update(src).digest('hex'), strategy: pack.brain.strategy };
const anchors = (await ensureAnchorsBuilt(ANCHORS_DIR)).map(a => loadPack(a.dir));

async function score(brain: BrainRef) {
  let pts = 0, games = 0;
  const style = { hops: 0, jumps: 0, airAttacks: 0, normals: 0, midNormals: 0, recoveryCounters: 0, projJumped: 0 };
  for (const opp of anchors) for (const side of [0, 1] as const) for (const startX of [1500, 2500]) for (const seed of [1, 2, 3]) {
    const me: Entrant = { pack, brain };
    const them: Entrant = { pack: opp };
    const r = await runBrainMatch({ p1: side === 0 ? me : them, p2: side === 0 ? them : me, seed, startX, rules });
    games++;
    pts += r.result.winner === side ? 1 : r.result.winner === null ? 0.5 : 0;
    for (const t of r.telemetry) {
      const s = t.sides[side].style;
      if (s) for (const k of Object.keys(style) as (keyof typeof style)[]) style[k] += s[k];
    }
  }
  return { rate: (pts / games * 100).toFixed(1) + '%', games, ...style };
}

console.log('原大脑', JSON.stringify(await score(pack.brain)));
console.log('探针  ', JSON.stringify(await score(probe)));
```

若 `@arena/harness` 入口没有导出 `runBrainMatch` / `loadPack` / `BrainRef` / `Entrant`，先 `grep -n "export" packages/harness/src/index.ts` 确认，改用实际导出名或从 `../../harness/src/...` 相对路径导入。

- [x] **Step 3: 跑探针**

```bash
pnpm exec tsx packages/eval/scripts/probe-brain.ts eval/anchors/silk-fox eval/probes/silk-fox-hop/brain.js
```

Expected：两行 JSON。探针那行 `hops > 0`；对方有飞行道具时 `projJumped > 0`。记下两行原文，Task 7 写进报告。若探针 `hops` 为 0，先在 1 场里逐帧打印 `me.mode`、`memory.hop` 查原因，不要放宽判断硬凑。

- [x] **Step 4: 提交**

```bash
git add eval/probes/silk-fox-hop/brain.js packages/eval/scripts/probe-brain.ts
git commit -m "test(eval): 中跳与躲飞行道具的探针 AI 及对比脚本"
```

---

### Task 7: 旧 AI 回测（误触检查）与记录

**Files:**
- Create: `eval/campaigns/s2-backtest-r06e.json`
- Modify: `docs/balance/2026-12-05-s3-backtest.md`（第五轮）
- Modify: `docs/specs/2026-12-08-s3-jump-spacing-design.md`（状态、实测）
- Modify: `docs/specs/2026-12-07-s3-season-plan.md`（B6 行状态）
- Modify: `docs/project-memory/README.md`（结论一句）

- [x] **Step 1: 建配置并跑回测（后台，约 20 分钟）**

```bash
sed 's/s2-backtest-r06c/s2-backtest-r06e/' eval/campaigns/s2-backtest-r06c.json > eval/campaigns/s2-backtest-r06e.json
pnpm eval tournament eval/campaigns/s2-backtest-r06e.json
pnpm eval score eval/campaigns/s2-backtest-r06e.json
pnpm eval spacing eval/campaigns/s2-backtest-r06e.json
```

Expected：1,632 场，无失败、无超帧；spacing 输出带新列。

- [x] **Step 2: 对照第三轮**

用 `pnpm eval spacing` 的新列，加上逐场重放核对检查点（与第三轮相同方法），整理：

- 总体：平均距离、>2 m 占比、飞行道具伤害占比，与第三轮（1747.4 u / 24.95% / 20.10%）对比。
- 误触：旧 AI 的中跳次数（旧 AI 不知道中跳，出现的都是在前摇里松开方向造成的）。**若任一作品中跳 > 1 次/分，停下来报告用户**，按设计 §3a 改成“上 + L”触发再继续。
- 收招 counter 次数。
- 得分率变化超过 5 个百分点的作品。
- Task 3 Step 5 的 bal-3 成本表、Task 6 的探针结果。

- [x] **Step 3: 写报告与文档**

- `docs/balance/2026-12-05-s3-backtest.md`：在“第四轮”之后加“## 第五轮：中跳与收招 counter（日期）”，写配置链接、提交号、上面的表与结论；复现段补上 r06e。
- 设计文档状态改为“已实现，数值待新 AI 验证”，§3b、§4 写入实测。
- 赛季计划 B6 行写明已实现与链接。
- `docs/project-memory/README.md` 的 S3 回测那句末尾补一句结论（误触多少、探针结果）。

- [x] **Step 4: 提交**

```bash
git add eval/campaigns/s2-backtest-r06e.json docs/balance/2026-12-05-s3-backtest.md docs/specs/2026-12-08-s3-jump-spacing-design.md docs/specs/2026-12-07-s3-season-plan.md docs/project-memory/README.md
git commit -m "docs: S3 第五轮回测（中跳、收招 counter）与探针结果"
```

---

## 不在本计划

- 参赛模型看到的规格文字（v0.3 规格 §3 跳跃、§5 bal-3 公式、§6 AI 数据说明）和题面里的中距离戳招范例：提示词冻结时与 R1、R2、R3、D1 一起改。
- `ACTIVE_BALANCE` 切到 `BAL_3`、构建镜像重建：S3 发布时做。
- 用便宜模型小规模试生成：要付费，开跑前单独确认。
- 空中轻攻击（j.L）、第三种更高的跳：看本计划结果再定（设计 §9）。
