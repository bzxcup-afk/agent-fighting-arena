import { ALL_SLOTS, NON_STRIKING, type AttackPart, type BakedMove, type Circle, type FramesFile, type MoveDef, type MovesFile, type Slot, type ValidationError } from '@arena/spec';
import { moveAction, type AnimMeta } from './anim';
import { frameTime, sampleWorld, type Rig, type WorldPose } from './gltf';
import type { V3 } from './math';
import { SKELETON } from './skeleton';

const BONES = new Set(SKELETON.bones.map(b => b.name));

export const DEFAULT_PROJECTILE_FROM = 'hand_R_tip';

/** glTF（米，Y 向上）→ 模拟坐标（整数 u） */
const toSim = (p: V3) => ({ x: Math.round(p[0] * 1000), y: Math.round(p[1] * 1000) });

function segmentCircles(pose: WorldPose, part: AttackPart, r: number): Circle[] {
  const a = toSim(pose.pos.get(part.from)!);
  const b = toSim(pose.pos.get(part.to)!);
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / part.radius));
  return Array.from({ length: n + 1 }, (_, k) => ({
    x: Math.round(a.x + ((b.x - a.x) * k) / n),
    y: Math.round(a.y + ((b.y - a.y) * k) / n),
    r,
  }));
}

function angleBetween(a: V3, b: V3): number {
  const la = Math.hypot(...a), lb = Math.hypot(...b);
  if (la < 1e-9 || lb < 1e-9) return 0;
  const c = Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb)));
  return (Math.acos(c) * 180) / Math.PI;
}

export function bakeMove(slot: Slot, def: MoveDef, rig: Rig, meta: AnimMeta, errors: ValidationError[]): BakedMove | null {
  const name = moveAction(slot);
  const path = `anim.json#actions.${name}`;
  const act = meta.actions[name];
  const anim = rig.anims.get(name);
  if (!act || !anim) {
    errors.push({ path, actual: undefined, allowed: `缺少动作 ${name}`, hint: `在 build.py 中调用 kit.make_action('${name}', …, active=(开始, 结束))` });
    return null;
  }
  const s = act.markers['active_start'];
  const e = act.markers['active_end'];
  if (s === undefined || e === undefined || !(act.start < s && s <= e && e <= act.end)) {
    errors.push({ path: `${path}.markers`, actual: act.markers, allowed: `需要 active_start 与 active_end，且 ${act.start} < active_start ≤ active_end ≤ ${act.end}` });
    return null;
  }
  const proj = def.block === 'projectile';
  const util = NON_STRIKING.includes(def.block);
  const projFrom = def.block === 'projectile' ? def.projectile.from ?? DEFAULT_PROJECTILE_FROM : null;
  const usable = (n: string) => BONES.has(n) && rig.nodes.has(n);
  if (projFrom && !usable(projFrom)) {
    errors.push({ path: `moves.json#moves.${slot}.projectile.from`, actual: projFrom, allowed: '生成挂点必须是标准骨骼或挂点的名字' });
    return null;
  }
  const needed = def.attackParts.flatMap(p => [p.from, p.to]);
  const missing = [...new Set(needed.filter(n => !usable(n)))];
  if (missing.length) {
    errors.push({ path: `moves.json#moves.${slot}.attackParts`, actual: missing, allowed: '攻击部位必须是标准骨骼或挂点的名字' });
    return null;
  }
  if (!proj && !util && def.attackParts.length === 0) {
    errors.push({ path: `moves.json#moves.${slot}.attackParts`, actual: [], allowed: '至少 1 个攻击部位' });
    return null;
  }

  const startup = s - act.start;
  const active = e - s + 1;
  const recovery = act.end - e;
  const total = act.end - act.start + 1;
  const poses = Array.from({ length: total }, (_, k) => sampleWorld(rig, anim, frameTime(k + 1, meta.fps)));
  const circles = (f: number, grow: boolean) =>
    def.attackParts.flatMap(p => segmentCircles(poses[f - 1]!, p, grow ? Math.floor((p.radius * 6) / 5) : p.radius));

  const noCircles = proj || util;
  const hit = Array.from({ length: active }, (_, k) => (noCircles ? [] : circles(startup + 1 + k, false)));
  const parts = Array.from({ length: active }, (_, k) => (noCircles ? [] :
    def.attackParts.flatMap((p, idx) => segmentCircles(poses[startup + k]!, p, p.radius).map(() => idx))));
  const hurtExt = Array.from({ length: total }, (_, i) => (!noCircles && i + 1 >= startup - 3 ? circles(i + 1, true) : []));

  // 蓄力：在整个前摇窗口里，取攻击线段方向相对第 1 帧的最大摆角（自转看不出来，不算），
  // 以及末端在侧视平面上的最大位移——"先拉弓、再回到起势"这类动作也能被量到
  let windup = { angleDeg: 0, travel: 0 };
  const toNode = projFrom ?? def.attackParts[0]?.to;
  if (toNode) {
    // 飞行道具用"生成点的父骨骼 → 生成点"这一段量摆角；生成点是根骨（pelvis）时没有这一段，摆角记 0，只看位移
    const fromNode = projFrom ? SKELETON.bones.find(b => b.name === projFrom)!.parent : def.attackParts[0]!.from;
    const dir = (pose: WorldPose): V3 | null => {
      if (!fromNode) return null;
      const a = pose.pos.get(fromNode)!, b = pose.pos.get(toNode)!;
      return [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    };
    const d1 = dir(poses[0]!);
    const p1 = toSim(poses[0]!.pos.get(toNode)!);
    let maxAngle = 0;
    let maxTravel = 0;
    for (let f = 2; f <= startup; f++) {
      const df = dir(poses[f - 1]!);
      if (d1 && df) maxAngle = Math.max(maxAngle, angleBetween(d1, df));
      const pf = toSim(poses[f - 1]!.pos.get(toNode)!);
      maxTravel = Math.max(maxTravel, Math.hypot(pf.x - p1.x, pf.y - p1.y));
    }
    windup = { angleDeg: Math.round(maxAngle * 10) / 10, travel: Math.round(maxTravel) };
  }

  let lEff: number;
  let spawn: BakedMove['spawn'];
  if (def.block === 'projectile') {
    const sf = act.markers['spawn'];
    if (sf === undefined || sf < act.start || sf > act.end) {
      errors.push({ path: `${path}.markers.spawn`, actual: sf, allowed: `飞行道具招式需要 spawn 标记（${act.start}..${act.end}）` });
      return null;
    }
    const f = sf - act.start + 1;
    const sp = toSim(poses[f - 1]!.pos.get(projFrom!)!);
    spawn = { frame: f, x: sp.x, y: sp.y };
    lEff = Math.abs(sp.x) + def.projectile.radius;
  } else if (def.block === 'command_grab') {
    lEff = def.grab.range;
  } else if (util) {
    lEff = 0;
  } else {
    lEff = Math.max(0, ...hit.flat().map(c => Math.abs(c.x) + c.r)); // 向前、向后都算
  }
  const baked: BakedMove = { startup, active, recovery, hit, parts, hurtExt, lEff, windup };
  if (spawn) baked.spawn = spawn;
  return baked;
}

export function bakeFrames(moves: MovesFile, rig: Rig, meta: AnimMeta, glbHash: string): { frames: FramesFile; errors: ValidationError[] } {
  const errors: ValidationError[] = [];
  const frames: FramesFile = { specVersion: '0.3', glbHash, moves: {} };
  for (const slot of ALL_SLOTS) {
    const def = moves.moves[slot];
    if (!def) continue;
    const b = bakeMove(slot, def, rig, meta, errors);
    if (b) frames.moves[slot] = b;
  }
  return { frames, errors };
}
