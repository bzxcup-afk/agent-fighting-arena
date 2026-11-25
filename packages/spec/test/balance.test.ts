import { describe, it, expect } from 'vitest';
import { minFrames, moveCost, frameAdvantage, slotClass, LIMITS } from '../src/balance';
import type { MoveDef, BakedMove } from '../src/types';

const strike = (over: Partial<MoveDef> = {}): MoveDef => ({
  block: 'strike', attackParts: [{ from: 'a', to: 'b', radius: 100 }],
  damage: 120, hitstun: 20, blockstun: 14, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1, ...over,
} as MoveDef);
const baked = (over: Partial<BakedMove> = {}): BakedMove => ({
  startup: 15, active: 3, recovery: 23, hit: [], hurtExt: [], lEff: 1100, windup: { angleDeg: 0, travel: 0 }, ...over,
});

describe('minFrames（bal-0）', () => {
  it('spec 示例：伤害 120、L_eff 1.10 m → 前摇 15、收招 23', () => {
    expect(minFrames('5H', strike(), 1100)).toEqual({ startup: 15, recovery: 23 });
  });
  it('超必杀的伤害按一半计算', () => {
    expect(minFrames('super', strike({ damage: 200 }), 500).startup).toBe(8);
    expect(minFrames('5H', strike({ damage: 200 }), 500).startup).toBe(13);
  });
  it('有下限：前摇 ≥ 3，收招 ≥ 6', () => {
    expect(minFrames('5L', strike({ damage: 1 }), 0)).toEqual({ startup: 3, recovery: 6 });
  });
  it('地面下段加 2/2，空中招式不加段位附加', () => {
    const mid = minFrames('2L', strike({ damage: 30 }), 750);
    const low = minFrames('2L', strike({ damage: 30, guard: 'low' }), 750);
    expect(low.startup - mid.startup).toBe(2);
    expect(low.recovery - mid.recovery).toBe(2);
    expect(minFrames('j.H', strike({ guard: 'high' }), 1100)).toEqual(minFrames('j.H', strike(), 1100));
  });
  it('突进距离计入附加：每 500 u 加 1/1', () => {
    const r = { block: 'rush', rush: { distance: 1500, fromFrame: 1, toFrame: 5 } } as const;
    const a = minFrames('6SP', strike({ damage: 90, ...r } as Partial<MoveDef>), 800);
    const b = minFrames('6SP', strike({ damage: 90 }), 800);
    expect(a.startup - b.startup).toBe(3);
  });
});

describe('frameAdvantage', () => {
  it('= 硬直 − 生效 − 收招', () => {
    expect(frameAdvantage(12, { active: 3, recovery: 12 })).toBe(-3);
  });
});

describe('moveCost', () => {
  it('普通技成本有下限 30', () => {
    expect(moveCost('5L', strike({ damage: 1, blockstun: 1, hitstun: 1 }), baked({ startup: 15, active: 1, recovery: 20, lEff: 0 }))).toBe(30);
  });
  it('超必杀成本减半，下限 80', () => {
    expect(moveCost('super', strike({ damage: 1, blockstun: 1, hitstun: 1 }), baked({ startup: 15, active: 1, recovery: 20, lEff: 0 }))).toBe(80);
  });
  it('伤害越高成本越高', () => {
    expect(moveCost('5H', strike({ damage: 150 }), baked())).toBeGreaterThan(moveCost('5H', strike({ damage: 60 }), baked()));
  });
  it('slotClass 分类正确', () => {
    expect([slotClass('2L'), slotClass('2SP'), slotClass('super')]).toEqual(['normal', 'special', 'super']);
    expect(LIMITS.budget).toBe(1000);
  });
});
