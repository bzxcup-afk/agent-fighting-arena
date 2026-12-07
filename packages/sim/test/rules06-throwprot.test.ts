import { describe, it, expect } from 'vitest';
import { EXTRA_MOVES, makeTestFighter } from '@arena/spec/testing';
import { duel, duel6, run } from './helpers';
import { setMode, startMove } from '../src/fighter';
import { canBeThrown, startThrow } from '../src/throw';
import { R06, RULES } from '../src';

describe('rules-0.6 投保护', () => {
  it('throwProt > 0 时不能被投；0.5 角色没有这个字段的影响', () => {
    const f = duel6().fighters[1];
    expect(canBeThrown(f)).toBe(true);
    f.throwProt = 3;
    expect(canBeThrown(f)).toBe(false);
    expect(canBeThrown(duel().fighters[1])).toBe(true);
  });
  it('起身中不能被投；滚动前 16 帧不能被投，最后 8 帧可以', () => {
    const f = duel6().fighters[1];
    setMode(f, 'rise', R06.rise);
    expect(canBeThrown(f)).toBe(false);
    setMode(f, 'roll', R06.roll.frames);
    f.t = R06.roll.invuln - 1;
    expect(canBeThrown(f)).toBe(false);
    f.t = R06.roll.invuln;
    expect(canBeThrown(f)).toBe(true);
  });
  it.each([
    { mode: 'blockstun', frames: R06.throwProt.stun, command: false },
    { mode: 'hitstun', frames: R06.throwProt.stun, command: false },
    { mode: 'rise', frames: R06.throwProt.rise, command: true },
  ] as const)('$mode 后第 $frames 帧仍受保护，下一帧可以被投（command=$command）', ({ mode, frames, command }) => {
    const grabber = makeTestFighter('g', { '2SP': EXTRA_MOVES.cgrab });
    const w = duel6(300, grabber);
    const [attacker, defender] = w.fighters;
    setMode(defender, mode, 1);
    run(w, frames - 1);
    expect(defender.mode).toBe('stand');
    expect(defender.throwProt).toBe(2);

    const armGrab = () => {
      if (command) {
        startMove(attacker, '2SP');
        attacker.mf = grabber.moves['2SP']!.startup;
      } else {
        startThrow(attacker);
        attacker.mf = RULES.throw.startup;
      }
    };
    armGrab();
    run(w, 1);
    expect(defender.throwProt).toBe(1);
    expect(defender.mode).toBe('stand');
    armGrab();
    run(w, 1);
    expect(defender.throwProt).toBe(0);
    expect(defender.mode).toBe(command ? 'knockdown' : 'thrown');
  });
});
