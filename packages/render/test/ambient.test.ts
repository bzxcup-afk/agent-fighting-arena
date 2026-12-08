// packages/render/test/ambient.test.ts
import { afterEach, describe, it, expect, vi } from 'vitest';
import { NullEngine, ParticleSystem, Scene, Texture } from '@babylonjs/core';
import { createAmbient, parseAmbient } from '../src/ambient';
import { createStage } from '../src/stage';

const engines: NullEngine[] = [];
const scene = () => {
  const engine = new NullEngine();
  engines.push(engine);
  return new Scene(engine);
};
afterEach(() => {
  for (const engine of engines.splice(0)) engine.dispose();
});

describe('parseAmbient', () => {
  it('接受最小配置', () => {
    expect(parseAmbient({ kind: 'dust', count: 120 })).toEqual({ ok: true, value: { kind: 'dust', count: 120 } });
  });
  it('拒绝未知种类、越界数量和挡住角色的区域', () => {
    for (const raw of [
      { kind: 'snow', count: 10 },
      { kind: 'dust', count: 0 },
      { kind: 'dust', count: 401 },
      { kind: 'dust', count: 1.5 },
      { kind: 'dust', count: 10, color: [2, 0, 0] },
      { kind: 'dust', count: 10, area: { x: [-1, 1], y: [0, 1], z: [-2, 0.5] } },
      { kind: 'dust', count: 10, color: [Number.NaN, 0, 0] },
      { kind: 'dust', count: 10, color: [0, , 0] },
      { kind: 'dust', count: 10, area: { x: [, 1], y: [0, 1], z: [-2, -1] } },
      { kind: 'dust', count: 10, area: { x: [-1, 1], y: [0, Infinity], z: [-2, -1] } },
      null,
    ]) expect(parseAmbient(raw).ok, JSON.stringify(raw)).toBe(false);
  });
  it('拼错的字段报出字段名', () => {
    const typo = parseAmbient({ kind: 'dust', count: 10, colour: [0.4, 0.6, 1] });
    expect(typo).toEqual({ ok: false, error: expect.stringContaining('colour') });
    const area = parseAmbient({ kind: 'dust', count: 10, area: { x: [-1, 1], y: [0, 1], z: [-3, -2], w: [0, 1] } });
    expect(area).toEqual({ ok: false, error: expect.stringContaining('w') });
  });
});

describe('createAmbient', () => {
  it('按数量创建并启动粒子系统，发射区在战线后方', () => {
    const s = scene();
    const ps = createAmbient(s, { kind: 'embers', count: 80 })!;
    expect(ps.name).toBe('ambient');
    expect(ps.getCapacity()).toBe(80);
    expect(ps.isStarted()).toBe(true);
    expect(ps.minEmitBox.z).toBeLessThan(ps.maxEmitBox.z);
    expect(ps.maxEmitBox.z).toBeLessThanOrEqual(-1);
  });
  it.each(['embers', 'dust', 'petals', 'fireflies'] as const)('%s 在最近的允许区域仍不会向战线漂移', kind => {
    const ps = createAmbient(scene(), { kind, count: 30, area: { x: [0, 1], y: [0, 1], z: [-2, -1] } });
    expect(ps.maxEmitBox.z).toBe(-1);
    expect(Math.max(ps.direction1.z, ps.direction2.z)).toBeLessThanOrEqual(0);
    expect(ps.gravity.z).toBe(0);
  });

  it('四个预设有分别的行为和混合模式', () => {
    const s = scene();
    const embers = createAmbient(s, { kind: 'embers', count: 20 });
    const dust = createAmbient(s, { kind: 'dust', count: 20 });
    const petals = createAmbient(s, { kind: 'petals', count: 20 });
    const fireflies = createAmbient(s, { kind: 'fireflies', count: 20 });
    expect(embers.direction1.y).toBeGreaterThan(0);
    expect(embers.blendMode).toBe(ParticleSystem.BLENDMODE_ADD);
    expect(dust.color1.a).toBeCloseTo(0.35);
    expect(dust.minLifeTime).toBe(8);
    expect(petals.direction2.y).toBeLessThan(0);
    expect(petals.maxAngularSpeed).toBeGreaterThan(0);
    expect(petals.blendMode).toBe(ParticleSystem.BLENDMODE_STANDARD);
    expect(fireflies.getColorGradients()?.length).toBeGreaterThan(3);
  });

  it('粒子系统释放自己持有的贴图', () => {
    const s = scene();
    const ps = createAmbient(s, { kind: 'dust', count: 30 });
    const texture = new Texture(null, s);
    ps.particleTexture = texture;
    const dispose = vi.spyOn(texture, 'dispose');
    ps.dispose();
    expect(dispose).toHaveBeenCalledOnce();
    expect(s.particleSystems).not.toContain(ps);
  });

  it('场景释放后不残留粒子系统', () => {
    const s = scene();
    createAmbient(s, { kind: 'fireflies', count: 40 });
    s.dispose();
    expect(s.particleSystems.length).toBe(0);
  });
});

describe('createStage 的 ambient 参数', () => {
  it('不给就不创建', () => {
    const s = scene();
    createStage(s, { shadows: false });
    expect(s.particleSystems.some(p => p.name === 'ambient')).toBe(false);
  });
  it('给了就创建一个', () => {
    const s = scene();
    createStage(s, { shadows: false, ambient: { kind: 'petals', count: 60 } });
    expect(s.particleSystems.filter(p => p.name === 'ambient')).toHaveLength(1);
  });
});
