import { describe, it, expect } from 'vitest';
import { chooseDelay, maxDeviation, type DelayRow } from '../src/delay';

const row = (delay: number, maxDev: number): DelayRow => ({ delay, maxDev, matrix: [], matches: 0, errors: 0 });

describe('反应延迟选择', () => {
  it('maxDeviation', () => {
    expect(maxDeviation([{ a: 'x', b: 'y', games: 10, scoreA: 8 }, { a: 'x', b: 'z', games: 10, scoreA: 4 }])).toBeCloseTo(0.3);
    expect(maxDeviation([])).toBe(0);
  });
  it('取最均衡的 D', () => {
    expect(chooseDelay([row(8, 0.3), row(10, 0.25), row(12, 0.1)])).toBe(12);
  });
  it('差距不到 0.02 时优先 10', () => {
    expect(chooseDelay([row(8, 0.20), row(10, 0.215), row(12, 0.4)])).toBe(10);
  });
  it('没有 10 可选时取并列里最小的 D', () => {
    expect(chooseDelay([row(8, 0.2), row(12, 0.21)])).toBe(8);
  });
});
