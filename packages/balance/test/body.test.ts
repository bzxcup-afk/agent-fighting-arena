// packages/balance/test/body.test.ts
import { describe, it, expect } from 'vitest';
import { BAL_2, STANDARD_BODY, toBody } from '@arena/spec';
import { BODY_CASES, scaleGenome } from '../src/body';
import { randomGenome } from '../src/genome';

describe('体型标定', () => {
  it('14 种体型：6 个单旋钮极端 + 8 个三旋钮角', () => {
    expect(BODY_CASES).toHaveLength(14);
    expect(BODY_CASES.map(c => c.id)).toContain('h1200-a1150-l850');
    expect(BODY_CASES.every(c => c.body.height !== 1000 || c.body.arm !== 1000 || c.body.leg !== 1000)).toBe(true);
  });
  it('标准体型不改几何；身高 1.2、手 1.15：高位招的 reach 乘 1.38', () => {
    const g = randomGenome(7, BAL_2);
    expect(scaleGenome(g, STANDARD_BODY)).toEqual(g);
    const s = scaleGenome(g, toBody({ height: 1.2, arm: 1.15 }));
    const hi = Object.keys(g).find(k => g[k as keyof typeof g]!.geo.y >= 600) as keyof typeof g;
    expect(s[hi]!.geo.reach).toBe(Math.trunc(g[hi]!.geo.reach * 1380 / 1000));
  });
});
