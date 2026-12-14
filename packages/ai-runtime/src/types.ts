import type { Mode, RulesId } from '@arena/sim';
import type { BlockType, Guard, Knockdown, Slot } from '@arena/spec';

export type Phase = 'startup' | 'active' | 'recovery';

export interface FighterObs {
  /** 体型（千分）与由它推出的属性（u）：受击框宽高（站立）、前走速度、投技距离 */
  body: { height: number; arm: number; leg: number; wings: boolean; tail: boolean; hurtW: number; hurtH: number; walkF: number; throwRange: number };
  x: number; y: number; vx: number; vy: number;
  facing: 1 | -1;
  hp: number; meter: number;
  /**
   * 状态，取值只有这些（没有 'wakeup'、'idle' 之类）：
   * 'stand' 站立、'crouch' 蹲、'walk_f' / 'walk_b' 前走 / 后走、'prejump' 起跳准备、'air' 空中、'landing' 落地硬直、
   * 'dash_f' / 'dash_b' 前冲 / 后撤、'attack' 出招中、'throw' 投技中、'thrown' 被投、'tech' 拆投、'recover' 投空等收招、
   * 'hitstun' 受击硬直、'blockstun' 防御硬直、'launched' 被打浮空、'knockdown' 倒地、'rise' 原地起身（无敌）、'roll' 滚动起身、
   * 'ko' 被击倒、'win' 胜利姿势。
   * 例外（rules-0.5）：自己被投（thrown）时，前 delay 帧里这里给的是被抓之前的状态，看不到自己被抓
   */
  mode: Mode;
  move: Slot | 'throw' | null;
  phase: Phase | null;
  /** 阶段内帧号（从 1 开始）；不在出招或投技时等于状态内帧数 */
  phaseFrame: number;
  air: boolean;
  crouching: boolean;
  combo: number;
  buff: { kind: 'damage' | 'defense'; pct: number; left: number } | null;
  /** 计时状态（冲刺、落地、硬直、倒地、起身、滚动等）还剩几帧结束；其他状态为 0。对手的值同样延迟 delay 帧 */
  left: number;
  /** 倒地（mode 为 knockdown）时的倒地种类；rules-0.6 只有软倒地能滚动起身 */
  knockdown: 'soft' | 'hard' | null;
  /** rules-0.6 滚动的屏幕方向（+1 向右，-1 向左），不在滚动时为 0 */
  rollDir: -1 | 0 | 1;
  /** rules-0.6：当前这串连防已被防的次数（不在防御硬直时为 0） */
  blockChain: number;
  /** rules-0.6：此刻在防御硬直中按 L+H 能否推防（挡的是近身攻击、本段还没推过、能量够） */
  pushblock: boolean;
  /** rules-0.9.1：起身保护还剩几帧（起身或滚动结束后 defense.wakeGuard 帧，期间 L / H / G 不生效、不用按后也自动防御，SP 照常）；更早的规则没有这个字段 */
  wakeGuard?: number;
}

export interface ProjectileObs { mine: boolean; x: number; y: number; vx: number; r: number }

/** rules-0.6 的推防事件：by 是推防的一方。自己的推防当帧可见，对手的推防延迟 delay 帧 */
export interface ObsEvent { type: 'pushblock'; by: 'self' | 'opponent' }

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
  /** 上一帧发生的事件（目前只有推防）；rules-0.5 恒为空数组 */
  events: ObsEvent[];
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
  /** y 是飞行道具生成高度，frame 是生成帧（从 1 起）。evade 用受攻击方的体型，即自己的招按对手体型、对手的招按自己体型 */
  projectile: { speed: number; radius: number; lifetime: number; y: number; frame: number | null; evade: ProjectileEvade | null } | null;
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
  /** 'rules-0.5'、'rules-0.6' 或 'rules-0.7'；中跳和收招 counter 在 0.6 起生效 */
  rulesVersion: RulesId;
  /** 自己的跳跃轨迹。只按上方向是大跳；按着上方向按下 L、且起跳时仍按着上是中跳（rules-0.6，L 在输入缓冲内有效，同时按着别的键也行）。按 L 时没按上，缓冲的 L 出站轻 */
  jumps: { jump: JumpArc; hop: JumpArc | null };
  /** rules-0.6 的倒地、起身、滚动、推防数值（帧、u、能量）；rules-0.5 为 null */
  defense: DefenseInfo | null;
}

/**
 * rules-0.6 防守选项。倒地结束那一帧按住后 / 前，并在 buffer 帧内按下 L，软倒地会后滚 / 前滚，否则原地起身。
 * 滚动前 roll.invuln 帧无敌，之后到 roll.frames 可以被打、被投。防御硬直中同一帧按 L+H 推防（挡飞行道具无效）
 */
export interface DefenseInfo {
  knockdown: { soft: number; hard: number };
  rise: number;
  roll: { frames: number; invuln: number; back: number; fwd: number };
  pushblock: { cost: number; distance: number };
  /** 投技（含指令投）成立后，被投方在倒地的前 frames 帧向远离投方的方向滑出 distance，墙边停住 */
  throwSlide: { distance: number; frames: number };
  buffer: number;
  /**
   * rules-0.9.1 起身保护的帧数（更早的规则没有这个字段）。原地起身（rise）或滚动（roll）结束时，缓冲里的 L / H / G 作废；
   * 之后 wakeGuard 帧内 L / H / G 不生效，不用按后也自动防御：没按下是站防（挡中段、上段和跳入，挡不住下段），按着下（1/2/3）是蹲防（挡下段和中段，挡不住上段和跳入）；
   * SP（必杀、超杀、指令投）照常缓冲和出招，可以起身反打。观测里的 self.wakeGuard 是剩余帧数
   */
  wakeGuard?: number;
}
