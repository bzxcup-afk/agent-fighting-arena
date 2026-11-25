import { describe, it, expect } from 'vitest';
import { findInfiniteCombo } from '../src/combo';
import type { CompiledMove } from '../src/types';

const cm = (over: Partial<CompiledMove>): CompiledMove => ({
  slot: '5L', block: 'strike', attackParts: [], damage: 10, hitstun: 20, blockstun: 10, guard: 'mid', knockdown: 'none',
  pushback: 0, juggle: 1, startup: 3, active: 1, recovery: 0, hit: [[]], hurtExt: [], lEff: 0, windup: { angleDeg: 0, travel: 0 }, ...over,
} as CompiledMove);

describe('findInfiniteCombo', () => {
  it('收招为 0 的快招可以自我连接 → 视为无限连', () => {
    expect(findInfiniteCombo({ '5L': cm({}) })).toEqual(['5L', '5L']);
  });
  it('收招 ≥ 6 时，硬直递减到下限后无法再连接', () => {
    expect(findInfiniteCombo({ '5L': cm({ recovery: 6 }) })).toBeNull();
  });
  it('普通技 → 必杀 → 超必杀 的取消链不构成环', () => {
    expect(findInfiniteCombo({
      '5L': cm({ cancel: ['special'], recovery: 10 }),
      '5SP': cm({ slot: '5SP', cancel: ['super'], recovery: 10 }),
      super: cm({ slot: 'super', recovery: 10 }),
    })).toBeNull();
  });
});
