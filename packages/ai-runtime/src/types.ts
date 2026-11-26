import type { Mode } from '@arena/sim';
import type { BlockType, Guard, Knockdown, Slot } from '@arena/spec';

export type Phase = 'startup' | 'active' | 'recovery';

export interface FighterObs {
  x: number; y: number; vx: number; vy: number;
  facing: 1 | -1;
  hp: number; meter: number;
  mode: Mode;
  move: Slot | 'throw' | null;
  phase: Phase | null;
  /** 阶段内帧号（从 1 开始）；不在出招或投技时等于状态内帧数 */
  phaseFrame: number;
  air: boolean;
  crouching: boolean;
  combo: number;
}

export interface ProjectileObs { mine: boolean; x: number; y: number; vx: number; r: number }

export interface Observation {
  frame: number;
  round: number;
  /** 本局剩余帧数 */
  timeLeft: number;
  /** 对手和飞行道具的观测延迟（帧） */
  delay: number;
  self: FighterObs;
  opponent: FighterObs;
  projectiles: ProjectileObs[];
  distance: number;
  wallFront: number;
  wallBack: number;
}

export type ButtonName = 'L' | 'H' | 'SP' | 'G';

export interface MoveInfo {
  slot: Slot;
  block: BlockType;
  startup: number; active: number; recovery: number; total: number;
  damage: number;
  guard: Guard;
  knockdown: Knockdown;
  /** 攻击最远能打到离原点多远（u），即 lEff */
  reach: number;
  /** 攻击圆覆盖的高度范围（u）；没有攻击圆时为 null */
  reachY: [number, number] | null;
  /** 第一个生效帧命中 / 被防后的帧数优势（负数 = 攻方吃亏） */
  onHit: number;
  onBlock: number;
  meterCost: number;
  invuln: { kind: 'air' | 'all'; frames: number } | null;
  cancel: string[];
  /** 突进距离（u），非突进为 0 */
  travel: number;
  /** 对空上升高度（u），非对空为 0 */
  rise: number;
  projectile: { speed: number; radius: number; lifetime: number } | null;
  /** 出这一招的输入（相对方向） */
  input: { dir: number; buttons: ButtonName[] };
}

export interface FighterInfo { id: string; moves: Partial<Record<Slot, MoveInfo>> }

export interface GameInfo {
  side: 0 | 1;
  delay: number;
  self: FighterInfo;
  opponent: FighterInfo;
  rules: Record<string, unknown>;
}
