# S3 距离与防守选项（rules-0.6 引擎 + 回测）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在模拟器里实现 rules-0.6 的四样新规则（被防推开保底与递增、投保护、倒地加长与起身三选一、推防），保证 rules-0.5 逐帧不变，并用 S2 作品在两套规则下回测出距离指标。

**Architecture:** `RulesId` 挂在 `World` 和每个 `Fighter` 上（缺省 `rules-0.5`），所有新行为都以 `f.rules === 'rules-0.6'` 为条件；新数值集中在 `packages/sim/src/rules06.ts`。新状态 `rise`、`roll` 追加在 `MODES` 末尾，新字段只在非默认值时进哈希，所以 0.5 的哈希不变。规则版本沿 `MatchSpec → BatchPlan/MatchJob → 战役配置 rules` 一路传下去，回放按记录的版本重放。

**Tech Stack:** TypeScript（pnpm monorepo）、Vitest、zod。

**Spec:** `docs/specs/2026-12-05-s3-spacing-defense-design.md`

**本计划范围：** 设计文档第 1、2、3 节的模拟规则；4a 版本兼容；4d 回测的第一部分（不改 AI 的回测）。**不在本计划：** 4b AI 观测新字段、4c SKILL 文档、`roll` 默认动画、练习/锚点 AI 学新选项。这些等回测把数值定稿后另写一份计划。

## Global Constraints

- 被防推开 = max(招式 `pushback`, **300**) × 连续被防系数；第 k 下系数依次 **100%、150%、200%、250%**，之后保持 250%；离开防御硬直清零；打中时推开不变；飞行道具被防也适用，但不反推主人。
- 投保护：防御硬直、受击硬直结束后 **6 帧**；起身（`rise`）完成后 **10 帧**；滚动结束后没有；普通投和命令投都遵守。
- 倒地：软 **30** 帧、硬 **50** 帧，倒地期间完全无敌。
- 起身 `rise` **12 帧**，完全无敌，结束后回到中立并获得 10 帧投保护。
- 起身方式在倒地结束那一帧读取按住的方向（相对朝向）：4 = 后滚，6 = 前滚，其他 = 原地起；滚动只限软倒地。（2026-12-08 改为方向 + L 才滚动，见设计 §2b。）
- 滚动 `roll` **24 帧**：前 16 帧对打击、飞行道具无敌且不能被投；最后 8 帧可被打、可被投；后滚 **1200 u**、前滚 **1000 u**，位移在前 16 帧内完成；滚动期间不和对手互相推挤；滚完直接中立，没有投保护。
- 推防：防御硬直中同时按 L+H（同一有效帧按下；2026-12-07 由 G 改为 L+H，见设计 §3a），消耗 **250 能量**，把进攻方推开 **1000 u**；进攻方背墙时剩余部分改推防守方；每段防御硬直一次；只对近身攻击的防御有效；不缩短防御硬直；产生事件 `{ type: 'pushblock', side }`。
- rules-0.5 的行为、数值和哈希一帧不变。
- 共享主目录 E:/fightinggame 有其他会话的未提交文件：在工作树 E:/fightinggame-s3def（分支 feat/s3-spacing）里做；只 `git add` 具体文件，永不 `git commit -a`。
- 写文件用 LF 行尾。改了 `packages/` 合并后要 `pnpm docker:image` 重建镜像；有战役在跑时不合并 `packages/` 的改动。

## Review Focus

1. **S1/S2 已发布回放**：在 rules-0.5 下检查点必须逐帧相同；任何漏掉 `rules-0.6` 判断的改动都会让旧回放哈希对不上（Task 1 的哈希兼容测试 + 现有 determinism / replay-compat 测试守住）。
2. **角落里的推防和滚动**：进攻方背墙推防时防守方要被推开；在角落后滚不能滚出墙外（Task 3、5 各有墙边测试）。
3. **滚动穿过对手**：前滚穿身后双方不重叠、朝向在滚完那一帧后修正（Task 3 测试）。
4. **防御硬直里按键的双重含义**：G 不触发推防，仍是硬直结束后的反投；L+H 在能量不足或已用过推防时不被消耗，仍按旧规则在硬直结束后出招（Task 5 测试）。
5. **命令投绕过投保护**：起身后 10 帧内命令投不能成立（Task 4 测试）。

---

### Task 1: 规则版本贯通模拟器

**Files:**
- Create: `packages/sim/src/rules06.ts`
- Modify: `packages/sim/src/types.ts`（`MODES` 末尾追加 `rise`、`roll`；`Fighter` 加 `rules`、`blockChain`、`throwProt`、`pbUsed`、`pbMelee`、`rollDir`；`World` 加 `rules`；`SimEvent` 加 `pushblock`）
- Modify: `packages/sim/src/world.ts`（`WorldOptions.rules`；`newFighter(def, rules)`）
- Modify: `packages/sim/src/replay.ts`（`COMPATIBLE_RULES` 加 `rules-0.6`；`runMatch` 记录 `opts.rules`；`playReplay` 按回放版本建世界）
- Modify: `packages/sim/src/hash.ts`（新字段非默认时才进哈希；0.6 世界加标记）
- Modify: `packages/sim/src/index.ts`（导出 `RulesId`、`DEFAULT_RULES`、`LATEST_RULES`、`R06`）
- Test: `packages/sim/test/rules06.test.ts`、`packages/sim/test/helpers.ts`

**Interfaces:**
- Produces: `type RulesId = 'rules-0.5' | 'rules-0.6'`；`DEFAULT_RULES: RulesId = 'rules-0.5'`；`LATEST_RULES: RulesId = 'rules-0.6'`；`R06`（下面的常量）；`isV6(f: { rules: RulesId }): boolean`；`knockdownFrames(rules: RulesId, kind: 'soft' | 'hard'): number`；`WorldOptions.rules?: RulesId`；`runMatch(..., opts: WorldOptions & { maxFrames?: number })` 的回放 `rules` 字段等于 `opts.rules ?? DEFAULT_RULES`；测试辅助 `duel6(startX?, p1?, p2?)`。

- [ ] **Step 1: 写失败的测试**

`packages/sim/test/helpers.ts` 末尾追加：

```ts
export const duel6 = (startX = 1500, p1: CompiledFighter = makeTestFighter('p1'), p2: CompiledFighter = makeTestFighter('p2')): World =>
  createWorld(p1, p2, { startX, rules: 'rules-0.6' });
```

新建 `packages/sim/test/rules06.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { playReplay, runMatch, MODES, DEFAULT_RULES, LATEST_RULES, R06, knockdownFrames } from '../src';
import { duel, duel6 } from './helpers';

const a = makeTestFighter('a');
const b = makeTestFighter('b');
const idle = () => [{ dir: 5, buttons: 0 }, { dir: 5, buttons: 0 }] as const;

describe('rules-0.6 版本贯通', () => {
  it('缺省仍是 rules-0.5，世界和角色都带版本', () => {
    expect(DEFAULT_RULES).toBe('rules-0.5');
    expect(LATEST_RULES).toBe('rules-0.6');
    const w = duel();
    expect(w.rules).toBe('rules-0.5');
    expect(w.fighters[0].rules).toBe('rules-0.5');
    const w6 = duel6();
    expect(w6.rules).toBe('rules-0.6');
    expect(w6.fighters[1].rules).toBe('rules-0.6');
  });
  it('新状态追加在 MODES 末尾，旧状态的序号不变', () => {
    expect(MODES.indexOf('win')).toBe(19);
    expect(MODES.slice(20)).toEqual(['rise', 'roll']);
  });
  it('runMatch 按 opts.rules 记录版本，playReplay 按回放版本重放', () => {
    const r5 = runMatch(a, b, idle, { maxFrames: 300 }).replay;
    expect(r5.rules).toBe('rules-0.5');
    const r6 = runMatch(a, b, idle, { maxFrames: 300, rules: 'rules-0.6' }).replay;
    expect(r6.rules).toBe('rules-0.6');
    expect(playReplay(a, b, r6).checkpoints).toEqual(r6.checkpoints);
    // 同样的输入，两套规则的世界哈希不同（0.6 带标记），0.5 的哈希不受新字段影响
    expect(r6.checkpoints[0]).not.toBe(r5.checkpoints[0]);
  });
  it('倒地帧数按版本取', () => {
    expect(knockdownFrames('rules-0.5', 'soft')).toBe(20);
    expect(knockdownFrames('rules-0.5', 'hard')).toBe(40);
    expect(knockdownFrames('rules-0.6', 'soft')).toBe(R06.knockdown.soft);
    expect(knockdownFrames('rules-0.6', 'hard')).toBe(R06.knockdown.hard);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run packages/sim/test/rules06.test.ts`（在仓库根目录）
Expected: FAIL，`DEFAULT_RULES` 等导出不存在 / `rules` 选项不认识。

- [ ] **Step 3: 实现**

新建 `packages/sim/src/rules06.ts`：

```ts
import { RULES } from './rules';

export type RulesId = 'rules-0.5' | 'rules-0.6';
export const DEFAULT_RULES: RulesId = 'rules-0.5';
export const LATEST_RULES: RulesId = 'rules-0.6';

/** rules-0.6 新增的数值（S3 距离与防守选项，见 docs/specs/2026-12-05-s3-spacing-defense-design.md） */
export const R06 = {
  blockPushFloor: 300,
  /** 同一串连防里第 k 下的推开倍率（%），之后保持最后一项 */
  blockPushRampPct: [100, 150, 200, 250],
  throwProt: { stun: 6, rise: 10 },
  knockdown: { soft: 30, hard: 50 },
  rise: 12,
  roll: { frames: 24, invuln: 16, back: 1200, fwd: 1000 },
  pushblock: { cost: 250, distance: 1000 },
} as const;

export const isV6 = (f: { rules: RulesId }): boolean => f.rules === 'rules-0.6';
export const knockdownFrames = (rules: RulesId, kind: 'soft' | 'hard'): number =>
  rules === 'rules-0.6' ? R06.knockdown[kind] : RULES.knockdown[kind];
```

`packages/sim/src/types.ts`：

```ts
// MODES 末尾追加，旧序号不变（哈希用 indexOf）
export const MODES = [
  'stand', 'crouch', 'walk_f', 'walk_b', 'prejump', 'air', 'landing', 'dash_f', 'dash_b',
  'attack', 'throw', 'thrown', 'tech', 'recover', 'hitstun', 'blockstun', 'launched', 'knockdown', 'ko', 'win',
  'rise', 'roll',
] as const;
```

在 `Fighter` 接口里 `inp: InputState;` 之前加：

```ts
  /** 规则版本（与 World.rules 相同，放在角色上方便只拿到角色的函数判断） */
  rules: RulesId;
  /** rules-0.6：当前这串连防已被防的次数（不在防御硬直时为 0） */
  blockChain: number;
  /** rules-0.6：剩余投保护帧数 */
  throwProt: number;
  /** rules-0.6：本段防御硬直已经推防过 */
  pbUsed: boolean;
  /** rules-0.6：本段防御硬直是挡近身攻击造成的（推防只对它有效） */
  pbMelee: boolean;
  /** rules-0.6：滚动的屏幕方向（+1 向右，-1 向左，0 不在滚动） */
  rollDir: -1 | 0 | 1;
```

文件顶部加 `import type { RulesId } from './rules06';`。`World` 接口里 `frame` 之前加 `rules: RulesId;`。`SimEvent` 联合类型加一项 `| { type: 'pushblock'; side: Side }`。

`packages/sim/src/world.ts`：

```ts
import { DEFAULT_RULES, type RulesId } from './rules06';

export interface WorldOptions { startX?: number; rules?: RulesId }

export const newFighter = (def: CompiledFighter, rules: RulesId = DEFAULT_RULES): Fighter => ({
  def, x: 0, y: 0, vx: 0, vy: 0, facing: 1, air: false, airAtk: false, hp: RULES.hp, meter: 0,
  mode: 'stand', t: 0, dur: 0, crouching: false, move: null, mf: 0, contact: false, airDir: 0,
  combo: 0, comboStart: 0, juggle: 0, kd: 'soft', caught: false, parried: false, buff: null,
  rules, blockChain: 0, throwProt: 0, pbUsed: false, pbMelee: false, rollDir: 0,
  inp: newInputState(),
});
```

`place()` 里在 `f.buff = null;` 之后加 `f.blockChain = 0; f.throwProt = 0; f.pbUsed = false; f.pbMelee = false; f.rollDir = 0;`。`createWorld` 改为：

```ts
export function createWorld(p1: CompiledFighter, p2: CompiledFighter, opts: WorldOptions = {}): World {
  const rules = opts.rules ?? DEFAULT_RULES;
  const w: World = {
    rules, frame: 0, af: 0, hitstop: 0, startX: opts.startX ?? RULES.startX,
    fighters: [newFighter(p1, rules), newFighter(p2, rules)], projectiles: [],
    round: 0, timer: 0, wins: [0, 0], draws: 0, phase: 'fight', pauseLeft: 0, result: null, events: [],
  };
  startRound(w, 1);
  return w;
}
```

`packages/sim/src/replay.ts`：

```ts
import { DEFAULT_RULES, type RulesId } from './rules06';

export const RULES_VERSION = 'rules-0.5'; // 兼容旧调用方：等于 DEFAULT_RULES
export const COMPATIBLE_RULES = ['rules-0.3', 'rules-0.4', 'rules-0.5', 'rules-0.6'] as const;
```

`runMatch` 里建世界后：`const replay: Replay = { version: 1, rules: w.rules, ... }`（替换原来的 `rules: RULES_VERSION`）。`playReplay` 里：

```ts
  const rules: RulesId = r.rules === 'rules-0.6' ? 'rules-0.6' : DEFAULT_RULES;
  const w = createWorld(p1, p2, { startX: r.startX, rules });
```

`packages/sim/src/hash.ts`：在 `if (f.buff) ...` 之后加：

```ts
    if (f.blockChain) ints.push(7101, f.blockChain);
    if (f.throwProt) ints.push(7102, f.throwProt);
    if (f.pbUsed) ints.push(7103);
    if (f.pbMelee) ints.push(7104);
    if (f.rollDir) ints.push(7105, f.rollDir);
```

并在函数开头 `const ints = [...]` 之后加 `if (w.rules === 'rules-0.6') ints.push(7100);`。

`packages/sim/src/index.ts` 追加：

```ts
export { DEFAULT_RULES, LATEST_RULES, R06, isV6, knockdownFrames, type RulesId } from './rules06';
```

- [ ] **Step 4: 跑测试确认通过，并跑整个 sim 包**

Run: `npx vitest run packages/sim`
Expected: 全部 PASS（包括现有 `determinism`、`replay-compat`，证明 0.5 哈希没变）。

- [ ] **Step 5: 类型检查并提交**

Run: `pnpm -s typecheck`
Expected: 无报错（`cloneWorld` 用 structuredClone，新字段自动带上）。

```bash
git add packages/sim/src/rules06.ts packages/sim/src/types.ts packages/sim/src/world.ts packages/sim/src/replay.ts packages/sim/src/hash.ts packages/sim/src/index.ts packages/sim/test/helpers.ts packages/sim/test/rules06.test.ts
git commit -m "feat(sim): rules-0.6 版本贯通（World/Fighter.rules、回放按版本重放、0.5 哈希不变）"
```

---

### Task 2: 被防推开保底与连防递增

**Files:**
- Modify: `packages/sim/src/combat.ts`（`applyStrike` 的防御分支）
- Modify: `packages/sim/src/tick.ts`（离开防御硬直清零）
- Test: `packages/sim/test/rules06-push.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `R06`、`isV6`、`Fighter.blockChain`、`duel6`。
- Produces: `export function blockPush(f: Fighter, pushback: number, chain: number): number`（combat.ts，0.5 原样返回 pushback）。

- [ ] **Step 1: 写失败的测试**

新建 `packages/sim/test/rules06-push.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { IN, N, duel, duel6, run, until, blockEvent } from './helpers';
import { blockPush } from '../src/combat';

describe('rules-0.6 被防推开', () => {
  it('blockPush：0.5 原样；0.6 保底 300 并按连防次数递增，第 4 下以后保持 250%', () => {
    const f5 = duel().fighters[0];
    const f6 = duel6().fighters[0];
    expect(blockPush(f5, 30, 3)).toBe(30);
    expect(blockPush(f6, 30, 1)).toBe(300);
    expect(blockPush(f6, 400, 1)).toBe(400);
    expect(blockPush(f6, 300, 2)).toBe(450);
    expect(blockPush(f6, 300, 3)).toBe(600);
    expect(blockPush(f6, 300, 4)).toBe(750);
    expect(blockPush(f6, 300, 9)).toBe(750);
  });
  it('推开只有 30 的 5L 被防：0.5 推 30，0.6 推 300', () => {
    const base = makeTestFighter('w');
    const p1 = { ...base, moves: { ...base.moves, '5L': { ...base.moves['5L']!, pushback: 30 } } };
    for (const [mk, want] of [[duel, 30], [duel6, 300]] as const) {
      const w = mk(300, p1);
      const x0 = w.fighters[1].x;
      until(w, blockEvent, IN(5, 'L'), IN(6));
      expect(w.fighters[1].x - x0).toBe(want);
    }
  });
  it('连续被防：blockChain 逐下递增，离开防御硬直后清零', () => {
    const w = duel6(300);
    until(w, blockEvent, IN(5, 'L'), IN(6));
    expect(w.fighters[1].blockChain).toBe(1);
    run(w, 80, N, IN(6));
    expect(w.fighters[1].mode).not.toBe('blockstun');
    expect(w.fighters[1].blockChain).toBe(0);
  });
  it('打中时推开不变（仍按招式 pushback）', () => {
    const w5 = duel(300), w6 = duel6(300);
    for (const w of [w5, w6]) until(w, ww => ww.events.some(e => e.type === 'hit'), IN(5, 'L'), N);
    expect(w6.fighters[1].x).toBe(w5.fighters[1].x);
  });
});
```

（`makeTestFighter` 的覆盖参数是招式源 `MoveSrc`，改 `pushback` 最直接的办法是改编译后的 `moves`，如上。）

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run packages/sim/test/rules06-push.test.ts`
Expected: FAIL，`blockPush` 未导出。

- [ ] **Step 3: 实现**

`packages/sim/src/combat.ts` 顶部加 `import { R06, isV6 } from './rules06';`，加函数：

```ts
/** 被防推开：0.5 用招式自己的 pushback；0.6 保底 R06.blockPushFloor，并按本串连防的次数递增 */
export function blockPush(f: Fighter, pushback: number, chain: number): number {
  if (!isV6(f)) return pushback;
  const ramp = R06.blockPushRampPct;
  const pct = ramp[Math.min(chain, ramp.length) - 1]!;
  return idiv(Math.max(pushback, R06.blockPushFloor) * pct, 100);
}
```

`applyStrike` 的防御分支改为：

```ts
  if (guardAllows(m.guard, sd.stance)) {
    markContact(A, p);
    const chip = isNormal(h.slot) ? 0 : buffed(idiv(m.damage * RULES.chipPct, 100), A, D);
    D.hp -= chip;
    const again = sd.mode === 'blockstun';
    const chain = isV6(D) ? (again ? D.blockChain + 1 : 1) : 0;
    const pbUsed = again && D.pbUsed;
    setMode(D, 'blockstun', m.blockstun);
    D.crouching = sd.stance === 'crouch';
    if (isV6(D)) { D.blockChain = chain; D.pbUsed = pbUsed; D.pbMelee = !p; }
    push(A, D, dirX * blockPush(D, m.pushback, chain), !p);
    gain(A, idiv(m.damage, 2));
    gain(D, idiv(m.damage, 4));
    w.events.push({ type: 'block', attacker: h.attacker, slot: h.slot, chip, detail });
    return RULES.hitstop.block;
  }
```

`packages/sim/src/tick.ts`：在函数末尾 `if (f.mode !== 'hitstun' && f.mode !== 'launched') {...}` 之后加：

```ts
  if (f.mode !== 'blockstun' && (f.blockChain || f.pbUsed || f.pbMelee)) {
    f.blockChain = 0;
    f.pbUsed = false;
    f.pbMelee = false;
  }
```

- [ ] **Step 4: 跑 sim 全部测试**

Run: `npx vitest run packages/sim`
Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/sim/src/combat.ts packages/sim/src/tick.ts packages/sim/test/rules06-push.test.ts
git commit -m "feat(sim): rules-0.6 被防推开保底 300 并随连防递增"
```

---

### Task 3: 倒地加长、起身与滚动

**Files:**
- Modify: `packages/sim/src/tick.ts`（倒地结束进入 `rise`/`roll`；`rise`、`roll` 计时结束）
- Modify: `packages/sim/src/combat.ts`（`invulnerableTo` 认 `rise`、滚动前 16 帧；倒地帧数按版本）
- Modify: `packages/sim/src/motion.ts`（`land` 的倒地帧数按版本；滚动位移；滚动时不推挤）
- Modify: `packages/sim/src/throw.ts`（被投、命令投的倒地帧数按版本）
- Test: `packages/sim/test/rules06-wake.test.ts`

**Interfaces:**
- Consumes: `R06`、`isV6`、`knockdownFrames`、`Fighter.rollDir`、`duel6`。
- Produces: `export function wake(f: Fighter): void`（tick.ts）；`export const rollInvuln = (o: Fighter): boolean`（放在 `rules06.ts`，避免 combat ↔ throw 循环引用；Task 4 用）。

- [ ] **Step 1: 写失败的测试**

新建 `packages/sim/test/rules06-wake.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { IN, N, duel, duel6, run } from './helpers';
import { R06 } from '../src';
import { setMode } from '../src/fighter';
import { invulnerableTo } from '../src/combat';
import { wallOf } from '../src/fighter';

/** 把 P2 直接放进倒地状态（kind 软/硬），剩余 dur 帧 */
function down(w: ReturnType<typeof duel6>, kind: 'soft' | 'hard', dur: number) {
  const f = w.fighters[1];
  setMode(f, 'knockdown', dur);
  f.kd = kind;
}

describe('rules-0.6 倒地与起身', () => {
  it('0.5 不变：倒地结束直接回中立', () => {
    const w = duel();
    setMode(w.fighters[1], 'knockdown', 5); w.fighters[1].kd = 'soft';
    run(w, 5);
    expect(['stand', 'crouch']).toContain(w.fighters[1].mode);
  });
  it('原地起：倒地结束进入 rise，12 帧完全无敌，结束回中立并有 10 帧投保护', () => {
    const w = duel6();
    down(w, 'soft', 3);
    run(w, 3);
    const f = w.fighters[1];
    expect(f.mode).toBe('rise');
    expect(invulnerableTo(f, false, false)).toBe(true);
    expect(invulnerableTo(f, false, true)).toBe(true);
    run(w, R06.rise);
    expect(f.mode).toBe('stand');
    expect(f.throwProt).toBeGreaterThan(0);
  });
  it('软倒地按住后（P2 朝左，后 = 屏幕 6）：后滚 1200，前 16 帧无敌，后 8 帧不无敌', () => {
    const w = duel6(1500);
    down(w, 'soft', 1);
    const x0 = w.fighters[1].x;
    run(w, 1, N, IN(6));
    const f = w.fighters[1];
    expect(f.mode).toBe('roll');
    run(w, R06.roll.invuln - 1, N, IN(6));
    expect(invulnerableTo(f, false, false)).toBe(true);
    run(w, 1, N, N);
    expect(invulnerableTo(f, false, false)).toBe(false);
    expect(Math.abs(f.x - x0)).toBe(Math.min(R06.roll.back, wallOf(f) - x0));
    run(w, R06.roll.frames, N, N);
    expect(f.mode).toBe('stand');
    expect(f.throwProt).toBe(0);
  });
  it('硬倒地按住方向也只能原地起', () => {
    const w = duel6();
    down(w, 'hard', 1);
    run(w, 1, N, IN(4));
    expect(w.fighters[1].mode).toBe('rise');
  });
  it('前滚穿过对手：滚完双方不重叠，朝向修正', () => {
    const w = duel6(300); // P1 在 -300，P2 在 +300；P2 前滚 1000 到 -700，越过 P1
    down(w, 'soft', 1);
    run(w, 1, N, IN(4)); // P2 朝左，前 = 屏幕 4
    run(w, R06.roll.frames + 2, N, N);
    const [p1, p2] = w.fighters;
    expect(p2.x).toBeLessThan(p1.x);
    expect(Math.abs(p2.x - p1.x)).toBeGreaterThanOrEqual(500);
    expect(p2.facing).toBe(1);
  });
  it('角落后滚滚不出墙', () => {
    const w = duel6();
    w.fighters[1].x = 4600;
    down(w, 'soft', 1);
    run(w, 1, N, IN(6));
    run(w, R06.roll.frames, N, N);
    expect(w.fighters[1].x).toBe(wallOf(w.fighters[1]));
  });
  it('倒地帧数：0.6 软倒地 30 帧', () => {
    const w = duel6(300);
    const f = w.fighters[1];
    // 用 5H 之类的软倒地招不一定存在；直接验证 land() 走版本帧数
    setMode(f, 'launched'); f.air = true; f.y = 1; f.vy = -10;
    run(w, 1);
    expect(f.mode).toBe('knockdown');
    expect(f.dur).toBe(R06.knockdown.soft);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run packages/sim/test/rules06-wake.test.ts`
Expected: FAIL（倒地结束仍回中立、没有 `rise`）。

- [ ] **Step 3: 实现**

`packages/sim/src/tick.ts`：

```ts
import { R06, isV6 } from './rules06';

/** rules-0.6 倒地结束：按住后/前且是软倒地 → 滚动，否则原地起 */
export function wake(f: Fighter): void {
  const rel = f.inp.dir;
  if (f.kd === 'soft' && (rel === 4 || rel === 6)) {
    setMode(f, 'roll', R06.roll.frames);
    f.rollDir = (rel === 6 ? f.facing : -f.facing) as 1 | -1;
  } else setMode(f, 'rise', R06.rise);
}
```

（`Fighter` 类型从 `./types` 引入。）把 `switch` 里 `case 'knockdown'` 从计时列表里拿出来单独处理，并加 `rise`、`roll`：

```ts
    case 'dash_f': case 'dash_b': case 'landing': case 'recover': case 'tech':
    case 'hitstun': case 'blockstun':
      if (f.t >= f.dur) {
        const stunned = f.mode === 'hitstun' || f.mode === 'blockstun';
        toNeutral(f);
        if (stunned && isV6(f)) f.throwProt = R06.throwProt.stun;
      }
      break;
    case 'knockdown':
      if (f.t >= f.dur) { if (isV6(f)) wake(f); else toNeutral(f); }
      break;
    case 'rise':
      if (f.t >= f.dur) { toNeutral(f); f.throwProt = R06.throwProt.rise; }
      break;
    case 'roll':
      if (f.t >= f.dur) { toNeutral(f); f.rollDir = 0; }
      break;
```

并在函数开头 `f.t++;` 之后加：`if (f.throwProt > 0) f.throwProt--;`。（`throwProt` 在 Task 4 被 `canBeThrown` 使用；这里先维护数值。）

`packages/sim/src/rules06.ts` 追加（`types.ts` 只做类型引入，类型层面的互相引用不会成为运行时循环）：

```ts
import type { Fighter } from './types';
/** rules-0.6 滚动的前 R06.roll.invuln 帧（t 从 0 起）：对打击、飞行道具无敌，也不能被投 */
export const rollInvuln = (o: Fighter): boolean => o.mode === 'roll' && o.t < R06.roll.invuln;
```

`packages/sim/src/combat.ts`（从 `./rules06` 引入 `rollInvuln`、`knockdownFrames`）：

```ts
export function invulnerableTo(o: Fighter, attackerAirborne: boolean, projectile: boolean): boolean {
  if (o.mode === 'knockdown' || o.mode === 'thrown' || o.mode === 'rise' || rollInvuln(o)) return true;
  const m = o.mode === 'attack' ? moveOf(o) : null;
  if (!m?.invuln || o.mf > m.invuln.frames) return false;
  return m.invuln.kind === 'all' || (attackerAirborne && !projectile);
}
```

`applyStrike` 里 `setMode(D, 'knockdown', RULES.knockdown[m.knockdown]);` 改为 `setMode(D, 'knockdown', knockdownFrames(D.rules, m.knockdown));`（从 `./rules06` 引入 `knockdownFrames`）。

`packages/sim/src/throw.ts`：`tickThrown` 和 `commandGrab` 里的 `setMode(D, 'knockdown', RULES.knockdown.hard)` 改为 `setMode(D, 'knockdown', knockdownFrames(D.rules, 'hard'))`。

`packages/sim/src/motion.ts`：

```ts
import { R06, knockdownFrames } from './rules06';
```

`land` 里 `setMode(f, 'knockdown', RULES.knockdown.soft)` 改为 `setMode(f, 'knockdown', knockdownFrames(f.rules, 'soft'))`。`physics` 的 `switch` 加：

```ts
    case 'roll':
      if (f.t < R06.roll.invuln) {
        const dist = f.rollDir === f.facing ? R06.roll.fwd : R06.roll.back;
        f.x += f.rollDir * share(dist, R06.roll.invuln, f.t + 1);
      }
      break;
```

`separate` 开头加：

```ts
  // rules-0.6 滚动中不推挤（可以穿过对手）；只做墙边夹紧
  if (a.mode === 'roll' || b.mode === 'roll') {
    a.x = clamp(a.x, -wallOf(a), wallOf(a));
    b.x = clamp(b.x, -wallOf(b), wallOf(b));
    return;
  }
```

注意：`tickFighter` 里进入 `roll` 的那一帧 t = 0，`physics` 同帧就走第一段（`share(..., 1)`），t = 0..15 共 16 段，正好走完全程。

- [ ] **Step 4: 跑 sim 全部测试**

Run: `npx vitest run packages/sim`
Expected: 全部 PASS。若「前滚穿过对手」失败，先打印每帧 `x` 检查 `separate` 是否在滚动结束那帧把双方按位移前的顺序拉回（`step` 里的 `order` 是位移前算的；滚动结束后下一帧 `order` 已是新顺序，不会拉回）。

- [ ] **Step 5: 提交**

```bash
git add packages/sim/src/rules06.ts packages/sim/src/tick.ts packages/sim/src/combat.ts packages/sim/src/motion.ts packages/sim/src/throw.ts packages/sim/test/rules06-wake.test.ts
git commit -m "feat(sim): rules-0.6 倒地加长、起身无敌与软倒地前后滚"
```

---

### Task 4: 投保护

**Files:**
- Modify: `packages/sim/src/throw.ts`（`canBeThrown`）
- Test: `packages/sim/test/rules06-throwprot.test.ts`

**Interfaces:**
- Consumes: Task 3 的 `rollInvuln`、`Fighter.throwProt`（Task 3 已维护递减与赋值）。

- [ ] **Step 1: 写失败的测试**

```ts
import { describe, it, expect } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { duel, duel6 } from './helpers';
import { setMode } from '../src/fighter';
import { canBeThrown } from '../src/throw';
import { R06 } from '../src';

describe('rules-0.6 投保护', () => {
  it('throwProt > 0 时不能被投；0.5 角色没有这个字段的影响', () => {
    const f = duel6().fighters[1];
    expect(canBeThrown(f)).toBe(true);
    f.throwProt = 3;
    expect(canBeThrown(f)).toBe(false);
    expect(canBeThrown(duel().fighters[1])).toBe(true);
  });
  it('起身中不能被投；滚动前 16 帧不能被投，最后 8 帧可以', () => {
    const f = duel6().fighters[1];
    setMode(f, 'rise', R06.rise);
    expect(canBeThrown(f)).toBe(false);
    setMode(f, 'roll', R06.roll.frames);
    f.t = R06.roll.invuln - 1;
    expect(canBeThrown(f)).toBe(false);
    f.t = R06.roll.invuln;
    expect(canBeThrown(f)).toBe(true);
  });
  it('防御硬直结束后 6 帧：普通投和命令投都抓不到', async () => {
    const { step } = await import('../src/step');
    const grabber = makeTestFighter('g');
    const w = duel6(500, grabber);
    const D = w.fighters[1];
    setMode(D, 'blockstun', 1);
    step(w, [{ dir: 5, buttons: 0 }, { dir: 5, buttons: 0 }]);
    expect(D.mode).toBe('stand');
    expect(D.throwProt).toBe(R06.throwProt.stun);
    expect(canBeThrown(D)).toBe(false);
  });
});
```

（命令投经过 `collectHits`/`resolveHits` 里同一个 `canBeThrown`，所以测 `canBeThrown` 即覆盖两种投。）

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run packages/sim/test/rules06-throwprot.test.ts`
Expected: FAIL（`throwProt` 不影响 `canBeThrown`）。

- [ ] **Step 3: 实现**

`packages/sim/src/throw.ts`：

```ts
import { rollInvuln } from './rules06';

const UNTHROWABLE: readonly Mode[] = ['hitstun', 'blockstun', 'launched', 'knockdown', 'thrown', 'tech', 'ko', 'win', 'rise'];

export function canBeThrown(o: Fighter): boolean {
  if (o.y > 0 || o.air || UNTHROWABLE.includes(o.mode) || o.throwProt > 0 || rollInvuln(o)) return false;
  const m = o.mode === 'attack' ? moveOf(o) : null;
  return !(m?.invuln?.kind === 'all' && o.mf <= m.invuln.frames);
}
```

- [ ] **Step 4: 跑 sim 全部测试**

Run: `npx vitest run packages/sim`
Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/sim/src/throw.ts packages/sim/test/rules06-throwprot.test.ts
git commit -m "feat(sim): rules-0.6 投保护（硬直后 6 帧、起身后 10 帧、起身与滚动无敌段不可投）"
```

---

### Task 5: 推防

**Files:**
- Modify: `packages/sim/src/act.ts`
- Test: `packages/sim/test/rules06-pushblock.test.ts`

**Interfaces:**
- Consumes: `R06.pushblock`、`Fighter.pbUsed`、`Fighter.pbMelee`（Task 2 在被防时写入）、`SimEvent` 的 `pushblock`（Task 1）。
- Produces: `export function tryPushblock(w: World, i: Side): boolean`（act.ts）。

- [ ] **Step 1: 写失败的测试**

```ts
import { describe, it, expect } from 'vitest';
import { IN, N, duel, duel6, run, until, blockEvent } from './helpers';
import { R06 } from '../src';
import { wallOf } from '../src/fighter';
import type { World } from '../src/types';

const P2_BACK = 6; // P2 朝左，后 = 屏幕 6
/** 被防住后先走完打击停顿（停顿期间 act 不运行），再按 G 才会在同一帧生效 */
function blockThenSettle(w: World): void {
  until(w, blockEvent, IN(5, 'L'), IN(P2_BACK));
  while (w.hitstop > 0) run(w, 1, N, IN(P2_BACK));
}

describe('rules-0.6 推防', () => {
  it('防御硬直中按 G：扣 250 能量，进攻方被推开 1000，发出 pushblock 事件', () => {
    const w = duel6(300);
    w.fighters[1].meter = 600;
    blockThenSettle(w);
    const ax = w.fighters[0].x;
    const m0 = w.fighters[1].meter;
    run(w, 1, N, IN(P2_BACK, 'G'));
    expect(w.events.some(e => e.type === 'pushblock' && e.side === 1)).toBe(true);
    expect(w.fighters[1].meter).toBe(m0 - R06.pushblock.cost);
    expect(ax - w.fighters[0].x).toBe(R06.pushblock.distance);
    expect(w.fighters[1].mode).toBe('blockstun'); // 不缩短防御硬直
  });
  it('每段防御硬直只能一次', () => {
    const w = duel6(300);
    w.fighters[1].meter = 1000;
    blockThenSettle(w);
    const m0 = w.fighters[1].meter;
    run(w, 1, N, IN(P2_BACK, 'G'));
    run(w, 1, N, IN(P2_BACK));
    run(w, 1, N, IN(P2_BACK, 'G'));
    expect(w.fighters[1].meter).toBe(m0 - R06.pushblock.cost);
  });
  it('能量不足：不触发，G 不被消耗（硬直结束后的缓冲内照旧出投）', () => {
    const w = duel6(300);
    w.fighters[1].meter = 100;
    blockThenSettle(w);
    const m0 = w.fighters[1].meter;
    run(w, 1, N, IN(P2_BACK, 'G'));
    expect(w.fighters[1].meter).toBe(m0);
    expect(w.fighters[1].inp.used.G).toBeLessThan(w.fighters[1].inp.press.G);
  });
  it('0.5 不认推防', () => {
    const w = duel(300);
    w.fighters[1].meter = 1000;
    blockThenSettle(w);
    const m0 = w.fighters[1].meter;
    run(w, 1, N, IN(P2_BACK, 'G'));
    expect(w.fighters[1].meter).toBe(m0);
    expect(w.events.some(e => e.type === 'pushblock')).toBe(false);
  });
  it('进攻方背墙：推不动的部分改推防守方', () => {
    const w = duel6();
    w.fighters[0].x = -wallOf(w.fighters[0]) + 50;
    w.fighters[1].x = w.fighters[0].x + 600;
    w.fighters[1].meter = 1000;
    blockThenSettle(w);
    const gap0 = w.fighters[1].x - w.fighters[0].x;
    run(w, 1, N, IN(P2_BACK, 'G'));
    expect(w.fighters[0].x).toBe(-wallOf(w.fighters[0]));
    expect(w.fighters[1].x - w.fighters[0].x).toBe(gap0 + R06.pushblock.distance);
  });
});
```

同一个 `describe` 里再加（测试角色的 5SP 是飞行道具，见 `packages/spec/src/testing.ts`）：

```ts
  it('挡飞行道具时按 G 不触发，也不扣能量', () => {
    const w = duel6(1500);
    w.fighters[1].meter = 1000;
    until(w, blockEvent, IN(5, 'SP'), IN(P2_BACK));
    expect(w.fighters[1].pbMelee).toBe(false);
    while (w.hitstop > 0) run(w, 1, N, IN(P2_BACK));
    const m0 = w.fighters[1].meter;
    run(w, 1, N, IN(P2_BACK, 'G'));
    expect(w.fighters[1].meter).toBe(m0);
    expect(w.events.some(e => e.type === 'pushblock')).toBe(false);
  });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run packages/sim/test/rules06-pushblock.test.ts`
Expected: FAIL（没有 pushblock 事件）。

- [ ] **Step 3: 实现**

`packages/sim/src/act.ts`：

```ts
import { wallOf } from './fighter';
import { clamp } from './math';
import { R06, isV6 } from './rules06';

/** rules-0.6 推防：防御硬直中按 G，花能量把进攻方推开；进攻方背墙时剩余部分推防守方 */
export function tryPushblock(w: World, i: Side): boolean {
  const f = w.fighters[i];
  const A = w.fighters[1 - i]!;
  if (f.pbUsed || !f.pbMelee || f.meter < R06.pushblock.cost || !available(f.inp, 'G', w.af)) return false;
  consume(f.inp, 'G');
  f.meter -= R06.pushblock.cost;
  f.pbUsed = true;
  const dir = A.x !== f.x ? Math.sign(A.x - f.x) : -f.facing;
  const want = A.x + dir * R06.pushblock.distance;
  A.x = clamp(want, -wallOf(A), wallOf(A));
  const over = want - A.x;
  if (over !== 0) f.x = clamp(f.x - over, -wallOf(f), wallOf(f));
  w.events.push({ type: 'pushblock', side: i });
  return true;
}
```

`act()` 开头（`if (f.mode === 'attack')` 之前）加：

```ts
  if (f.mode === 'blockstun') { if (isV6(f)) tryPushblock(w, i); return; }
```

- [ ] **Step 4: 跑 sim 全部测试**

Run: `npx vitest run packages/sim`
Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/sim/src/act.ts packages/sim/test/rules06-pushblock.test.ts
git commit -m "feat(sim): rules-0.6 推防（防御硬直按 G，250 能量推开进攻方 1000）"
```

---

### Task 6: 规则版本贯通 harness 与战役

**Files:**
- Modify: `packages/harness/src/match.ts`（`MatchSpec.rules`）
- Modify: `packages/harness/src/batch.ts`（`BatchPlan.rules`、`MatchJob.rules`、`planBatch`、`planPairs`、`runJob`）
- Modify: `packages/eval/src/campaign-config.ts`（`rules` 字段）
- Modify: `packages/eval/src/tournament.ts`（`TournamentOpts.rules`）
- Modify: `packages/eval/src/cli.ts`（tournament 传 `cfg.rules`）
- Test: `packages/harness/test/rules.test.ts`、`packages/eval/test/campaign-config.test.ts`（追加）

**Interfaces:**
- Consumes: `RulesId`、`DEFAULT_RULES`（`@arena/sim`）。
- Produces: `MatchSpec.rules?: RulesId`；`MatchRecord.rules` 等于实际版本；`BatchPlan.rules?: RulesId`；`CampaignConfig.rules?: RulesId`；`TournamentOpts.rules?: RulesId`。

- [ ] **Step 1: 写失败的测试**

`packages/harness/test/rules.test.ts`（测试包的造法照抄 `match.test.ts`）：

```ts
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it, expect } from 'vitest';
import { loadPack } from '../src/pack';
import { runBrainMatch } from '../src/match';
import { planBatch } from '../src/batch';
import { TEST_BALANCE, writePack } from './fixtures';

const root = mkdtempSync(join(tmpdir(), 'arena-rules-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const pack = loadPack(writePack(root, 'gen'), { balance: TEST_BALANCE });

describe('规则版本贯通 harness', () => {
  it('MatchSpec.rules 决定记录和回放的版本；缺省 rules-0.5', async () => {
    const r5 = await runBrainMatch({ p1: { pack }, p2: { pack }, seed: 1, maxFrames: 300 });
    expect(r5.rules).toBe('rules-0.5');
    const r6 = await runBrainMatch({ p1: { pack }, p2: { pack }, seed: 1, maxFrames: 300, rules: 'rules-0.6' });
    expect(r6.rules).toBe('rules-0.6');
    expect(r6.replay?.rules).toBe('rules-0.6');
  });
  it('planBatch 把 rules 带进每个 job', () => {
    const e = [{ key: 'a', dir: 'A' }, { key: 'b', dir: 'B' }];
    const jobs = planBatch({ entrants: e, startXs: [1500], repeats: 1, seed: 1, rules: 'rules-0.6' });
    expect(jobs.every(j => j.rules === 'rules-0.6')).toBe(true);
  });
});
```

`packages/eval/test/campaign-config.test.ts` 的 `describe('战役配置')` 里追加（用文件顶部已有的 `write` 和 `ok`）：

```ts
  it('rules 字段：可选，只接受 rules-0.5 / rules-0.6', () => {
    expect(loadCampaign(write({ ...ok, rules: 'rules-0.6' })).rules).toBe('rules-0.6');
    expect(loadCampaign(write(ok)).rules).toBeUndefined();
    expect(() => loadCampaign(write({ ...ok, rules: 'rules-0.9' }))).toThrow(/rules/);
  });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run packages/harness/test/rules.test.ts packages/eval/test/campaign-config.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`packages/harness/src/match.ts`：

```ts
import { DEFAULT_RULES, RULES, runMatch, type Replay, type RulesId, type Side } from '@arena/sim';
export interface MatchSpec { p1: Entrant; p2: Entrant; seed: number; startX?: number; delay?: number; budget?: Partial<Budget>; maxFrames?: number; rules?: RulesId }
```

`runBrainMatch` 里：`const rules = spec.rules ?? DEFAULT_RULES;`，`base` 里 `rules`（替换 `RULES_VERSION`），`runMatch(..., { startX, maxFrames: spec.maxFrames, rules })`。

`packages/harness/src/batch.ts`：`BatchPlan` 和 `MatchJob` 都加 `rules?: RulesId`；`planBatch` 的 `jobs.push({...})` 加 `rules: plan.rules`；`planPairs` 的选项加 `rules?: RulesId` 并同样带进 job；`runJob` 调 `runBrainMatch` 时加 `rules: job.rules`。

`packages/eval/src/campaign-config.ts`：`CampaignConfig` 加 `/** 规则版本（缺省 rules-0.5） */ rules?: 'rules-0.5' | 'rules-0.6';`；zod schema 加 `rules: z.enum(['rules-0.5', 'rules-0.6']).optional(),`。

`packages/eval/src/tournament.ts`：`TournamentOpts` 加 `rules?: RulesId`；`runBatch({ entrants, startXs: o.startXs, repeats: o.repeats, seed: o.seed, rules: o.rules }, ...)`；`summary.json` 写入时加 `rules: o.rules ?? 'rules-0.5'`。

`packages/eval/src/cli.ts` 的 tournament 分支：`runTournament(works, { ..., rules: cfg.rules })`。

- [ ] **Step 4: 跑全部测试和类型检查**

Run: `npx vitest run` 然后 `pnpm -s typecheck`
Expected: 全部 PASS、无类型错误。

- [ ] **Step 5: 提交**

```bash
git add packages/harness/src/match.ts packages/harness/src/batch.ts packages/harness/test/rules.test.ts packages/eval/src/campaign-config.ts packages/eval/src/tournament.ts packages/eval/src/cli.ts packages/eval/test/campaign-config.test.ts
git commit -m "feat(harness,eval): 规则版本沿对局、批量、战役配置贯通"
```

---

### Task 7: 渲染新状态与距离遥测

**Files:**
- Modify: `packages/render/src/anim-map.ts`（`rise`、`roll`；0.6 倒地全程躺着）
- Modify: `packages/harness/src/telemetry.ts`（每回合距离统计）
- Test: `packages/render/test/anim-map.test.ts`（追加）、`packages/harness/test/telemetry.test.ts`（追加）

**Interfaces:**
- Produces: `RoundTelemetry.spacing: { frames: number; sum: number; far: number }`（`far` = 双方距离 > 2000 u 的帧数）。

- [ ] **Step 1: 写失败的测试**

`packages/render/test/anim-map.test.ts` 的 `describe('pickAnim')` 里追加（用文件里已有的 `pick` 和 `LENS`；`LENS` 里 `wakeup` 20 帧、没有 `roll`）：

```ts
  it('rules-0.6：倒地全程 knockdown，rise 按比例播 wakeup，roll 没有专用动作时用 dash_b/dash_f', () => {
    expect(pick({ rules: 'rules-0.6', mode: 'knockdown', t: 25, dur: 30 }).group).toBe('knockdown');
    // 0.5 倒地最后 20 帧播 wakeup，对照不变
    expect(pick({ mode: 'knockdown', t: 25, dur: 30 }).group).toBe('wakeup');
    expect(pick({ rules: 'rules-0.6', mode: 'rise', t: 6, dur: 12 })).toEqual({ group: 'wakeup', frame: 10 });
    expect(pick({ rules: 'rules-0.6', mode: 'roll', t: 3, dur: 24, rollDir: -1, facing: 1 }).group).toBe('dash_b');
    expect(pick({ rules: 'rules-0.6', mode: 'roll', t: 3, dur: 24, rollDir: 1, facing: 1 }).group).toBe('dash_f');
    expect(pick({ rules: 'rules-0.6', mode: 'roll', t: 3, dur: 24, rollDir: -1, facing: 1 }, { ...LENS, roll: 24 }).group).toBe('roll');
  });
```

`packages/harness/test/telemetry.test.ts` 的 `describe('TelemetryTracker')` 里追加（用文件里已有的 `world` 和 `endRound`；`world()` 起始双方相距 3000）：

```ts
  it('每回合记录距离：frames、sum、far（> 2000 u）', () => {
    const w = world(); const t = new TelemetryTracker();
    t.observe(w);
    t.observe(w);
    w.fighters[0].x = -500; w.fighters[1].x = 500;
    t.observe(w);
    const r = endRound(w, t); // endRound 里还会 observe 一次（距离 1000）
    expect(r.spacing).toEqual({ frames: 4, sum: 3000 + 3000 + 1000 + 1000, far: 2 });
  });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run packages/render/test/anim-map.test.ts packages/harness/test/telemetry.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`anim-map.ts` 的 `switch`：

```ts
    case 'knockdown': {
      if (f.rules === 'rules-0.6') { p = hold('knockdown', Math.max(0, f.t - (opts.holdFirst ?? 0))); break; }
      const left = f.dur - f.t;
      const w = n('wakeup');
      p = w && left <= w ? hold('wakeup', w - left) : hold('knockdown', Math.max(0, f.t - (opts.holdFirst ?? 0)));
      break;
    }
    case 'rise': p = scaled('wakeup'); break;
    case 'roll': p = n('roll') ? scaled('roll') : scaled(f.rollDir === f.facing ? 'dash_f' : 'dash_b'); break;
```

`telemetry.ts`：`RoundTelemetry` 加 `spacing: { frames: number; sum: number; far: number }`；类里加私有累计 `private spacing = { frames: 0, sum: 0, far: 0 };`；`observe(w)` 开头在 `w.phase === 'fight'` 时：

```ts
    if (w.phase === 'fight') {
      const d = Math.abs(w.fighters[1].x - w.fighters[0].x);
      this.spacing.frames++;
      this.spacing.sum += d;
      if (d > 2000) this.spacing.far++;
    }
```

`finish()` 生成回合记录时带上 `spacing: this.spacing`，然后重置为 `{ frames: 0, sum: 0, far: 0 }`。

- [ ] **Step 4: 跑全部测试**

Run: `npx vitest run`
Expected: 全部 PASS。若有快照测试因 `RoundTelemetry` 多了 `spacing` 而失败，检查确为新增字段后用 `npx vitest run -u <那个文件>` 更新快照。

- [ ] **Step 5: 提交**

```bash
git add packages/render/src/anim-map.ts packages/render/test/anim-map.test.ts packages/harness/src/telemetry.ts packages/harness/test/telemetry.test.ts
git commit -m "feat(render,harness): rules-0.6 起身/滚动的动作选择；每回合距离遥测"
```

---

### Task 8: 回测（S2 作品，rules-0.5 对 rules-0.6）

**Files:**
- Create: `eval/campaigns/s2-backtest-r05.json`、`eval/campaigns/s2-backtest-r06.json`
- Create: `packages/eval/src/spacing.ts`
- Modify: `packages/eval/src/cli.ts`（`spacing` 子命令）
- Test: `packages/eval/test/spacing.test.ts`
- Create: `docs/balance/2026-12-05-s3-backtest.md`（回测结果）

**Interfaces:**
- Consumes: Task 6 的 `CampaignConfig.rules`、Task 7 的 `RoundTelemetry.spacing`、`tournament-own/summary.json`（`works[].key/dir`、`results[].replayFile`；每个 match 文件是 `{ job, record }`，`record.telemetry[]`、`record.p1.id`）。
- Produces: `spacingReport(tournamentDir: string, projSlotsOf?: (dir: string) => Set<string>): SpacingRow[]`，`SpacingRow = { key: string; avgDist: number; farPct: number; projDamagePct: number }`；`projSlotsOf` 缺省读作品包判断哪些槽位是飞行道具。

- [ ] **Step 1: 写失败的测试**

`packages/eval/test/spacing.test.ts`：

```ts
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { spacingReport } from '../src/spacing';

const slot = (damage: number) => ({ uses: 1, hit: 1, block: 0, whiff: 0, damage });
const round = (frames: number, sum: number, far: number, s0: Record<string, unknown>, s1: Record<string, unknown>) =>
  ({ spacing: { frames, sum, far }, sides: [{ slots: s0 }, { slots: s1 }] });

describe('spacingReport', () => {
  it('按作品汇总平均距离、>2m 占比、飞行道具伤害占比', () => {
    const dir = mkdtempSync(join(tmpdir(), 'spacing-'));
    mkdirSync(join(dir, 'matches'));
    const m0 = join(dir, 'matches', '0.json'), m1 = join(dir, 'matches', '1.json');
    writeFileSync(m0, JSON.stringify({ record: { telemetry: [round(10, 15000, 2, { '5SP': slot(50), '5L': slot(50) }, { '5H': slot(100) })] } }));
    writeFileSync(m1, JSON.stringify({ record: { telemetry: [round(10, 15000, 4, { '5H': slot(100) }, { '5L': slot(40) })] } }));
    writeFileSync(join(dir, 'summary.json'), JSON.stringify({
      works: [{ key: 'a', dir: 'A' }, { key: 'b', dir: 'B' }],
      results: [{ p1: 'a', p2: 'b', replayFile: m0 }, { p1: 'b', p2: 'a', replayFile: m1 }],
    }));
    const rows = spacingReport(dir, d => new Set(d === 'A' ? ['5SP'] : []));
    const a = rows.find(r => r.key === 'a')!;
    expect(a.avgDist).toBe(1500);        // 两场各 frames=10、sum=15000
    expect(a.farPct).toBe(0.3);          // far 共 6 / 20 帧
    expect(a.projDamagePct).toBe(50 / 140); // a 的总伤害：50 + 50 + 40；其中 5SP 50
    expect(rows.find(r => r.key === 'b')!.projDamagePct).toBe(0);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run packages/eval/test/spacing.test.ts`
Expected: FAIL，`spacingReport` 不存在。

- [ ] **Step 3: 实现**

`packages/eval/src/spacing.ts`：

```ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPack, type MatchRecord } from '@arena/harness';

export interface SpacingRow { key: string; avgDist: number; farPct: number; projDamagePct: number }

/** 作品包里哪些槽位是飞行道具 */
export function packProjectileSlots(dir: string): Set<string> {
  const moves = loadPack(dir).fighter.moves as Record<string, { block: string } | undefined>;
  return new Set(Object.keys(moves).filter(k => moves[k]?.block === 'projectile'));
}

/** 读循环赛目录：每件作品参加的全部对局的平均距离、远距离（>2 m）帧占比、飞行道具伤害占比 */
export function spacingReport(tournamentDir: string, projSlotsOf: (dir: string) => Set<string> = packProjectileSlots): SpacingRow[] {
  const s = JSON.parse(readFileSync(join(tournamentDir, 'summary.json'), 'utf8')) as {
    works: { key: string; dir: string }[]; results: { p1: string; p2: string; replayFile: string | null }[];
  };
  const projSlots = new Map(s.works.map(w => [w.key, projSlotsOf(w.dir)]));
  const acc = new Map(s.works.map(w => [w.key, { frames: 0, sum: 0, far: 0, dmg: 0, proj: 0 }]));
  for (const r of s.results) {
    if (!r.replayFile) continue;
    const { record } = JSON.parse(readFileSync(r.replayFile, 'utf8')) as { record: MatchRecord };
    for (const [side, key] of [[0, r.p1], [1, r.p2]] as const) {
      const a = acc.get(key)!;
      for (const t of record.telemetry) {
        a.frames += t.spacing.frames; a.sum += t.spacing.sum; a.far += t.spacing.far;
        for (const [slot, st] of Object.entries(t.sides[side].slots)) {
          a.dmg += st!.damage;
          if (projSlots.get(key)!.has(slot)) a.proj += st!.damage;
        }
      }
    }
  }
  return [...acc].map(([key, a]) => ({
    key,
    avgDist: a.frames ? Math.round(a.sum / a.frames) : 0,
    farPct: a.frames ? a.far / a.frames : 0,
    projDamagePct: a.dmg ? a.proj / a.dmg : 0,
  }));
}
```

`cli.ts` 加子命令：

```ts
  if (cmd === 'spacing' && file) {
    const cfg = loadCampaign(file);
    const rows = spacingReport(join(campaignDir(cfg), 'tournament-own'));
    console.log(['作品 | 平均距离 | >2m 占比 | 飞行道具伤害占比', ...rows.map(r =>
      `${r.key} | ${r.avgDist} | ${(r.farPct * 100).toFixed(1)}% | ${(r.projDamagePct * 100).toFixed(1)}%`)].join('\n'));
    return 0;
  }
```

两份回测配置：复制 `eval/campaigns/s2-champion.json`，改 `name` 为 `s2-backtest-r05` / `s2-backtest-r06`，`rules` 分别为 `rules-0.5` / `rules-0.6`，删掉 `practice`，并加 `workspaces`：每个参赛配置的 `<id>/champion` 指向它在 S2 里的工作区（相对 root `E:/arena-runs`），例如：

```json
"workspaces": {
  "claude-opus-5-5-xhigh@claude/champion": ["runs/campaigns/s2-champion/claude-opus-5-5-xhigh@claude/champion/claude-a1"]
}
```

每个参赛配置的工作区目录名用 `ls E:/arena-runs/runs/campaigns/s2-champion/<id>/champion/` 查到的实际名字（`claude-a1`、`codex-a1`、`opencode-a1`、`grok-a1`、`antigravity-a1`）。

- [ ] **Step 4: 跑测试，然后跑回测**

Run: `npx vitest run packages/eval/test/spacing.test.ts`
Expected: PASS。

回测（每个几分钟，后台跑，日志写到 `E:/fg-scratch/logs/`）：

```bash
pnpm eval tournament eval/campaigns/s2-backtest-r05.json
pnpm eval tournament eval/campaigns/s2-backtest-r06.json
pnpm eval score eval/campaigns/s2-backtest-r05.json
pnpm eval score eval/campaigns/s2-backtest-r06.json
pnpm eval spacing eval/campaigns/s2-backtest-r05.json
pnpm eval spacing eval/campaigns/s2-backtest-r06.json
```

Expected：r05 的得分率与 S2 v10 的 own 循环赛一致（同输入、同规则；不一致说明 0.5 行为被改动，停下来查）。不发布（`publish`）回测结果。

- [ ] **Step 5: 写回测记录并提交**

`docs/balance/2026-12-05-s3-backtest.md` 记录：两份规则下每件作品的得分率、平均距离、>2m 占比、飞行道具伤害占比；对照设计文档 4d 的四条指标逐条判断（距离是否上升、飞行道具占比是否上升、astra/sol 胜率是否下降、有没有新的一招鲜）；列出建议调整的数值（若有）。

```bash
git add eval/campaigns/s2-backtest-r05.json eval/campaigns/s2-backtest-r06.json packages/eval/src/spacing.ts packages/eval/src/cli.ts packages/eval/test/spacing.test.ts docs/balance/2026-12-05-s3-backtest.md
git commit -m "eval: S3 回测——S2 作品在 rules-0.5 与 rules-0.6 下的距离与得分对比"
```
