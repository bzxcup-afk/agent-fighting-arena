import type { Mode, RulesId } from '@arena/sim';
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

/** 一次无干扰跳跃的逐帧轨迹。原地跳的 dx 为 0，后跳的 dx 取负 */
export interface JumpArc {
  /** 起跳前摇帧数 */
  prejump: number;
  /** 离地后每帧的位置（从第 1 帧起）：dx 是相对起跳点的向前位移，y 是脚底高度 */
  air: { dx: number; y: number }[];
  /** 脚底最高点 */
  peak: number;
  /** 空中受击框（宽、高，从脚底算起） */
  hurt: { w: number; h: number };
}

/** 某个生效帧的攻击圆（u）。相对出招时的平地站位，x 向前，y 向上，包含对空和突进的位移 */
export interface ZoneFrame { frame: number; circles: { x: number; y: number; r: number }[] }

/** 按防守方体型判断能否直接蹲下或跳过飞行道具。起跳时机要结合 jumps 和弹速计算 */
export interface ProjectileEvade {
  /** 站着会被打到（只判断高度） */
  hitsStanding: boolean;
  /** 下沿高于蹲姿受击框，或飞行道具整体在地面以下 */
  crouch: boolean;
  /** 中跳的脚底最高点高于弹体顶边；rules-0.5 恒为 false */
  hop: boolean;
  /** 大跳的脚底最高点高于弹体顶边 */
  jump: boolean;
}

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
  /** y 是飞行道具生成高度。evade 用受攻击方的体型，即自己的招按对手体型、对手的招按自己体型 */
  projectile: { speed: number; radius: number; lifetime: number; y: number; evade: ProjectileEvade | null } | null;
  /** 逐个生效帧的攻击圆。飞行道具和无攻击圆的积木为空；空中招式须叠加自身跳跃位移，当身成立才出判定 */
  zone: ZoneFrame[];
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
  /** 'rules-0.5' 或 'rules-0.6'；中跳和收招 counter 只在 rules-0.6 生效 */
  rulesVersion: RulesId;
  /** 自己的跳跃轨迹。只按上方向是大跳；按着上方向按下 L、且起跳时仍按着上是中跳（rules-0.6，L 在输入缓冲内有效，同时按着别的键也行）。按 L 时没按上，缓冲的 L 出站轻 */
  jumps: { jump: JumpArc; hop: JumpArc | null };
}
