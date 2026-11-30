// packages/sim/test/body.test.ts
import { describe, it, expect } from 'vitest';
import { bodyStats, toBody, STANDARD_STATS, type CompiledFighter } from '@arena/spec';
import { createWorld, hurtBox, RULES, statsOf, step, wallOf } from '../src';
import { NEUTRAL } from '../src/input';
import { makeTestFighter as testFighter } from '@arena/spec/testing';

const sized = (id: string, raw: Parameters<typeof toBody>[0]): CompiledFighter => {
  const body = toBody(raw);
  return { ...testFighter(id), body, stats: bodyStats(body) };
};

describe('体型属性进入模拟', () => {
  it('标准体型的属性等于 RULES 常数', () => {
    expect(STANDARD_STATS.hurt).toEqual(RULES.hurt);
    expect(STANDARD_STATS.pushHalf).toBe(RULES.pushHalf);
    expect([STANDARD_STATS.walkF, STANDARD_STATS.walkB]).toEqual([RULES.walkF, RULES.walkB]);
    expect([STANDARD_STATS.dashF, STANDARD_STATS.dashB]).toEqual([RULES.dashF.distance, RULES.dashB.distance]);
    expect(STANDARD_STATS.throwRange).toBe(RULES.throw.range);
  });
  it('没有 stats 的旧角色定义按标准体型', () => {
    const w = createWorld(testFighter('a'), testFighter('b'));
    expect(statsOf(w.fighters[0])).toEqual(STANDARD_STATS);
  });
  it('大个子的受击框更大、走得更慢', () => {
    const w = createWorld(sized('big', { height: 1.2 }), testFighter('std'));
    const b = hurtBox(w.fighters[0])!;
    expect([b.x1 - b.x0, b.y1 - b.y0]).toEqual([720, 2040]);
    const x0 = w.fighters[0].x;
    for (let i = 0; i < 10; i++) step(w, [{ dir: 6, buttons: 0 }, NEUTRAL]);
    expect(w.fighters[0].x - x0).toBeLessThan(10 * RULES.walkF);
  });
  it('贴墙推挤按各自的推挤半宽：小个子不会被推进墙里', () => {
    const w = createWorld(sized('big', { height: 1.2 }), sized('small', { height: 0.85 }), { startX: 4900 });
    const [a, b] = w.fighters;
    a.x = wallOf(a) - 100; b.x = wallOf(b); // 两人都在右墙附近，大个子在左
    step(w, [NEUTRAL, NEUTRAL]);
    expect(b.x).toBeLessThanOrEqual(wallOf(b));
    expect(b.x - a.x).toBeGreaterThanOrEqual(statsOf(a).pushHalf + statsOf(b).pushHalf);
  });
});
