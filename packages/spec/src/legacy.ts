import { BAL_5, BAL_6, BALANCE_ORDER, BALANCES, FROZEN_BALANCE, frameAdvantage, invulnRecoveryFloor, moveCost, slotClass, type BalanceParams } from './balance';
import { bodyCost, isStandardShape, STANDARD_BODY } from './body';
import { padMove } from './pad';
import type { Slot } from './slots';
import type { CompiledFighter, CompiledMove } from './types';

export interface LegacyCorrection {
  /** 角色自己的平衡版本（未知时按 FROZEN_BALANCE）与参照版本 */
  own: string; ref: string;
  /** 差额 = target 价格 − ref 价格（硬限制之后）；余量 = 预算 − own 价格（原角色）；due = max(0, 差额 − 余量) */
  delta: number; slack: number; due: number;
  /** 伤害系数（千分）；unpaid = 降到这个系数后仍没补上的点数 */
  damagePermille: number; unpaid: number;
  /** 给天梯页显示的改动说明，如“2SP 无敌 27 → 14 帧”“伤害 ×0.62” */
  changes: string[];
}

const rank = (v: string): number => BALANCE_ORDER.indexOf(v as (typeof BALANCE_ORDER)[number]);
const newer = (a: BalanceParams, b: BalanceParams): BalanceParams => (rank(a.version) >= rank(b.version) ? a : b);

/** 编译后的角色按 bal 计价（招式 + 体型），不做合法性校验 */
export function fighterCost(def: CompiledFighter, bal: BalanceParams): number {
  let total = 0;
  for (const [slot, m] of Object.entries(def.moves) as [Slot, CompiledMove | undefined][]) if (m) total += moveCost(slot, m, m, bal);
  const body = def.body ?? STANDARD_BODY;
  if (!isStandardShape(body) && bal.cost.body) total += bodyCost(body, bal.cost.body);
  return total;
}

/** 第 2 步：target 里不能靠点数解决的限制，直接改招式参数 */
function hardLimits(def: CompiledFighter, target: BalanceParams, changes: string[]): CompiledFighter {
  const L = target.limits;
  const moves = { ...def.moves };
  let changed = false;
  for (const [slot, m0] of Object.entries(def.moves) as [Slot, CompiledMove | undefined][]) {
    if (!m0?.invuln) continue;
    let m = m0;
    const special = slotClass(slot) === 'special';
    if (special && L.specialInvuln) {
      const cap = Math.max(0, Math.min(m.startup - L.specialInvuln.startupMinus, L.specialInvuln.max));
      if (m.invuln!.frames > cap) { changes.push(`${slot} 无敌 ${m.invuln!.frames} → ${cap} 帧`); m = { ...m, invuln: { ...m.invuln!, frames: cap } }; }
    }
    const rf = invulnRecoveryFloor(slot, m, m.lEff, target);
    if (rf !== null && m.recovery < rf) { changes.push(`${slot} 收招 ${m.recovery} → ${rf} 帧`); m = padMove(m, { startup: m.startup, recovery: rf }); }
    if (L.invulnMaxBlockAdv !== undefined) {
      const over = frameAdvantage(m.blockstun, m) - L.invulnMaxBlockAdv;
      if (over > 0) { changes.push(`${slot} 防御硬直 ${m.blockstun} → ${m.blockstun - over}`); m = { ...m, blockstun: m.blockstun - over }; }
    }
    if (m !== m0) { moves[slot] = m; changed = true; }
  }
  return changed ? { ...def, moves } : def;
}

const scaleDamage = (def: CompiledFighter, k: number): CompiledFighter => {
  const moves = { ...def.moves };
  for (const [slot, m] of Object.entries(def.moves) as [Slot, CompiledMove | undefined][]) {
    if (m && m.damage > 0) moves[slot] = { ...m, damage: Math.floor((m.damage * k) / 1000) };
  }
  return { ...def, moves };
};

/**
 * rules-0.9 下旧角色的补正（docs/specs/2026-12-12-s6-rules09-bal6-design.md §3.3 第 2、3 步；第 1 步的飞行道具补帧由调用方先做）。
 * 角色版本不早于 target 时原样返回。差额为负不返点。
 */
export function correctLegacy(def: CompiledFighter, target: BalanceParams = BAL_6): { def: CompiledFighter; report: LegacyCorrection | null } {
  const own = def.balance && BALANCES[def.balance] ? BALANCES[def.balance]! : BALANCES[FROZEN_BALANCE]!;
  if (def.balance && rank(own.version) >= rank(target.version)) return { def, report: null };
  const ref = newer(own, BAL_5);
  const changes: string[] = [];
  const capped = hardLimits(def, target, changes);
  const delta = fighterCost(capped, target) - fighterCost(capped, ref);
  const slack = own.limits.budget - fighterCost(def, own);
  const due = delta <= 0 ? 0 : Math.max(0, delta - slack);
  const base = fighterCost(capped, target);
  const paid = (kk: number) => base - fighterCost(scaleDamage(capped, kk), target);
  let k = 1000;
  if (due > 0) {
    // 成本随伤害单调不减：找满足 paid(k) ≥ due 的最大 k；伤害降到 0 也补不齐时取 0，差的点数记入 unpaid
    if (paid(0) < due) k = 0;
    else {
      let lo = 0, hi = 1000;
      while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (paid(mid) >= due) lo = mid; else hi = mid - 1; }
      k = lo;
    }
    changes.push(`伤害 ×${(k / 1000).toFixed(2)}`);
  }
  const out = k === 1000 ? capped : scaleDamage(capped, k);
  const unpaid = Math.max(0, due - (k === 1000 ? 0 : paid(k)));
  return { def: out, report: { own: own.version, ref: ref.version, delta, slack, due, damagePermille: k, unpaid, changes } };
}
