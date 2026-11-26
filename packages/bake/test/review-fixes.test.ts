import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it, expect } from 'vitest';
import type { MoveDef, ValidationError } from '@arena/spec';
import { readRig } from '../src/gltf';
import { bakeMove } from '../src/moves';
import { checkVisual } from '../src/visual';
import { buildFighter } from '../src/build';
import { qAxisAngle } from '../src/math';
import { commonActions, makeRigGlb, metaFor, swingBy, type SynthOpts } from './fixtures';

const jab: MoveDef = {
  block: 'strike', attackParts: [{ from: 'hand_R', to: 'hand_R_tip', radius: 100 }],
  damage: 40, hitstun: 16, blockstun: 12, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1,
};
const M = (markers = { active_start: 12, active_end: 14 }) => metaFor([{ name: 'move_5L', frames: 28, markers }]);
const visual = async (o: SynthOpts) => {
  const actions = o.actions ?? commonActions();
  return checkVisual(await readRig(await makeRigGlb({ ...o, actions })), metaFor(actions)).map(e => e.path);
};
const tmp = mkdtempSync(join(tmpdir(), 'arena-rf-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('终审 C1：同名诱饵节点', () => {
  it('节点名重复时报错', async () => {
    expect(await visual({ extraNodes: [{ name: 'hand_R', parent: 'Armature', at: [0, 0.86, 0.18] }] })).toContain('fighter.glb#nodes.hand_R');
  });
  it('骨骼的父节点与标准骨架不一致时报错', async () => {
    expect(await visual({ extraNodes: [{ name: 'claw', parent: 'chest' }], skipBones: [] })).toEqual([]);
    const rig = await readRig(await makeRigGlb({ actions: commonActions() }));
    const hand = rig.nodes.get('hand_R_tip')!;
    rig.nodes.get('chest')!.addChild(hand); // 把 hand_R_tip 挂到 chest 下
    expect(checkVisual(rig, metaFor(commonActions())).map(e => e.path)).toContain('fighter.glb#nodes.hand_R_tip');
  });
  it('攻击部位必须是标准骨骼，不能是自建节点', async () => {
    const rig = await readRig(await makeRigGlb({ actions: [{ name: 'move_5L', frames: 28 }], extraNodes: [{ name: 'claw', parent: 'chest' }] }));
    const errors: ValidationError[] = [];
    expect(bakeMove('5L', { ...jab, attackParts: [{ from: 'hand_R', to: 'claw', radius: 100 }] } as MoveDef, rig, M(), errors)).toBeNull();
    expect(errors[0]).toMatchObject({ path: 'moves.json#moves.5L.attackParts', actual: ['claw'] });
  });
});

describe('终审 I1：烘焙阶段不能抛异常', () => {
  it('不在场景里的节点按"缺失"报错，而不是 TypeError', async () => {
    const rig = await readRig(await makeRigGlb({ actions: [{ name: 'move_5L', frames: 28 }], skipBones: ['hand_R_tip'], extraNodes: [{ name: 'hand_R_tip', parent: null }] }));
    const errors: ValidationError[] = [];
    expect(() => bakeMove('5L', jab, rig, M(), errors)).not.toThrow();
    expect(errors[0]!.path).toBe('moves.json#moves.5L.attackParts');
  });
  it('moves.json 不是合法 JSON 时返回 moves.json 错误', async () => {
    const dir = join(tmp, 'badjson');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'build.py'), '');
    writeFileSync(join(dir, 'moves.json'), '{ not json');
    const r = await buildFighter(dir, { blender: 'Z:/no/blender.exe', outDir: join(tmp, 'badjson-out') });
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.path).toBe('moves.json');
  });
});

describe('终审 I2：动画帧率必须是 60', () => {
  it('采样间隔不是 1/60 时报错', async () => {
    expect(await visual({ fps: 30, actions: commonActions(4) })).toContain('anim.json#actions.idle.fps');
  });
});

describe('终审 I3：骨长锁定、只能原地动画', () => {
  it('非骨盆骨骼的平移动画报错', async () => {
    const actions = [...commonActions().filter(a => a.name !== 'idle'), { name: 'idle', frames: 4, loc: { hand_R: () => [0.6, 0, 0] as [number, number, number] } }];
    expect(await visual({ actions })).toContain('fighter.glb#animations.idle');
  });
  it('骨盆的平移动画允许（垂直）', async () => {
    const actions = [...commonActions().filter(a => a.name !== 'idle'), { name: 'idle', frames: 4, loc: { pelvis: () => [0, -0.3, 0] as [number, number, number] } }];
    expect(await visual({ actions })).toEqual([]);
  });
});

describe('终审 I4：蓄力只计摆动，不计自转', () => {
  it('只绕骨骼自身轴扭转时，转角约为 0', async () => {
    // upperArm_R 在合成骨架里沿 -Y 指向，绕 Y 轴转就是纯自转
    const rig = await readRig(await makeRigGlb({ actions: [{ name: 'move_5L', frames: 28, rot: { foreArm_R: f => qAxisAngle([0, 1, 0], f >= 10 ? 80 : 0) } }] }));
    const b = bakeMove('5L', { ...jab, attackParts: [{ from: 'foreArm_R', to: 'hand_R_tip', radius: 100 }] } as MoveDef, rig, M(), [])!;
    expect(b.windup.angleDeg).toBeLessThan(1);
  });
  it('真正的前摆仍然测出 90°', async () => {
    const rig = await readRig(await makeRigGlb({ actions: [{ name: 'move_5L', frames: 28, rot: { upperArm_R: swingBy(90) } }] }));
    expect(bakeMove('5L', jab, rig, M(), [])!.windup.angleDeg).toBeCloseTo(90, 0);
  });
});

describe('终审 I5：背后的攻击距离也计入 lEff', () => {
  it('向后伸出的攻击圆按绝对距离计算 lEff', async () => {
    const rig = await readRig(await makeRigGlb({ actions: [{ name: 'move_5L', frames: 28, rot: { upperArm_R: swingBy(-90) } }] }));
    expect(bakeMove('5L', jab, rig, M(), [])!.lEff).toBe(780);
  });
});

describe('终审 I6：躯干主体按体积而不是三角面数判断', () => {
  it('高面数的小不透明珠子不能掩护大块透明躯干', async () => {
    const meshes = [{ parent: 'chest', size: [0.4, 0.5, 0.3] as [number, number, number], alpha: 0.1 },
      { parent: 'chest', size: [0.01, 0.01, 0.01] as [number, number, number], alpha: 1, tris: 2000 }];
    expect(await visual({ body: { parent: 'head' }, meshes })).toContain('fighter.glb#torso');
  });
});
