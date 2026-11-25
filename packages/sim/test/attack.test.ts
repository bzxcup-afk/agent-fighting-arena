import { describe, it, expect } from 'vitest';
import { IN, duel, run } from './helpers';

describe('普通技', () => {
  it('5L 挥空：经过总帧数后回到站立', () => {
    const w = duel(2000);
    const m = w.fighters[0].def.moves['5L']!;
    const total = m.startup + m.active + m.recovery;
    run(w, 1, IN(5, 'L'));
    expect(w.fighters[0].mode).toBe('attack');
    expect(w.fighters[0].mf).toBe(1);
    run(w, total - 1);
    expect(w.fighters[0].mf).toBe(total);
    run(w, 1);
    expect(w.fighters[0].mode).toBe('stand');
  });
  it('5L 在第一个生效帧命中：扣 40 血，进入受击硬直，打击停顿 8 帧', () => {
    const w = duel(400);
    const m = w.fighters[0].def.moves['5L']!;
    run(w, 1, IN(5, 'L'));
    run(w, m.startup - 1);
    expect(w.fighters[1].hp).toBe(1000);
    run(w, 1);
    expect(w.fighters[1].hp).toBe(960);
    expect(w.fighters[1].mode).toBe('hitstun');
    expect(w.hitstop).toBe(8);
    const mf = w.fighters[0].mf;
    run(w, 8);
    expect(w.fighters[0].mf).toBe(mf);
    run(w, 1);
    expect(w.fighters[0].mf).toBe(mf + 1);
  });
  it('反击：打中处于前摇中的对手，伤害 ×1.2', () => {
    const w = duel(400);
    run(w, 1, IN(5, 'L'), IN(5, 'H'));
    run(w, 20);
    expect(w.fighters[1].hp).toBe(952);
    expect(w.fighters[0].hp).toBe(1000);
  });
  it('同帧互中：双方都扣血，都不算反击', () => {
    const w = duel(400);
    run(w, 1, IN(5, 'L'), IN(5, 'L'));
    run(w, 20);
    expect(w.fighters[0].hp).toBe(960);
    expect(w.fighters[1].hp).toBe(960);
  });
  it('一招对同一目标只结算一次', () => {
    const w = duel(400);
    run(w, 1, IN(5, 'L'));
    run(w, 40);
    expect(w.fighters[1].hp).toBe(960);
  });
});
