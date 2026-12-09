import { BALANCES, padProjectiles, type CompiledFighter } from '@arena/spec';
import type { RulesId } from './rules06';

const cache = new WeakMap<CompiledFighter, CompiledFighter>();

/** rules-0.7 下，平衡版本没有飞行道具基准的角色（bal-4 之前，或没记版本）把飞行道具补到 bal-4 基准 */
export function fighterForRules(def: CompiledFighter, rules: RulesId): CompiledFighter {
  if (rules !== 'rules-0.7') return def;
  if (def.balance && BALANCES[def.balance]?.cost.projBaseR) return def;
  let p = cache.get(def);
  if (!p) { p = padProjectiles(def); cache.set(def, p); }
  return p;
}
