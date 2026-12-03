import { describe, it, expect } from 'vitest';
import { makeTestPack } from '@arena/spec/testing';
import { readRig } from '../src/gltf';
import { qualityHints } from '../src/quality';
import type { AnimMeta } from '../src/anim';
import { commonActions, makeRigGlb, swingBy } from './fixtures';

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

  it('最多 10 行', async () => {
    const pack = makeTestPack();
    const rig = await readRig(await makeRigGlb({ actions: commonActions(4) }));
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`move_x${i}`, { start: 1, end: 20, markers: { lock_L_start: 1, lock_L_end: 2 }, keys: 1 }]));
    expect(qualityHints(rig, meta(many, ['idle']), pack.moves, pack.frames).length).toBeLessThanOrEqual(10);
  });
});
