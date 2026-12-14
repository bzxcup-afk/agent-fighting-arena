import { describe, expect, it } from 'vitest';
import { ACTIVE_BALANCE, BAL_5, BAL_6, BALANCE_VERSION, moveCost, tieredDamage, validateFighter } from '../src';
import { DUMMY_MOVES, makeTestPack, type MoveSrc } from '../src/testing';
import type { MoveDef } from '../src/types';

const uppercut = (frames: number, extra: Partial<MoveDef> = {}, geo: Partial<MoveSrc['geo']> = {}): MoveSrc => ({
  def: { ...DUMMY_MOVES['2SP'].def, invuln: { kind: 'all', frames }, antiAir: { rise: 500 }, ...extra } as MoveDef,
  geo: { ...DUMMY_MOVES['2SP'].geo, ...geo },
});
const errs = (src: MoveSrc) => {
  const { moves, frames } = makeTestPack({ '2SP': src }, BAL_6);
  return validateFighter(moves, frames, BAL_6).errors.map(e => e.path);
};

describe('bal-6 计价', () => {
  it('rules-0.9.1 起由 bal-7 接替为当前版本', () => {
    expect(ACTIVE_BALANCE).not.toBe(BAL_6);
    expect(BALANCE_VERSION).toBe('bal-7');
  });
  it('高伤分段：超过阈值的部分按 1.5 倍', () => {
    const C = BAL_6.cost;
    expect(tieredDamage('5H', 90, C)).toBe(90);
    expect(tieredDamage('5H', 110, C)).toBe(90 + 30);
    expect(tieredDamage('6SP', 200, C)).toBe(140 + 90);
    expect(tieredDamage('super', 350, C)).toBe(260 + 135);
    expect(tieredDamage('5H', 110, BAL_5.cost)).toBe(110);
  });
  it('无敌按帧计价', () => {
    const { moves, frames } = makeTestPack({ '2SP': uppercut(8, {}, { extraStartup: 12 }) }, BAL_6);
    const m = moves.moves['2SP']!; const b = frames.moves['2SP']!;
    const c8 = moveCost('2SP', m, b, BAL_6);
    const c10 = moveCost('2SP', { ...m, invuln: { kind: 'all', frames: 10 } } as MoveDef, b, BAL_6);
    expect(c10 - c8).toBe(2 * BAL_6.cost.invAllFrame!.per);
  });
});

describe('bal-6 硬限制', () => {
  it('V5：必杀技无敌帧 ≤ min(前摇 − minus, max)', () => {
    const L = BAL_6.limits.specialInvuln!;
    expect(errs(uppercut(L.max + 1, {}, { extraStartup: 20, extraRecovery: 30 }))).toContain('moves.json#moves.2SP.invuln.frames');
    expect(errs(uppercut(L.max, {}, { extraStartup: 20, extraRecovery: 30 }))).not.toContain('moves.json#moves.2SP.invuln.frames');
  });
  it('R：全身无敌必杀的收招下限', () => {
    expect(errs(uppercut(6, {}, { extraStartup: 12, extraRecovery: 0 }))).toContain('frames.json#moves.2SP.recovery');
    expect(errs(uppercut(6, {}, { extraStartup: 12, extraRecovery: 30 }))).not.toContain('frames.json#moves.2SP.recovery');
  });
  it('V3：带无敌的招式被防帧差 ≤ −20', () => {
    expect(errs(uppercut(6, { blockstun: 60 }, { extraStartup: 12, extraRecovery: 30 }))).toContain('moves.json#moves.2SP.blockstun');
  });
  it('超杀不受 V5 / R 限制', () => {
    const { moves, frames } = makeTestPack({}, BAL_6);
    const paths = validateFighter(moves, frames, BAL_6).errors.map(e => e.path);
    expect(paths.filter(p => p.includes('.super.'))).toEqual([]);
  });
});
