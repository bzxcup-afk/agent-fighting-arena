import { describe, it, expect } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { duel, duel6 } from './helpers';
import { setMode } from '../src/fighter';
import { canBeThrown } from '../src/throw';
import { R06 } from '../src';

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
  it('防御硬直结束后 6 帧：普通投和命令投都抓不到', async () => {
    const { step } = await import('../src/step');
    const grabber = makeTestFighter('g');
    const w = duel6(500, grabber);
    const D = w.fighters[1];
    setMode(D, 'blockstun', 1);
    step(w, [{ dir: 5, buttons: 0 }, { dir: 5, buttons: 0 }]);
    expect(D.mode).toBe('stand');
    expect(D.throwProt).toBe(R06.throwProt.stun);
    expect(canBeThrown(D)).toBe(false);
  });
});
