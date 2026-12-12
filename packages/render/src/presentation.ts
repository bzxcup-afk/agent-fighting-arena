// packages/render/src/presentation.ts
import { RULES, moveOf, type Side, type SimEvent, type World } from '@arena/sim';

/** 叠加在动画之上的姿态：位移（米）与倾斜（弧度，正 = 相对面朝方向向后仰） */
export interface Pose { dx: number; dy: number; tilt: number }
export const ZERO_POSE: Pose = { dx: 0, dy: 0, tilt: 0 };

/** 投技成立后被投方"飞行"（从举起位置回到落点）的帧数；铲倒表现的帧数 */
export const FLIGHT_FRAMES = 18;
export const SWEEP_FRAMES = 16;
/** 倒地动画前这些帧定格受击姿势，之后才开始倒——让落地时刚好躺平（动画 10 帧倒下） */
export const FLIGHT_HOLD = 8;
export const SWEEP_HOLD = 6;

export interface ThrowStage { stage: 'held' | 'flight'; p: number; thrower: Side }

/**
 * 被投方（victim）此刻处于投技的哪个阶段；不是被投状态返回 null。
 * 只看 World：held = 拆投窗口内被举着；flight = 投技成立后头 FLIGHT_FRAMES 帧里被摔向落点。
 * 投技成立那一帧，双方各自由 setMode 同时进入 knockdown / recover，所以 t 相等；指令投靠招式类型识别。
 */
export function throwStageOf(w: World, victim: Side): ThrowStage | null {
  const D = w.fighters[victim];
  const thrower = (1 - victim) as Side;
  const A = w.fighters[thrower];
  if (D.mode === 'thrown') {
    return A.mode === 'throw' && D.dur > 0 ? { stage: 'held', p: Math.min(1, D.t / D.dur), thrower } : null;
  }
  if (D.mode === 'knockdown' && D.kd === 'hard' && D.t < FLIGHT_FRAMES) {
    const normal = A.mode === 'recover' && A.t === D.t;
    const command = A.mode === 'attack' && moveOf(A)?.block === 'command_grab';
    if (normal || command) return { stage: 'flight', p: D.t / FLIGHT_FRAMES, thrower };
  }
  return null;
}

export const SUPER_DIM = 0.22;
export const SUPER_ZOOM = 0.92;

/** 大招起手（第 1 帧、非顿帧）返回演出帧数，否则 null */
export function superStartOf(w: World, side: Side): number | null {
  const f = w.fighters[side]!;
  if (w.hitstop !== 0 || f.mode !== 'attack' || f.move !== 'super' || f.mf !== 1) return null;
  return Math.min(moveOf(f)!.startup, 18);
}

/** 被扫腿（对手的下段倒地招）放倒后的头 SWEEP_FRAMES 帧 */
export function sweepStageOf(w: World, victim: Side): { p: number } | null {
  const D = w.fighters[victim];
  const A = w.fighters[1 - victim]!;
  if (D.mode !== 'knockdown' || D.t >= SWEEP_FRAMES || throwStageOf(w, victim)) return null;
  // 必须是对手的下段倒地招**已经命中**（contact）：否则只是别的原因倒地、对手恰好在起一个下段招
  const m = A.mode === 'attack' && A.contact ? moveOf(A) : null;
  if (!m || m.guard !== 'low' || m.knockdown === 'none') return null;
  return { p: D.t / SWEEP_FRAMES };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** 受击、防御、被打飞、被扫腿的姿态（不含投技，投技的位置依赖骨骼，由渲染器算） */
export function reactionPose(w: World, side: Side, reaction?: import("./impact").Reaction): Pose {
  const f = w.fighters[side];
  const back = -f.facing; // 世界坐标里"向后"的方向
  const left = f.dur > 0 ? clamp((f.dur - f.t) / f.dur, 0, 1) : 0;
  switch (f.mode) {
    case 'hitstun': {
      const tier = reaction?.tier ?? 'heavy';
      const light = tier === 'light', heavy = tier === 'heavy';
      const scale = light ? left * left : left;
      return { dx: back * (light ? .03 : heavy ? .065 : .085) * scale, dy: 0,
        tilt: (light ? 5 : heavy ? 11 : 15) * Math.PI / 180 * scale };
    }
    case 'blockstun': return { dx: back * .025 * left, dy: 0, tilt: Math.PI / 60 * left };
    case 'launched': return { dx: 0, dy: 0, tilt: 0.5 * clamp(1 - f.vy / RULES.launchVy, 0, 2) };
    case 'knockdown': {
      const s = sweepStageOf(w, side);
      if (!s) return ZERO_POSE;
      const arc = Math.sin(Math.PI * s.p);
      return { dx: 0, dy: 0.25 * arc, tilt: 1.1 * arc };
    }
    default: return ZERO_POSE;
  }
}

/** 命中的强度：按伤害，当身 / 反击加成；用于震屏和火花大小 */
export function hitPower(e: Extract<SimEvent, { type: 'hit' }>): number {
  return clamp((e.damage / 100) * (e.counter ? 1.3 : 1), 0.6, 2);
}

/** KO 特写：输家进入 ko 后 20 帧内 k 由 0 涨到 1 */
export function koFocus(w: World): { loser: Side; k: number } | null {
  for (const side of [0, 1] as const) {
    const f = w.fighters[side];
    if (f.mode === 'ko') return { loser: side, k: clamp(f.t / 20, 0, 1) };
  }
  return null;
}

const ease = (p: number) => p * p * (3 - 2 * p);
/** 举起时被投方向后仰的角度（弧度）、飞行弧线的高度（米） */
const TILT_HELD = 1.25;
const ARC = 0.35;

/**
 * 被投方相对**落点**（模拟位置）的姿态。hold 是举起点（世界米），land 是落点（世界米）。
 * 举起：从原位升到举起点，同时向后仰；飞行：从举起点划弧落回落点，倾斜归零。最后一帧偏移为 0。
 */
export function throwPose(stage: ThrowStage, hold: { x: number; y: number }, land: { x: number; y: number }): Pose {
  const ox = hold.x - land.x;
  const oy = hold.y - land.y;
  const e = ease(stage.p);
  if (stage.stage === 'held') return { dx: ox * e + 0, dy: oy * e + 0, tilt: TILT_HELD * e }; // + 0：避免 -0
  return { dx: ox * (1 - e), dy: oy * (1 - e) + ARC * Math.sin(Math.PI * stage.p), tilt: TILT_HELD * (1 - e) };
}

export type ImpactTier = 'light' | 'heavy' | 'counter' | 'super';

/** 打击分档（只用于画面）：大招 > 反击 > 重击（伤害 ≥ 80）> 轻击 */
export function impactTier(e: Extract<SimEvent, { type: 'hit' }>): ImpactTier {
  if (e.slot === 'super') return 'super';
  if (e.counter) return 'counter';
  return e.damage >= 80 ? 'heavy' : 'light';
}

/** flash：受击方闪白帧数；screen / screenFrames：全屏闪白的曝光增量和帧数 */
export const IMPACT: Record<ImpactTier, { flash: number; screen: number; screenFrames: number }> = {
  light: { flash: 2, screen: 0, screenFrames: 0 },
  heavy: { flash: 3, screen: 0.08, screenFrames: 3 },
  counter: { flash: 3, screen: 0.12, screenFrames: 4 },
  super: { flash: 4, screen: 0.18, screenFrames: 5 },
};
