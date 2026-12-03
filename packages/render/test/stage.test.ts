import { afterEach, describe, it, expect } from 'vitest';
import { DirectionalLight, NullEngine, Scene } from '@babylonjs/core';
import { createStage } from '../src/stage';

let engine: NullEngine | null = null;
afterEach(() => { engine?.dispose(); engine = null; });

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
