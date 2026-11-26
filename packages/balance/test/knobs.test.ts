import { describe, it, expect } from 'vitest';
import { BAL_0 } from '@arena/spec';
import { COST_KNOB_FIELDS, KNOB_FIELDS, scaleGroup } from '../src/knobs';

describe('只调成本的旋钮组', () => {
  it('每一组都存在，并且只含 cost.* 字段', () => {
    expect(Object.keys(COST_KNOB_FIELDS).sort()).toEqual(Object.keys(KNOB_FIELDS).sort());
    for (const [g, fs] of Object.entries(COST_KNOB_FIELDS)) {
      expect(fs.length, g).toBeGreaterThan(0);
      for (const f of fs) expect(f, g).toMatch(/^cost\./);
    }
  });
  it('costOnly 时最小帧数系数一个都不变', () => {
    for (const g of Object.keys(COST_KNOB_FIELDS) as (keyof typeof COST_KNOB_FIELDS)[]) {
      const b = scaleGroup(BAL_0, g, 1.15, 'x', { costOnly: true });
      expect(b.frames, g).toEqual(BAL_0.frames);
      expect(b.tags, g).toEqual(BAL_0.tags);
      expect(b.limits, g).toEqual(BAL_0.limits);
      expect(b.cost, g).not.toEqual(BAL_0.cost);
    }
  });
});
