// packages/render/test/presentation.test.ts
import { describe, it, expect } from 'vitest';
import { createWorld, moveOf, step, type World } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { FLIGHT_FRAMES, IMPACT, impactTier, hitPower, koFocus, reactionPose, superStartOf, sweepStageOf, throwPose, throwStageOf, ZERO_POSE } from '../src/presentation';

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

describe('投技姿态', () => {
  const hold = { x: 1.2, y: 2.3 };
  const land = { x: 1.8, y: 0 };
  it('举起阶段：p=0 在原位，p=1 到举起点；倾斜升到 1.25', () => {
    const a = throwPose({ stage: 'held', p: 0, thrower: 0 }, hold, land);
    expect(a).toEqual({ dx: 0, dy: 0, tilt: 0 });
    const b = throwPose({ stage: 'held', p: 1, thrower: 0 }, hold, land);
    expect(b.dx).toBeCloseTo(hold.x - land.x, 5);
    expect(b.dy).toBeCloseTo(hold.y - land.y, 5);
    expect(b.tilt).toBeCloseTo(1.25, 5);
  });
  it('举起末尾与飞行开头连续；飞行结束回到落点、倾斜归零', () => {
    const endHeld = throwPose({ stage: 'held', p: 1, thrower: 0 }, hold, land);
    const startFlight = throwPose({ stage: 'flight', p: 0, thrower: 0 }, hold, land);
    expect(startFlight.dx).toBeCloseTo(endHeld.dx, 5);
    expect(startFlight.dy).toBeCloseTo(endHeld.dy, 5);
    expect(startFlight.tilt).toBeCloseTo(endHeld.tilt, 5);
    const end = throwPose({ stage: 'flight', p: 1, thrower: 0 }, hold, land);
    expect(end.dx).toBeCloseTo(0, 5);
    expect(end.dy).toBeCloseTo(0, 5);
    expect(end.tilt).toBeCloseTo(0, 5);
  });
  it('飞行中间有一段向上的弧', () => {
    const mid = throwPose({ stage: 'flight', p: 0.5, thrower: 0 }, hold, land);
    const line = (hold.y - land.y) * 0.5;
    expect(mid.dy).toBeGreaterThan(line + 0.3);
  });
});

describe('终审：扫腿必须是对手的下段招已经命中', () => {
  it('对手的下段招还没命中（contact 为假）：自己是别的原因倒地，不算扫腿', () => {
    const w = duel(450);
    const [a, b] = w.fighters;
    a.mode = 'attack'; a.move = '2L'; a.mf = 4; a.contact = false;
    a.def = { ...a.def, moves: { ...a.def.moves, '2L': { ...a.def.moves['2L']!, guard: 'low', knockdown: 'hard' } } };
    b.mode = 'knockdown'; b.kd = 'hard'; b.t = 4; b.dur = 40;
    expect(sweepStageOf(w, 1)).toBeNull();
  });
});

describe('impactTier', () => {
  const hit = (o: Partial<{ slot: string; damage: number; counter: boolean }>) =>
    ({ type: 'hit' as const, attacker: 0 as const, slot: (o.slot ?? '5L') as '5L', damage: o.damage ?? 30, counter: o.counter ?? false, combo: 1 });
  it('大招 > 反击 > 重击（伤害 ≥ 80）> 轻击', () => {
    expect(impactTier(hit({ slot: 'super', counter: true }))).toBe('super');
    expect(impactTier(hit({ counter: true, damage: 120 }))).toBe('counter');
    expect(impactTier(hit({ damage: 80 }))).toBe('heavy');
    expect(impactTier(hit({ damage: 79 }))).toBe('light');
  });
  it('重击和打康同为三帧，打康使用更强的曝光', () => {
    expect(IMPACT.light.flash).toBeLessThan(IMPACT.heavy.flash);
    expect(IMPACT.heavy.flash).toBe(IMPACT.counter.flash);
    expect(IMPACT.heavy.screen).toBeLessThan(IMPACT.counter.screen);
    expect(IMPACT.light.screen).toBe(0);
  });
});

describe('superStartOf', () => {
  it('只在大招第 1 帧、非顿帧时触发，帧数取前摇（最多 30）', () => {
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    const a = w.fighters[0];
    a.mode = 'attack'; a.move = 'super'; a.mf = 1;
    const startup = moveOf(a)!.startup;
    expect(superStartOf(w, 0)).toBe(Math.min(startup, 18));
    expect(superStartOf(w, 1)).toBeNull();
    a.mf = 2; expect(superStartOf(w, 0)).toBeNull();
    a.mf = 1; w.hitstop = 3; expect(superStartOf(w, 0)).toBeNull();
    w.hitstop = 0; a.move = '5L'; expect(superStartOf(w, 0)).toBeNull();
  });
});
