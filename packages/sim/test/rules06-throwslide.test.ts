import { describe, expect, it } from 'vitest';
import { EXTRA_MOVES, makeTestFighter } from '@arena/spec/testing';
import { IN, N, duel, duel6, hitEvent, run, until } from './helpers';
import { hashWorld, R06, RULES } from '../src';
import { wallOf } from '../src/fighter';
import type { World } from '../src/types';

/** P1 在近距离普通投 P2，返回投中前一帧 P2 的位置。投中那一帧的位移阶段已经滑出第一段 */
function throwP2(w: World): number {
  run(w, 1, IN(5, 'G'));
  until(w, ww => ww.fighters[1].mode === 'thrown');
  let x = w.fighters[1].x;
  until(w, ww => { if (!hitEvent(ww)) x = ww.fighters[1].x; return hitEvent(ww); });
  return x;
}

describe('rules-0.6 投技摔出距离', () => {
  it('普通投：被投方在硬倒地的前 15 帧滑出 1000，之后不动；投方不动', () => {
    const w = duel6(400);
    const x0 = throwP2(w);
    const d = w.fighters[1];
    const ax = w.fighters[0].x;
    expect(d.mode).toBe('knockdown');
    expect(d.slideDir).toBe(1);
    run(w, R06.throwSlide.frames - 1);
    expect(d.x - x0).toBe(R06.throwSlide.distance);
    run(w, 10);
    expect(d.x - x0).toBe(R06.throwSlide.distance);
    expect(w.fighters[0].x).toBe(ax);
    run(w, RULES.hp); // 走完倒地，离开倒地后方向清零
    expect(d.mode).not.toBe('knockdown');
    expect(d.slideDir).toBe(0);
  });
  it('背后靠墙时停在墙边，不推投方', () => {
    const w = duel6(400);
    const wall = wallOf(w.fighters[1]);
    w.fighters[1].x = wall - 100;
    w.fighters[0].x = wall - 500;
    throwP2(w);
    const ax = w.fighters[0].x;
    run(w, R06.throwSlide.frames);
    expect(w.fighters[1].x).toBe(wall);
    expect(w.fighters[0].x).toBe(ax);
  });
  it('指令投同样滑出', () => {
    const w = duel6(400, makeTestFighter('g', { '2SP': EXTRA_MOVES.cgrab }));
    run(w, 1, IN(2, 'SP'));
    const x0 = w.fighters[1].x;
    until(w, hitEvent);
    expect(w.fighters[1].slideDir).toBe(1);
    run(w, R06.throwSlide.frames + 30); // 指令投有打击停顿，停顿后才开始滑
    expect(w.fighters[1].x - x0).toBe(R06.throwSlide.distance);
  });
  it('rules-0.5 不变：投完原地倒地，哈希不含新字段', () => {
    const w = duel(400);
    const x0 = throwP2(w);
    expect(w.fighters[1].slideDir).toBe(0);
    run(w, 20, N, N);
    expect(w.fighters[1].x).toBe(x0);
    const h = hashWorld(w);
    w.fighters[1].slideDir = 0;
    expect(hashWorld(w)).toBe(h);
  });
});
