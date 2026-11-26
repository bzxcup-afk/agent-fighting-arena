import { describe, it, expect } from 'vitest';
import type { MoveDef } from '@arena/spec';
import { readRig } from '../src/gltf';
import { bakeMove } from '../src/moves';
import { makeRigGlb, metaFor, swingBy } from './fixtures';

const twoParts: MoveDef = {
  block: 'strike',
  attackParts: [{ from: 'upperArm_R', to: 'foreArm_R', radius: 100 }, { from: 'hand_R', to: 'hand_R_tip', radius: 100 }],
  damage: 60, hitstun: 18, blockstun: 12, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1,
};

describe('烘焙 parts', () => {
  it('每个攻击圆记下它来自第几个部位', async () => {
    const rig = await readRig(await makeRigGlb({ actions: [{ name: 'move_5H', frames: 30, rot: { upperArm_R: swingBy(90) } }] }));
    const b = bakeMove('5H', twoParts, rig, metaFor([{ name: 'move_5H', frames: 30, markers: { active_start: 14, active_end: 15 } }]), [])!;
    expect(b.parts).toHaveLength(b.hit.length);
    b.parts!.forEach((ps, k) => expect(ps).toHaveLength(b.hit[k]!.length));
    expect(b.parts![0]![0]).toBe(0);
    expect(b.parts![0]!.at(-1)).toBe(1);
    expect(b.parts![0]).toEqual([...b.parts![0]!].sort((x, y) => x - y));
  });
});
