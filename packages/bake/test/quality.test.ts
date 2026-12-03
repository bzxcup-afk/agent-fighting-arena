import { describe, it, expect } from 'vitest';
import { makeTestPack } from '@arena/spec/testing';
import { readRig } from '../src/gltf';
import type { Slot } from '@arena/spec';
import { IDENTITY_Q, type Q } from '../src/math';
import { qualityHints, safeQualityHints } from '../src/quality';
import type { AnimMeta } from '../src/anim';
import { commonActions, makeRigGlb, SWING, swingBy } from './fixtures';

const meta = (actions: AnimMeta['actions'], defaults: string[] = []): AnimMeta =>
  ({ fps: 60, skeleton: 'arena-humanoid-1', blender: '4.5', defaultBody: false, defaults, parts: 1, actions });

describe('qualityHints', () => {
  it('规整的角色：没有提示', async () => {
    const pack = makeTestPack();
    const rig = await readRig(await makeRigGlb({ actions: commonActions(4) }));
    const acts = Object.fromEntries([...rig.anims.keys()].map(n => [n, { start: 1, end: 4, markers: {}, keys: 9 }]));
    expect(qualityHints(rig, meta(acts), pack.moves, pack.frames)).toEqual([]);
  });

  it('默认动作、关键帧偏少各一行', async () => {
    const pack = makeTestPack();
    const rig = await readRig(await makeRigGlb({ actions: commonActions(4) }));
    const h = qualityHints(rig, meta({ move_5L: { start: 1, end: 20, markers: {}, keys: 4 }, raw: { start: 1, end: 5, markers: {} } }, ['idle', 'walk_f']), pack.moves, pack.frames);
    expect(h[0]).toContain('idle、walk_f');
    expect(h.some(l => l.includes('5L 4'))).toBe(true);
    expect(h.join('\n')).not.toContain('raw');
  });

  it('锁地段脚滑超过 15 mm 时提示，带帧段和毫米数', async () => {
    const pack = makeTestPack();
    const glb = await makeRigGlb({ actions: [...commonActions(4), { name: 'move_5L', frames: 20, rot: { thigh_L: swingBy(40) } }] });
    const rig = await readRig(glb);
    const h = qualityHints(rig, meta({ move_5L: { start: 1, end: 20, markers: { lock_L_start: 1, lock_L_end: 20 }, keys: 9 } }), pack.moves, pack.frames);
    expect(h.some(l => /脚滑：move_5L 左脚锁地段（1–20 帧）滑了 \d+ mm/.test(l))).toBe(true);
  });

  it('最多 10 行：超出的折成“另有 N 条”', async () => {
    const pack = makeTestPack();
    const names = Array.from({ length: 15 }, (_, i) => `move_x${i}`);
    const rig = await readRig(await makeRigGlb({ actions: [...commonActions(4), ...names.map(name => ({ name, frames: 20, rot: { thigh_L: swingBy(40) } }))] }));
    const many = Object.fromEntries(names.map(n => [n, { start: 1, end: 20, markers: { lock_L_start: 1, lock_L_end: 20 }, keys: 1 }]));
    const h = qualityHints(rig, meta(many, ['idle']), pack.moves, pack.frames);
    expect(h).toHaveLength(10);
    expect(h[9]).toMatch(/^……另有 \d+ 条$/);
    expect(h.filter(l => l.startsWith('脚滑')).length).toBeGreaterThan(0);
  });

  const only5L = () => {
    const pack = makeTestPack(Object.fromEntries((Object.keys(makeTestPack().moves.moves) as Slot[]).filter(k => k !== '5L').map(k => [k, null])));
    const b = pack.frames.moves['5L']!;
    return { pack, b, total: b.startup + b.active + b.recovery };
  };
  const mismatchFor = async (rot: (f: number) => Q) => {
    const { pack, total } = only5L();
    const rig = await readRig(await makeRigGlb({ actions: [...commonActions(4), { name: 'move_5L', frames: total, rot: { upperArm_R: rot } }] }));
    return qualityHints(rig, meta({ move_5L: { start: 1, end: total, markers: {}, keys: 9 } }), pack.moves, pack.frames);
  };

  it('攻击部位只在收招段才伸到最远：不提示', async () => {
    const { total } = only5L();
    const h = await mismatchFor(swingBy(90, total));
    expect(h.some(l => l.includes('最远'))).toBe(false);
  });

  it('攻击部位在生效段之前就伸到最远：提示', async () => {
    const h = await mismatchFor(f => (f <= 2 ? SWING(90) : IDENTITY_Q));
    expect(h.some(l => /^5L：攻击部位伸得最远是第 \d+ 帧/.test(l))).toBe(true);
  });

  it('提示计算抛异常时返回空数组，不影响构建', async () => {
    const { pack } = only5L();
    const rig = await readRig(await makeRigGlb({ actions: commonActions(4) }));
    const bad = { ...meta({}), actions: null } as unknown as AnimMeta;
    expect(() => qualityHints(rig, bad, pack.moves, pack.frames)).toThrow();
    expect(safeQualityHints(rig, bad, pack.moves, pack.frames)).toEqual([]);
  });
});
