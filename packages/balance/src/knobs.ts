import type { BalanceParams } from '@arena/spec';
import type { KnobGroup } from './genome';

export const KNOB_FIELDS: Record<KnobGroup, string[]> = {
  strikeDamage: ['frames.startPerDmg', 'frames.recPerDmg', 'cost.dmgW'],
  reach: ['frames.startPerL', 'frames.recPerL', 'cost.lEffW'],
  advantage: ['cost.blockAdvW', 'cost.hitAdvW'],
  projectile: ['tags.projS', 'tags.projR', 'cost.projBase', 'limits.projectile.minRecovery'],
  rush: ['tags.rushPerDist', 'cost.rushW'],
  invuln: ['tags.invAllS', 'tags.invAllR', 'tags.invAirR', 'cost.invAll', 'cost.invAir'],
  counter: ['tags.counterR', 'cost.counterWinW', 'cost.counterBase'],
  grab: ['tags.cgrabS', 'tags.cgrabR', 'cost.cgrabBase'],
  teleport: ['tags.tpOppS', 'tags.tpSelfS', 'tags.tpR', 'cost.tpBase'],
  buff: ['tags.buffR', 'cost.buffBase', 'cost.buffPctW'],
  low: ['tags.lowS', 'tags.lowR', 'cost.low'],
};

/** 只含成本权重（cost.*）的旋钮组：调这些不会改变最小帧数，已有角色的帧表不会失效 */
export const COST_KNOB_FIELDS: Record<KnobGroup, string[]> = {
  strikeDamage: ['cost.dmgW'],
  reach: ['cost.lEffW'],
  advantage: ['cost.blockAdvW', 'cost.hitAdvW'],
  projectile: ['cost.projBase', 'cost.projSpeedW', 'cost.projLifeW'],
  rush: ['cost.rushW'],
  invuln: ['cost.invAll', 'cost.invAir'],
  counter: ['cost.counterWinW', 'cost.counterBase'],
  grab: ['cost.cgrabBase'],
  teleport: ['cost.tpBase', 'cost.tpOpp'],
  buff: ['cost.buffBase', 'cost.buffPctW'],
  low: ['cost.low'],
};

export function scaleGroup(b: BalanceParams, g: KnobGroup, factor = 1.15, version = b.version, opts: { costOnly?: boolean } = {}): BalanceParams {
  const out = structuredClone(b);
  out.version = version;
  for (const path of (opts.costOnly ? COST_KNOB_FIELDS : KNOB_FIELDS)[g]) {
    const keys = path.split('.');
    let o = out as unknown as Record<string, unknown>;
    for (const k of keys.slice(0, -1)) o = o[k] as Record<string, unknown>;
    const last = keys.at(-1)!;
    const v = o[last] as number;
    o[last] = v === 0 ? 0 : Math.max(v + 1, Math.round(v * factor));
  }
  return out;
}
