import { describe, it, expect } from 'vitest';
import { IN, N, duel, run, until } from './helpers';

describe('走路', () => {
  it('前走 40 u/帧，后走 32 u/帧', () => {
    const w = duel();
    run(w, 10, IN(6));
    expect(w.fighters[0].x).toBe(-1100);
    run(w, 10, IN(4));
    expect(w.fighters[0].x).toBe(-1420);
  });
  it('P2 朝左：按屏幕左方向是前进', () => {
    const w = duel();
    run(w, 10, N, IN(4));
    expect(w.fighters[1].x).toBe(1100);
    expect(w.fighters[1].mode).toBe('walk_f');
  });
  it('后退到墙边被挡住', () => {
    const w = duel();
    run(w, 300, IN(4));
    expect(w.fighters[0].x).toBe(-4750);
  });
  it('推挤：双方中心距离始终 ≥ 500', () => {
    const w = duel();
    for (let k = 0; k < 150; k++) {
      run(w, 1, IN(6));
      expect(w.fighters[1].x - w.fighters[0].x).toBeGreaterThanOrEqual(500);
    }
  });
});

describe('蹲与冲刺', () => {
  it('按住下方向进入蹲姿', () => {
    const w = duel();
    run(w, 1, IN(2));
    expect(w.fighters[0].mode).toBe('crouch');
  });
  it('前冲 18 帧，位移 1500', () => {
    const w = duel();
    run(w, 1, IN(6));
    run(w, 1, N);
    run(w, 1, IN(6));
    expect(w.fighters[0].mode).toBe('dash_f');
    run(w, 17, N);
    expect(w.fighters[0].x).toBe(-1500 + 40 + 1500);
    run(w, 1, N);
    expect(w.fighters[0].mode).toBe('stand');
  });
});

describe('跳跃', () => {
  it('垂直跳：起跳 4 帧，最高 1470，落地硬直后回到站立，水平位置不变', () => {
    const w = duel();
    run(w, 1, IN(8));
    expect(w.fighters[0].mode).toBe('prejump');
    let maxY = 0;
    until(w, ww => { maxY = Math.max(maxY, ww.fighters[0].y); return ww.fighters[0].mode === 'stand'; });
    expect(maxY).toBe(1470);
    expect(w.fighters[0].x).toBe(-1500);
  });
  it('跳过对手头顶后，落地时双方朝向翻转', () => {
    const w = duel(400);
    run(w, 1, IN(9));
    until(w, ww => ww.fighters[0].mode === 'stand');
    const [a, b] = w.fighters;
    expect(a.x).toBeGreaterThan(b.x);
    expect(a.facing).toBe(-1);
    expect(b.facing).toBe(1);
  });
});
