import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { VISUAL_LIMITS } from '@arena/bake/visual';
import { getSpec, SKELETON_PATH, SPEC_SECTIONS } from '../src/spec-sections';

const REPO = resolve(import.meta.dirname, '../../..');
const text = (id: string) => (getSpec(REPO, id) as { text: string }).text;

describe('arena_get_spec 分节', () => {
  it('v2 在原分节追加差异，旧参考和工具目录保持可用', () => {
    try {
      vi.stubEnv('ARENA_SKELETON', undefined);
      const old = new Map(SPEC_SECTIONS.map(({ id }) => [id, text(id)]));
      vi.stubEnv('ARENA_SKELETON', 'arena-humanoid-2');
      const current = getSpec(REPO, 'skeleton');
      expect(current).toMatchObject({ title: expect.stringContaining('30 根骨骼 + 8 根可选骨骼') });
      const skeleton = text('skeleton');
      expect(skeleton).toContain(old.get('skeleton'));
      for (const part of ['upperArm_R | clavicle_R', 'foot_L_tip | toe_L', '±15°', '−10° 到 40°']) expect(skeleton).toContain(part);
      for (const [id, original] of old) {
        if (id !== 'skeleton') expect(text(id)).toBe(original);
        expect(text(id)).not.toMatch(/p1b_(motion|styles)|绯狐/);
      }
      for (const fn of ['power_chain', 'legs', 'stance_profile', 'jump_keys', 'landing_keys', 'idle_keys', 'walk_keys', 'block_keys']) {
        expect(text('kit').split('### kit.' + fn + '(')).toHaveLength(2);
      }
    } finally { vi.unstubAllEnvs(); }
  });

  it('不给分节时返回目录', () => {
    const r = getSpec(REPO) as { sections: { id: string }[] };
    expect(r.sections.map(s => s.id)).toEqual(SPEC_SECTIONS.map(s => s.id));
  });
  it('每个分节都非空', () => {
    for (const s of SPEC_SECTIONS) expect(text(s.id).length, s.id).toBeGreaterThan(200);
  });
  it('rules 取自 spec §3，不越界到 §4', () => {
    const t = text('rules');
    expect(t).toContain('3.1');
    expect(t).not.toContain('## 4.');
  });
  it('rules-0.9.1 / bal-7 提示词：rules 写明起身保护与 0.6～0.9 机制，balance 写明 bal-4～bal-7 计价且生效版本为 bal-7', () => {
    const r = text('rules');
    for (const k of ['rules-0.9.1', '起身保护', 'wakeGuard', '带无敌的招式（含超杀）命中不算反击', '重力 10', '滞空 34 帧', '中跳', '推防', '投保护', '前滚', '后滚', '挥空后的收招', '滑出 1000 u']) expect(r, k).toContain(k);
    const b = text('balance');
    for (const k of ['bal-4', 'bal-5', 'bal-6', 'bal-7', '前摇 − 1', 'projBaseR', 'projBuyW', 'projSpeedOverW', '"projectileMaxSpeed": 80', 'hits × damage', 'projRadiusW', 'invAllFrame', 'dmgTier', '"invulnMaxBlockAdv": -20', '"version": "bal-7"', '"startupMinus": 1', '"antiAirMaxRise": 1000']) expect(b, k).toContain(k);
    expect(text('validator')).toContain('projectileBase');
    expect(text('ai')).toContain("type: 'pushblock'");
    expect(text('ai')).toContain('projectile.frame');
  });
  it('fx 分节写明光效积木，范例克制系在最前', () => {
    const t = text('fx');
    for (const k of ['`style`', '电弧 `arc`', '点光源 `light`', '`materials`', '`emissive`', '飞行道具光效 `projectile`', 'smoke']) expect(t, k).toContain(k);
    const order = ['克制系', '火焰系', '雷电系', 'ember-monk/fx.json'].map(k => t.indexOf('### ' + k));
    expect(order.every(i => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
  it('skeleton 列出全部 26 根骨骼和坐标约定', () => {
    const t = text('skeleton');
    for (const b of ['pelvis', 'hand_R', 'foot_L']) expect(t).toContain(b);
    expect(t).toContain('+X');
  });
  it('kit 列出公开函数和文档字符串，不含下划线开头的内部函数', () => {
    const t = text('kit');
    for (const f of ['add_part', 'make_action', 'pose_with', 'material', 'set_weapon_tip']) expect(t).toContain(f);
    expect(t).not.toMatch(/\b_shape\b/);
  });
  it('looks 分节给出布衣和硬壳两份范例', () => {
    const t = text('looks');
    for (const s of ['## looks/robe.py', '## looks/armor.py', 'kit.add_sleeve', 'kit.add_skirt', 'mirror=True']) expect(t, s).toContain(s);
    expect(t).toContain('两种都可以');
  });
  it('kit 分节自动列出 add_sleeve / add_skirt', () => {
    const t = text('kit');
    expect(t).toContain('### kit.add_sleeve(');
    expect(t).toContain('### kit.add_skirt(');
    expect(t).toContain('from .cloth import add_sleeve, add_skirt');
  });
  it('kit 分节列出程序化贴图和修改器函数', () => {
    for (const name of ['texture', 'normal_texture', 'apply_modifiers']) {
      expect(text('kit')).toContain(`### kit.${name}(`);
    }
  });
  it('looks 分节说明贴图需要 UV', () => {
    expect(text('looks')).toContain("uv='box'");
    expect(text('looks')).toContain(`最多 ${VISUAL_LIMITS.maxTextures} 张贴图，每张最大 ${VISUAL_LIMITS.maxTextureSize}²，三角面合计 ≤ ${VISUAL_LIMITS.maxTriangles}`);
  });
  it('balance 带当前生效版本和预算', () => {
    expect(text('balance')).toMatch(/bal-0[\s\S]*1000/);
  });
  it('examples 是新范例 ember-monk：用新接口、不超过 150 行', () => {
    const t = text('examples');
    for (const s of ['## ember-monk/build.py', 'kit.pose_from', 'kit.prev(', "'ease_in'", "'snap'", 'kit.legs(', 'lock=', "make_action('idle'", "make_action('walk_f'"]) expect(t, s).toContain(s);
    expect(t).not.toContain('paper-crane');
  });
  it('examples 只教动作写法，不给招式表和设计说明，避免照抄招式布局', () => {
    const t = text('examples');
    expect(t).not.toContain('## ember-monk/moves.json');
    expect(t).not.toContain('## ember-monk/DESIGN.md');
    expect(t).not.toContain('"damage"');
    expect(t).toContain('不要照搬');
  });
  it('examples 的 build.py 仍不超过 150 行', () => {
    const src = readFileSync(resolve(import.meta.dirname, '../examples/ember-monk/build.py'), 'utf8');
    expect(src.split('\n').length).toBeLessThanOrEqual(150);
  });
  it('fx 分节的示例来自 ember-monk', () => {
    expect(text('fx')).toContain('ember-monk/fx.json');
  });
  it('motion 分节介绍 kit 自带的写法', () => {
    const t = text('motion');
    for (const s of ['kit.pose_from', 'kit.prev', 'kit.mirror_pose', 'ease_in', 'constant']) expect(t, s).toContain(s);
  });
  it('未知分节抛 not_found', () => {
    expect(() => getSpec(REPO, 'nope')).toThrow(/nope/);
  });
  it('ai 分节附上真实类型、rng 形状和骨架', () => {
    const t = text('ai');
    for (const s of ['interface Observation', 'phaseFrame', 'interface MoveInfo', 'interface GameInfo', 'rng.chance(', 'rng.int(', 'rng.next(', 'export function decide']) expect(t, s).toContain(s);
    expect(t).toContain(readFileSync(SKELETON_PATH, 'utf8').trim());
  });
  it('blocks 分节存在，排在 pack 之后', () => {
    const ids = SPEC_SECTIONS.map(s => s.id);
    expect(ids.indexOf('blocks')).toBe(ids.indexOf('pack') + 1);
    expect(text('blocks')).toContain('### command_grab');
  });
  it('blender 分节写明外形检查的限值，数值来自 visual.ts', () => {
    const t = text('blender');
    for (const [k, v] of Object.entries(VISUAL_LIMITS)) expect(t, k).toContain(String(v));
    expect(t).toMatch(/宽度/);
  });
  it('kit 分节列出常量', () => {
    const t = text('kit');
    for (const s of ['SHAPES', 'STANCE', 'CROUCH', 'COMMON', 'DEFAULT_ACTIONS']) expect(t, s).toContain(s);
  });
  it('motion 带表现力指引和可粘贴的 pose 辅助函数', () => {
    const t = text('motion');
    expect(t).toContain('kit.legs(');
    expect(t).not.toContain('def legs(');
    expect(t).toContain('def pose(');
    expect(t).not.toContain('{{POSE_HELPERS}}');
    expect(t).toContain('关键帧');
  });
});
