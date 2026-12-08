import { STANDARD_STATS, type BodyStats } from '@arena/spec';
import type { CompiledMove, Slot } from '@arena/spec';
import { idiv } from './math';
import { RULES } from './rules';
import type { Fighter, Mode } from './types';

export const NEUTRAL_MODES: readonly Mode[] = ['stand', 'crouch', 'walk_f', 'walk_b'];
export const FACE_MODES: readonly Mode[] = [...NEUTRAL_MODES, 'landing'];

export const moveOf = (f: Fighter): CompiledMove | null => (f.move ? f.def.moves[f.move] ?? null : null);
export const totalFrames = (m: CompiledMove): number => m.startup + m.active + m.recovery;

export function setMode(f: Fighter, mode: Mode, dur = 0): void {
  if (mode !== 'blockstun' && f.mode === 'blockstun') {
    f.blockChain = 0;
    f.pbUsed = false;
    f.pbMelee = false;
  }
  if (mode !== 'roll' && f.mode === 'roll') f.rollDir = 0;
  if (f.mode === 'knockdown') f.slideDir = 0;
  // 起跳前被打或被投时丢弃这次中跳选择。
  if (f.mode === 'prejump' && mode !== 'air') f.hop = false;
  f.mode = mode;
  f.t = 0;
  f.dur = dur;
  f.move = null;
  f.mf = 0;
  f.contact = false;
  f.crouching = false;
  f.caught = false;
  f.parried = false;
}

/** 回到中立状态：按住下方向就蹲下，否则站立 */
export const toNeutral = (f: Fighter): void => setMode(f, f.inp.dir <= 3 ? 'crouch' : 'stand');

export function startMove(f: Fighter, slot: Slot): void {
  setMode(f, 'attack');
  f.move = slot;
  f.mf = 1;
  f.crouching = slot === '2L';
}

export const gain = (f: Fighter, v: number): void => { f.meter = Math.min(RULES.meter.max, f.meter + v); };

/** 增益修正后的伤害：攻方的攻击增益乘 pct%，守方的防御增益除以 pct% */
export function buffed(dmg: number, A: Fighter, D: Fighter): number {
  let d = dmg;
  if (A.buff?.kind === 'damage') d = idiv(d * A.buff.pct, 100);
  if (D.buff?.kind === 'defense') d = idiv(d * 100, D.buff.pct);
  return d;
}

/** 这个角色由体型推出的公共属性；旧的角色定义没有 stats，按标准体型 */
export const statsOf = (f: Fighter): BodyStats => f.def.stats ?? STANDARD_STATS;
/** 这个角色能到的墙边位置 */
export const wallOf = (f: Fighter): number => RULES.stageHalf - statsOf(f).pushHalf;
