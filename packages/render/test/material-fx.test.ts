import { afterEach, describe, it, expect } from 'vitest';
import { Color3, GlowLayer, NullEngine, PBRMaterial, Scene } from '@babylonjs/core';
import { createWorld, startMove } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import type { FxFile } from '@arena/spec';
import { commonActions, makeRigGlb } from '@arena/bake/testing';
import { ArenaRenderer } from '../src/arena-renderer';
import { FighterView, loadFighterAsset } from '../src/fighter-view';
import { DEFAULT_LOOK, setLook } from '../src/look';

let engine: NullEngine | null = null;
afterEach(() => { engine?.dispose(); engine = null; setLook(DEFAULT_LOOK); });

const FX_NO_MAT: FxFile = {
  specVersion: '0.3',
  moves: {
    '5H': {
      emissive: { material: 'body', curve: 'ramp', peak: 3, on: ['startup', 'active'] },
    },
  },
};

const FX_WITH_MAT: FxFile = {
  specVersion: '0.3',
  materials: {
    body: { glow: 0, idle: 'steady' },
  },
  moves: {
    '5H': {
      emissive: { material: 'body', curve: 'ramp', peak: 3, on: ['startup', 'active'] },
    },
  },
};

describe('MaterialFx 与分材质光晕（NullEngine）', () => {
  it('镜像对局：p1 的材质变亮时，p2 同名材质的 emissiveIntensity 不变；reset 后恢复加载值', async () => {
    engine = new NullEngine();
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const asset = await loadFighterAsset(scene, await makeRigGlb({ actions: commonActions(4) }));
    const mesh = asset.meshes.find(m => m.getTotalVertices() > 0)!;
    const origMat = mesh.material as PBRMaterial;
    origMat.emissiveColor = new Color3(1, 0.5, 0);
    origMat.emissiveIntensity = 1.2;

    const r = new ArenaRenderer(scene, [asset, asset], { fx: [FX_NO_MAT, FX_NO_MAT] });
    const p1Mat = r.views[0].fxMaterial('body')!;
    const p2Mat = r.views[1].fxMaterial('body')!;
    expect(p1Mat).toBeDefined();
    expect(p2Mat).toBeDefined();
    expect(p1Mat).not.toBe(p2Mat);
    expect(p1Mat).not.toBe(origMat);
    expect(p1Mat.emissiveIntensity).toBeCloseTo(1.2);

    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    startMove(w.fighters[0], '5H');
    w.fighters[0].mf = w.fighters[0].def.moves['5H']!.startup + 1; // active 段：peak = 3
    w.frame = 5;
    r.onStep(w);
    r.render(w, null, 0);

    expect(p1Mat.emissiveIntensity).toBeCloseTo(1.2 * 3);
    expect(p2Mat.emissiveIntensity).toBeCloseTo(1.2);
    expect(origMat.emissiveIntensity).toBeCloseTo(1.2);

    r.reset(w);
    expect(p1Mat.emissiveIntensity).toBeCloseTo(1.2);
    expect(p2Mat.emissiveIntensity).toBeCloseTo(1.2);
  });

  it('fxMaterial 能找到被金属度上限克隆过的材质', async () => {
    setLook('classic');
    engine = new NullEngine();
    const scene = new Scene(engine);
    const asset = await loadFighterAsset(scene, await makeRigGlb({ actions: commonActions(4) }));
    const source = asset.meshes.find(m => m.getTotalVertices() > 0)!;
    const metal = new PBRMaterial('armor_chrome', scene);
    metal.metallic = 1;
    source.material = metal;

    const fv = new FighterView(scene, asset, 'p1_');
    const found = fv.fxMaterial('armor_chrome');
    expect(found).toBeDefined();
    expect(found).not.toBe(metal);
    expect(found!.metallic).toBe(0.75);
  });

  it('两侧都没写 materials 时 GlowLayer.customEmissiveColorSelector 为空', async () => {
    engine = new NullEngine();
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const asset = await loadFighterAsset(scene, await makeRigGlb({ actions: commonActions(4) }));
    new ArenaRenderer(scene, [asset, asset], { fx: [FX_NO_MAT, null] });
    const glow = scene.effectLayers.find((l): l is GlowLayer => l instanceof GlowLayer)!;
    expect(glow).toBeDefined();
    expect(glow.customEmissiveColorSelector).toBeUndefined();
  });

  it('glow: 0 的网格在 GlowLayer 的排除列表里', async () => {
    engine = new NullEngine();
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const asset = await loadFighterAsset(scene, await makeRigGlb({ actions: commonActions(4) }));
    const r = new ArenaRenderer(scene, [asset, asset], { fx: [FX_WITH_MAT, null] });
    const glow = scene.effectLayers.find((l): l is GlowLayer => l instanceof GlowLayer)!;
    expect(glow.customEmissiveColorSelector).toBeDefined();

    const p1Meshes = r.views[0].root.getChildMeshes().filter(m => m.getTotalVertices() > 0);
    const p2Meshes = r.views[1].root.getChildMeshes().filter(m => m.getTotalVertices() > 0);
    expect(p1Meshes.length).toBeGreaterThan(0);
    for (const m of p1Meshes) expect(glow.hasMesh(m)).toBe(false);
    for (const m of p2Meshes) expect(glow.hasMesh(m)).toBe(true);
  });
});
