import { describe, expect, it } from 'vitest';
import { ACTIVE_BALANCE, BAL_6, BAL_7, BALANCE_ORDER, BALANCE_VERSION, BALANCES, validateFighter } from '../src';
import { DUMMY_MOVES, makeTestPack, type MoveSrc } from '../src/testing';
import type { MoveDef } from '../src/types';

const uppercut = (frames: number): MoveSrc => ({
  def: { ...DUMMY_MOVES['2SP'].def, invuln: { kind: 'air', frames }, antiAir: { rise: 500 } } as MoveDef,
  geo: { ...DUMMY_MOVES['2SP'].geo, extraRecovery: 30 },
});
const startupOf = (src: MoveSrc, bal = BAL_7) => (makeTestPack({ '2SP': src }, bal).frames as unknown as { moves: Record<string, { startup: number }> }).moves['2SP']!.startup;
const invulnErr = (frames: number, bal = BAL_7) => {
  const { moves, frames: fr } = makeTestPack({ '2SP': uppercut(frames) }, bal);
  return validateFighter(moves, fr, bal).errors.some(e => e.path === 'moves.json#moves.2SP.invuln.frames');
};

describe('bal-7（rules-0.9.1 起，只影响新作品）', () => {
  it('是当前生效版本，排在 bal-6 之后', () => {
    expect(ACTIVE_BALANCE).toBe(BAL_7);
    expect(BALANCE_VERSION).toBe('bal-7');
    expect(BALANCES['bal-7']).toBe(BAL_7);
    expect(BALANCE_ORDER.at(-1)).toBe('bal-7');
  });
  it('V5 放宽到 前摇 − 1，其余与 bal-6 相同', () => {
    expect(BAL_7.limits.specialInvuln).toEqual({ startupMinus: 1, max: 12 });
    expect({ ...BAL_7.limits, specialInvuln: undefined }).toEqual({ ...BAL_6.limits, specialInvuln: undefined });
    expect(BAL_7.cost).toEqual(BAL_6.cost);
    expect(BAL_7.tags).toEqual(BAL_6.tags);
  });
  it('无敌到前摇最后一帧之前：bal-7 合法，bal-6 不合法', () => {
    const s = startupOf(uppercut(1));
    expect(s).toBeLessThanOrEqual(13);
    expect(invulnErr(s - 1, BAL_7)).toBe(false);
    expect(invulnErr(s, BAL_7)).toBe(true);
    expect(invulnErr(s - 1, BAL_6)).toBe(true);
  });
});
