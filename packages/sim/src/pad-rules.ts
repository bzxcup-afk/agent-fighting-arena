import { BAL_4, BAL_5, BAL_6, BALANCE_ORDER, BALANCES, capProjectileSpeed, correctLegacy, padProjectiles, type CompiledFighter, type LegacyCorrection } from '@arena/spec';
import type { RulesId } from './rules06';

const cache = new WeakMap<CompiledFighter, Map<RulesId, { def: CompiledFighter; report: LegacyCorrection | null }>>();

/** rules-0.8 的调整：bal-5 之前的角色补飞行道具基准帧并压弹速 */
function step08(def: CompiledFighter): CompiledFighter {
  const bal = def.balance ? BALANCES[def.balance] : undefined;
  return bal?.limits.projectileMaxSpeed !== undefined ? def : capProjectileSpeed(padProjectiles(def, BAL_5), BAL_5.limits.projectileMaxSpeed);
}

function adjust(def: CompiledFighter, rules: RulesId): { def: CompiledFighter; report: LegacyCorrection | null } {
  if (rules === 'rules-0.7') {
    const bal = def.balance ? BALANCES[def.balance] : undefined;
    return { def: bal?.cost.projBaseR ? def : padProjectiles(def, BAL_4), report: null };
  }
  if (rules === 'rules-0.8') return { def: step08(def), report: null };
  if (rules === 'rules-0.9' || rules === 'rules-0.9.1') {
    const own = def.balance ? BALANCES[def.balance] : undefined;
    if (own && (BALANCE_ORDER as readonly string[]).indexOf(own.version) >= (BALANCE_ORDER as readonly string[]).indexOf(BAL_6.version)) return { def, report: null };
    return correctLegacy(step08(def), BAL_6);
  }
  return { def, report: null };
}

/**
 * 旧角色按新规则出场时的自动调整（按角色自己的平衡版本判断，没记版本按最旧处理）：
 * - rules-0.7：bal-4 之前的角色把飞行道具补到 bal-4 基准帧；
 * - rules-0.8：bal-5 之前的角色补到 bal-5 基准帧，弹速压到上限；
 * - rules-0.9 / 0.9.1：先做 0.8 的调整，再按 bal-6 做硬限制补正与差额补缴（spec/legacy.ts）；bal-6 及之后的角色不补正。
 * 各版本独立，旧规则的回放不受新版本调整影响。
 */
export function fighterForRules(def: CompiledFighter, rules: RulesId): CompiledFighter {
  return cached(def, rules).def;
}

/** rules-0.9 下这个角色被补正了什么；没补正时为 null */
export function correctionOf(def: CompiledFighter, rules: RulesId): LegacyCorrection | null {
  return cached(def, rules).report;
}

function cached(def: CompiledFighter, rules: RulesId) {
  if (rules !== 'rules-0.7' && rules !== 'rules-0.8' && rules !== 'rules-0.9' && rules !== 'rules-0.9.1') return { def, report: null };
  let byRules = cache.get(def);
  if (!byRules) { byRules = new Map(); cache.set(def, byRules); }
  let out = byRules.get(rules);
  if (!out) { out = adjust(def, rules); byRules.set(rules, out); }
  return out;
}
