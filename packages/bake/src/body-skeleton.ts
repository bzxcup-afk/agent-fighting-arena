// packages/bake/src/body-skeleton.ts
import type { Body } from '@arena/spec';
import { SKELETON } from './skeleton';

export type V3i = [number, number, number];
export interface ScaledBone { name: string; parent: string | null; head: V3i; tail: V3i }

const div = (a: number, b: number) => Math.trunc(a / b);
const mm = (v: number[]): V3i => [Math.round(v[0]! * 1000), Math.round(v[1]! * 1000), Math.round(v[2]! * 1000)];
const ARM = /^(upperArm|foreArm|hand)_[LR](_tip)?$/;
const WEAPON = /^weapon_[LR](_tip)?$/;
const LEG = /^(thigh|shin)_[LR]$/;
const FOOT = /^foot_[LR](_tip)?$/;
/** 腿段从脚踝 0.10 m 到髋 0.95 m，长 850 mm */
const ANKLE = 100;
const LEG_LEN = 850;

/**
 * 标准骨架按体型缩放（Blender 坐标，毫米整数，整除向零截断）。
 * 顺序：手臂以肩为原点缩放 → 武器随手平移 → 腿段按比例、上身整体抬升 → 所有坐标乘身高。
 * Python 版 arena_kit/body.py 必须逐项一致（黄金样本 blender-kit/tests/body-fixture.json）。
 */
export function scaleSkeleton(body: Body): ScaledBone[] {
  const bones = SKELETON.bones.filter(b => !b.group || (b.group === 'wings' ? body.wings : body.tail));
  const src = new Map(bones.map(b => [b.name, { head: mm(b.head), tail: mm(b.tail) }]));
  const side = (n: string) => (n.includes('_L') ? 'L' : 'R');
  const shoulder = (n: string) => src.get(`upperArm_${side(n)}`)!.head;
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
