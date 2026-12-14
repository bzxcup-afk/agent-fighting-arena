import { RULES } from './rules';
import { isV9, R06, R09, type RulesId } from './rules06';
import type { SimExperiment } from './types';

/** 战斗中会被 rules-0.9 候选改动的数值。正式规则按版本给出，对照试验用 exp 覆盖 */
export interface Tuning {
  counterPct: number;
  superCounterPct: number;
  invulnNoCounter: boolean;
  comboStun: { from: number; per: number; floor: number } | null;
  sameMovePush: { from: number; extra: number } | null;
  comboPush: { from: number; per: number } | null;
  chip: { specialPct: number; normalPct: number; noKill: boolean };
  pushblock: { cost: number; distance: number };
  blockThrowProt: number;
}

const BASE: Tuning = {
  counterPct: RULES.counter.damagePct, superCounterPct: RULES.counter.damagePct, invulnNoCounter: false,
  comboStun: null, sameMovePush: null, comboPush: null,
  chip: { specialPct: RULES.chipPct, normalPct: 0, noKill: false },
  pushblock: { cost: R06.pushblock.cost, distance: R06.pushblock.distance },
  blockThrowProt: R06.throwProt.stun,
};

/** 规则版本的基础数值，再叠加对照开关 */
export function tuningOf(rules: RulesId, exp?: SimExperiment): Tuning {
  const base: Tuning = isV9({ rules }) ? R09 : BASE;
  if (!exp) return base;
  const counterPct = exp.counterPct ?? base.counterPct;
  return {
    counterPct,
    superCounterPct: exp.superCounterPct ?? (exp.counterPct !== undefined ? counterPct : base.superCounterPct),
    invulnNoCounter: exp.invulnNoCounter ?? base.invulnNoCounter,
    comboStun: exp.comboStun ?? base.comboStun,
    sameMovePush: exp.sameMovePush ?? base.sameMovePush,
    comboPush: exp.comboPush ?? base.comboPush,
    chip: exp.chip ?? base.chip,
    pushblock: exp.pushblock ?? base.pushblock,
    blockThrowProt: exp.blockThrowProt ?? base.blockThrowProt,
  };
}
