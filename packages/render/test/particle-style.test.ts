import { describe, it, expect } from 'vitest';
import type { FxEmitter } from '@arena/spec';
import { particleParams } from '../src/particle-style';

const base: FxEmitter = {
  bone: 'hand_R_tip',
  on: ['active'],
  colors: ['#ffffff', '#ff8800', '#440000'],
  count: 51,
  lifetime: 20,
  speed: 1000,
  size: 100,
  shape: 'sphere',
};

describe('particleParams', () => {
  it('style 缺省与 glow：参数与 S2 原有写法逐项相同', () => {
    const def = particleParams(base, false);
    const glow = particleParams({ ...base, style: 'glow' }, false);
    expect(def).toEqual(glow);
    expect(def.texture).toBe('dot');
    expect(def.blendMode).toBe('add');
    expect(def.billboardMode).toBe('all');
    expect(def.gravity).toEqual([0, 0, 0]);
    expect(def.minSize).toBeCloseTo(0.06);
    expect(def.maxSize).toBeCloseTo(0.1);
    expect(def.minLifeTime).toBeCloseTo((20 / 60) * 0.6);
    expect(def.maxLifeTime).toBeCloseTo(20 / 60);
    expect(def.minEmitPower).toBeCloseTo(0.5);
    expect(def.maxEmitPower).toBeCloseTo(1);
    expect(def.count).toBe(51);
    expect(def.sizeGradients).toBeNull();
    expect(def.colorGradients).toBeNull();
  });

  it('spark：stretched 公告板、重力向下、寿命取填写值的一半', () => {
    const p = particleParams({ ...base, style: 'spark' }, false);
    expect(p.texture).toBe('streak');
    expect(p.billboardMode).toBe('stretched');
    expect(p.blendMode).toBe('add');
    expect(p.gravity[1]).toBeLessThan(0);
    expect(p.maxLifeTime).toBeCloseTo((20 / 60) * 0.5);
    expect(p.minLifeTime).toBeCloseTo((20 / 60) * 0.6 * 0.5);
  });

  it('flame：重力向上、有尺寸梯度、颜色按 colors 依次过渡后淡出', () => {
    const p = particleParams({ ...base, style: 'flame' }, false);
    expect(p.gravity[1]).toBeGreaterThan(0);
    expect(p.blendMode).toBe('add');
    expect(p.sizeGradients).not.toBeNull();
    expect(p.sizeGradients!.length).toBeGreaterThanOrEqual(2);
    expect(p.sizeGradients![p.sizeGradients!.length - 1]![1]).toBeGreaterThan(p.sizeGradients![0]![1]);
    expect(p.colorGradients).not.toBeNull();
    expect(p.colorGradients!.map(g => g.hex)).toEqual(['#ffffff', '#ff8800', '#440000', '#440000']);
    expect(p.colorGradients![p.colorGradients!.length - 1]!.alpha).toBe(0);
  });

  it('electric：寿命不超过 6 帧', () => {
    const p = particleParams({ ...base, style: 'electric', lifetime: 30 }, false);
    expect(p.maxLifeTime).toBeLessThanOrEqual(6 / 60 + 1e-6);
    expect(p.minLifeTime).toBeLessThanOrEqual(p.maxLifeTime);
    expect(p.blendMode).toBe('add');
    expect(p.jitter).toBeGreaterThan(0);
  });

  it('smoke：STANDARD 混合、贴图 smoke、随寿命变大变淡', () => {
    const p = particleParams({ ...base, style: 'smoke' }, false);
    expect(p.blendMode).toBe('standard');
    expect(p.texture).toBe('smoke');
    expect(p.sizeGradients).not.toBeNull();
    expect(p.colorGradients).not.toBeNull();
    expect(p.colorGradients![p.colorGradients!.length - 1]!.alpha).toBe(0);
  });

  it('low = true 时数量减半（向上取整，至少 1）', () => {
    expect(particleParams(base, true).count).toBe(26);
    expect(particleParams({ ...base, count: 1 }, true).count).toBe(1);
    expect(particleParams({ ...base, count: 40 }, true).count).toBe(20);
  });
});
