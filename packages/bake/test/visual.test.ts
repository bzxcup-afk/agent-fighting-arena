import { describe, it, expect } from 'vitest';
import { STANDARD_BODY } from '@arena/spec';
import { scaleSkeleton } from '../src/body-skeleton';
import { readRig } from '../src/gltf';
import { checkVisual } from '../src/visual';
import { commonActions, makeRigGlb, metaFor, type SynthOpts } from './fixtures';

const run = async (o: SynthOpts = {}) => {
  const actions = o.actions ?? commonActions();
  return checkVisual(await readRig(await makeRigGlb({ ...o, actions })), metaFor(actions));
};
const paths = (errs: { path: string }[]) => errs.map(e => e.path);

describe('checkVisual', () => {
  it('标准合成角色没有任何问题', async () => {
    expect(await run()).toEqual([]);
  });
  it('缺少标准骨骼', async () => {
    expect(paths(await run({ skipBones: ['hand_R_tip'] }))).toContain('fighter.glb#nodes.hand_R_tip');
  });
  it('改动了骨架静止姿态（前臂加长 5 cm）', async () => {
    expect(paths(await run({ moveBone: { name: 'hand_R', by: [0, -0.05, 0] } }))).toContain('fighter.glb#nodes.hand_R');
  });
  it('武器末端可以移动，不报错', async () => {
    expect(await run({ moveBone: { name: 'weapon_R_tip', by: [0.8, 0, 0] } })).toEqual([]);
  });
  it('三角面超过上限', async () => {
    expect(paths(await run({ body: { tris: 20001 } }))).toContain('fighter.glb#meshes');
  });
  it('贴图超过 4 张', async () => {
    expect(paths(await run({ textures: 5 }))).toContain('fighter.glb#textures');
  });
  it('包围盒过高或过宽', async () => {
    expect(paths(await run({ body: { height: 3.0 } }))).toContain('fighter.glb#bounds.height');
    expect(paths(await run({ body: { width: 1.2 } }))).toContain('fighter.glb#bounds.width');
  });
  it('躯干主体过于透明', async () => {
    expect(paths(await run({ body: { alpha: 0.3 } }))).toContain('fighter.glb#torso');
  });
  it('躯干上没有部件', async () => {
    expect(paths(await run({ body: { parent: 'head' } }))).toContain('fighter.glb#torso');
  });
  it('骨盆水平偏移超过 300 u', async () => {
    const actions = [...commonActions().filter(a => a.name !== 'idle'), { name: 'idle', frames: 10, loc: { pelvis: () => [0.5, 0, 0] as [number, number, number] } }];
    expect(paths(await run({ actions }))).toContain('anim.json#actions.idle');
  });
  it('缺少通用动作', async () => {
    expect(paths(await run({ actions: commonActions().filter(a => a.name !== 'win') }))).toContain('anim.json#actions.win');
  });
  it('合法的蒙皮袖子只绑手臂', async () => {
    const weights = Array.from({ length: 8 }, (_, v) => (v < 4 ? [1, 0] : [0.5, 0.5]));
    expect(await run({ skinned: [{ joints: ['upperArm_L', 'foreArm_L'], weights }] })).toEqual([]);
  });
  it('只有袖子时，未使用的骨盆关节不能让袖子算作躯干', async () => {
    const joints = ['upperArm_L', 'foreArm_L', 'pelvis'];
    expect(paths(await run({ body: null, skinned: [{ joints }] }))).toContain('fighter.glb#torso');
  });
  it('绑了骨盆的蒙皮下摆算躯干', async () => {
    const joints = ['pelvis', 'thigh_L', 'thigh_R'];
    expect(paths(await run({ body: null, skinned: [{ joints }] }))).not.toContain('fighter.glb#torso');
  });
  it('刚性躯干不透明时，半透明蒙皮下摆不顶替躯干主体', async () => {
    const skirt = { joints: ['pelvis', 'thigh_L', 'thigh_R'], size: [0.8, 0.6, 0.8] as [number, number, number], alpha: 0.4 };
    expect(paths(await run({ skinned: [skirt] }))).not.toContain('fighter.glb#torso');
  });
  it('没有刚性躯干部件时，仍按蒙皮躯干检查透明度', async () => {
    const skirt = { joints: ['pelvis', 'thigh_L', 'thigh_R'], alpha: 0.4 };
    expect(paths(await run({ body: null, skinned: [skirt] }))).toContain('fighter.glb#torso');
  });
  describe('翅膀、尾巴上的蒙皮网格不计入身体包围盒', () => {
    const tailBody = { ...STANDARD_BODY, tail: true };
    const runTail = async (o: SynthOpts) => {
      const actions = commonActions();
      return checkVisual(await readRig(await makeRigGlb({ bones: scaleSkeleton(tailBody), ...o, actions })), metaFor(actions), tailBody);
    };
    const wide: [number, number, number] = [1.2, 0.2, 0.2];
    it('只加权到尾骨的蒙皮尾巴不算身体宽度', async () => {
      const weights = Array.from({ length: 8 }, () => [0.5, 0.5]);
      expect(paths(await runTail({ skinned: [{ joints: ['tail_1', 'tail_2'], weights, size: wide }] }))).not.toContain('fighter.glb#bounds.width');
    });
    it('同时加权到骨盆的蒙皮网格仍算身体宽度', async () => {
      const weights = Array.from({ length: 8 }, () => [0.5, 0.5]);
      expect(paths(await runTail({ skinned: [{ joints: ['pelvis', 'tail_1'], weights, size: wide }] }))).toContain('fighter.glb#bounds.width');
    });
  });
  it('不接受非标准关节或未启用的附属骨骼', async () => {
    for (const joint of ['cloth_1', 'wing_L']) {
      expect(paths(await run({ skinned: [{ joints: [joint] }] }))).toContain('fighter.glb#skins.skinned0');
    }
  });
  it('不接受第二组影响属性', async () => {
    expect(paths(await run({ skinned: [{ joints: ['upperArm_L'], extraSet: true }] }))).toContain('fighter.glb#skins.skinned0');
  });
  it('不接受未归一化或为负的权重', async () => {
    for (const weights of [[[0.3, 0.3]], [[1.1, -0.1]]]) {
      expect(paths(await run({ skinned: [{ joints: ['upperArm_L', 'foreArm_L'], weights }] }))).toContain('fighter.glb#skins.skinned0');
    }
  });
  it('支持 glTF 归一化的无符号整数权重', async () => {
    expect(await run({ skinned: [{ joints: ['upperArm_L', 'foreArm_L'], weights: [[0.5, 0.5]], normalizedWeights: true }] })).toEqual([]);
  });
  it('不接受缺失权重属性或越界的关节下标', async () => {
    for (const opts of [{ omitWeights: true }, { jointIndices: [1] }]) {
      expect(paths(await run({ skinned: [{ joints: ['upperArm_L'], ...opts }] }))).toContain('fighter.glb#skins.skinned0');
    }
  });
});
