import { describe, it, expect } from 'vitest';
import { frameAdvantage } from '@arena/spec';
import { IN, N, duel, run, until, blockEvent } from './helpers';
import { step } from '../src/step';
import { guardAllows } from '../src/combat';

describe('防御段位', () => {
  it('段位规则：上段只能立防，下段只能蹲防，中段都能挡', () => {
    expect(guardAllows('high', 'stand')).toBe(true);
    expect(guardAllows('high', 'crouch')).toBe(false);
    expect(guardAllows('low', 'crouch')).toBe(true);
    expect(guardAllows('low', 'stand')).toBe(false);
    expect(guardAllows('mid', 'stand')).toBe(true);
    expect(guardAllows('mid', 'crouch')).toBe(true);
    expect(guardAllows('mid', null)).toBe(false);
  });
  it('5L 被立防：不扣血，进入防御硬直', () => {
    const w = duel(300);
    until(w, blockEvent, IN(5, 'L'), IN(6));
    expect(w.fighters[1].hp).toBe(1000);
    expect(w.fighters[1].mode).toBe('blockstun');
    expect(w.fighters[1].dur).toBe(12);
  });
  it('被防后的实测帧数优势 = frameAdvantage(blockstun, 招式)', () => {
    const w = duel(300);
    const m = w.fighters[0].def.moves['5L']!;
    until(w, blockEvent, IN(5, 'L'), IN(6));
    let p1Free = -1;
    let p2Free = -1;
    for (let k = 0; k < 80 && (p1Free < 0 || p2Free < 0); k++) {
      step(w, [N, N]);
      if (p1Free < 0 && w.fighters[0].mode === 'stand') p1Free = w.frame;
      if (p2Free < 0 && w.fighters[1].mode === 'stand') p2Free = w.frame;
    }
    expect(p2Free - p1Free).toBe(frameAdvantage(m.blockstun, m));
  });
  it('2L 是下段：立防挡不住，蹲防挡得住', () => {
    const a = duel(300);
    run(a, 1, IN(2, 'L'), IN(6));
    run(a, 20, N, IN(6));
    expect(a.fighters[1].hp).toBe(970);
    const b = duel(300);
    run(b, 1, IN(2, 'L'), IN(3));
    run(b, 20, N, IN(3));
    expect(b.fighters[1].hp).toBe(1000);
  });
  it('角落：防守方背靠墙时，击退转移到攻方身上', () => {
    const w = duel();
    w.fighters[0].x = 4100;
    w.fighters[1].x = 4750;
    until(w, blockEvent, IN(5, 'L'), IN(6));
    expect(w.fighters[1].x).toBe(4750);
    expect(w.fighters[0].x).toBe(3800);
  });
});
