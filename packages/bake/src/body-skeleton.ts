// packages/bake/src/body-skeleton.ts
import type { Body, RestPose } from '@arena/spec';
import { SKELETON, type SkeletonSpec } from './skeleton';

export type V3i = [number, number, number];
export interface ScaledBone { name: string; parent: string | null; head: V3i; tail: V3i }

const div = (a: number, b: number) => Math.trunc(a / b);
const mm = (v: number[]): V3i => [Math.round(v[0]! * 1000), Math.round(v[1]! * 1000), Math.round(v[2]! * 1000)];
const ARM = /^(upperArm|foreArm|hand)_[LR](_tip)?$/;
const WEAPON = /^weapon_[LR](_tip)?$/;
const LEG = /^(thigh|shin)_[LR]$/;
const FOOT = /^(foot|toe)_[LR](_tip)?$/;
/** A-Pose：手臂链绕同侧肩点在 Y-Z 平面外展 40°（sin/cos 千分整数）。Python 版 arena_kit/body.py 必须逐项一致 */
export const A_POSE = { sin: 643, cos: 766 } as const;
const A_CHAIN = /^(upperArm|foreArm|hand|weapon)_[LR](_tip)?$/;
/** 腿段从脚踝 0.10 m 到髋 0.95 m，长 850 mm */
const ANKLE = 100;
const LEG_LEN = 850;

/**
 * 标准骨架按体型缩放（Blender 坐标，毫米整数，整除向零截断）。
 * 顺序：A-Pose 外展 → 手臂以肩为原点缩放 → 武器随手平移 → 腿段按比例、上身整体抬升 → 所有坐标乘身高。
 * Python 版 arena_kit/body.py 必须逐项一致（黄金样本 blender-kit/tests/body-fixture.json）。
 */
export function scaleSkeleton(body: Body, restPose: RestPose = 'arms-down', skeleton: SkeletonSpec = SKELETON): ScaledBone[] {
  const bones = skeleton.bones.filter(b => !b.group || (b.group === 'wings' ? body.wings : body.tail));
  const src = new Map(bones.map(b => [b.name, { head: mm(b.head), tail: mm(b.tail) }]));
  const side = (n: string) => (n.includes('_L') ? 'L' : 'R');
  const shoulder = (n: string) => src.get(`upperArm_${side(n)}`)!.head;
  if (restPose === 'a-pose') {
    const abduct = (n: string, p: V3i): V3i => {
      const s = shoulder(n);
      const g = side(n) === 'L' ? 1 : -1;
      const dy = p[1] - s[1], dz = p[2] - s[2];
      return [p[0], s[1] + div(dy * A_POSE.cos - g * dz * A_POSE.sin, 1000), s[2] + div(g * dy * A_POSE.sin + dz * A_POSE.cos, 1000)];
    };
    for (const [n, b] of src) if (A_CHAIN.test(n)) src.set(n, { head: abduct(n, b.head), tail: abduct(n, b.tail) });
  }
  const armPt = (n: string, p: V3i): V3i => { const s = shoulder(n); return [0, 1, 2].map(i => s[i]! + div((p[i]! - s[i]!) * body.arm, 1000)) as V3i; };
  const handShift = (n: string): V3i => { const h = src.get(`hand_${side(n)}`)!.head; const h2 = armPt(n, h); return [h2[0] - h[0], h2[1] - h[1], h2[2] - h[2]]; };
  const lift = div(LEG_LEN * (body.leg - 1000), 1000);
  const tf = (n: string, p: V3i): V3i => {
    let q: V3i = p;
    if (ARM.test(n)) q = armPt(n, q);
    else if (WEAPON.test(n)) { const d = handShift(n); q = [q[0] + d[0], q[1] + d[1], q[2] + d[2]]; }
    if (LEG.test(n)) q = [q[0], q[1], ANKLE + div((q[2] - ANKLE) * body.leg, 1000)];
    else if (!FOOT.test(n)) q = [q[0], q[1], q[2] + lift];
    return [div(q[0] * body.height, 1000), div(q[1] * body.height, 1000), div(q[2] * body.height, 1000)];
  };
  return bones.map(b => { const s = src.get(b.name)!; return { name: b.name, parent: b.parent, head: tf(b.name, s.head), tail: tf(b.name, s.tail) }; });
}
