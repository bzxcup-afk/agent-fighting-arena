import { describe, it, expect } from 'vitest';
import type { MoveDef, MovesFile, ValidationError } from '@arena/spec';
import { readRig } from '../src/gltf';
import { bakeFrames, bakeMove } from '../src/moves';
import { animMetaSchema } from '../src/anim';
import { makeRigGlb, metaFor, swingBy } from './fixtures';

const jab: MoveDef = {
  block: 'strike', attackParts: [{ from: 'hand_R', to: 'hand_R_tip', radius: 100 }],
  damage: 40, hitstun: 16, blockstun: 12, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1,
};
const proj: MoveDef = {
  block: 'projectile', attackParts: [], damage: 60, hitstun: 18, blockstun: 14, guard: 'mid', knockdown: 'none',
  pushback: 400, juggle: 1, projectile: { speed: 60, radius: 150, lifetime: 90, hits: 1 },
};
const rigWith = async (name: string) => readRig(await makeRigGlb({ actions: [{ name, frames: 28, rot: { upperArm_R: swingBy(90) } }] }));

describe('bakeMove', () => {
  it('帧数来自标记：active 12..14、共 28 帧 → 前摇 11、生效 3、收招 14', async () => {
    const errors: ValidationError[] = [];
    const b = bakeMove('5L', jab, await rigWith('move_5L'), metaFor([{ name: 'move_5L', frames: 28, markers: { active_start: 12, active_end: 14 } }]), errors)!;
    expect(errors).toEqual([]);
    expect([b.startup, b.active, b.recovery]).toEqual([11, 3, 14]);
  });
  it('攻击圆沿手部线段按半径间距采样，取整数', async () => {
    const b = bakeMove('5L', jab, await rigWith('move_5L'), metaFor([{ name: 'move_5L', frames: 28, markers: { active_start: 12, active_end: 14 } }]), [])!;
    expect(b.hit[0]).toEqual([{ x: 560, y: 1420, r: 100 }, { x: 620, y: 1420, r: 100 }, { x: 680, y: 1420, r: 100 }]);
    expect(b.lEff).toBe(780);
  });
  it('受击延伸：从第 startup-3 帧开始，半径 ×1.2，生效帧与攻击圆同心', async () => {
    const b = bakeMove('5L', jab, await rigWith('move_5L'), metaFor([{ name: 'move_5L', frames: 28, markers: { active_start: 12, active_end: 14 } }]), [])!;
    expect(b.hurtExt).toHaveLength(28);
    expect(b.hurtExt[b.startup - 5]).toEqual([]);
    expect(b.hurtExt[b.startup - 4]!.length).toBe(3);
    expect(b.hurtExt[b.startup]).toEqual(b.hit[0]!.map(c => ({ ...c, r: 120 })));
  });
  it('蓄力幅度：前摇内转了 90°，指尖位移约 962 u', async () => {
    const b = bakeMove('5L', jab, await rigWith('move_5L'), metaFor([{ name: 'move_5L', frames: 28, markers: { active_start: 12, active_end: 14 } }]), [])!;
    expect(b.windup.angleDeg).toBeCloseTo(90, 0);
    expect(b.windup.travel).toBeGreaterThan(950);
    expect(b.windup.travel).toBeLessThan(975);
  });
  it('飞行道具：spawn 标记给出生成帧与生成点，lEff = 生成点 x + 半径', async () => {
    const b = bakeMove('5SP', proj, await rigWith('move_5SP'), metaFor([{ name: 'move_5SP', frames: 28, markers: { active_start: 12, active_end: 13, spawn: 12 } }]), [])!;
    expect(b.spawn).toEqual({ frame: 12, x: 680, y: 1420 });
    expect(b.lEff).toBe(830);
    expect(b.hit.every(f => f.length === 0)).toBe(true);
  });
  it('缺少动作时报错，指向 anim.json', async () => {
    const errors: ValidationError[] = [];
    expect(bakeMove('5H', jab, await rigWith('move_5L'), metaFor([]), errors)).toBeNull();
    expect(errors[0]!.path).toBe('anim.json#actions.move_5H');
  });
  it('缺少或越界的标记时报错，不产出帧表', async () => {
    const rig = await rigWith('move_5L');
    const e1: ValidationError[] = [];
    expect(bakeMove('5L', jab, rig, metaFor([{ name: 'move_5L', frames: 28, markers: { active_start: 12 } }]), e1)).toBeNull();
    expect(e1[0]!.path).toBe('anim.json#actions.move_5L.markers');
    const e2: ValidationError[] = [];
    expect(bakeMove('5L', jab, rig, metaFor([{ name: 'move_5L', frames: 28, markers: { active_start: 20, active_end: 40 } }]), e2)).toBeNull();
    expect(e2[0]!.path).toBe('anim.json#actions.move_5L.markers');
  });
  it('攻击部位写了不存在的骨骼时报错，不抛异常', async () => {
    const errors: ValidationError[] = [];
    const bad = { ...jab, attackParts: [{ from: 'hand_R', to: 'claw_R', radius: 100 }] } as MoveDef;
    expect(bakeMove('5L', bad, await rigWith('move_5L'), metaFor([{ name: 'move_5L', frames: 28, markers: { active_start: 12, active_end: 14 } }]), errors)).toBeNull();
    expect(errors[0]).toMatchObject({ path: 'moves.json#moves.5L.attackParts', actual: ['claw_R'] });
  });
  it('飞行道具缺少 spawn 标记时报错', async () => {
    const errors: ValidationError[] = [];
    expect(bakeMove('5SP', proj, await rigWith('move_5SP'), metaFor([{ name: 'move_5SP', frames: 28, markers: { active_start: 12, active_end: 13 } }]), errors)).toBeNull();
    expect(errors[0]!.path).toBe('anim.json#actions.move_5SP.markers.spawn');
  });
});

describe('bakeFrames', () => {
  it('对 moves.json 里的每个槽位产出帧表，带 glbHash', async () => {
    const moves: MovesFile = { specVersion: '0.3', moves: { '5L': jab } };
    const { frames, errors } = bakeFrames(moves, await rigWith('move_5L'), metaFor([{ name: 'move_5L', frames: 28, markers: { active_start: 12, active_end: 14 } }]), 'abc');
    expect(errors).toEqual([]);
    expect(frames.glbHash).toBe('abc');
    expect(Object.keys(frames.moves)).toEqual(['5L']);
  });
});

describe('anim.json Schema', () => {
  it('拒绝非 60 fps', () => {
    expect(animMetaSchema.safeParse({ ...metaFor([]), fps: 30 }).success).toBe(false);
  });
});
