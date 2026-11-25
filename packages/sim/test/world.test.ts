import { describe, it, expect } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { createWorld, startRound } from '../src/world';
import { hurtBox, circleTouchesFighter, circleBox } from '../src/geometry';
import { startMove, setMode } from '../src/fighter';

const mk = (startX?: number) => createWorld(makeTestFighter('p1'), makeTestFighter('p2'), { startX });

describe('createWorld', () => {
  it('双方对称站位、面对面、满血', () => {
    const w = mk();
    const [a, b] = w.fighters;
    expect([a.x, b.x]).toEqual([-1500, 1500]);
    expect([a.facing, b.facing]).toEqual([1, -1]);
    expect([a.hp, b.hp]).toEqual([1000, 1000]);
    expect(w.round).toBe(1);
    expect(w.timer).toBe(3600);
    expect(w.phase).toBe('fight');
  });
  it('startRound 重置位置和血量，但保留能量', () => {
    const w = mk(400);
    w.fighters[0].hp = 10;
    w.fighters[0].x = 999;
    w.fighters[0].meter = 500;
    startRound(w, 2);
    expect(w.fighters[0].hp).toBe(1000);
    expect(w.fighters[0].x).toBe(-400);
    expect(w.fighters[0].meter).toBe(500);
    expect(w.round).toBe(2);
  });
});

describe('受击区', () => {
  it('站立 600×1700，蹲下 600×1100，空中 600×1400，倒地没有受击区', () => {
    const f = mk().fighters[0];
    expect(hurtBox(f)).toEqual({ x0: -1800, x1: -1200, y0: 0, y1: 1700 });
    setMode(f, 'crouch');
    expect(hurtBox(f)!.y1).toBe(1100);
    setMode(f, 'air'); f.air = true; f.y = 500;
    expect(hurtBox(f)).toEqual({ x0: -1800, x1: -1200, y0: 500, y1: 1900 });
    setMode(f, 'knockdown', 20); f.air = false; f.y = 0;
    expect(hurtBox(f)).toBeNull();
  });
  it('圆与盒相交按整数距离判断', () => {
    const b = { x0: 0, x1: 100, y0: 0, y1: 100 };
    expect(circleBox({ x: 150, y: 50, r: 50 }, b)).toBe(true);
    expect(circleBox({ x: 151, y: 50, r: 50 }, b)).toBe(false);
  });
  it('受击延伸：出招后段伸出的手脚也能被打到', () => {
    const w = mk(400);
    const p2 = w.fighters[1];
    const m = p2.def.moves['5H']!;
    startMove(p2, '5H');
    const probe = { x: 400 - (m.hurtExt[m.startup - 1]![0]!.x), y: 1250, r: 10 };
    p2.mf = 1;
    expect(circleTouchesFighter(probe, p2)).toBe(false);
    p2.mf = m.startup;
    expect(circleTouchesFighter(probe, p2)).toBe(true);
  });
});
