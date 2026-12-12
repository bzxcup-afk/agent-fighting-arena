import { describe, it, expect } from 'vitest';
import { STANDARD_BODY } from '@arena/spec';
import { scaleSkeleton } from '../src/body-skeleton';
import { readRig } from '../src/gltf';
import { checkVisual, SHOWCASE_LIMITS, VISUAL_LIMITS } from '../src/visual';
import { commonActions, makeRigGlb, metaFor } from './fixtures';

const A = scaleSkeleton(STANDARD_BODY, 'a-pose');
const hair = (n: number, parent = 'head') => Array.from({ length: n }, (_, i) => ({ name: `decor_hair_${i + 1}`, parent: i ? `decor_hair_${i}` : parent, at: [0, -0.05, -0.05] as [number, number, number] }));
const run = async (o: Parameters<typeof makeRigGlb>[0], opts: Parameters<typeof checkVisual>[3]) => {
  const actions = commonActions();
  return checkVisual(await readRig(await makeRigGlb({ ...o, actions })), metaFor(actions), STANDARD_BODY, opts).map(e => e.path);
};
const showcase = { limits: SHOWCASE_LIMITS, restPose: 'a-pose' as const };

describe('showcase 档位', () => {
  it('A-Pose 骨架 + 装饰骨蒙皮：showcase 通过', async () => {
    const errs = await run({ bones: A, extraNodes: hair(3), skinned: [{ joints: ['head', 'decor_hair_1'], weights: Array(8).fill([0.5, 0.5]) }] }, showcase);
    expect(errs).toEqual([]);
  });
  it('A-Pose 骨架按垂手校验：静止骨位报错', async () => {
    expect(await run({ bones: A }, {})).toContain('fighter.glb#nodes.hand_L');
  });
  it('standard 档：装饰骨节点和装饰骨蒙皮都报错', async () => {
    const errs = await run({ extraNodes: hair(1), skinned: [{ joints: ['head', 'decor_hair_1'] }] }, {});
    expect(errs).toContain('fighter.glb#nodes.decor_*');
    expect(errs).toContain('fighter.glb#skins.skinned0');
  });
  it('装饰骨超过上限', async () => {
    expect(await run({ bones: A, extraNodes: hair(SHOWCASE_LIMITS.maxDecorBones + 1) }, showcase)).toContain('fighter.glb#nodes.decor_*');
  });
  it('装饰骨链要挂在标准骨下', async () => {
    expect(await run({ bones: A, extraNodes: hair(1, 'Armature') }, showcase)).toContain('fighter.glb#nodes.decor_hair_1');
    expect(await run({ bones: A, extraNodes: hair(1, 'hand_L_tip') }, showcase)).toContain('fighter.glb#nodes.decor_hair_1');
  });
  it('装饰骨不能有平移动画', async () => {
    const actions = [{ name: 'idle', frames: 2, loc: { decor_hair_1: (f: number) => [f * 0.01, 0, 0] as [number, number, number] } }];
    const rig = await readRig(await makeRigGlb({ bones: A, extraNodes: hair(1), actions }));
    const errors = checkVisual(rig, metaFor(actions), STANDARD_BODY, showcase);
    expect(errors).toContainEqual(expect.objectContaining({
      path: 'fighter.glb#animations.idle',
      actual: 'decor_hair_1 有平移动画',
    }));
  });
  it('贴图张数按档位', async () => {
    expect(await run({ textures: 5 }, {})).toContain('fighter.glb#textures');
    expect(await run({ bones: A, textures: 5 }, showcase)).not.toContain('fighter.glb#textures');
  });
  it('只绑装饰骨的网格不量身体包围盒', async () => {
    const errs = await run({ bones: A, extraNodes: hair(1), skinned: [{ joints: ['decor_hair_1'], size: [3, 0.2, 0.2] }] }, showcase);
    expect(errs).not.toContain('fighter.glb#bounds.width');
  });
  it('限额常量', () => {
    expect(VISUAL_LIMITS.maxDecorBones).toBe(0);
    expect(SHOWCASE_LIMITS).toMatchObject({ maxTriangles: 120000, maxTextures: 24, maxTextureSize: 4096, maxDecorBones: 96 });
  });
});
