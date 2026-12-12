import { describe, it, expect } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { IN, N, duel, duel6, run, until, blockEvent } from './helpers';
import { createWorld, R06 } from '../src';
import { setMode, wallOf } from '../src/fighter';
import type { World } from '../src/types';

const P2_BACK = 6; // P2 朝左，后 = 屏幕 6
/** 被防住后先走完打击停顿（停顿期间 act 不运行），再按 G 才会在同一帧生效 */
function blockThenSettle(w: World): void {
  until(w, blockEvent, IN(5, 'L'), IN(P2_BACK));
  while (w.hitstop > 0) run(w, 1, N, IN(P2_BACK));
}

describe('rules-0.6 推防', () => {
  it('防御硬直中同时按 L+H：扣 250 能量，进攻方被推开 1000，发出 pushblock 事件', () => {
    const w = duel6(300);
    w.fighters[1].meter = 600;
    blockThenSettle(w);
    const ax = w.fighters[0].x;
    const m0 = w.fighters[1].meter;
    run(w, 1, N, IN(P2_BACK, 'L', 'H'));
    expect(w.events.some(e => e.type === 'pushblock' && e.side === 1)).toBe(true);
    expect(w.fighters[1].meter).toBe(m0 - R06.pushblock.cost);
    expect(ax - w.fighters[0].x).toBe(R06.pushblock.distance);
    expect(w.fighters[1].mode).toBe('blockstun'); // 不缩短防御硬直
  });
  it('挡住只有一帧硬直的攻击时，停顿中同时按下的 L+H 仍能推防', () => {
    const w = duel6(300);
    const defender = w.fighters[1];
    setMode(defender, 'blockstun', 1);
    defender.pbMelee = true;
    defender.meter = R06.pushblock.cost;
    w.hitstop = 2;
    run(w, 2, N, IN(P2_BACK, 'L', 'H'));
    run(w, 1, N, IN(P2_BACK));
    expect(w.events).toContainEqual({ type: 'pushblock', side: 1 });
    expect(defender.meter).toBe(0);
    expect(defender.move).not.toBe('5H');
  });
  it('双方 x 相同时，进攻方被推向防守方面对的方向（不会被推到身后）', () => {
    const w = duel6(300);
    w.fighters[1].meter = 600;
    blockThenSettle(w);
    const [attacker, defender] = w.fighters;
    attacker.x = defender.x;
    const facing = defender.facing;
    run(w, 1, N, IN(P2_BACK, 'L', 'H'));
    expect(w.events.some(e => e.type === 'pushblock')).toBe(true);
    expect(Math.sign(attacker.x - defender.x)).toBe(facing);
    expect(Math.abs(attacker.x - defender.x)).toBeGreaterThanOrEqual(R06.pushblock.distance);
  });
  it('防御硬直中只按 G 不推防：G 留在缓冲里，照旧是硬直结束后的反投', () => {
    const w = duel6(300);
    w.fighters[1].meter = 1000;
    blockThenSettle(w);
    run(w, 1, N, IN(P2_BACK, 'G'));
    expect(w.events.some(e => e.type === 'pushblock')).toBe(false);
    expect(w.fighters[1].meter).toBe(1000);
    expect(w.fighters[1].inp.used.G).toBeLessThan(w.fighters[1].inp.press.G);
  });
  it('L、H 分两帧按下不算同时，不推防', () => {
    const w = duel6(300);
    w.fighters[1].meter = 1000;
    blockThenSettle(w);
    run(w, 1, N, IN(P2_BACK, 'L'));
    run(w, 1, N, IN(P2_BACK, 'L', 'H'));
    expect(w.events.some(e => e.type === 'pushblock')).toBe(false);
    expect(w.fighters[1].meter).toBe(1000);
  });
  it('每段防御硬直只能一次', () => {
    const w = duel6(300);
    w.fighters[1].meter = 1000;
    blockThenSettle(w);
    const m0 = w.fighters[1].meter;
    run(w, 1, N, IN(P2_BACK, 'L', 'H'));
    run(w, 1, N, IN(P2_BACK));
    run(w, 1, N, IN(P2_BACK, 'L', 'H'));
    expect(w.fighters[1].meter).toBe(m0 - R06.pushblock.cost);
  });
  it('能量不足：不触发，L、H 不被消耗（硬直结束后的缓冲内照旧出招）', () => {
    const w = duel6(300);
    w.fighters[1].meter = 100;
    blockThenSettle(w);
    const m0 = w.fighters[1].meter;
    run(w, 1, N, IN(P2_BACK, 'L', 'H'));
    expect(w.fighters[1].meter).toBe(m0);
    expect(w.fighters[1].inp.used.L).toBeLessThan(w.fighters[1].inp.press.L);
    expect(w.fighters[1].inp.used.H).toBeLessThan(w.fighters[1].inp.press.H);
  });
  it('0.5 不认推防', () => {
    const w = duel(300);
    w.fighters[1].meter = 1000;
    blockThenSettle(w);
    const m0 = w.fighters[1].meter;
    run(w, 1, N, IN(P2_BACK, 'L', 'H'));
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
    run(w, 1, N, IN(P2_BACK, 'L', 'H'));
    expect(w.fighters[0].x).toBe(-wallOf(w.fighters[0]));
    expect(w.fighters[1].x - w.fighters[0].x).toBe(gap0 + R06.pushblock.distance);
  });

  it('挡飞行道具时按 L+H 不触发，也不扣能量', () => {
    const w = duel6(1500);
    w.fighters[1].meter = 1000;
    until(w, blockEvent, IN(5, 'SP'), IN(P2_BACK));
    expect(w.fighters[1].pbMelee).toBe(false);
    while (w.hitstop > 0) run(w, 1, N, IN(P2_BACK));
    const m0 = w.fighters[1].meter;
    run(w, 1, N, IN(P2_BACK, 'L', 'H'));
    expect(w.fighters[1].meter).toBe(m0);
    expect(w.events.some(e => e.type === 'pushblock')).toBe(false);
  });

  it('对照开关：meter 350 在 cost 400 下不触发推防', () => {
    const w = createWorld(makeTestFighter('p1'), makeTestFighter('p2'), {
      startX: 300, rules: 'rules-0.8', exp: { pushblock: { cost: 400, distance: 700 } },
    });
    blockThenSettle(w);
    w.fighters[1].meter = 350;
    run(w, 1, N, IN(P2_BACK, 'L', 'H'));
    expect(w.events.some(e => e.type === 'pushblock')).toBe(false);
    expect(w.fighters[1].meter).toBe(350);
  });

  it('对照开关：meter 400 在 cost 400 / distance 700 下推开 700', () => {
    const w = createWorld(makeTestFighter('p1'), makeTestFighter('p2'), {
      startX: 300, rules: 'rules-0.8', exp: { pushblock: { cost: 400, distance: 700 } },
    });
    blockThenSettle(w);
    w.fighters[1].meter = 400;
    const ax = w.fighters[0].x;
    run(w, 1, N, IN(P2_BACK, 'L', 'H'));
    expect(w.events.some(e => e.type === 'pushblock' && e.side === 1)).toBe(true);
    expect(w.fighters[1].meter).toBe(0);
    expect(ax - w.fighters[0].x).toBe(700);
  });
});
