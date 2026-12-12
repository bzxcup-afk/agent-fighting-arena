import { describe, it, expect } from 'vitest';
import { STANDARD_BODY } from '@arena/spec';
import { scaleSkeleton } from '../src/body-skeleton';
import { SKELETON_V2 } from '../src/skeleton';
import { checkVisual } from '../src/visual';
import { readRig } from '../src/gltf';
import { qAxisAngle, qmul } from '../src/math';
import { COMMON_ACTIONS } from '../src/anim';
import { makeRigGlb, metaFor, type SynthAction } from './fixtures';

const bones = scaleSkeleton(STANDARD_BODY, 'arms-down', SKELETON_V2);
async function check(rot: SynthAction['rot'], skeleton = SKELETON_V2.id) {
  const actions = COMMON_ACTIONS.map(name => ({ name, frames: 3, rot: name === 'jump' ? rot : {} }));
  const rig = await readRig(await makeRigGlb({ bones, actions }));
  return checkVisual(rig, metaFor(actions, { skeleton }));
}

describe('v2 骨架', () => {
  it('父级转动不占用锁骨和前掌额度', async () => {
    expect(await check({
      chest: () => qAxisAngle([0, 1, 0], 55),
      clavicle_R: () => qmul(qAxisAngle([0, 1, 0], 15), qAxisAngle([1, 0, 0], -15)),
      toe_L: () => qAxisAngle([0, 0, 1], 40),
    })).toEqual([]);
  });
  it('拒绝声明冲突和残缺骨架', async () => {
    expect(await check({}, 'arena-humanoid-1')).toContainEqual(expect.objectContaining({ path: 'anim.json#skeleton', allowed: expect.stringMatching(/clavicle_L.*toe_R.*±15°.*40°/) }));
    const rig = await readRig(await makeRigGlb({ bones, skipBones: ['toe_R'] }));
    expect(checkVisual(rig, metaFor([], { skeleton: SKELETON_V2.id }))).toContainEqual(
      expect.objectContaining({ path: 'fighter.glb#nodes.toe_R' }));
  });
  it('标出超限的动作、骨骼和首个错误帧', async () => {
    const errors = await check({
      clavicle_R: () => qAxisAngle([0, 0, 1], 1),
      toe_L: f => qAxisAngle([0, 0, 1], f === 2 ? -11 : 0),
    });
    expect(errors.map(e => e.path)).toEqual(expect.arrayContaining([
      'fighter.glb#animations.jump.clavicle_R[1]', 'fighter.glb#animations.jump.toe_L[2]',
    ]));
  });
});
