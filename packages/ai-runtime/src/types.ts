import type { Mode } from '@arena/sim';
import type { BlockType, Guard, Knockdown, Slot } from '@arena/spec';

export type Phase = 'startup' | 'active' | 'recovery';

export interface FighterObs {
  /** 体型（千分）与由它推出的属性（u）：受击框宽高（站立）、前走速度、投技距离 */
  body: { height: number; arm: number; leg: number; wings: boolean; tail: boolean; hurtW: number; hurtH: number; walkF: number; throwRange: number };
  x: number; y: number; vx: number; vy: number;
  facing: 1 | -1;
  hp: number; meter: number;
  /** 状态。例外（rules-0.5）：自己被投（thrown）时，前 delay 帧里这里给的是被抓之前的状态，看不到自己被抓 */
  mode: Mode;
  move: Slot | 'throw' | null;
  phase: Phase | null;
  /** 阶段内帧号（从 1 开始）；不在出招或投技时等于状态内帧数 */
  phaseFrame: number;
  air: boolean;
  crouching: boolean;
  combo: number;
  buff: { kind: 'damage' | 'defense'; pct: number; left: number } | null;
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
  /** 当身窗口（招式帧号），非当身为 null */
  counterWindow: [number, number] | null;
  /** 指令投距离（u），非指令投为 0 */
  grabRange: number;
  teleport: { anchor: 'self' | 'opponent'; offset: number } | null;
  buff: { kind: 'damage' | 'defense'; pct: number; duration: number } | null;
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
