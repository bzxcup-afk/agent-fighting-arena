import { makeTestPack } from '@arena/spec/testing';
import { describe, expect, it } from 'vitest';
import { readFileSync, rmSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import SKEL from '@arena/blender-kit/skeleton.json';
import { validateFx, validateFxMaterials, type MovesFile } from '@arena/spec';
import { createFxTemplate, FX_TEMPLATE_STYLES, planFxTemplatePreview, writeFxTemplate } from '../src/fx-templates';

const BONES = new Set((SKEL as { bones: { name: string }[] }).bones.map(b => b.name));
const MAT_NAMES = new Set(['core_energy', 'trim_gold', 'eye', 'robe', 'pant', 'skin', 'belt', 'wrap']);
const moves = JSON.parse(readFileSync(new URL('../examples/ember-monk/moves.json', import.meta.url), 'utf8')) as MovesFile;
const ironMoves = JSON.parse(readFileSync(new URL('../../../fighters/iron-tide/moves.json', import.meta.url), 'utf8')) as MovesFile;
const brassMoves = JSON.parse(readFileSync(new URL('../../../fighters/brass-ram/moves.json', import.meta.url), 'utf8')) as MovesFile;

describe('v0.9 fx templates', () => {
  it('四套模板都输出严格 0.3，且只覆盖输入角色已有招式', () => {
    for (const style of FX_TEMPLATE_STYLES) {
      const fx = createFxTemplate(style, moves);
      expect(fx.specVersion).toBe('0.3');
      expect(Object.keys(fx.moves)).toEqual(Object.keys(moves.moves));
      expect(fx.materials).toBeUndefined();
      const result = validateFx(fx, moves, BONES);
      expect(result.ok, `${style}: ${JSON.stringify(result.errors)}`).toBe(true);
      expect(result.errors).toEqual([]);
      expect(validateFxMaterials(fx, MAT_NAMES)).toEqual([]);
    }
  });

  it('沿用真实角色的攻击末端，并且默认不引用不存在的材质', () => {
    const fx = createFxTemplate('thunder', ironMoves);
    const checked = validateFx(fx, ironMoves, BONES);
    expect(checked.ok, JSON.stringify(checked.errors)).toBe(true);
    expect(fx.materials).toBeUndefined();
    expect(fx.moves['5H']?.emitters?.[0]?.bone).toBe('hand_R_tip');
    expect(fx.moves.super?.emitters?.[0]?.bone).toBe('hand_R_tip');
    expect(fx.moves.super?.emissive).toBeUndefined();
    const brass = createFxTemplate('machine', brassMoves);
    expect(brass.moves.super?.emitters?.[0]?.bone).toBe('head_tip');
  });

  it('没有 moves 输入时生成完整标准槽位，投射物模板默认只给 5SP', () => {
    const fx = createFxTemplate('machine');
    expect(Object.keys(fx.moves)).toEqual(['5L', '5H', '2L', 'j.H', '5SP', '6SP', '2SP', 'super']);
    expect(fx.moves['5SP']?.projectile).toBeDefined();
    expect(fx.moves['6SP']?.projectile).toBeUndefined();
  });

  it('普通技发射器不超过三组，火焰和机巧投射物不会与本体灯同时点亮', () => {
    for (const style of FX_TEMPLATE_STYLES) {
      const fx = createFxTemplate(style, moves);
      for (const [slot,spec] of Object.entries(fx.moves)) {
        const budget = slot === 'super' ? 3 : slot.endsWith('SP') ? 2 : 1;
        expect(spec?.emitters?.length ?? 0).toBeLessThanOrEqual(budget);
      }
    }
    expect(createFxTemplate('flame', moves).moves['5SP']?.light).toBeUndefined();
    expect(createFxTemplate('flame', moves).moves['5SP']?.projectile?.light).toBeDefined();
    expect(createFxTemplate('machine', moves).moves['5SP']?.light).toBeUndefined();
    expect(createFxTemplate('machine', moves).moves['5SP']?.projectile?.light).toBeDefined();
  });

  it('写出文件并返回字节数，预览规划复用现有连拍工具', () => {
    const dir = mkdtempSync(join(tmpdir(), 'arena-fx-template-'));
    try {
      const out = join(dir, 'wind.fx.json');
      const written = writeFxTemplate('wind', out, moves);
      expect(written.bytes).toBeGreaterThan(100);
      expect(JSON.parse(readFileSync(out, 'utf8'))).toEqual(written.fx);
      const preview = planFxTemplatePreview('wind', 'ember-monk', makeTestPack().frames, moves);
      expect(preview.fx.specVersion).toBe('0.3');
      expect(preview.shots.length).toBeGreaterThan(4);
      expect(preview.shots.every(s => s.query.includes('mode=preview'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('已有手工招式逐招优先，坏文件拒绝覆盖', () => {
    const dir = mkdtempSync(join(tmpdir(), 'arena-fx-merge-'));
    try {
      const out = join(dir, 'fx.json');
      const manual = { specVersion: '0.3', moves: { '5L': { trail: { bone: 'hand_R_tip', color: '#ff00aa', width: 80, length: 6 } } } };
      writeFileSync(out, JSON.stringify(manual));
      const merged = writeFxTemplate('flame', out, moves).fx;
      expect(merged.moves['5L']?.trail?.color).toBe('#ff00aa');
      expect(merged.moves['5H']).toBeDefined();
      writeFileSync(out, '{}');
      expect(() => writeFxTemplate('flame', out, moves)).toThrow('拒绝覆盖');
      expect(readFileSync(out, 'utf8')).toBe('{}');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
