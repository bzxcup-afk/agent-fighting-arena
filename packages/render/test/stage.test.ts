import { afterEach, describe, it, expect } from 'vitest';
import { DirectionalLight, ImageProcessingConfiguration, NullEngine, Scene } from '@babylonjs/core';
import { DEFAULT_LOOK, LOOKS, setLook } from '../src/look';
import { createStage } from '../src/stage';

let engine: NullEngine | null = null;
afterEach(() => { engine?.dispose(); engine = null; setLook(DEFAULT_LOOK); });

describe('createStage 打光', () => {
  it('两盏轮廓光从角色背后、左右两侧照向镜头，不投影', () => {
    engine = new NullEngine();
    const scene = new Scene(engine);
    const { shadow } = createStage(scene, { shadows: true });
    const l = scene.getLightByName('rimL') as DirectionalLight;
    const r = scene.getLightByName('rimR') as DirectionalLight;
    for (const light of [l, r]) {
      expect(light).toBeInstanceOf(DirectionalLight);
      expect(light.direction.z).toBeGreaterThan(0); // 镜头在 +z：光从背后（-z）照过来
      expect(light.intensity).toBeGreaterThan(0);
      expect(light.intensity).toBeLessThan(1);
      expect(shadow!.getLight()).not.toBe(light);
    }
    expect(l.direction.x).toBeGreaterThan(0);
    expect(r.direction.x).toBeLessThan(0);
  });
});

describe('createStage 画面风格', () => {
  it('classic：灯光强度与现状一致，不开色调映射', () => {
    setLook('classic');
    engine = new NullEngine();
    const scene = new Scene(engine);
    createStage(scene, { shadows: false });
    expect(scene.getLightByName('hemi')!.intensity).toBeCloseTo(0.55);
    expect(scene.getLightByName('sun')!.intensity).toBeCloseTo(0.9);
    expect(scene.getLightByName('rimL')!.intensity).toBeCloseTo(0.45);
    expect(scene.imageProcessingConfiguration.toneMappingEnabled).toBe(false);
  });
  it('pbr：ACES 色调映射、对比度、灯光按风格', () => {
    setLook('pbr');
    engine = new NullEngine();
    const scene = new Scene(engine);
    createStage(scene, { shadows: false });
    const ipc = scene.imageProcessingConfiguration;
    expect(ipc.toneMappingEnabled).toBe(true);
    expect(ipc.toneMappingType).toBe(ImageProcessingConfiguration.TONEMAPPING_ACES);
    expect(ipc.contrast).toBeCloseTo(LOOKS.pbr.contrast);
    expect(scene.getLightByName('sun')!.intensity).toBeCloseTo(LOOKS.pbr.sun);
  });
});
