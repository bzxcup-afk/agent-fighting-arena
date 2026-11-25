import { isNormal, type Slot } from './slots';
import type { BakedMove, MoveDef } from './types';

export const BALANCE_VERSION = 'bal-0';

export const LIMITS = {
  minStartup: 3,
  minRecovery: 6,
  maxActive: 12,
  maxDamage: { normal: 150, special: 220, super: 350 },
  maxLEff: 1800,
  budget: 1000,
  windupFrames: 18,
  windupAngle: 35,
  windupTravel: 300,
  projectile: { minStartup: 10, minRecovery: 20 },
  invulnRecovery: 24,
  /** 突进每帧最大位移，小于推挤框宽度 500，保证不会一帧穿过对手 */
  maxRushPerFrame: 400,
};
export type Limits = typeof LIMITS;

export const slotClass = (s: Slot): 'normal' | 'special' | 'super' => (s === 'super' ? 'super' : isNormal(s) ? 'normal' : 'special');

/** 词条附加帧，单位为千分之一帧，保证全程整数运算 */
function tagMilli(slot: Slot, m: MoveDef): { s: number; r: number } {
  let s = 0;
  let r = 0;
  const air = slot === 'j.H';
  if (!air && m.guard === 'low') { s += 2000; r += 2000; }
  if (!air && m.guard === 'high') s += 3000;
  if (m.knockdown === 'soft') r += 2000;
  if (m.knockdown === 'hard') { s += 2000; r += 4000; }
  if (m.knockdown === 'launch') { s += 3000; r += 4000; }
  if (m.cancel?.includes('special')) s += 1000;
  if (m.invuln) {
    if (m.invuln.kind === 'air') r += 6000;
    else { s += 2000; r += 10000; }
  }
  if (m.block === 'projectile') { s += 6000; r += 8000; }
  if (m.block === 'rush') { s += 2 * m.rush.distance; r += 2 * m.rush.distance; }
  if (m.block === 'anti_air') r += Math.ceil((5 * m.antiAir.rise) / 2);
  return { s, r };
}

/** MinStartup = ⌈3 + 0.05·D + 10·(L−0.5) + 附加⌉；MinRecovery = ⌈6 + 0.08·D + 12·(L−0.5) + 附加⌉；超必杀的 D 按一半 */
export function minFrames(slot: Slot, m: MoveDef, lEff: number): { startup: number; recovery: number } {
  const sup = slot === 'super';
  const t = tagMilli(slot, m);
  const s = 3000 + (sup ? 25 : 50) * m.damage + 10 * (lEff - 500) + t.s;
  const r = 6000 + (sup ? 40 : 80) * m.damage + 12 * (lEff - 500) + t.r;
  return {
    startup: Math.max(LIMITS.minStartup, Math.ceil(s / 1000)),
    recovery: Math.max(LIMITS.minRecovery, Math.ceil(r / 1000)),
  };
}

/** 招式在第一个生效帧接触后，攻方比对手早几帧恢复行动（负数 = 攻方吃亏） */
export const frameAdvantage = (stun: number, b: { active: number; recovery: number }): number => stun - b.active - b.recovery;

export function moveCost(slot: Slot, m: MoveDef, b: BakedMove): number {
  let c = Math.floor(m.damage / 2);
  c += Math.floor((b.lEff * 3) / 100);
  c += 2 * b.active;
  c += 3 * Math.max(0, frameAdvantage(m.blockstun, b) + 10);
  const hitAdv = m.knockdown === 'none' ? frameAdvantage(m.hitstun, b) : m.knockdown === 'soft' ? 20 : 30;
  c += Math.floor((3 * Math.max(0, hitAdv)) / 2);
  c += 2 * Math.max(0, 15 - b.startup);
  const air = slot === 'j.H';
  if (!air && m.guard === 'low') c += 10;
  if (!air && m.guard === 'high') c += 15;
  if (m.cancel?.includes('special')) c += 15;
  if (m.cancel?.includes('super')) c += 5;
  if (m.invuln) c += m.invuln.kind === 'air' ? 20 : 35;
  if (m.block === 'projectile') c += 40 + Math.floor(m.projectile.speed / 5) + Math.floor(m.projectile.lifetime / 10) + 10 * (m.projectile.hits - 1);
  if (m.block === 'rush') c += Math.floor(m.rush.distance / 50);
  if (m.block === 'anti_air') c += Math.floor(m.antiAir.rise / 100);
  const cls = slotClass(slot);
  const floor = cls === 'normal' ? 30 : cls === 'special' ? 50 : 80;
  return Math.max(floor, cls === 'super' ? Math.floor(c / 2) : c);
}
