import { describe, it, expect } from 'vitest';
import { Document, NodeIO } from '@gltf-transform/core';
import { glbMaterialNames, glbMaterialNamesFromBytes, readRig } from '../src/gltf';
import { validateFxMaterials, validateFx } from '@arena/spec';
import { makeTestPack } from '@arena/spec/testing';

describe('glbMaterialNames 与烘焙后材质检查', () => {
  it('从 glb 读出所有材质名', async () => {
    const doc = new Document();
    doc.createMaterial('core_energy');
    doc.createMaterial('armor_trim');
    const bytes = await new NodeIO().writeBinary(doc);
    const rig = await readRig(bytes);
    expect([...glbMaterialNames(rig)].sort()).toEqual(['armor_trim', 'core_energy']);
    expect([...glbMaterialNamesFromBytes(bytes)].sort()).toEqual(['armor_trim', 'core_energy']);
  });

  it('材质名缺失时 validateFxMaterials 报错', async () => {
    const doc = new Document();
    doc.createMaterial('body');
    const rig = await readRig(await new NodeIO().writeBinary(doc));
    const { moves } = makeTestPack();
    const parsed = validateFx({
      specVersion: '0.3',
      materials: { core_energy: { glow: 1 } },
      moves: {},
    }, moves);
    expect(parsed.ok).toBe(true);
    const errs = validateFxMaterials(parsed.fx!, glbMaterialNames(rig));
    expect(errs).toHaveLength(1);
    expect(errs[0]!.path).toBe('fx.json#materials.core_energy');
    expect(errs[0]!.allowed).toContain('body');
  });
});
