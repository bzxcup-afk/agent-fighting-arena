// packages/bake/test/body-skeleton.test.ts
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { STANDARD_BODY, toBody } from '@arena/spec';
import { scaleSkeleton } from '../src/body-skeleton';
import { SKELETON, SKELETON_V2 } from '../src/skeleton';

const FIXTURE = new URL('../../blender-kit/tests/body-fixture.json', import.meta.url);
const mm = (v: number[]) => v.map(x => Math.round(x * 1000));
const bone = (bs: ReturnType<typeof scaleSkeleton>, n: string) => bs.find(b => b.name === n)!;

describe('骨架缩放（毫米整数）', () => {
  it('标准体型 = 标准骨架（不含可选骨骼）', () => {
    const bs = scaleSkeleton(STANDARD_BODY);
    expect(bs.map(b => b.name)).toEqual(SKELETON.bones.filter(b => !b.group).map(b => b.name));
    for (const b of bs) expect(b.head).toEqual(mm(SKELETON.bones.find(s => s.name === b.name)!.head));
  });
  it('v2 为显式选择，旧骨骼坐标保持不变并增加锁骨、前脚掌', () => {
    const v2 = scaleSkeleton(STANDARD_BODY, 'arms-down', SKELETON_V2);
    expect(v2).toHaveLength(30);
    expect(v2.find(b => b.name === 'clavicle_L')).toMatchObject({ parent: 'chest', head: [0, 30, 1400], tail: [0, 180, 1420] });
    expect(v2.find(b => b.name === 'toe_R')).toMatchObject({ parent: 'foot_R', head: [120, -100, 20], tail: [160, -100, 20] });
    for (const old of SKELETON.bones.filter(b => !b.group)) {
      const got = v2.find(b => b.name === old.name);
      expect(got?.head).toEqual(mm(old.head));
      expect(got?.tail).toEqual(mm(old.tail));
    }
  });
  it('可选组按声明出现', () => {
    const names = scaleSkeleton(toBody({ tail: true })).map(b => b.name);
    expect(names).toContain('tail_tip');
    expect(names).not.toContain('wing_L');
  });
  it('手臂：以肩为原点缩放；武器只随手平移', () => {
    const bs = scaleSkeleton(toBody({ arm: 1.15 }));
    // 肩 upperArm_R.head = (0, −180, 1420)，手 hand_R.head = (0, −180, 860)：差 −560 × 1150 ÷ 1000 向零截断 = −644
    expect(bone(bs, 'hand_R').head).toEqual([0, -180, 776]);
    expect(bone(bs, 'weapon_R').head[2] - bone(bs, 'hand_R').head[2]).toBe(800 - 860); // 武器随手平移，相对位置不变
  });
  it('腿：腿段按比例、上身整体抬升、脚不动；负数向零截断', () => {
    const up = scaleSkeleton(toBody({ leg: 1.15 }));
    expect(bone(up, 'pelvis').head[2]).toBe(950 + 127);
    expect(bone(up, 'foot_L').head).toEqual([0, 100, 100]);
    const down = scaleSkeleton(toBody({ leg: 0.85 }));
    expect(bone(down, 'pelvis').head[2]).toBe(950 - 127);
    expect(bone(down, 'head_tip').tail[2]).toBe(1800 - 127);
  });
  it('身高：所有坐标等比；头顶高度与 bodyStats 的公式一致', () => {
    const bs = scaleSkeleton(toBody({ height: 1.2, leg: 0.85 }));
    expect(bone(bs, 'head_tip').tail[2]).toBe(Math.trunc((1800 - 127) * 1200 / 1000));
  });
  it('A-Pose：手臂绕肩外展 40°（千分整数、逐分量截断），肩与腿不动', () => {
    const bs = scaleSkeleton(STANDARD_BODY, 'a-pose');
    expect(bone(bs, 'upperArm_L').head).toEqual([0, 180, 1420]);
    expect(bone(bs, 'hand_L').head).toEqual([0, 540, 992]);
    expect(bone(bs, 'hand_R').head).toEqual([0, -540, 992]);
    expect(bone(bs, 'weapon_L_tip').head).toEqual([150, 578, 946]);
    expect(bone(bs, 'thigh_L')).toEqual(bone(scaleSkeleton(STANDARD_BODY), 'thigh_L'));
  });
  it('黄金样本：TS 输出与 body-fixture.json 一致（含 A-Pose 用例）', () => {
    const cases = JSON.parse(readFileSync(FIXTURE, 'utf8')).cases as { body: Parameters<typeof scaleSkeleton>[0]; restPose?: 'arms-down' | 'a-pose'; bones: unknown }[];
    expect(cases.filter(c => c.restPose === 'a-pose')).toHaveLength(2);
    for (const c of cases) {
      const v1 = scaleSkeleton(c.body, c.restPose);
      expect(v1).toEqual(c.bones);
      const v2 = scaleSkeleton(c.body, c.restPose, SKELETON_V2);
      expect(v2).toHaveLength(v1.length + 4);
      for (const { name, head, tail } of v1) expect(bone(v2, name)).toMatchObject({ head, tail });
      for (const side of ['L', 'R']) {
        expect(bone(v2, 'clavicle_' + side).tail).toEqual(bone(v2, 'upperArm_' + side).head);
        const { head, tail } = bone(v2, 'foot_' + side + '_tip');
        expect(bone(v2, 'toe_' + side)).toMatchObject({ head, tail });
      }
    }
  });
});
