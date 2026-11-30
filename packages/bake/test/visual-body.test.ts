// packages/bake/test/visual-body.test.ts
import { describe, it, expect } from 'vitest';
import { STANDARD_BODY, toBody } from '@arena/spec';
import { scaleSkeleton } from '../src/body-skeleton';
import { checkVisual } from '../src/visual';
import { makeRigGlb, metaFor } from './fixtures';
import { readRig } from '../src/gltf';

const paths = (errs: { path: string }[]) => errs.map(e => e.path);

describe('按体型校验骨架', () => {
  it('缩放骨架 + 对应体型：没有骨架错误', async () => {
    const body = toBody({ height: 1.2, arm: 1.1, tail: true });
    const errs = checkVisual(await readRig(await makeRigGlb({ bones: scaleSkeleton(body) })), metaFor([]), body);
    expect(paths(errs).filter(p => p.includes('#nodes.'))).toEqual([]);
  });
  it('缩放骨架但 manifest 没声明体型：静止姿态偏离报错', async () => {
    const errs = checkVisual(await readRig(await makeRigGlb({ bones: scaleSkeleton(toBody({ height: 1.2 })) })), metaFor([]), STANDARD_BODY);
    expect(paths(errs)).toContain('fighter.glb#nodes.head');
  });
  it('有尾巴骨骼但没声明 tail：报错；声明了 wings 却缺骨骼：报错', async () => {
    const e1 = checkVisual(await readRig(await makeRigGlb({ bones: scaleSkeleton(toBody({ tail: true })) })), metaFor([]), STANDARD_BODY);
    expect(paths(e1)).toContain('fighter.glb#nodes.tail_1');
    const e2 = checkVisual(await readRig(await makeRigGlb({ bones: scaleSkeleton(STANDARD_BODY) })), metaFor([]), toBody({ wings: true }));
    expect(paths(e2)).toContain('fighter.glb#nodes.wing_L');
  });
});
