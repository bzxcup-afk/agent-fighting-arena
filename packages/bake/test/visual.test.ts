import { describe, it, expect } from 'vitest';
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
});
