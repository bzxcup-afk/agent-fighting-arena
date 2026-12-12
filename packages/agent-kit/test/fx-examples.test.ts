import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import SKEL from '@arena/blender-kit/skeleton.json';
import { validateFx, validateFxMaterials, type MovesFile } from '@arena/spec';

const EXAMPLES = resolve(import.meta.dirname, '../examples');
const BONES = new Set((SKEL as { bones: { name: string }[] }).bones.map(b => b.name));
const MAT_NAMES = new Set(['core_energy', 'trim_gold', 'eye', 'robe', 'pant', 'skin', 'belt', 'wrap']);

describe('fx 光效范例（克制 / 雷电 / 火焰 / 机巧 / 拳风）', () => {
  const moves = JSON.parse(readFileSync(resolve(EXAMPLES, 'ember-monk/moves.json'), 'utf8')) as MovesFile;

  for (const name of ['restrained', 'flame', 'electric', 'machine', 'wind'] as const) {
    it(`${name}.fx.json 通过结构校验、骨骼校验与材质名校验`, () => {
      const raw = JSON.parse(readFileSync(resolve(EXAMPLES, `fx/${name}.fx.json`), 'utf8'));
      const r = validateFx(raw, moves, BONES);
      expect(r.errors).toEqual([]);
      expect(r.ok).toBe(true);
      expect(validateFxMaterials(r.fx!, MAT_NAMES)).toEqual([]);
    });
  }
});
