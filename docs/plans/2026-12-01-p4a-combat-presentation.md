# P4a 打击与动作表现 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让一场回放看得出"打了什么"：投技有抓、举、摔的成对动作，受击按轻重、防御、被扫倒、被打飞各有姿态，命中有分级的震屏、火花、闪白，KO 有特写，观战界面默认干净、两边好区分。

**Architecture:** 全部在表现层（`packages/render`、`apps/arena`），不碰 `packages/sim`、规则、平衡版本，所以所有已有回放（p2-first、p3d-mirror）都能直接用新画面重放。表现状态一律由 `World` 当前状态**无状态地推导**（拖动进度条、跳帧都不会错乱）：纯函数放在新模块 `presentation.ts`，用 Vitest 直接测；`FighterView` 增加一层"姿态层"（在动画之上叠加位移和倾斜），`ArenaRenderer` 把两者接起来。投技的抓取点用角色骨骼的世界坐标算，所以自动适配 P4b 的体型。

**Tech Stack:** TypeScript、Babylon.js（`NullEngine` 做单测）、Vitest、Vite。

**Spec:** 无独立设计文档。依据：用户 2026-11-30 的意见（"动作表现是核心"：投技要有动作、要把对方摔起来扔下去；下段踢要踢倒；角色之间差异要大）、P4b 设计文档 `docs/specs/2026-11-30-p4b-body-shape-design.md`（体型随骨架缩放）、对 p2-first 第 5 场第 779–812 帧的观察（见下）。

## 现状观察（决定了任务划分）

- 投技：模拟里投方进入 `throw`，成立时被投方进入 `thrown`（7 帧拆投窗口），窗口结束同一帧被投方进入 `knockdown`（硬倒地 40 帧），投方进入 `recover`（20 帧）。画面上被投方在 `thrown` 期间只是原地播 `HURT` 姿势、和投方身体互相穿插，下一帧直接躺下，没有举起和摔下。
- 命中停顿已经在模拟里有（`RULES.hitstop` 命中 8 帧、防御 6 帧）；画面只有固定幅度 0.004 m 的左右抖动，所有命中一样。
- 受击只有一个 `hitstun` 动作按剩余时间缩放；`launched` 直接定格在 `hitstun`；倒地只有一个 `knockdown` 动作，扫腿、投技、打飞的倒地看起来一样。
- 火花只有 4 种、数量固定，没有区分轻重；没有地面尘土；没有受击闪白；KO 没有特写。
- 回放页默认打开判定框、帧数据面板、事件日志、血量曲线；两个角色同模（镜像战）时靠不出差别，顶栏只写角色名。

## Global Constraints

- 不改 `packages/sim`、`packages/spec`、平衡参数、`REACTION_DELAY`；模拟的位置、帧数、哈希不能因本计划变化。每个任务结束都要跑 `pnpm vitest run packages/sim`，确定性快照必须不变。
- 表现状态只由 `World` 推导，不能在渲染器里累计"上一帧发生了什么"来决定姿态（唯一例外：闪白和震屏这类瞬时效果，丢了无害，见 Task 5）。
- 尺寸一律用米（渲染单位）；来自模拟的数用 u（1 m = 1000 u）。
- 抓取点、尘土位置要从骨骼世界坐标算，不能写死身高（P4b 之后角色身高 0.85–1.20 倍）。
- 用 LF 写文件，提交前 `git ls-files --eol` 检查。提交说明末尾加 `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`。
- 不合并、不推送，除非用户确认。在 worktree `E:/fightinggame-p4a`（分支 `feat/p4a`）里做。

## 计划层面的裁定

1. **姿态层放在新的 `poseNode` 上**（根节点和模型之间），不直接改动画驱动的骨骼：切换动画时 `FighterView.show` 会复位所有骨骼，姿态层不受影响，也不会把偏移写进骨骼。倾斜绕胸部旋转，方向相对面朝方向（正 = 向后仰），所以左右两边的角色用同一套数值。
2. **投技只做一套通用的举、摔过程**，所有角色共用，不要求模型自己做配对动画（那是以后的评比项）。被投方的 `knockdown` 动画照播，姿态层负责把它从举起位置送回模拟给出的落点；**落点永远是模拟的 x**，姿态层的偏移在最后一帧必须回到 0。
3. **不新增模拟事件**。被投方的"是不是被投后倒地"靠 `A.mode === 'recover' && A.t === D.t && D.kd === 'hard'` 推导（两边在同一帧由 `setMode` 同时进入各自状态，`t` 同步增长）；指令投靠 `A.mode === 'attack'` 且招式是 `command_grab` 推导。极小概率的巧合（别的原因同帧倒地）只会让画面多举一次，不影响任何结果。
4. **扫腿倒地**：被投、被打飞之外的倒地，若对手正在出一个 `guard === 'low'` 且会倒地的招，就用"铲倒"姿态。招式是否"下段"取自招式数据，不靠槽位名字。
5. **观战界面**：判定框默认关；事件日志、帧数据面板、血量曲线收进"分析"面板，按 `A` 键或点按钮展开；回放页进度条保留。顶栏名字带模型名（取清单 `author.model`）。两个角色脚下各有一个颜色圆环（P1 橙、P2 蓝）。

## Review Focus

1. **拖动进度条到投技中间**：直接跳到被投方 `thrown` 的第 4 帧、`knockdown` 的第 9 帧，姿态必须和连续播放到那一帧时一致（Task 1、Task 3 测试：同一个 `World` 调两次得到同一结果）。
2. **投方被打断**：`tickThrown` 发现投方不在 `throw` 时放开被投方回到中立。此时被投方不能再被"举着"（Task 1 测试：`A.mode !== 'throw'` 时没有投技阶段）。
3. **高个子投矮个子、矮个子投高个子**：抓取点按投方骨骼算；落点按被投方自己的位置，两者身高差很大时不能出现被投方悬在空中或陷进地里（Task 3 测试：体型 0.85 与 1.20 互投，最后一帧偏移为 0）。
4. **镜像战里分不清谁是谁**：同一个角色两边都是纸鹤（Task 6：脚下圆环 + 顶栏模型名）。
5. **没有对应动画的角色**：模型自己造的角色可能少了某个通用动作，`pickAnim` 找不到就回 `idle`；姿态层在这种情况下也必须正常工作，不能因为缺动画抛错（Task 2 测试）。

---

## 文件结构

| 文件 | 职责 |
|---|---|
| `packages/render/src/presentation.ts`（新） | 纯函数：`throwStageOf`、`heldTarget`、`throwPose`、`reactionPose`、`sweepStageOf`、`koFocus`、`hitPower`。不依赖 Babylon |
| `packages/render/src/fighter-view.ts` | `poseNode`、`setPose`、`worldPos` 已有；新增 `flash` |
| `packages/render/src/camera.ts` | `shakeOffset` 加强度参数；`koFrame` |
| `packages/render/src/effects.ts` | `Sparks.burst` 加强度；新增 `slam` 尘土；新增 `SideMarkers` |
| `packages/render/src/arena-renderer.ts` | 每帧算姿态并应用；记录命中强度；KO 镜头 |
| `apps/arena/src/replay-ui.ts`、`style.css`、`index.html`、`play.ts` | 判定框默认关、分析面板、模型名 |
| `packages/render/test/presentation.test.ts`（新）、`fighter-view.test.ts`、`camera-loop.test.ts`、`renderer.test.ts` | 测试 |

---

### Task 1: 表现推导（纯函数）

**Files:**
- Create: `packages/render/src/presentation.ts`
- Modify: `packages/render/src/index.ts`（`export * from './presentation';`）
- Test: `packages/render/test/presentation.test.ts`

**Interfaces:**
- Produces:
  - `type Pose = { dx: number; dy: number; tilt: number }`（米、米、弧度；`tilt` 正 = 相对面朝方向向后仰）
  - `ZERO_POSE: Pose`
  - `type ThrowStage = { stage: 'held' | 'flight'; p: number; thrower: Side }`（`p` ∈ [0, 1]）
  - `FLIGHT_FRAMES = 18`、`SWEEP_FRAMES = 16`
  - `throwStageOf(w: World, victim: Side): ThrowStage | null`
  - `sweepStageOf(w: World, victim: Side): { p: number } | null`
  - `reactionPose(w: World, side: Side): Pose`（受击、防御、打飞、扫腿；不含投技）
  - `hitPower(e: Extract<SimEvent, { type: 'hit' }>): number`（0.6–2.0）
  - `koFocus(w: World): { loser: Side; k: number } | null`

- [ ] **Step 1: 写失败的测试**

```ts
// packages/render/test/presentation.test.ts
import { describe, it, expect } from 'vitest';
import { createWorld, step, type World } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { FLIGHT_FRAMES, hitPower, koFocus, reactionPose, sweepStageOf, throwStageOf, ZERO_POSE } from '../src/presentation';

const IN = (dir = 5, ...b: ('L' | 'H' | 'SP' | 'G')[]) => ({ dir, buttons: b.reduce((m, k) => m | { L: 1, H: 2, SP: 4, G: 8 }[k], 0) });
const N = IN();
const duel = (x = 700) => createWorld(makeTestFighter('a'), makeTestFighter('b'), { startX: x });
const run = (w: World, n: number, p1 = N, p2 = N) => { for (let i = 0; i < n; i++) step(w, [p1, p2]); };

/** P1 投 P2，直到被投方进入 thrown */
function toThrown(): World {
  const w = duel(450);
  run(w, 1, IN(5, 'G'));
  for (let i = 0; i < 20 && w.fighters[1].mode !== 'thrown'; i++) run(w, 1);
  expect(w.fighters[1].mode).toBe('thrown');
  return w;
}

describe('投技阶段', () => {
  it('被投方 thrown：举起阶段，p 随 t 增长', () => {
    const w = toThrown();
    const s = throwStageOf(w, 1)!;
    expect(s).toMatchObject({ stage: 'held', thrower: 0 });
    expect(s.p).toBe(w.fighters[1].t / w.fighters[1].dur);
    run(w, 3);
    expect(throwStageOf(w, 1)!.p).toBeGreaterThan(s.p);
  });
  it('投方不是被投方的对手：投方自己没有阶段', () => {
    expect(throwStageOf(toThrown(), 0)).toBeNull();
  });
  it('投技成立后被投方硬倒地：飞行阶段，t 达到 FLIGHT_FRAMES 后结束', () => {
    const w = toThrown();
    for (let i = 0; i < 20 && w.fighters[1].mode !== 'knockdown'; i++) run(w, 1);
    expect(w.fighters[1].mode).toBe('knockdown');
    expect(throwStageOf(w, 1)).toMatchObject({ stage: 'flight', p: 0, thrower: 0 });
    run(w, 8);
    const mid = throwStageOf(w, 1)!;
    expect(mid.stage).toBe('flight');
    expect(mid.p).toBeCloseTo(w.fighters[1].t / FLIGHT_FRAMES, 5);
    run(w, FLIGHT_FRAMES);
    expect(throwStageOf(w, 1)).toBeNull();
  });
  it('投方在窗口内被打断：不再举着被投方', () => {
    const w = toThrown();
    w.fighters[0].mode = 'hitstun'; // 模拟被打断
    expect(throwStageOf(w, 1)).toBeNull();
  });
  it('同一个 World 调两次结果相同（拖动进度条不会错乱）', () => {
    const w = toThrown();
    expect(throwStageOf(w, 1)).toEqual(throwStageOf(w, 1));
  });
  it('普通命中后的倒地不算投技', () => {
    const w = duel(450);
    w.fighters[1].mode = 'knockdown'; w.fighters[1].kd = 'hard'; w.fighters[1].t = 3; w.fighters[1].dur = 40;
    expect(throwStageOf(w, 1)).toBeNull();
  });
});

describe('受击姿态', () => {
  it('站着不动：零姿态', () => {
    expect(reactionPose(duel(), 0)).toEqual(ZERO_POSE);
  });
  it('受击硬直：向后退并后仰，随剩余时间减弱，面朝方向取反则位移取反', () => {
    const w = duel();
    const f = w.fighters[0];
    f.mode = 'hitstun'; f.dur = 20; f.t = 0; f.facing = 1;
    const a = reactionPose(w, 0);
    expect(a.dx).toBeLessThan(0);
    expect(a.tilt).toBeGreaterThan(0);
    f.t = 15;
    expect(Math.abs(reactionPose(w, 0).dx)).toBeLessThan(Math.abs(a.dx));
    f.facing = -1; f.t = 0;
    expect(reactionPose(w, 0).dx).toBeGreaterThan(0);
  });
  it('防御硬直比受击轻', () => {
    const w = duel();
    const f = w.fighters[0];
    f.dur = 20; f.t = 0;
    f.mode = 'hitstun'; const hit = reactionPose(w, 0);
    f.mode = 'blockstun'; const block = reactionPose(w, 0);
    expect(Math.abs(block.dx)).toBeLessThan(Math.abs(hit.dx));
    expect(block.tilt).toBeLessThan(hit.tilt);
  });
  it('被打飞：上升时倾斜小，落下时倾斜大', () => {
    const w = duel();
    const f = w.fighters[0];
    f.mode = 'launched'; f.vy = 100;
    const up = reactionPose(w, 0).tilt;
    f.vy = -70;
    expect(reactionPose(w, 0).tilt).toBeGreaterThan(up);
  });
});

describe('扫腿倒地', () => {
  it('对手正在出下段会倒地的招、自己刚倒地：铲倒阶段', () => {
    const w = duel(450);
    const [a, b] = w.fighters;
    a.mode = 'attack'; a.move = '2L'; a.mf = 12; a.contact = true;
    a.def = { ...a.def, moves: { ...a.def.moves, '2L': { ...a.def.moves['2L']!, guard: 'low', knockdown: 'hard' } } };
    b.mode = 'knockdown'; b.kd = 'hard'; b.t = 4; b.dur = 40;
    expect(sweepStageOf(w, 1)).toEqual({ p: 4 / 16 });
    b.t = 20;
    expect(sweepStageOf(w, 1)).toBeNull();
  });
  it('中段或上段的倒地招不算扫腿', () => {
    const w = duel(450);
    const [a, b] = w.fighters;
    a.mode = 'attack'; a.move = '5H'; a.mf = 12; a.contact = true;
    a.def = { ...a.def, moves: { ...a.def.moves, '5H': { ...a.def.moves['5H']!, guard: 'mid', knockdown: 'hard' } } };
    b.mode = 'knockdown'; b.kd = 'hard'; b.t = 4; b.dur = 40;
    expect(sweepStageOf(w, 1)).toBeNull();
  });
});

describe('命中强度与 KO', () => {
  it('伤害越高强度越高，夹在 0.6–2.0', () => {
    const e = (damage: number) => ({ type: 'hit', attacker: 0, slot: '5L', damage, counter: false, combo: 1 }) as const;
    expect(hitPower(e(10))).toBe(0.6);
    expect(hitPower(e(100))).toBeCloseTo(1, 5);
    expect(hitPower(e(350))).toBe(2);
    expect(hitPower({ ...e(100), counter: true })).toBeGreaterThan(hitPower(e(100)));
  });
  it('KO：输家进入 ko 后，k 从 0 涨到 1', () => {
    const w = duel();
    const f = w.fighters[1];
    f.mode = 'ko'; f.t = 0;
    expect(koFocus(w)).toEqual({ loser: 1, k: 0 });
    f.t = 10;
    expect(koFocus(w)!.k).toBeCloseTo(0.5, 5);
    f.t = 99;
    expect(koFocus(w)!.k).toBe(1);
    f.mode = 'stand';
    expect(koFocus(w)).toBeNull();
  });
});
```

注：若 `makeTestFighter` 的 5L / 2L / 5H 与上面不一致，按 `packages/spec/src/testing.ts` 实际槽位调整，断言不变；`throwStageOf(w, 1)` 在 `knockdown` 刚开始那一帧的 `p` 若因 `t` 在同一步内已经 +1 而不是 0，把该断言改成 `p` 小于 `1 / FLIGHT_FRAMES + 1e-9`（两者都表示"飞行刚开始"）。投技起手需要两人距离在 900 u 以内（`startX: 450` 即两人相距 900）。

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/render/test/presentation.test.ts`
Expected: FAIL，找不到 `../src/presentation`。

- [ ] **Step 3: 实现**

```ts
// packages/render/src/presentation.ts
import { RULES, moveOf, type Side, type SimEvent, type World } from '@arena/sim';

/** 叠加在动画之上的姿态：位移（米）与倾斜（弧度，正 = 相对面朝方向向后仰） */
export interface Pose { dx: number; dy: number; tilt: number }
export const ZERO_POSE: Pose = { dx: 0, dy: 0, tilt: 0 };

/** 投技成立后被投方"飞行"（从举起位置回到落点）的帧数；铲倒表现的帧数 */
export const FLIGHT_FRAMES = 18;
export const SWEEP_FRAMES = 16;

export interface ThrowStage { stage: 'held' | 'flight'; p: number; thrower: Side }

/**
 * 被投方（victim）此刻处于投技的哪个阶段；不是被投状态返回 null。
 * 只看 World：held = 拆投窗口内被举着；flight = 投技成立后头 FLIGHT_FRAMES 帧里被摔向落点。
 * 投技成立那一帧，双方各自由 setMode 同时进入 knockdown / recover，所以 t 相等；指令投靠招式类型识别。
 */
export function throwStageOf(w: World, victim: Side): ThrowStage | null {
  const D = w.fighters[victim];
  const thrower = (1 - victim) as Side;
  const A = w.fighters[thrower];
  if (D.mode === 'thrown') {
    return A.mode === 'throw' && D.dur > 0 ? { stage: 'held', p: Math.min(1, D.t / D.dur), thrower } : null;
  }
  if (D.mode === 'knockdown' && D.kd === 'hard' && D.t < FLIGHT_FRAMES) {
    const normal = A.mode === 'recover' && A.t === D.t;
    const command = A.mode === 'attack' && moveOf(A)?.block === 'command_grab';
    if (normal || command) return { stage: 'flight', p: D.t / FLIGHT_FRAMES, thrower };
  }
  return null;
}

/** 被扫腿（对手的下段倒地招）放倒后的头 SWEEP_FRAMES 帧 */
export function sweepStageOf(w: World, victim: Side): { p: number } | null {
  const D = w.fighters[victim];
  const A = w.fighters[1 - victim]!;
  if (D.mode !== 'knockdown' || D.t >= SWEEP_FRAMES || throwStageOf(w, victim)) return null;
  const m = A.mode === 'attack' ? moveOf(A) : null;
  if (!m || m.guard !== 'low' || m.knockdown === 'none') return null;
  return { p: D.t / SWEEP_FRAMES };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** 受击、防御、被打飞、被扫腿的姿态（不含投技，投技的位置依赖骨骼，由渲染器算） */
export function reactionPose(w: World, side: Side): Pose {
  const f = w.fighters[side];
  const back = -f.facing; // 世界坐标里"向后"的方向
  const left = f.dur > 0 ? clamp((f.dur - f.t) / f.dur, 0, 1) : 0;
  switch (f.mode) {
    case 'hitstun': return { dx: back * 0.07 * left, dy: 0, tilt: 0.22 * left };
    case 'blockstun': return { dx: back * 0.035 * left, dy: 0, tilt: 0.06 * left };
    case 'launched': return { dx: 0, dy: 0, tilt: 0.5 * clamp(1 - f.vy / RULES.launchVy, 0, 2) };
    case 'knockdown': {
      const s = sweepStageOf(w, side);
      if (!s) return ZERO_POSE;
      const arc = Math.sin(Math.PI * s.p);
      return { dx: 0, dy: 0.25 * arc, tilt: 1.1 * arc };
    }
    default: return ZERO_POSE;
  }
}

/** 命中的强度：按伤害，当身 / 反击加成；用于震屏和火花大小 */
export function hitPower(e: Extract<SimEvent, { type: 'hit' }>): number {
  return clamp((e.damage / 100) * (e.counter ? 1.3 : 1), 0.6, 2);
}

/** KO 特写：输家进入 ko 后 20 帧内 k 由 0 涨到 1 */
export function koFocus(w: World): { loser: Side; k: number } | null {
  for (const side of [0, 1] as const) {
    const f = w.fighters[side];
    if (f.mode === 'ko') return { loser: side, k: clamp(f.t / 20, 0, 1) };
  }
  return null;
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm vitest run packages/render/test/presentation.test.ts`
Expected: PASS（全部）。

- [ ] **Step 5: 提交**

```bash
git add packages/render/src/presentation.ts packages/render/src/index.ts packages/render/test/presentation.test.ts
git commit -m "feat(render): stateless presentation derivation (throw stages, reaction poses, sweep, KO focus)"
```

---

### Task 2: 姿态层（FighterView）

**Files:**
- Modify: `packages/render/src/fighter-view.ts`
- Test: `packages/render/test/fighter-view.test.ts`

**Interfaces:**
- Consumes: `Pose` from Task 1
- Produces:
  - `FighterView.setPose(p: Pose, pivot?: string): void`：位移和绕 `pivot` 骨骼（缺省 `chest`，缺失则用原点）的倾斜；`ZERO_POSE` 时完全复位
  - `FighterView.pivotOf(name: string): { x: number; y: number }`：骨骼在根坐标里的位置（米，x 为沿面朝方向）
  - `FighterView.flash(frames: number): void`、`FighterView.tickFlash(): void`

- [ ] **Step 1: 写失败的测试**（加到 `fighter-view.test.ts` 的 `describe('FighterView')` 里）

```ts
  it('姿态层：位移与倾斜叠加在动画上；归零后完全复位；不改动画骨骼', async () => {
    const { scene, asset } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    v.place(1000, 0, 1);
    v.show({ group: 'idle', frame: 0 });
    const rest = v.worldPos('head');
    v.setPose({ dx: 0.5, dy: 0.2, tilt: 0 });
    const moved = v.worldPos('head');
    expect(moved.x - rest.x).toBeCloseTo(0.5, 4);
    expect(moved.y - rest.y).toBeCloseTo(0.2, 4);
    v.setPose({ dx: 0, dy: 0, tilt: Math.PI / 2 }); // 向后仰 90°：头跑到胸的后方（面朝 +x 时是 -x）
    const chest = v.worldPos('chest');
    const head = v.worldPos('head');
    expect(head.x).toBeLessThan(chest.x - 0.1);
    expect(Math.abs(head.y - chest.y)).toBeLessThan(0.05);
    v.setPose({ dx: 0, dy: 0, tilt: 0 });
    const back = v.worldPos('head');
    expect(back.x).toBeCloseTo(rest.x, 4);
    expect(back.y).toBeCloseTo(rest.y, 4);
  });
  it('姿态层：面朝 -x 时倾斜方向相对面朝方向，位移 dx 是世界方向', async () => {
    const { scene, asset } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    v.place(1000, 0, -1);
    v.show({ group: 'idle', frame: 0 });
    v.setPose({ dx: 0, dy: 0, tilt: Math.PI / 2 });
    expect(v.worldPos('head').x).toBeGreaterThan(v.worldPos('chest').x + 0.1); // 面朝 -x，后仰 = 头向 +x
    v.setPose({ dx: 0.3, dy: 0, tilt: 0 });
    const x0 = (v.setPose({ dx: 0, dy: 0, tilt: 0 }), v.worldPos('head').x);
    v.setPose({ dx: 0.3, dy: 0, tilt: 0 });
    expect(v.worldPos('head').x - x0).toBeCloseTo(0.3, 4);
  });
  it('缺少 pivot 骨骼或没有对应动画：不抛错', async () => {
    const { scene, asset } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    expect(() => v.setPose({ dx: 0, dy: 0, tilt: 0.3 }, 'no_such_bone')).not.toThrow();
    expect(() => v.show({ group: 'no_such_clip', frame: 3 })).not.toThrow();
  });
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/render/test/fighter-view.test.ts`
Expected: FAIL（`setPose` 不存在）。

- [ ] **Step 3: 实现**

`FighterView`：新增私有 `pose: TransformNode`（构造时创建，父节点为 `root`，把 `inst.rootNodes` 的父节点改成它）；`setPose`：

```ts
  private flashLeft = 0;

  /** 骨骼在根坐标里的位置（米；x 沿面朝方向）。取不到骨骼时返回原点 */
  pivotOf(name: string): { x: number; y: number } {
    if (!this.nodes.has(name)) return { x: 0, y: 0 };
    const w = this.worldPos(name);
    const rootPos = this.root.getAbsolutePosition();
    const sign = this.root.rotation.y === 0 ? 1 : -1;
    return { x: (w.x - rootPos.x) * sign, y: w.y - rootPos.y };
  }

  /** 叠加姿态：dx/dy 为世界方向的位移（米）；tilt 绕 pivot 骨骼旋转，正 = 相对面朝方向向后仰 */
  setPose(p: Pose, pivot = 'chest'): void {
    this.pose.position.set(0, 0, 0);
    this.pose.rotation.set(0, 0, 0);
    if (p.dx === 0 && p.dy === 0 && p.tilt === 0) { this.root.position.copyFrom(this.base); return; }
    const c = this.pivotOf(pivot); // 先在零姿态下量
    const cos = Math.cos(p.tilt), sin = Math.sin(p.tilt);
    this.pose.rotation.z = p.tilt;
    this.pose.position.set(c.x - (c.x * cos - c.y * sin), c.y - (c.x * sin + c.y * cos), 0);
    this.root.position.set(this.base.x + p.dx, this.base.y + p.dy, this.base.z);
  }
```

要点：`place()` 现在把位置写到 `this.base`（Vector3）再复制给 `root.position`；`setPose` 在 `place` 之后调用，以 `base` 为准，所以不会累加。`pivotOf` 在姿态归零（`pose.position/rotation` 清零）之后量，避免把上一帧的姿态量进去（`setPose` 开头先清零就是为此）。倾斜轴：`pose` 在 `root` 的局部坐标里旋转，`root.rotation.y = π`（面朝 -x）时局部 z 轴翻转，倾斜方向自然相对面朝方向。

`show()` 里"复位所有骨骼"的循环不动。`flash`：

```ts
  /** 受击闪白：给全部网格打上白色覆盖层，frames 个渲染帧后消失 */
  flash(frames: number): void { this.flashLeft = Math.max(this.flashLeft, frames); this.applyFlash(); }
  tickFlash(): void { if (this.flashLeft > 0) { this.flashLeft--; this.applyFlash(); } }
  private applyFlash(): void {
    for (const m of this.root.getChildMeshes()) {
      m.renderOverlay = this.flashLeft > 0;
      m.overlayColor.set(1, 1, 1);
      m.overlayAlpha = Math.min(0.6, this.flashLeft / 4);
    }
  }
```

- [ ] **Step 4: 运行 render 全部测试**

Run: `pnpm vitest run packages/render`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/render/src/fighter-view.ts packages/render/test/fighter-view.test.ts
git commit -m "feat(render): pose layer on FighterView (offset + tilt around a bone, hit flash)"
```

---

### Task 3: 投技的举、摔

**Files:**
- Modify: `packages/render/src/presentation.ts`、`packages/render/src/arena-renderer.ts`
- Test: `packages/render/test/presentation.test.ts`、`packages/render/test/renderer.test.ts`

**Interfaces:**
- Consumes: Task 1 `throwStageOf`、`FLIGHT_FRAMES`；Task 2 `setPose`、`pivotOf`、`worldPos`
- Produces:
  - `throwPose(stage: ThrowStage, hold: { x: number; y: number }, land: { x: number; y: number }, facing: 1 | -1): Pose`：被投方根节点相对**落点**（模拟位置）的姿态
  - `holdPoint(thrower: FighterView): { x: number; y: number }`：举起点（世界米），由投方 `chest` 的 x、`head_tip` 的 y 推出，随体型缩放

**数值（可调常数，Task 7 目测后修订）：**

- 举起点：x = 投方 `chest` 世界 x + 面朝 × 0.3，y = 投方 `head_tip` 世界 y + 0.25；
- `held` 阶段（p：0→1）：从被投方当前位置升到举起点：`dx, dy = lerp(from, hold − land, ease(p))`，其中 `from = (0, 0)`；倾斜 0 → 1.25 rad（向后仰，像被横着举起）；
- `flight` 阶段（p：0→1）：从举起点回到落点：`(dx, dy) = (hold − land) × (1 − ease(p))`，另加一段弧：`dy += 0.35 × sin(πp)`；倾斜 1.25 → 0：`tilt = 1.25 × (1 − ease(p))`，最后一帧回到 0；
- `ease(p) = p·p·(3 − 2p)`。

- [ ] **Step 1: 写失败的测试**

```ts
// 加到 presentation.test.ts
import { holdPoint, throwPose } from '../src/presentation';

describe('投技姿态', () => {
  const hold = { x: 1.2, y: 2.3 };
  const land = { x: 1.8, y: 0 };
  it('举起阶段：p=0 在原位，p=1 到举起点；倾斜升到 1.25', () => {
    const a = throwPose({ stage: 'held', p: 0, thrower: 0 }, hold, land, 1);
    expect(a).toEqual({ dx: 0, dy: 0, tilt: 0 });
    const b = throwPose({ stage: 'held', p: 1, thrower: 0 }, hold, land, 1);
    expect(b.dx).toBeCloseTo(hold.x - land.x, 5);
    expect(b.dy).toBeCloseTo(hold.y - land.y, 5);
    expect(b.tilt).toBeCloseTo(1.25, 5);
  });
  it('举起末尾与飞行开头连续；飞行结束回到落点、倾斜归零', () => {
    const endHeld = throwPose({ stage: 'held', p: 1, thrower: 0 }, hold, land, 1);
    const startFlight = throwPose({ stage: 'flight', p: 0, thrower: 0 }, hold, land, 1);
    expect(startFlight.dx).toBeCloseTo(endHeld.dx, 5);
    expect(startFlight.dy).toBeCloseTo(endHeld.dy, 5);
    expect(startFlight.tilt).toBeCloseTo(endHeld.tilt, 5);
    const end = throwPose({ stage: 'flight', p: 1, thrower: 0 }, hold, land, 1);
    expect(end.dx).toBeCloseTo(0, 5);
    expect(end.dy).toBeCloseTo(0, 5);
    expect(end.tilt).toBeCloseTo(0, 5);
  });
  it('飞行中间有一段向上的弧', () => {
    const mid = throwPose({ stage: 'flight', p: 0.5, thrower: 0 }, hold, land, 1);
    const line = (hold.y - land.y) * 0.5;
    expect(mid.dy).toBeGreaterThan(line + 0.3);
  });
});
```

```ts
// 加到 renderer.test.ts 的 describe('ArenaRenderer') 里（直接摆 World 状态，不跑模拟）
  it('投技：举起末尾被投方升到投方头顶之上；飞行结束回到模拟位置；高个子投方举得更高', async () => {
    const { r, w } = await setup();
    const [a, b] = w.fighters;
    a.mode = 'throw'; a.mf = 6; a.facing = 1;
    b.mode = 'thrown'; b.t = 7; b.dur = 7; b.facing = -1;
    r.render(w, null, 0);
    const held = r.views[1].worldPos('head_tip');
    expect(held.y).toBeGreaterThan(r.views[0].worldPos('head_tip').y);
    // 投方变高 1.2 倍：举起点跟着升高
    r.views[0].root.scaling.setAll(1.2);
    r.render(w, null, 0);
    expect(r.views[1].worldPos('head_tip').y).toBeGreaterThan(held.y + 0.1);
    r.views[0].root.scaling.setAll(1);
    // 飞行阶段接近末尾：偏移很小；超过 FLIGHT_FRAMES：完全回到模拟位置
    a.mode = 'recover'; a.t = 17; a.dur = 20;
    b.mode = 'knockdown'; b.kd = 'hard'; b.t = 17; b.dur = 40;
    r.render(w, null, 0);
    expect(Math.abs(r.views[1].root.position.x - b.x / 1000)).toBeLessThan(0.05);
    b.t = 30; a.t = 30;
    r.render(w, null, 0);
    expect(r.views[1].root.position.x).toBeCloseTo(b.x / 1000, 5);
    expect(r.views[1].root.position.y).toBeCloseTo(0, 5);
  });
  it('拖动：同一个 World 渲染两次，姿态相同', async () => {
    const { r, w } = await setup();
    const [a, b] = w.fighters;
    a.mode = 'throw'; a.mf = 6; b.mode = 'thrown'; b.t = 4; b.dur = 7;
    r.render(w, null, 0);
    const p1 = r.views[1].root.position.clone();
    r.render(w, null, 0);
    expect(r.views[1].root.position.equals(p1)).toBe(true);
  });
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/render/test/presentation.test.ts packages/render/test/renderer.test.ts`
Expected: FAIL（`throwPose`、`holdPoint` 不存在）。

- [ ] **Step 3: 实现**

```ts
// presentation.ts 追加
const ease = (p: number) => p * p * (3 - 2 * p);
const TILT_HELD = 1.25;
const ARC = 0.35;

export function throwPose(stage: ThrowStage, hold: { x: number; y: number }, land: { x: number; y: number }, facing: 1 | -1): Pose {
  void facing; // 位移是世界方向，hold/land 已经是世界坐标
  const ox = hold.x - land.x;
  const oy = hold.y - land.y;
  if (stage.stage === 'held') {
    const e = ease(stage.p);
    return { dx: ox * e, dy: oy * e, tilt: TILT_HELD * e };
  }
  const e = ease(stage.p);
  return { dx: ox * (1 - e), dy: oy * (1 - e) + ARC * Math.sin(Math.PI * stage.p), tilt: TILT_HELD * (1 - e) };
}
```

`holdPoint` 在 `arena-renderer.ts`（依赖 `FighterView`）：

```ts
const holdPoint = (thrower: FighterView, facing: 1 | -1) => {
  const chest = thrower.worldPos('chest');
  const top = thrower.worldPos('head_tip');
  return { x: chest.x + facing * 0.3, y: top.y + 0.25 };
};
```

`ArenaRenderer.render`：先对两边做 `update`（定位 + 动画；`holdFirst` 见 Task 4，本任务先不传），再对每个 `side` 算姿态：

```ts
    this.views.forEach((v, i) => v.update(w.fighters[i]!, pos[i]![0], pos[i]![1]));
    for (const side of [0, 1] as const) {
      const f = w.fighters[side];
      const stage = throwStageOf(w, side);
      let pose: Pose;
      if (stage) {
        const thrower = this.views[stage.thrower]!;
        const A = w.fighters[stage.thrower]!;
        pose = throwPose(stage, holdPoint(thrower, A.facing), { x: pos[side]![0] / 1000, y: pos[side]![1] / 1000 }, f.facing);
      } else pose = reactionPose(w, side);
      this.views[side]!.setPose(pose);
    }
```

注意顺序：先对两个视图都 `update`（定位 + 动画），再取投方骨骼算举起点，最后才对被投方 `setPose`（`setPose` 会改被投方根节点位置，而举起点只读投方，互不影响）。投方自己 `reactionPose` 为零。

- [ ] **Step 4: 运行 render 全部测试 + sim 快照**

Run: `pnpm vitest run packages/render packages/sim`
Expected: PASS，`determinism` 快照不变。

- [ ] **Step 5: 提交**

```bash
git add packages/render
git commit -m "feat(render): paired throw presentation — victim is lifted to the thrower's overhead hold point (from bone positions) and slammed back to the sim's landing spot"
```

---

### Task 4: 受击与倒地表现

**Files:**
- Modify: `packages/render/src/arena-renderer.ts`（已在 Task 3 接了 `reactionPose`，本任务补倒地动画选择）、`packages/render/src/anim-map.ts`
- Test: `packages/render/test/anim-map.test.ts`

**Interfaces:**
- Consumes: Task 1 `reactionPose`、`sweepStageOf`

本任务的姿态已由 Task 1/3 的 `reactionPose` 提供；这里补两件事：

1. **倒地动画对齐**：现在 `knockdown` 动画用 `hold('knockdown', f.t)`，`f.t` 超过动画长度会停在最后一帧（躺着），这没问题；但铲倒和投摔期间动画前 10 帧是从 `HURT` 倒向 `DOWN`，姿态层在这段时间同时在转，叠加后躺下的时间点不对。修法：投摔和铲倒期间，倒地动画从第 `FLIGHT_FRAMES`（或 `SWEEP_FRAMES`）帧才开始播，之前定格在 `HURT` 的第一帧。

- [ ] **Step 1: 写失败的测试**（`anim-map.test.ts`）

```ts
  it('投摔 / 铲倒期间倒地动画先定格受击姿势，姿态层转完才倒下', () => {
    const lens = { knockdown: 40, wakeup: 20, hitstun: 20, idle: 60 };
    const f = { mode: 'knockdown', t: 5, dur: 40 } as Fighter;
    expect(pickAnim(f, lens, { holdFirst: 18 })).toEqual({ group: 'knockdown', frame: 0 });
    f.t = 18;
    expect(pickAnim(f, lens, { holdFirst: 18 })).toEqual({ group: 'knockdown', frame: 0 });
    f.t = 28;
    expect(pickAnim(f, lens, { holdFirst: 18 })).toEqual({ group: 'knockdown', frame: 10 });
    expect(pickAnim(f, lens)).toEqual({ group: 'knockdown', frame: 28 }); // 不传参数：行为不变
  });
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/render/test/anim-map.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`pickAnim(f, lens, opts: { holdFirst?: number } = {})`：`knockdown` 分支：

```ts
    case 'knockdown': {
      const left = f.dur - f.t;
      const w = n('wakeup');
      const k = Math.max(0, f.t - (opts.holdFirst ?? 0));
      p = w && left <= w ? hold('wakeup', w - left) : hold('knockdown', k);
      break;
    }
```

`FighterView.update(f, x = f.x, y = f.y, opts = {})` 把 `opts` 透传给 `pickAnim`；Task 3 的 `render` 里，`update` 调用改为：

```ts
    this.views.forEach((v, i) => {
      const holdFirst = throwStageOf(w, i as Side) ? FLIGHT_FRAMES : sweepStageOf(w, i as Side) ? SWEEP_FRAMES : 0;
      v.update(w.fighters[i]!, pos[i]![0], pos[i]![1], { holdFirst });
    });
```

`holdFirst` 只来自 `World`，不依赖投方骨骼，所以两边先各自 `update`，再算姿态（投方的举起点要等两个视图都 `update` 之后才读骨骼）。

- [ ] **Step 4: 运行 `pnpm vitest run packages/render packages/sim`，Expected PASS**

- [ ] **Step 5: 提交**

```bash
git add packages/render
git commit -m "feat(render): knockdown clip waits for the throw/sweep motion before falling; reactions use the pose layer"
```

---

### Task 5: 打击感（震屏、火花、闪白、尘土、KO 特写）

**Files:**
- Modify: `packages/render/src/camera.ts`、`packages/render/src/effects.ts`、`packages/render/src/arena-renderer.ts`
- Test: `packages/render/test/camera-loop.test.ts`、`packages/render/test/renderer.test.ts`

**Interfaces:**
- Consumes: Task 1 `hitPower`、`koFocus`；Task 2 `flash`/`tickFlash`
- Produces:
  - `shakeOffset(hitstop, frame, power = 1)`：幅度乘 `power`
  - `koFrame(base: { x: number; dist: number }, focusX: number, k: number): { x: number; dist: number }`：`x` 向 `focusX` 靠 `0.6 k`，`dist` 乘 `1 − 0.3 k`
  - `Sparks.burst(kind, x, y, power = 1)`：数量乘 `power`；新种类 `'slam'`（地面尘土：灰白、向两侧扩散）

- [ ] **Step 1: 写失败的测试**

```ts
// camera-loop.test.ts
import { koFrame, shakeOffset } from '../src/camera';
  it('震屏幅度随强度放大；停顿结束为 0', () => {
    expect(Math.abs(shakeOffset(8, 1, 2))).toBeCloseTo(2 * Math.abs(shakeOffset(8, 1, 1)), 6);
    expect(shakeOffset(0, 1, 2)).toBe(0);
    expect(shakeOffset(8, 1)).toBe(shakeOffset(8, 1, 1)); // 默认强度不变
  });
  it('KO 特写：镜头向输家靠近、拉近；k=0 不变', () => {
    const base = { x: 2, dist: 8 };
    expect(koFrame(base, 4, 0)).toEqual(base);
    const full = koFrame(base, 4, 1);
    expect(full.x).toBeCloseTo(2 + 0.6 * 2, 6);
    expect(full.dist).toBeCloseTo(8 * 0.7, 6);
  });
```

```ts
// renderer.test.ts
  it('命中火花带强度（按伤害）；命中的防守方闪白；投技飞行结束放一次尘土', async () => {
    const { r, w } = await setup();
    w.events.push({ type: 'hit', attacker: 0, slot: '5L', damage: 200, counter: false, combo: 1 });
    r.onStep(w);
    r.render(w, null, 0);
    expect(r.lastSparks[0]).toMatchObject({ kind: 'hit', power: 2 });
    expect(r.views[1].root.getChildMeshes().some(m => m.renderOverlay)).toBe(true);
    for (let i = 0; i < 4; i++) r.render(w, null, 0);
    expect(r.views[1].root.getChildMeshes().every(m => !m.renderOverlay)).toBe(true);
    // 投技：先渲染飞行阶段，再渲染飞行结束的那一帧
    w.events = [];
    const [a, b] = w.fighters;
    a.mode = 'recover'; a.t = 17; a.dur = 20; b.mode = 'knockdown'; b.kd = 'hard'; b.t = 17; b.dur = 40;
    r.render(w, null, 0);
    expect(r.lastSparks.some(s => s.kind === 'slam')).toBe(false);
    a.t = 18; b.t = 18;
    r.render(w, null, 0);
    expect(r.lastSparks.filter(s => s.kind === 'slam')).toHaveLength(1);
    r.render(w, null, 0);
    expect(r.lastSparks.some(s => s.kind === 'slam')).toBe(false);
  });
  it('KO 特写：输家进入 ko 后镜头靠近', async () => {
    const { r, w } = await setup();
    r.reset(w);
    for (let i = 0; i < 40; i++) r.render(w, null, 0);
    const far = r.camera.position.z;
    w.fighters[1].mode = 'ko'; w.fighters[1].t = 30;
    for (let i = 0; i < 60; i++) r.render(w, null, 0);
    expect(r.camera.position.z).toBeLessThan(far * 0.85);
  });
```

（`effects: false` 的 `setup()` 没有粒子系统，但 `lastSparks` 照常记录；`lastSparks` 元素新增 `power: number` 字段。）

- [ ] **Step 2: 运行，确认失败；Step 3: 实现**

`camera.ts`：

```ts
export const shakeOffset = (hitstop: number, frame: number, power = 1): number =>
  hitstop > 0 ? (frame % 2 ? -1 : 1) * 0.004 * hitstop * power : 0;

export const koFrame = (base: { x: number; dist: number }, focusX: number, k: number) =>
  ({ x: base.x + (focusX - base.x) * 0.6 * k, dist: base.dist * (1 - 0.3 * k) });
```

`effects.ts`：`SparkKind` 加 `'slam'`；`make('slam', new Color4(0.8,0.78,0.72,0.9), new Color4(0.5,0.48,0.45,0.6))`，其中 `slam` 的 `direction1/2` 改为水平扩散（`(-1,0.1,-0.2)`–`(1,0.3,0.2)`）、`minLifeTime 0.3/ maxLifeTime 0.6`、`ps.blendMode` 用 `BLENDMODE_STANDARD`；`burst(kind, x, y, power = 1)`：`manualEmitCount = Math.round(base * power)`，`slam` 基数 60。

`arena-renderer.ts`：

- `onStep(w)`：`hit` 事件算 `power = hitPower(e)`，`pending.push({ ..., power })`；记下 `this.shakePower = Math.max(this.shakePower, power)`（`w.hitstop` 结束后归 1）；`hit` 事件的防守方 `this.views[defender].flash(3)`；投技成立（`e.slot === 'throw'` 或指令投）再推一个 `slam`：位置在被投方落点 `(x, 0)`，`power = 1`，延后到 `throwStageOf(w, victim)` 的 `flight` 阶段 `p` 接近 1 时才有视觉意义，所以**在飞行结束那一帧放**：`render` 里检测 `prev` 帧是 `flight`、本帧不是时放 `slam`（`prevThrowing: [boolean, boolean]` 属于瞬时记录，丢了无害）。
- `render`：每帧 `this.views.forEach(v => v.tickFlash())`；`applyCamera(shakeOffset(w.hitstop, w.frame, this.shakePower))`；KO 特写：

```ts
    const ko = koFocus(w);
    const want = frameCamera(pos[0][0], pos[1][0], this.aspect());
    const target = ko ? koFrame(want, pos[ko.loser]![0] / 1000, ko.k) : want;
    this.cam.x += (target.x - this.cam.x) * CAM_FOLLOW;
    this.cam.dist += (target.dist - this.cam.dist) * CAM_FOLLOW;
```

- [ ] **Step 4: 运行 `pnpm vitest run packages/render packages/sim`，Expected: PASS。**

- [ ] **Step 5: 提交**

```bash
git add packages/render
git commit -m "feat(render): hit feel — damage-scaled shake and sparks, hit flash, slam dust, KO close-up"
```

---

### Task 6: 观战界面

**Files:**
- Modify: `packages/render/src/effects.ts`（`SideMarkers`）、`packages/render/src/arena-renderer.ts`、`apps/arena/src/replay-ui.ts`、`apps/arena/index.html`、`apps/arena/src/style.css`、`apps/arena/src/play.ts`
- Test: `packages/render/test/renderer.test.ts`、`apps/arena/test/`（沿用现有 DOM 无关的模型测试；界面行为在 Task 7 用浏览器验）

- [ ] **Step 1: 写失败的测试**

```ts
// renderer.test.ts
  it('两个角色脚下各有颜色圆环，跟着角色走，颜色不同', async () => {
    const { r, w } = await setup();
    r.render(w, null, 0);
    const [d0, d1] = r.markers.discs;
    expect(d0!.position.x).toBeCloseTo(w.fighters[0].x / 1000, 5);
    expect(d1!.position.x).toBeCloseTo(w.fighters[1].x / 1000, 5);
    expect(d0!.position.y).toBeLessThan(0.05);
    const c = (d: typeof d0) => (d!.material as { emissiveColor: { r: number; b: number } }).emissiveColor;
    expect(c(d0).r).toBeGreaterThan(c(d0).b);
    expect(c(d1).b).toBeGreaterThan(c(d1).r);
    w.fighters[0].x = -800;
    r.render(w, null, 0);
    expect(d0!.position.x).toBeCloseTo(-0.8, 5);
  });
```

（`effects: false` 时圆环也要创建：它不是粒子，不依赖 `document`。）

- [ ] **Step 2: 实现**

`SideMarkers`：每方一个扁平圆环（`MeshBuilder.CreateDisc`，半径 0.45，`rotation.x = π/2` 贴地，y = 0.01，`emissiveColor = SIDE_COLOR[i]`，`alpha 0.7`，`disableLighting`）；`ArenaRenderer.markers` 在 `render` 里跟随 `pos`。

`replay-ui.ts`：`renderer.debug = true` 改为 `false`；`names = fighters.map(f => f.manifest?.author?.model ? `${f.name} · ${f.manifest.author.model}` : f.name)`。分析面板：

```html
<!-- index.html：replay 容器里加按钮 -->
<button id="analysis-toggle" title="分析（A）">分析</button>
```

```css
/* style.css：默认隐藏分析内容，展开时显示 */
body:not([data-analysis]) #frame-panel,
body:not([data-analysis]) #hp-curve,
body:not([data-analysis]) #timeline,
body:not([data-analysis]) #explain { display: none; }
```

`replay-ui.ts`：`A` 键与按钮切换 `document.body.toggleAttribute('data-analysis')`；开启分析时同时打开判定框（`renderer.debug = body.hasAttribute('data-analysis')`），`F1` 仍可单独切换。`play.ts`（本地对战、AI 观战）顶栏同样用 `作者模型` 后缀。

- [ ] **Step 3: `pnpm vitest run` 全部 + `pnpm typecheck`，Expected: PASS。**

- [ ] **Step 4: 提交**

```bash
git add packages/render apps/arena
git commit -m "feat(arena): clean spectator view — hitboxes off by default, analysis panel on A, model names in the header, colored side rings"
```

---

### Task 7: 浏览器目测验收与数值调整

**Files:** 只改 Task 1/3/5 里的常数（`TILT_HELD`、`ARC`、`FLIGHT_FRAMES`、举起点偏移、`reactionPose` 的系数），不改接口。

- [ ] **Step 1: 启动并看四场**

`preview_start arena`（`.claude/launch.json` 已有），逐个打开并截图（分析面板关着）：

1. `campaign=p2-first&v=2&set=own&match=5`：第 779–830 帧（投技，诱影对赤引）；
2. `campaign=p3d-mirror&v=1&set=own&match=18`：镜像战，投技和 KO，确认圆环与顶栏能分清两边；
3. p2-first 里一场有下段倒地的对局（用事件日志里"2L 命中"后倒地的帧）；
4. 一场 KO 的回合结尾。

- [ ] **Step 2: 对照检查表**

| 检查项 | 通过标准 |
|---|---|
| 投技举起 | 被投方在 7 帧内被抬到投方头顶附近，不穿插进投方身体 |
| 投技摔下 | 18 帧内弧线落回原位置，最后一帧躺姿与不加姿态层时一致 |
| 扫腿 | 被扫方向后翻起再倒下，不是原地躺平 |
| 受击 | 轻击小幅后仰，重击和防御的幅度明显不同 |
| 打击感 | 超必杀 / 投技的震屏明显大于 5L；命中有闪白 |
| KO | 镜头推近输家，回合结束回到常规取景 |
| 镜像战 | 两个角色脚下圆环颜色不同，顶栏带模型名 |
| 无副作用 | 拖到任意帧画面与连续播放一致；`pnpm vitest run packages/sim` 快照不变 |

- [ ] **Step 3: 调数值，最多三轮**：每轮改常数、刷新、复查上表。三轮后仍不满意的项记入 `docs/eval/p4a-notes.md` 的"待改"，不继续在本任务里调。

- [ ] **Step 4: 全量测试、类型检查、提交**

Run: `pnpm vitest run > .superpowers/p4a-final.log 2>&1; tail -5 .superpowers/p4a-final.log; pnpm typecheck`
Expected: 全部 PASS。

```bash
git add -A packages apps docs
git commit -m "tune(render): P4a presentation constants after browser review; notes on remaining polish"
```

---

## 不在这次范围

- **模型自己做配对投技动画**、**每个角色的招式专属受击反应**：这是以后可以评比的项目，需要改角色规范和烘焙，本次只做通用表现。
- **场景舞台**：与战斗解耦，单独立项。
- **拆投变难、节奏、公共角色的扫腿**：P4c 规则赛季。
- **意图字幕**：要改 brain 接口，另议。
- **回放导出短视频**（高光自动剪辑）：P4d。
