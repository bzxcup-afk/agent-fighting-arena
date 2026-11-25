import { describe, it, expect } from 'vitest';
import { IN, N, duel, run, until, hitEvent } from './helpers';
import { collectHits, resolveHits } from '../src/combat';
import { startMove } from '../src/fighter';
import { startThrow } from '../src/throw';

describe('投技', () => {
  it('近距离投中：7 帧后造成 120 伤害并硬倒地', () => {
    const w = duel(400);
    run(w, 1, IN(5, 'G'));
    until(w, ww => ww.fighters[1].mode === 'thrown');
    until(w, hitEvent);
    expect(w.events.find(e => e.type === 'hit')).toMatchObject({ slot: 'throw', damage: 120 });
    expect(w.fighters[1].hp).toBe(880);
    expect(w.fighters[1].mode).toBe('knockdown');
    expect(w.fighters[0].mode).toBe('recover');
  });
  it('被投方在窗口内按 G 拆投：不扣血，双方被推开', () => {
    const w = duel(400);
    run(w, 1, IN(5, 'G'));
    until(w, ww => ww.fighters[1].mode === 'thrown');
    const gap = w.fighters[1].x - w.fighters[0].x;
    run(w, 1, N, IN(5, 'G'));
    expect(w.events.some(e => e.type === 'throw_tech')).toBe(true);
    expect(w.fighters[1].hp).toBe(1000);
    expect(w.fighters[0].mode).toBe('tech');
    expect(w.fighters[1].x - w.fighters[0].x).toBe(gap + 800);
  });
  it('距离太远时落空，收招 20 帧', () => {
    const w = duel(2000);
    run(w, 1, IN(5, 'G'));
    run(w, 7);
    expect(w.fighters[0].mode).toBe('recover');
    run(w, 20);
    expect(w.fighters[0].mode).toBe('stand');
  });
  it('不能投空中的对手', () => {
    const w = duel(400);
    run(w, 1, N, IN(8));
    run(w, 4);
    run(w, 1, IN(5, 'G'));
    let thrown = false;
    for (let k = 0; k < 10; k++) { run(w, 1); thrown ||= w.fighters[1].mode === 'thrown'; }
    expect(thrown).toBe(false);
    expect(w.fighters[1].hp).toBe(1000);
  });
  it('同一帧打击与投技：打击优先，被打中的一方投技作废', () => {
    const w = duel(400);
    const [p1, p2] = w.fighters;
    startThrow(p1);
    p1.mf = 6;
    startMove(p2, '5L');
    p2.mf = p2.def.moves['5L']!.startup + 1;
    resolveHits(w, collectHits(w));
    expect(p1.hp).toBe(960);
    expect(p1.mode).toBe('hitstun');
    expect(p2.mode).toBe('attack');
  });
});
