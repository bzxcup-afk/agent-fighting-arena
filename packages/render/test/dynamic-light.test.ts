import { afterEach, describe, it, expect } from 'vitest';
import { Light, NullEngine, PointLight, Scene } from '@babylonjs/core';
import { createWorld, startMove } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import type { FxFile } from '@arena/spec';
import { commonActions, makeRigGlb } from '@arena/bake/testing';
import { ArenaRenderer } from '../src/arena-renderer';
import { isGroundMesh, needsDynamicLights } from '../src/dynamic-light';
import { loadFighterAsset } from '../src/fighter-view';

const S2_FX: FxFile = {
  specVersion: '0.3',
  moves: {
    '5H': {
      emitters: [{ bone: 'hand_R', on: ['active'], colors: ['#ffffff', '#ff8800'], count: 30, lifetime: 15, speed: 800, size: 50, shape: 'sphere' }],
    },
  },
};

const LIGHT_FX: FxFile = {
  specVersion: '0.3',
  moves: {
    '5H': {
      light: { bone: 'hand_R', on: ['startup', 'active'], color: '#ff7a2a', intensity: 2, range: 1200, flicker: 'steady' },
    },
  },
};

describe('dynamic-light 纯函数', () => {
  it('needsDynamicLights: S2 风格返回 false，有 light 或 projectile.light 返回 true', () => {
    expect(needsDynamicLights([null, null])).toBe(false);
    expect(needsDynamicLights([S2_FX, S2_FX])).toBe(false);
    expect(needsDynamicLights([LIGHT_FX, null])).toBe(true);
    expect(needsDynamicLights([
      null,
      { specVersion: '0.3', moves: { '5SP': { projectile: { light: { color: '#00aaff', intensity: 1.5, range: 1000, flicker: 'fire' } } } } },
    ])).toBe(true);
  });

  it('isGroundMesh: 练习场 floor 为真，墙和远景建筑为假', () => {
    // 练习场 floor: x [-7, 7], y [0, 0], z [-3, 3]
    expect(isGroundMesh([-7, 0, -3], [7, 0, 3])).toBe(true);
    // 轻微厚度的地面顶面 <= 0.05m
    expect(isGroundMesh([-6, -0.2, -3], [6, 0.04, 3])).toBe(true);
    // 墙: x [3.95, 4.05], y [0, 3]
    expect(isGroundMesh([3.95, 0, -1], [4.05, 3, 1])).toBe(false);
    // 高于地面的平台/远景建筑
    expect(isGroundMesh([-10, 0, -20], [10, 4, -15])).toBe(false);
    // 分块地面：不跨中心、但在舞台范围内的地块也算
    expect(isGroundMesh([1, -0.1, -3], [5, 0, 3], 7)).toBe(true);
    // 完全在舞台外的地块、零尺寸的场景根节点、很深的地下网格都不算
    expect(isGroundMesh([9, -0.1, -3], [15, 0, 3], 7)).toBe(false);
    expect(isGroundMesh([0, 0, 0], [0, 0, 0], 7)).toBe(false);
    expect(isGroundMesh([-5, -3, -3], [5, -2, 3], 7)).toBe(false);
  });
});

describe('ArenaRenderer 动态点光源（NullEngine）', () => {
  let engine: NullEngine | null = null;
  afterEach(() => { engine?.dispose(); engine = null; });

  it('S2 作品不建动态光（4 盏灯）；有 light 时建到 6 盏且为 FALLOFF_GLTF；fxLow 时仍为 4 盏；reset 后强度归 0', async () => {
    engine = new NullEngine();
    const glb = await makeRigGlb({ actions: commonActions(4) });

    // 1. S2 作品：4 盏灯
    const scene1 = new Scene(engine);
    scene1.useRightHandedSystem = true;
    const asset1 = await loadFighterAsset(scene1, glb);
    new ArenaRenderer(scene1, [asset1, asset1], { effects: false, fx: [S2_FX, S2_FX] });
    expect(scene1.lights).toHaveLength(4);

    // 2. fxLow 时也不建动态光
    const sceneLow = new Scene(engine);
    sceneLow.useRightHandedSystem = true;
    const assetLow = await loadFighterAsset(sceneLow, glb);
    new ArenaRenderer(sceneLow, [assetLow, assetLow], { effects: false, fx: [LIGHT_FX, null], fxLow: true });
    expect(sceneLow.lights).toHaveLength(4);

    // 3. 有 light 时开场建 2 盏 PointLight（共 6 盏），falloffType = FALLOFF_GLTF，reset 后归 0
    const scene2 = new Scene(engine);
    scene2.useRightHandedSystem = true;
    const asset2 = await loadFighterAsset(scene2, glb);
    const r = new ArenaRenderer(scene2, [asset2, asset2], { effects: false, fx: [LIGHT_FX, null] });
    expect(scene2.lights).toHaveLength(6);
    const points = scene2.lights.filter((l): l is PointLight => l instanceof PointLight);
    expect(points).toHaveLength(2);
    for (const pl of points) {
      expect(pl.falloffType).toBe(Light.FALLOFF_GLTF);
      expect(pl.intensity).toBe(0);
    }

    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    startMove(w.fighters[0], '5H');
    w.frame = 5;
    r.onStep(w);
    r.render(w, null, 0);
    expect(points[0]!.intensity).toBeGreaterThan(0);

    r.reset(w);
    expect(points[0]!.intensity).toBe(0);
    expect(points[1]!.intensity).toBe(0);
  });
});
