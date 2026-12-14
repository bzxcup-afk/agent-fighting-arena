import { describe, it, expect } from 'vitest';
import { makeTestPack } from '../src/testing';
import { fxMaterialRefs, validateFx, validateFxMaterials, type FxFile } from '../src/fx';

const baseEm = {
  bone: 'hand_R_tip',
  on: 'active' as const,
  colors: ['#ffffff', '#ff8800'],
  count: 60,
  lifetime: 20,
  speed: 1500,
  size: 60,
  shape: 'sphere' as const,
};

const baseArc = {
  from: 'hand_R_tip',
  to: 'foreArm_R',
  on: ['startup', 'active'] as const,
  color: '#9fd8ff',
  width: 30,
  jitter: 0.35,
  branches: 1,
};

const baseLight = {
  bone: 'hand_R_tip',
  on: ['active', 'hit'] as const,
  color: '#ff7a2a',
  intensity: 1.5,
  range: 1200,
  flicker: 'fire' as const,
};

const baseEmissive = {
  material: 'core_energy',
  curve: 'ramp' as const,
  peak: 3.0,
  on: ['startup', 'active'] as const,
};

const BONES = new Set(['hand_R_tip', 'foreArm_R', 'hand_L_tip', 'chest']);

describe('fx.json 新字段结构校验', () => {
  const { moves } = makeTestPack();

  it('纹章可选，限制图案、颜色、半径与原动作帧', () => {
    const colors = { color: '#38cfff', accent: '#ffbd63' };
    const sigil = { ...colors, pattern: 'corona', radius: 950, peak: 8 };
    const file = { specVersion: '0.3', guardSigil: colors, moves: { '5L': { sigil } } };
    expect(validateFx(file, moves).fx).toEqual(file);
    for (const bad of [{ radius: 1401 }, { peak: 0 }, { pattern: 'other' }, { color: 'red' }]) {
      expect(validateFx({ ...file, moves: { '5L': { sigil: { ...sigil, ...bad } } } }, moves).ok).toBe(false);
    }
    expect(validateFx({ ...file, guardSigil: { ...colors, accent: 'red' } }, moves).ok).toBe(false);
  });

  it('S2 风格旧文件（on 单值、无新字段）通过且解析后 on 为单元素数组', () => {
    const r = validateFx({
      specVersion: '0.3',
      moves: { '5L': { emitters: [baseEm] } },
    }, moves, BONES);
    expect(r.ok).toBe(true);
    expect(r.fx!.moves['5L']!.emitters![0]!.on).toEqual(['active']);
  });

  it('on 支持数组；空数组报错', () => {
    const ok = validateFx({
      specVersion: '0.3',
      moves: { '5L': { emitters: [{ ...baseEm, on: ['startup', 'active'] }] } },
    }, moves, BONES);
    expect(ok.ok).toBe(true);
    expect(ok.fx!.moves['5L']!.emitters![0]!.on).toEqual(['startup', 'active']);

    const bad = validateFx({
      specVersion: '0.3',
      moves: { '5L': { emitters: [{ ...baseEm, on: [] }] } },
    }, moves, BONES);
    expect(bad.ok).toBe(false);
  });

  it('arc 数值边界：width 20–120, jitter 0.05–0.6, branches 0–2', () => {
    const minOk = validateFx({
      specVersion: '0.3',
      moves: { '5L': { arc: { ...baseArc, width: 20, jitter: 0.05, branches: 0, on: 'active' } } },
    }, moves, BONES);
    expect(minOk.ok).toBe(true);
    expect(minOk.fx!.moves['5L']!.arc!.on).toEqual(['active']);

    const maxOk = validateFx({
      specVersion: '0.3',
      moves: { '5L': { arc: { ...baseArc, width: 120, jitter: 0.6, branches: 2 } } },
    }, moves, BONES);
    expect(maxOk.ok).toBe(true);

    expect(validateFx({ specVersion: '0.3', moves: { '5L': { arc: { ...baseArc, width: 19 } } } }, moves).ok).toBe(false);
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { arc: { ...baseArc, width: 121 } } } }, moves).ok).toBe(false);
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { arc: { ...baseArc, jitter: 0.04 } } } }, moves).ok).toBe(false);
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { arc: { ...baseArc, jitter: 0.61 } } } }, moves).ok).toBe(false);
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { arc: { ...baseArc, branches: -1 } } } }, moves).ok).toBe(false);
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { arc: { ...baseArc, branches: 3 } } } }, moves).ok).toBe(false);
  });

  it('light 数值边界：intensity 0.1–3, range 200–3000', () => {
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { light: { ...baseLight, intensity: 0.1, range: 200 } } } }, moves, BONES).ok).toBe(true);
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { light: { ...baseLight, intensity: 3, range: 3000 } } } }, moves, BONES).ok).toBe(true);
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { light: { ...baseLight, intensity: 0.09 } } } }, moves).ok).toBe(false);
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { light: { ...baseLight, intensity: 3.01 } } } }, moves).ok).toBe(false);
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { light: { ...baseLight, range: 199 } } } }, moves).ok).toBe(false);
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { light: { ...baseLight, range: 3001 } } } }, moves).ok).toBe(false);
  });

  it('emissive 与 materials 数值边界：peak 1–4, glow 0–1', () => {
    expect(validateFx({
      specVersion: '0.3',
      materials: { core_energy: { glow: 0, idle: 'steady' }, eye: { glow: 1, idle: 'flicker' } },
      moves: { '5L': { emissive: { ...baseEmissive, peak: 1 } } },
    }, moves).ok).toBe(true);
    expect(validateFx({
      specVersion: '0.3',
      moves: { '5L': { emissive: { ...baseEmissive, peak: 4 } } },
    }, moves).ok).toBe(true);
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { emissive: { ...baseEmissive, peak: 0.99 } } } }, moves).ok).toBe(false);
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { emissive: { ...baseEmissive, peak: 4.01 } } } }, moves).ok).toBe(false);
    expect(validateFx({ specVersion: '0.3', materials: { core_energy: { glow: -0.01 } }, moves: {} }, moves).ok).toBe(false);
    expect(validateFx({ specVersion: '0.3', materials: { core_energy: { glow: 1.01 } }, moves: {} }, moves).ok).toBe(false);
  });

  it('style 枚举与 smoke count 上限 100', () => {
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { emitters: [{ ...baseEm, style: 'smoke', count: 100 }] } } }, moves).ok).toBe(true);
    const overSmoke = validateFx({ specVersion: '0.3', moves: { '5L': { emitters: [{ ...baseEm, style: 'smoke', count: 101 }] } } }, moves);
    expect(overSmoke.ok).toBe(false);
    expect(overSmoke.errors[0]!.path).toContain('count');

    expect(validateFx({ specVersion: '0.3', moves: { '5L': { emitters: [{ ...baseEm, style: 'glow', count: 200 }] } } }, moves).ok).toBe(true);
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { emitters: [{ ...baseEm, style: 'spark' }, { ...baseEm, style: 'flame' }, { ...baseEm, style: 'electric' }] } } }, moves).ok).toBe(true);
  });

  it('arc.to = opponent 只允许 on 恰好为 ["hit"]', () => {
    expect(validateFx({
      specVersion: '0.3',
      moves: { '5L': { arc: { ...baseArc, to: 'opponent', on: ['hit'] } } },
    }, moves, BONES).ok).toBe(true);

    expect(validateFx({
      specVersion: '0.3',
      moves: { '5L': { arc: { ...baseArc, to: 'opponent', on: 'hit' } } },
    }, moves, BONES).ok).toBe(true);

    expect(validateFx({
      specVersion: '0.3',
      moves: { '5L': { arc: { ...baseArc, to: 'opponent', on: ['hit', 'active'] } } },
    }, moves, BONES).ok).toBe(false);

    expect(validateFx({
      specVersion: '0.3',
      moves: { '5L': { arc: { ...baseArc, to: 'opponent', on: ['active'] } } },
    }, moves, BONES).ok).toBe(false);
  });

  it('给出 bones 时检查 arc.from、arc.to（非 opponent）与 light.bone', () => {
    const r = validateFx({
      specVersion: '0.3',
      moves: {
        '5L': {
          arc: { ...baseArc, from: 'bad_from', to: 'bad_to' },
          light: { ...baseLight, bone: 'bad_light_bone' },
        },
      },
    }, moves, BONES);
    expect(r.ok).toBe(false);
    expect(r.errors.map(e => e.path)).toEqual([
      'fx.json#moves.5L.arc.from',
      'fx.json#moves.5L.arc.to',
      'fx.json#moves.5L.light.bone',
    ]);
  });

  it('projectile 只能写在 block = projectile 招式上，且不含 bone / on', () => {
    const ok = validateFx({
      specVersion: '0.3',
      moves: {
        '5SP': {
          projectile: {
            emitter: { style: 'smoke', colors: ['#ff9a3a', '#55402a'], count: 60, lifetime: 30, speed: 300, size: 120, shape: 'point' },
            light: { color: '#ff7a2a', intensity: 1.2, range: 1500, flicker: 'fire' },
          },
        },
      },
    }, moves, BONES);
    expect(ok.ok).toBe(true);

    const smokeOver = validateFx({
      specVersion: '0.3',
      moves: {
        '5SP': {
          projectile: {
            emitter: { style: 'smoke', colors: ['#ff9a3a', '#55402a'], count: 101, lifetime: 30, speed: 300, size: 120, shape: 'point' },
          },
        },
      },
    }, moves, BONES);
    expect(smokeOver.ok).toBe(false);

    const wrongMove = validateFx({
      specVersion: '0.3',
      moves: {
        '5L': {
          projectile: { light: { color: '#ff7a2a', intensity: 1.2, range: 1500, flicker: 'fire' } },
        },
      },
    }, moves);
    expect(wrongMove.ok).toBe(false);
    expect(wrongMove.errors[0]!.path).toBe('fx.json#moves.5L.projectile');

    const withBone = validateFx({
      specVersion: '0.3',
      moves: {
        '5SP': {
          projectile: {
            emitter: { bone: 'hand_R_tip', colors: ['#ff9a3a', '#55402a'], count: 60, lifetime: 30, speed: 300, size: 120, shape: 'point' },
          },
        },
      },
    }, moves);
    expect(withBone.ok).toBe(false);
  });

  it('fxMaterialRefs 列出 materials 键与 emissive.material 及其 JSON 路径', () => {
    const fx: FxFile = {
      specVersion: '0.3',
      materials: { core_energy: { glow: 1 }, eye: { glow: 0.6 } },
      moves: {
        '5L': { emissive: { material: 'core_energy', curve: 'ramp', peak: 2, on: ['startup'] } },
        '5H': { emissive: { material: 'blade_edge', curve: 'flash', peak: 3, on: ['hit'] } },
      },
    };
    expect(fxMaterialRefs(fx)).toEqual([
      { path: 'fx.json#materials.core_energy', name: 'core_energy' },
      { path: 'fx.json#materials.eye', name: 'eye' },
      { path: 'fx.json#moves.5L.emissive.material', name: 'core_energy' },
      { path: 'fx.json#moves.5H.emissive.material', name: 'blade_edge' },
    ]);
  });

  it('validateFxMaterials 检查材质名存在性并按字母顺序列出最多 20 个实际材质名', () => {
    const fx: FxFile = {
      specVersion: '0.3',
      materials: { core_energy: { glow: 1 }, missing_mat: { glow: 0.5 } },
      moves: { '5L': { emissive: { material: 'core_energy', curve: 'ramp', peak: 2, on: ['startup'] } } },
    };
    expect(validateFxMaterials(fx, new Set(['core_energy', 'missing_mat', 'body']))).toEqual([]);

    const many = new Set(Array.from({ length: 25 }, (_, i) => `mat_${String(25 - i).padStart(2, '0')}`));
    many.add('core_energy');
    const errs = validateFxMaterials(fx, many);
    expect(errs).toHaveLength(1);
    expect(errs[0]!.path).toBe('fx.json#materials.missing_mat');
    expect(errs[0]!.actual).toBe('missing_mat');
    expect(errs[0]!.allowed).toContain('core_energy');
    expect(errs[0]!.allowed).toContain('mat_01');
    expect(errs[0]!.allowed).not.toContain('mat_25');
  });
});
