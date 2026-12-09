import { BAL_4, BAL_5, projectileBase, type BalanceParams } from './balance';
import type { Slot } from './slots';
import type { CompiledFighter, CompiledMove } from './types';

/** 把飞行道具的前摇、收招补到 base；补的前摇定格在原前摇最后一帧，补的收招定格在生效段最后一帧 */
export function padMove(m: CompiledMove, base: { startup: number; recovery: number }): CompiledMove {
  const ds = Math.max(0, base.startup - m.startup);
  const dr = Math.max(0, base.recovery - m.recovery);
  if (!ds && !dr) return m;
  const S = m.startup;
  const A = m.active;
  const ext = m.hurtExt;
  const hold = (k: number, n: number) => Array.from({ length: n }, () => ext[k] ?? []);
  const hurtExt = [...ext.slice(0, S), ...hold(S - 1, ds), ...ext.slice(S, S + A), ...hold(S + A - 1, dr), ...ext.slice(S + A)];
  return {
    ...m, startup: S + ds, recovery: m.recovery + dr, hurtExt,
    ...(m.spawn ? { spawn: { ...m.spawn, frame: m.spawn.frame + ds } } : {}),
    pad: { startup: ds, recovery: dr },
  };
}

/** 所有飞行道具补到 bal 的基准；没有要补的招式时原样返回同一个对象 */
export function padProjectiles(def: CompiledFighter, bal: BalanceParams = BAL_4): CompiledFighter {
  let changed = false;
  const moves = { ...def.moves };
  for (const [slot, m] of Object.entries(def.moves) as [Slot, CompiledMove | undefined][]) {
    if (!m) continue;
    const base = projectileBase(slot, m, m, bal);
    if (!base) continue;
    const p = padMove(m, base);
    if (p !== m) { moves[slot] = p; changed = true; }
  }
  return changed ? { ...def, moves } : def;
}

/** 补帧后的第 mf 帧（从 1 起）对应原动画的第几帧 */
export function sourceFrame(m: Pick<CompiledMove, 'startup' | 'active' | 'pad'>, mf: number): number {
  const p = m.pad;
  if (!p) return mf;
  const s0 = m.startup - p.startup;
  if (mf <= s0) return mf;
  if (mf <= m.startup) return s0;
  const a1 = m.startup + m.active;
  if (mf <= a1) return mf - p.startup;
  if (mf <= a1 + p.recovery) return a1 - p.startup;
  return mf - p.startup - p.recovery;
}

/** 弹速超过 max 的飞行道具压到 max，寿命按原射程拉长；没有要压的招式时原样返回同一个对象 */
export function capProjectileSpeed(def: CompiledFighter, max: number = BAL_5.limits.projectileMaxSpeed!): CompiledFighter {
  let changed = false;
  const moves = { ...def.moves };
  for (const [slot, m] of Object.entries(def.moves) as [Slot, CompiledMove | undefined][]) {
    if (!m || m.block !== 'projectile' || m.projectile.speed <= max) continue;
    const { speed, lifetime } = m.projectile;
    moves[slot] = { ...m, projectile: { ...m.projectile, speed: max, lifetime: Math.ceil((speed * lifetime) / max) } } as CompiledMove;
    changed = true;
  }
  return changed ? { ...def, moves } : def;
}
