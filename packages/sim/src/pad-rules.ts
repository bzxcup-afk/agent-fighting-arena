import { BAL_4, BAL_5, BALANCES, capProjectileSpeed, padProjectiles, type CompiledFighter } from '@arena/spec';
import type { RulesId } from './rules06';

const cache = new WeakMap<CompiledFighter, Map<RulesId, CompiledFighter>>();

/**
 * 旧角色按新规则出场时的自动调整（按角色自己的平衡版本判断，没记版本按最旧处理），不改成本：
 * - rules-0.7：没有飞行道具基准的角色（bal-4 之前）把飞行道具补到 bal-4 基准帧；
 * - rules-0.8：bal-5 之前的角色（含 bal-4）把飞行道具补到 bal-5 基准帧，弹速超过上限的压到上限、寿命按原射程拉长。
 * 两个版本各自独立，rules-0.7 的回放不受 0.8 的调整影响。
 */
export function fighterForRules(def: CompiledFighter, rules: RulesId): CompiledFighter {
  if (rules !== 'rules-0.7' && rules !== 'rules-0.8') return def;
  const bal = def.balance ? BALANCES[def.balance] : undefined;
  const v8 = rules === 'rules-0.8';
  if (v8 ? bal?.limits.projectileMaxSpeed !== undefined : Boolean(bal?.cost.projBaseR)) return def;
  let byRules = cache.get(def);
  if (!byRules) { byRules = new Map(); cache.set(def, byRules); }
  let out = byRules.get(rules);
  if (!out) {
    out = v8 ? capProjectileSpeed(padProjectiles(def, BAL_5), BAL_5.limits.projectileMaxSpeed) : padProjectiles(def, BAL_4);
    byRules.set(rules, out);
  }
  return out;
}
