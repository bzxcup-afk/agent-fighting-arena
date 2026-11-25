import { describe, it, expect } from 'vitest';
import { IN, duel, run } from './helpers';
import { startMove } from '../src/fighter';
import { invulnerableTo } from '../src/combat';

describe('突进 rush', () => {
  it('整招结束时恰好前进 distance', () => {
    const w = duel(3000);
    const m = w.fighters[0].def.moves['6SP']!;
    run(w, 1, IN(6, 'SP'));
    run(w, m.startup + m.active + m.recovery - 1);
    expect(w.fighters[0].x).toBe(-3000 + 1500);
  });
});

describe('对空 anti_air', () => {
  it('生效段上升到 rise，收招结束回到地面', () => {
    const w = duel(3000);
    const m = w.fighters[0].def.moves['2SP']!;
    run(w, 1, IN(2, 'SP'));
    let maxY = 0;
    for (let k = 0; k < m.startup + m.active + m.recovery - 1; k++) {
      run(w, 1);
      maxY = Math.max(maxY, w.fighters[0].y);
    }
    expect(maxY).toBe(800);
    expect(w.fighters[0].y).toBe(0);
    run(w, 1);
    expect(w.fighters[0].mode).toBe('stand');
  });
  it('无敌只覆盖前 8 帧，且只对空中攻击生效', () => {
    const w = duel();
    const f = w.fighters[0];
    startMove(f, '2SP');
    f.mf = 5;
    expect(invulnerableTo(f, true, false)).toBe(true);
    expect(invulnerableTo(f, false, false)).toBe(false);
    expect(invulnerableTo(f, true, true)).toBe(false);
    f.mf = 9;
    expect(invulnerableTo(f, true, false)).toBe(false);
  });
  it('超必杀的全身无敌对地面攻击也有效', () => {
    const w = duel();
    const f = w.fighters[0];
    startMove(f, 'super');
    f.mf = 3;
    expect(invulnerableTo(f, false, false)).toBe(true);
  });
});
