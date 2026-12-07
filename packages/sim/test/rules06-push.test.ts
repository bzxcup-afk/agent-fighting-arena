import { describe, it, expect } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { IN, N, duel, duel6, run, until, blockEvent } from './helpers';
import { statsOf } from '../src';
import { blockPush } from '../src/combat';

describe('rules-0.6 被防推开', () => {
  it('blockPush：0.5 原样；0.6 保底 300 并按连防次数递增，第 4 下以后保持 250%', () => {
    const f5 = duel().fighters[0];
    const f6 = duel6().fighters[0];
    expect(blockPush(f5, 30, 3)).toBe(30);
    expect(blockPush(f6, 30, 1)).toBe(300);
    expect(blockPush(f6, 400, 1)).toBe(400);
    expect(blockPush(f6, 300, 2)).toBe(450);
    expect(blockPush(f6, 300, 3)).toBe(600);
    expect(blockPush(f6, 300, 4)).toBe(750);
    expect(blockPush(f6, 300, 9)).toBe(750);
  });
  it('推开只有 30 的 5L 被防：0.5 推 30，0.6 推 300', () => {
    const base = makeTestFighter('w');
    const p1 = { ...base, moves: { ...base.moves, '5L': { ...base.moves['5L']!, pushback: 30 } } };
    for (const [mk, want] of [[duel, 30], [duel6, 300]] as const) {
      const w = mk(300, p1);
      run(w, p1.moves['5L'].startup, IN(5, 'L'));
      const defender = w.fighters[1];
      const x0 = defender.x;
      run(w, 1, N, IN(6));
      expect(blockEvent(w)).toBe(true);
      expect(defender.x - x0 - statsOf(defender).walkB).toBe(want);
    }
  });
  it('连续被防：blockChain 逐下递增，离开防御硬直后清零', () => {
    const w = duel6(300);
    until(w, blockEvent, IN(5, 'L'), IN(6));
    expect(w.fighters[1].blockChain).toBe(1);
    run(w, 80, N, IN(6));
    expect(w.fighters[1].mode).not.toBe('blockstun');
    expect(w.fighters[1].blockChain).toBe(0);
  });
  it('打中时推开不变（仍按招式 pushback）', () => {
    const w5 = duel(300), w6 = duel6(300);
    for (const w of [w5, w6]) until(w, ww => ww.events.some(e => e.type === 'hit'), IN(5, 'L'), N);
    expect(w6.fighters[1].x).toBe(w5.fighters[1].x);
  });
});
