import { describe, it, expect } from 'vitest';
import { emissiveLevel, idleLevel, lightLevel } from '../src/light-curve';

describe('lightLevel', () => {
  it('burst: age 0 为 1，之后严格递减，age 10 起为 0，无二次尖峰', () => {
    expect(lightLevel('burst', 0, 1, false)).toBe(1);
    let prev = 1;
    for (let age = 1; age < 10; age++) {
      const v = lightLevel('burst', age, 1, false);
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(prev);
      prev = v;
    }
    expect(lightLevel('burst', 10, 1, false)).toBe(0);
    expect(lightLevel('burst', 20, 1, false)).toBe(0);
  });

  it('fire: 值域 0.75–1.15，同一 seed 同一帧确定，reduced 退化为 steady(1)', () => {
    for (let f = 0; f < 100; f++) {
      const a = lightLevel('fire', f, 42, false);
      const b = lightLevel('fire', f, 42, false);
      expect(a).toBe(b);
      expect(a).toBeGreaterThanOrEqual(0.75);
      expect(a).toBeLessThanOrEqual(1.15);
      expect(lightLevel('fire', f, 42, true)).toBe(1);
    }
  });

  it('steady 恒为 1；reduced 下 burst 柔和淡入淡出且 10 帧结束', () => {
    expect(lightLevel('steady', 5, 0, false)).toBe(1);
    expect(lightLevel('burst', 10, 0, true)).toBe(0);
    expect(lightLevel('burst', 5, 0, true)).toBeGreaterThan(0);
  });
});

describe('emissiveLevel', () => {
  it('ramp: 前摇渐亮，生效段达到 peak，值始终 >= 1', () => {
    const start = emissiveLevel('ramp', { mf: 1, startup: 10, active: 4, age: 0 }, 3, false);
    const mid = emissiveLevel('ramp', { mf: 5, startup: 10, active: 4, age: 0 }, 3, false);
    const act = emissiveLevel('ramp', { mf: 11, startup: 10, active: 4, age: 0 }, 3, false);
    const rec = emissiveLevel('ramp', { mf: 20, startup: 10, active: 4, age: 0 }, 3, false);
    expect(start).toBeGreaterThanOrEqual(1);
    expect(mid).toBeGreaterThan(start);
    expect(act).toBe(3);
    expect(rec).toBeGreaterThanOrEqual(1);
  });

  it('flash: 10 帧内从 peak 回落到 1', () => {
    expect(emissiveLevel('flash', { mf: 10, startup: 8, active: 4, age: 0 }, 3.5, false)).toBe(3.5);
    expect(emissiveLevel('flash', { mf: 15, startup: 8, active: 4, age: 5 }, 3.5, false)).toBeLessThan(3.5);
    expect(emissiveLevel('flash', { mf: 20, startup: 8, active: 4, age: 10 }, 3.5, false)).toBe(1);
  });

  it('pulse: 任意连续 60 帧内从低到高的跳变 <= 3 次；reduced 时恒为 1', () => {
    const peak = 3;
    const mid = 1 + (peak - 1) * 0.5;
    let rises = 0;
    let prevLow = false;
    for (let mf = 1; mf <= 60; mf++) {
      const v = emissiveLevel('pulse', { mf, startup: 30, active: 30, age: 0 }, peak, false);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(peak);
      const isLow = v < mid;
      if (prevLow && !isLow) rises++;
      prevLow = isLow;
      expect(emissiveLevel('pulse', { mf, startup: 30, active: 30, age: 0 }, peak, true)).toBe(1);
    }
    expect(rises).toBeLessThanOrEqual(3);
  });
});

describe('idleLevel', () => {
  it('breathe: 周期在 120–240 帧之间', () => {
    const seq = Array.from({ length: 260 }, (_, f) => idleLevel('breathe', f, 0, false));
    // 找第一个周期重复点（与 f=0 最接近且处于上升/同相位位置）
    let period = -1;
    for (let p = 100; p <= 250; p++) {
      if (
        Math.abs(seq[p]! - seq[0]!) < 1e-6 &&
        Math.abs(seq[p + 1]! - seq[1]!) < 1e-6 &&
        Math.abs(seq[p + 2]! - seq[2]!) < 1e-6
      ) {
        period = p;
        break;
      }
    }
    expect(period).toBeGreaterThanOrEqual(120);
    expect(period).toBeLessThanOrEqual(240);
  });

  it('flicker: reduced 时退化为 steady(1)', () => {
    for (let f = 0; f < 30; f++) {
      expect(idleLevel('flicker', f, 7, true)).toBe(1);
      expect(idleLevel('steady', f, 7, false)).toBe(1);
    }
  });
});

/** 任意连续 60 帧（1 秒）里，曲线从中线以下升到中线以上的次数 */
function maxRisesPerSecond(f: (frame: number) => number, mid: number, frames = 900): number {
  const above = Array.from({ length: frames }, (_, i) => f(i) >= mid);
  let worst = 0;
  for (let start = 0; start + 60 <= frames; start++) {
    let rises = 0;
    for (let i = start + 1; i < start + 60; i++) if (above[i] && !above[i - 1]) rises++;
    worst = Math.max(worst, rises);
  }
  return worst;
}

describe('闪烁频率（WCAG 2.3.1：每秒不超过 3 次）', () => {
  it('fire 光源对任意种子都不超过每秒 3 次起伏', () => {
    for (let seed = 0; seed < 40; seed++) {
      expect(maxRisesPerSecond(a => lightLevel('fire', a, seed, false), 0.95)).toBeLessThanOrEqual(3);
    }
  });

  it('flicker 待机对任意种子都不超过每秒 3 次闪动', () => {
    for (let seed = 0; seed < 40; seed++) {
      expect(maxRisesPerSecond(f => idleLevel('flicker', f, seed, false), 0.95)).toBeLessThanOrEqual(3);
      // 闪动是向下的：低于中线一次算一次闪
      expect(maxRisesPerSecond(f => -idleLevel('flicker', f, seed, false), -0.95)).toBeLessThanOrEqual(3);
    }
  });
});
