import { afterEach, describe, it, expect } from 'vitest';
import { Light, NullEngine, PointLight, Scene } from '@babylonjs/core';
import { createWorld, type Projectile } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import type { FxFile } from '@arena/spec';
import { commonActions, makeRigGlb } from '@arena/bake/testing';
import { ArenaRenderer } from '../src/arena-renderer';
import { LIGHT_GAIN } from '../src/dynamic-light';
import { loadFighterAsset } from '../src/fighter-view';
import { ProjectileFx } from '../src/fx-view';

let engine: NullEngine | null = null;
afterEach(() => { engine?.dispose(); engine = null; });

const PROJ_FX: FxFile = {
  specVersion: '0.3',
  moves: {
    '5SP': {
      light: { bone: 'hand_R', on: ['startup'], color: '#ff3300', intensity: 1.0, range: 900, flicker: 'steady' },
      projectile: {
        emitter: { style: 'smoke', colors: ['#ff9a3a', '#55402a'], count: 40, lifetime: 30, speed: 300, size: 120, shape: 'point' },
        light: { color: '#ffaa00', intensity: 2.0, range: 1500, flicker: 'steady' },
      },
    },
  },
};

describe('ProjectileFx 飞行道具光效（NullEngine）', () => {
  it('同一方连发两个道具，第一个消失后，第二个道具的发射器仍跟着第二个道具（不跳到下标 0）', () => {
    engine = new NullEngine();
    const scene = new Scene(engine);
    const pfx = new ProjectileFx(scene, [PROJ_FX, null], null, false);

    const p1: Projectile = { owner: 0, slot: '5SP', x: 500, y: 1200, vx: 60, r: 150, life: 90, hits: 1, cooldown: 0 };
    const p2: Projectile = { owner: 0, slot: '5SP', x: 100, y: 1200, vx: 60, r: 150, life: 90, hits: 1, cooldown: 0 };

    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    w.projectiles = [p1, p2];
    pfx.update(w);

    const h1 = pfx.stateOf(p1)!;
    const h2 = pfx.stateOf(p2)!;
    expect(h1).toBeDefined();
    expect(h2).toBeDefined();
    expect(h1).not.toBe(h2);
    expect(h1.emitting).toBe(true);
    expect(h2.emitting).toBe(true);
    expect(h2.pos).toEqual([0.1, 1.2, 0]);

    // 第一个道具消失，p2 前移到数组下标 0 并继续向右移动
    p2.x = 250;
    w.projectiles = [p2];
    pfx.update(w);

    expect(h1.emitting).toBe(false);
    expect(pfx.stateOf(p2)).toBe(h2);
    expect(h2.emitting).toBe(true);
    expect(h2.pos).toEqual([0.25, 1.2, 0]);

    pfx.reset();
    expect(pfx.stateOf(p2)).toBeUndefined();
  });

  it('光源只挂在该方最新的道具上；道具消失后光源 6 帧内降到 0；招式光与道具光后开生效', async () => {
    engine = new NullEngine();
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const asset = await loadFighterAsset(scene, await makeRigGlb({ actions: commonActions(4) }));
    const r = new ArenaRenderer(scene, [asset, asset], { effects: false, fx: [PROJ_FX, null] });
    const p0Light = scene.lights.find((l): l is PointLight => l instanceof PointLight && l.name === 'dynLight_0')!;
    expect(p0Light.falloffType).toBe(Light.FALLOFF_GLTF);

    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    // 第 1 帧：先开招式光（startup, intensity 1.0）
    w.fighters[0].mode = 'attack';
    w.fighters[0].move = '5SP';
    w.fighters[0].mf = 1;
    w.frame = 1;
    r.onStep(w);
    r.render(w, null, 0);
    expect(p0Light.intensity).toBeCloseTo(1.0 * LIGHT_GAIN);

    // 第 2 帧：连发两个道具 p1, p2（后开覆盖招式光，且 p2 最新，intensity 2.0）
    const p1: Projectile = { owner: 0, slot: '5SP', x: -500, y: 1200, vx: 60, r: 150, life: 90, hits: 1, cooldown: 0 };
    w.projectiles = [p1];
    w.frame = 2;
    r.onStep(w);
    const p2: Projectile = { owner: 0, slot: '5SP', x: 900, y: 1200, vx: 60, r: 150, life: 90, hits: 1, cooldown: 0 };
    w.projectiles = [p1, p2];
    w.frame = 3;
    r.onStep(w);
    r.render(w, null, 0);
    expect(p0Light.intensity).toBeCloseTo(2.0 * LIGHT_GAIN);
    expect(p0Light.position.x).toBeCloseTo(0.9);

    // p2 消失、且招式结束，p2 光源在 6 帧内淡出到 0
    w.fighters[0].mode = 'stand';
    w.fighters[0].move = null;
    w.projectiles = [p1]; // 只有 p1 在场，但 p2 是后开的正在淡出？不：p1 在场时看谁的 seq 更大，若两个都消失则 6 帧降到 0
    w.projectiles = [];
    w.frame = 4;
    r.onStep(w);
    r.render(w, null, 0);
    const midIntensity = p0Light.intensity;
    expect(midIntensity).toBeGreaterThan(0);
    expect(midIntensity).toBeLessThan(2.0 * LIGHT_GAIN);

    // 第 4 + 6 = 10 帧：淡出完成，降到 0
    for (let f = 5; f <= 10; f++) {
      w.frame = f;
      r.onStep(w);
    }
    r.render(w, null, 0);
    expect(p0Light.intensity).toBe(0);
  });
});
