import { describe, expect, it } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { createWorld } from '../src/world';
import { hashWorld } from '../src/hash';
import { physicsOf, R07, R09, rulesOf, startXsOf, isV7, isV9, LATEST_RULES, RULE_IDS } from '../src/rules06';
import { tuningOf } from '../src/tuning';
import { COMPATIBLE_RULES } from '../src/replay';

describe('rules-0.9', () => {
  it('物理、起始位置、0.6/0.7 改动与 0.8 相同', () => {
    expect(physicsOf('rules-0.9')).toBe(R07);
    expect(startXsOf('rules-0.9')).toEqual([1500, 2000]);
    expect(isV7({ rules: 'rules-0.9' })).toBe(true);
    expect(isV9({ rules: 'rules-0.9' })).toBe(true);
    expect(isV9({ rules: 'rules-0.8' })).toBe(false);
  });
  it('回放记录的 rules-0.9 按 0.9 重放（最新规则已是 0.9.1）', () => {
    expect(LATEST_RULES).toBe('rules-0.9.1');
    expect(rulesOf('rules-0.9')).toBe('rules-0.9');
    expect(RULE_IDS).toContain('rules-0.9');
    expect(COMPATIBLE_RULES).toContain('rules-0.9');
  });
  it('tuningOf 按版本取 R09，exp 仍可覆盖，且与 0.8 只差 invulnNoCounter', () => {
    expect(tuningOf('rules-0.9')).toEqual(R09);
    expect({ ...tuningOf('rules-0.9'), invulnNoCounter: false }).toEqual(tuningOf('rules-0.8'));
    expect(tuningOf('rules-0.9', { counterPct: 130 }).counterPct).toBe(130);
    expect(tuningOf('rules-0.8').invulnNoCounter).toBe(false);
  });
  it('0.8 与 0.9 的同一局面哈希不同', () => {
    const a = createWorld(makeTestFighter('p1'), makeTestFighter('p2'), { rules: 'rules-0.8' });
    const b = createWorld(makeTestFighter('p1'), makeTestFighter('p2'), { rules: 'rules-0.9' });
    expect(hashWorld(a)).not.toBe(hashWorld(b));
  });
});
