import { describe, it, expect } from 'vitest';
import { DUMMY_MOVES, makeTestFighter } from '@arena/spec/testing';
import type { MoveDef } from '@arena/spec';
import { IN, N, duel, run, until, hitEvent, blockEvent } from './helpers';
import { decayedHitstun } from '../src/combat';

describe('取消与连段', () => {
  it('5L 命中后取消成 6SP：第二段伤害按 90% 计算', () => {
    const w = duel(400);
    until(w, hitEvent, IN(5, 'L'));
    run(w, 9, IN(6, 'SP'));
    expect(w.fighters[0].move).toBe('6SP');
    until(w, hitEvent);
    const e = w.events.find(x => x.type === 'hit');
    expect(e).toMatchObject({ slot: '6SP', damage: 81, combo: 2 });
    expect(w.fighters[1].hp).toBe(1000 - 40 - 81);
  });
  it('打击停顿期间按下的键被缓冲，停顿结束后仍能取消', () => {
    const w = duel(400);
    until(w, hitEvent, IN(5, 'L'));
    run(w, 1, IN(5, 'SP'));
    run(w, 8, N);
    expect(w.fighters[0].move).toBe('5SP');
  });
  it('挥空时不能取消', () => {
    const w = duel(2000);
    const m = w.fighters[0].def.moves['5L']!;
    run(w, 1, IN(5, 'L'));
    run(w, m.startup + m.active + 1);
    run(w, 1, IN(5, 'SP'));
    expect(w.fighters[0].move).toBe('5L');
  });
  it('必杀被防时削血 10%', () => {
    const w = duel();
    w.fighters[0].x = 4100;
    w.fighters[1].x = 4750;
    until(w, blockEvent, IN(6, 'SP'), IN(6));
    expect(w.events.find(e => e.type === 'block')).toMatchObject({ slot: '6SP', chip: 9 });
    expect(w.fighters[1].hp).toBe(991);
  });
});

describe('浮空点数上限', () => {
  const launcher = { def: { ...DUMMY_MOVES['5L'].def, knockdown: 'launch', juggle: 4 } as MoveDef, geo: DUMMY_MOVES['5L'].geo };
  const rush = (juggle: number) => ({
    def: { ...DUMMY_MOVES['6SP'].def, juggle, rush: { distance: 500, fromFrame: 4, toFrame: 16 } } as MoveDef,
    geo: DUMMY_MOVES['6SP'].geo,
  });
  it('浮空点数总和 ≤ 6 时追击命中', () => {
    const w = duel(400, makeTestFighter('p1', { '5L': launcher, '6SP': rush(2) }));
    until(w, hitEvent, IN(5, 'L'));
    expect(w.fighters[1].mode).toBe('launched');
    run(w, 9, IN(6, 'SP'));
    until(w, hitEvent);
    expect(w.fighters[1].hp).toBe(1000 - 40 - 81);
  });
  it('超过 6 点时追击不生效', () => {
    const w = duel(400, makeTestFighter('p1', { '5L': launcher, '6SP': rush(4) }));
    until(w, hitEvent, IN(5, 'L'));
    run(w, 9, IN(6, 'SP'));
    run(w, 40);
    expect(w.fighters[1].hp).toBe(960);
  });
});

describe('硬直递减', () => {
  it('连段 90 帧内不递减，之后每 30 帧减 2，下限 6', () => {
    expect(decayedHitstun(20, 1, 500)).toBe(20);
    expect(decayedHitstun(20, 2, 90)).toBe(20);
    expect(decayedHitstun(20, 2, 150)).toBe(16);
    expect(decayedHitstun(10, 3, 400)).toBe(6);
  });
});

describe('能量与超必杀', () => {
  it('命中时攻方得伤害 ×1，被打方得 ×0.5', () => {
    const w = duel(400);
    until(w, hitEvent, IN(5, 'L'));
    expect(w.fighters[0].meter).toBe(40);
    expect(w.fighters[1].meter).toBe(20);
  });
  it('能量满时 SP+H 发动超必杀并清空能量', () => {
    const w = duel(2000);
    w.fighters[0].meter = 1000;
    run(w, 1, IN(5, 'SP', 'H'));
    expect(w.fighters[0].move).toBe('super');
    expect(w.fighters[0].meter).toBe(0);
  });
  it('能量不足时 SP+H 退化为 5SP', () => {
    const w = duel(2000);
    run(w, 1, IN(5, 'SP', 'H'));
    expect(w.fighters[0].move).toBe('5SP');
  });
});
