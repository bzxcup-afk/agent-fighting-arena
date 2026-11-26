import { describe, it, expect } from 'vitest';
import { BAL_0 } from '@arena/spec';
import { ARCHETYPES, maxOut } from '../src/archetypes';
import { evaluate } from '../src/genome';

describe('极端原型', () => {
  it('共 12 个，名字不重复', () => {
    expect(ARCHETYPES).toHaveLength(12);
    expect(new Set(ARCHETYPES.map(a => a.name)).size).toBe(12);
  });
  for (const a of ARCHETYPES) {
    it(`${a.name}：推到预算内的最大等级，校验通过`, () => {
      const r = maxOut(a, BAL_0);
      expect(r, a.name).not.toBeNull();
      const v = evaluate(r!.genome, BAL_0).report;
      expect(v.errors, a.name).toEqual([]);
      expect(v.total).toBeLessThanOrEqual(1000);
    });
  }
  it('等级越高越极端：zoner 的飞行道具速度随等级上升', () => {
    const z = ARCHETYPES.find(a => a.name === 'zoner')!;
    const sp = (k: number) => (z.build(k, BAL_0)['5SP']!.def as { projectile: { speed: number } }).projectile.speed;
    expect(sp(10)).toBeGreaterThan(sp(0));
  });
});
