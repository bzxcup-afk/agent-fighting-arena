import type { BuffKind, CompiledFighter, Slot } from '@arena/spec';
import type { InputState } from './input';
import type { RulesId } from './rules06';

export const MODES = [
  'stand', 'crouch', 'walk_f', 'walk_b', 'prejump', 'air', 'landing', 'dash_f', 'dash_b',
  'attack', 'throw', 'thrown', 'tech', 'recover', 'hitstun', 'blockstun', 'launched', 'knockdown', 'ko', 'win',
  'rise', 'roll',
] as const;
export type Mode = (typeof MODES)[number];
export const PHASES = ['fight', 'roundEnd', 'matchEnd'] as const;
export type Phase = (typeof PHASES)[number];
export type Side = 0 | 1;

export interface Fighter {
  def: CompiledFighter;
  x: number; y: number; vx: number; vy: number;
  facing: 1 | -1;
  /** 是否处于跳跃或浮空的重力物理中 */
  air: boolean;
  /** 本次跳跃是否已经出过空中攻击 */
  airAtk: boolean;
  hp: number;
  meter: number;
  mode: Mode;
  /** 进入当前状态后经过的帧数（进入当帧为 0） */
  t: number;
  /** 计时类状态的持续帧数 */
  dur: number;
  crouching: boolean;
  move: Slot | null;
  /** 招式帧号（从 1 开始）；投技状态下复用为投技帧号 */
  mf: number;
  /** 本次出招是否已经接触过对手（命中或被防） */
  contact: boolean;
  airDir: -1 | 0 | 1;
  /** 作为防守方时的连段计数、连段开始的有效帧号、已用浮空点数 */
  combo: number;
  comboStart: number;
  juggle: number;
  kd: 'soft' | 'hard';
  /** 当身成立：本招的反击段才会出判定 */
  caught: boolean;
  /** 自己这一招被对手当住：不能借此取消 */
  parried: boolean;
  /** 增益：同时只能有一个，left 为剩余有效帧 */
  buff: { kind: BuffKind; pct: number; left: number } | null;
  /** 规则版本（与 World.rules 相同，放在角色上方便只拿到角色的函数判断） */
  rules: RulesId;
  /** rules-0.6：当前这串连防已被防的次数（不在防御硬直时为 0） */
  blockChain: number;
  /** rules-0.6：剩余投保护帧数 */
  throwProt: number;
  /** W2 试验：起身后自动防御还剩几帧（只在试验对局里出现） */
  wakeLeft?: number;
  /** rules-0.6：本段防御硬直已经推防过 */
  pbUsed: boolean;
  /** rules-0.6：本段防御硬直是挡近身攻击造成的（推防只对它有效） */
  pbMelee: boolean;
  /** rules-0.6：滚动的屏幕方向（+1 向右，-1 向左，0 不在滚动） */
  rollDir: -1 | 0 | 1;
  /** rules-0.6：本次起跳由上方向与新按下的 L 触发。 */
  hop: boolean;
  /** rules-0.6：被投后倒地滑出的屏幕方向（+1 向右，-1 向左，0 不滑） */
  slideDir: -1 | 0 | 1;
  /** 作为防守方时本次连段已命中的招式（按顺序）；只在开启同招推距时写入 */
  comboHits: Slot[];
  inp: InputState;
}

export interface Projectile {
  owner: Side; slot: Slot;
  x: number; y: number; vx: number; r: number;
  life: number; hits: number; cooldown: number;
}

/** 命中细节：回放解说用，不进哈希 */
export interface HitDetail { mf: number; circle: number; via: 'box' | 'ext'; projectile: boolean }

export type SimEvent =
  /** whiff：rules-0.6 打中挥空收招而算 counter 时为 true（前摇中被打不算），只给遥测用，不进哈希 */
  | { type: 'hit'; attacker: Side; slot: Slot | 'throw'; damage: number; counter: boolean; combo: number; detail?: HitDetail; whiff?: true }
  | { type: 'block'; attacker: Side; slot: Slot; chip: number; detail?: HitDetail }
  | { type: 'throw_tech' }
  | { type: 'pushblock'; side: Side }
  | { type: 'round_end'; winner: Side | null; reason: 'ko' | 'time' }
  | { type: 'match_end'; winner: Side | null }
  | { type: 'counter_catch'; side: Side; slot: Slot }
  | { type: 'danger'; side: Side; slot: Slot };

/**
 * 规则候选的对照开关（rules-0.9 定稿前的隔离试验用，见 docs/specs/2026-12-12-s6-rules09-bal6-design.md §2.1）。
 * 只在显式传入时生效；缺省时逐帧与原规则相同。定稿后会并入正式规则版本，这里的开关随之移除。
 */
export interface SimExperiment {
  /** 打康伤害倍率（%），缺省为 RULES.counter.damagePct（120） */
  counterPct?: number;
  /** 超杀打康伤害倍率（%），缺省同 counterPct */
  superCounterPct?: number;
  /** E1：带无敌的招式命中不算打康 */
  invulnNoCounter?: boolean;
  /** C1：同一连段第 from 次命中起，每多一段硬直再减 per 帧，最低 floor 帧 */
  comboStun?: { from: number; per: number; floor: number };
  /** C2：同一连段里同一招第 from 次命中起，推距加 extra u（飞行道具一发多段只按第一段计数） */
  sameMovePush?: { from: number; extra: number };
  /** C3：同一连段第 from 次命中起，受击推距再加 per × (n − from + 1) u，不区分招式 */
  comboPush?: { from: number; per: number };
  /** F1：磨血百分比；noKill = 磨血最多打到 1 点血 */
  chip?: { specialPct: number; normalPct: number; noKill: boolean };
  /** F2：推防消耗与推开距离 */
  pushblock?: { cost: number; distance: number };
  /** F3：防御硬直结束后的防投保护帧数（受击硬直后不变） */
  blockThrowProt?: number;
  /** W1：倒地、起身、滚动期间按下的键在回到可行动时作废，不被输入缓冲带出 */
  wakeBufferClear?: boolean;
  /** W2：起身 / 滚动结束后 N 帧内，站立、蹲、走动时不按后也按站防（按住 1 仍是蹲防） */
  wakeGuard?: number;
  /** W3：配合 wakeGuard，自动防御期间攻击键作废（只能移动、防御） */
  wakeLock?: boolean;
  /** 配合 wakeBufferClear / wakeLock：只作废 L、H、G，SP（必杀、超杀、指令投）照常缓冲和出招 */
  wakeKeepSP?: boolean;
}

export interface World {
  rules: RulesId;
  /** 对照试验开关；正式对局没有这一项 */
  exp?: SimExperiment;
  /** 真实帧计数（含打击停顿） */
  frame: number;
  /** 有效帧计数（不含打击停顿） */
  af: number;
  hitstop: number;
  startX: number;
  bestOf?: 3;
  fighters: [Fighter, Fighter];
  projectiles: Projectile[];
  round: number;
  timer: number;
  wins: [number, number];
  draws: number;
  phase: Phase;
  pauseLeft: number;
  result: null | { winner: Side | null };
  /** 本帧产生的事件，每帧开头清空 */
  events: SimEvent[];
}
