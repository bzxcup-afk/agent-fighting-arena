// packages/bake/test/body-skeleton.test.ts
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { STANDARD_BODY, toBody } from '@arena/spec';
import { scaleSkeleton } from '../src/body-skeleton';
import { SKELETON } from '../src/skeleton';

const FIXTURE = new URL('../../blender-kit/tests/body-fixture.json', import.meta.url);
const mm = (v: number[]) => v.map(x => Math.round(x * 1000));
const bone = (bs: ReturnType<typeof scaleSkeleton>, n: string) => bs.find(b => b.name === n)!;

describe('骨架缩放（毫米整数）', () => {
  it('标准体型 = 标准骨架（不含可选骨骼）', () => {
    const bs = scaleSkeleton(STANDARD_BODY);
    expect(bs.map(b => b.name)).toEqual(SKELETON.bones.filter(b => !b.group).map(b => b.name));
    for (const b of bs) expect(b.head).toEqual(mm(SKELETON.bones.find(s => s.name === b.name)!.head));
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
  it('与 Python 共用的黄金样本一致', () => {
    const fx = JSON.parse(readFileSync(FIXTURE, 'utf8')) as { cases: { body: Parameters<typeof scaleSkeleton>[0]; bones: unknown }[] };
    expect(fx.cases).toHaveLength(3);
    for (const c of fx.cases) expect(scaleSkeleton(c.body)).toEqual(c.bones);
  });
});
