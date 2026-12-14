import type { BodyCostCoeffs } from './body';
import { isNormal, type Slot } from './slots';
import { NON_STRIKING, type BakedMove, type MoveDef } from './types';

export interface Limits {
  minStartup: number; minRecovery: number; maxActive: number;
  maxDamage: { normal: number; special: number; super: number };
  maxLEff: number; budget: number;
  windupFrames: number; windupAngle: number; windupTravel: number;
  projectile: { minStartup: number; minRecovery: number };
  invulnRecovery: number;
  /** 突进每帧最大位移，小于推挤框宽度 500，保证不会一帧穿过对手 */
  maxRushPerFrame: number;
  counter: { minRecovery: number; maxWindow: number };
  commandGrab: { minStartup: number; minRecovery: number };
  teleport: { minRecovery: number; minOpponentOffset: number; minSelfOffset: number };
  /** 对空技的上升高度上限（u）。 */
  antiAirMaxRise?: number;
  /** 飞行道具下沿（生成点 y − 半径）的上限（u）。 */
  projectileMaxBottom?: number;
  /** bal-5：飞行道具速度上限（u/帧） */
  projectileMaxSpeed?: number;
  /** bal-6 V5：必杀技（非超杀）无敌帧 ≤ min(前摇 − startupMinus, max) */
  specialInvuln?: { startupMinus: number; max: number };
  /** bal-6 R：带全身无敌的必杀技收招 ≥ max(floor, 最小收招 + plus) */
  invulnAllRecovery?: { floor: number; plus: number };
  /** bal-6 V3：带无敌的招式被防帧差上限（负数） */
  invulnMaxBlockAdv?: number;
}

/** 最小帧数公式的系数，单位为千分之一帧 */
export interface FrameCoeffs {
  startBase: number; startPerDmg: number; startPerDmgSuper: number; startPerL: number;
  recBase: number; recPerDmg: number; recPerDmgSuper: number; recPerL: number;
  lRef: number;
}

/** 词条附加帧（千分之一帧）。rushPerDist：每 u 突进距离；aaRisePerMille：每 u 上升高度 × 1000 */
export interface TagCoeffs {
  lowS: number; lowR: number; highS: number; softR: number; hardS: number; hardR: number; launchS: number; launchR: number;
  cancelS: number; invAirR: number; invAllS: number; invAllR: number; projS: number; projR: number;
  rushPerDist: number; aaRisePerMille: number; counterR: number; cgrabS: number; cgrabR: number;
  tpOppS: number; tpSelfS: number; tpR: number; buffR: number;
}

/** 成本系数。带 W 的是千分比权重：项 = ⌊x × W / 1000⌋；其余为直接加的点数 */
export interface CostCoeffs {
  body?: BodyCostCoeffs;
  dmgW: number; lEffW: number; activeW: number;
  blockAdvW: number; blockAdvOffset: number; hitAdvW: number; softAdv: number; hardAdv: number;
  startupW: number; startupRef: number;
  low: number; high: number; cancelSpecial: number; cancelSuper: number; invAir: number; invAll: number;
  projBase: number; projSpeedW: number; projLifeW: number; projHitW: number;
  /** 1 = 飞行道具伤害项按 hits × damage 计，0 = 只算一段。 */
  projDmgByHits: number; projRadiusW: number; projRadiusFree: number;
  /** bal-4：飞行道具基准帧 = 最小帧 + projBaseS / projBaseR；低于基准每帧收 projBuyW/1000 点（bal-5 起收招按 projBuyRW）。0 = 不启用 */
  projBaseS: number; projBaseR: number; projBuyW: number;
  /** bal-5：收招买回单独计价（千分之一点/帧）；0 = 与前摇一样按 projBuyW */
  projBuyRW: number;
  /** bal-5：弹速超过 projSpeedFree 的部分另按 projSpeedOverW 计价。0 = 不启用 */
  projSpeedFree: number; projSpeedOverW: number;
  rushW: number; aaW: number; counterWinW: number; counterBase: number; cgrabBase: number;
  /** 对空攻击圆的最高点加上升高度，超过 aaTopFree 的部分按 aaTopW 计价。 */
  aaTopFree: number; aaTopW: number;
  tpBase: number; tpDistW: number; tpOpp: number; buffBase: number; buffPctW: number; buffDurW: number;
  floorNormal: number; floorSpecial: number; floorSuper: number;
  /** bal-6：高伤分段。伤害超过 normal / special / super 的部分按 pct% 计入伤害项 */
  dmgTier?: { normal: number; special: number; super: number; pct: number };
  /** bal-6：无敌按帧计价（base + per × 帧数），有它时替代 invAll / invAir 的固定价 */
  invAllFrame?: { base: number; per: number };
  invAirFrame?: { base: number; per: number };
}

export interface BalanceParams { version: string; limits: Limits; frames: FrameCoeffs; tags: TagCoeffs; cost: CostCoeffs }

export const BAL_0: BalanceParams = {
  version: 'bal-0',
  limits: {
    minStartup: 3, minRecovery: 6, maxActive: 12,
    maxDamage: { normal: 150, special: 220, super: 350 },
    maxLEff: 1800, budget: 1000,
    windupFrames: 18, windupAngle: 35, windupTravel: 300,
    projectile: { minStartup: 10, minRecovery: 20 },
    invulnRecovery: 24,
    maxRushPerFrame: 400,
    counter: { minRecovery: 20, maxWindow: 12 },
    commandGrab: { minStartup: 6, minRecovery: 30 },
    teleport: { minRecovery: 12, minOpponentOffset: 600, minSelfOffset: 300 },
  },
  frames: { startBase: 3000, startPerDmg: 50, startPerDmgSuper: 25, startPerL: 10, recBase: 6000, recPerDmg: 80, recPerDmgSuper: 40, recPerL: 12, lRef: 500 },
  tags: {
    lowS: 2000, lowR: 2000, highS: 3000, softR: 2000, hardS: 2000, hardR: 4000, launchS: 3000, launchR: 4000,
    cancelS: 1000, invAirR: 6000, invAllS: 2000, invAllR: 10000, projS: 6000, projR: 8000,
    rushPerDist: 2, aaRisePerMille: 2500, counterR: 4000, cgrabS: 3000, cgrabR: 8000,
    tpOppS: 9000, tpSelfS: 4000, tpR: 4000, buffR: 10000,
  },
  cost: {
    dmgW: 500, lEffW: 30, activeW: 2000,
    blockAdvW: 3000, blockAdvOffset: 10, hitAdvW: 1500, softAdv: 20, hardAdv: 30,
    startupW: 2000, startupRef: 15,
    low: 10, high: 15, cancelSpecial: 15, cancelSuper: 5, invAir: 20, invAll: 35,
    projBase: 40, projSpeedW: 200, projLifeW: 100, projHitW: 10,
    projDmgByHits: 0, projRadiusW: 0, projRadiusFree: 100,
    projBaseS: 0, projBaseR: 0, projBuyW: 0, projBuyRW: 0,
    projSpeedFree: 0, projSpeedOverW: 0,
    rushW: 20, aaW: 10, counterWinW: 3, counterBase: 15, cgrabBase: 40,
    aaTopFree: 2200, aaTopW: 0,
    tpBase: 30, tpDistW: 20, tpOpp: 30, buffBase: 20, buffPctW: 4, buffDurW: 100,
    floorNormal: 30, floorSpecial: 50, floorSuper: 80,
  },
};

export const BAL_2: BalanceParams = {
  ...BAL_0,
  version: 'bal-2',
  cost: { ...BAL_0.cost, body: { heightUp: -40, heightDown: 30, armUp: 0, armDown: -17, legUp: 13, legDown: 0 } },
};

/** bal-3（S3）：飞行道具按总伤害和半径计价，对空按上升和垂直覆盖计价。 */
export const BAL_3: BalanceParams = {
  ...BAL_2,
  version: 'bal-3',
  limits: { ...BAL_2.limits, antiAirMaxRise: 1000, projectileMaxBottom: 1600 },
  cost: { ...BAL_2.cost, projHitW: 0, projDmgByHits: 1, projRadiusW: 150, aaW: 60, aaTopW: 100 },
};
/** bal-4：飞行道具默认更慢，可以花点买快（docs/specs/2026-12-09-rules07-bal4-jump-projectile-design.md） */
export const BAL_4: BalanceParams = { ...BAL_3, version: 'bal-4', cost: { ...BAL_3.cost, projBaseS: 4, projBaseR: 18, projBuyW: 4000 } };
/**
 * bal-5（docs/balance/2026-12-10-s4-trial.md：s4-trial 里弹速 140 的作品通吃）：
 * 弹速上限 80（原定 100，用户对战觉得仍太快，同日改 80），超过 60 的部分每 1 u/帧另收 1.5 点；飞行道具最小前摇再加 4 帧（projS 6 → 10），
 * 前摇买回每帧 8 点、收招买回每帧 6 点。
 */
export const BAL_5: BalanceParams = {
  ...BAL_4, version: 'bal-5',
  limits: { ...BAL_4.limits, projectileMaxSpeed: 80 },
  tags: { ...BAL_4.tags, projS: 10000 },
  cost: { ...BAL_4.cost, projSpeedFree: 60, projSpeedOverW: 1500, projBuyW: 8000, projBuyRW: 6000 },
};
/** bal-6（docs/specs/2026-12-12-s6-rules09-bal6-design.md §2.2，体型系数按 docs/balance/2026-12-13-bal6-body.md）：
 *  高伤分段、无敌按帧计价、体型系数收向中性；必杀技无敌帧上限、全身无敌必杀收招下限、无敌招式被防帧差上限 */
export const BAL_6: BalanceParams = {
  ...BAL_5, version: 'bal-6',
  limits: { ...BAL_5.limits, specialInvuln: { startupMinus: 4, max: 12 }, invulnAllRecovery: { floor: 0, plus: 8 }, invulnMaxBlockAdv: -20 },
  cost: {
    ...BAL_5.cost,
    body: { heightUp: -10, heightDown: 0, armUp: 0, armDown: 0, legUp: 10, legDown: 0 },
    dmgTier: { normal: 90, special: 140, super: 260, pct: 150 },
    invAllFrame: { base: 15, per: 2 }, invAirFrame: { base: 8, per: 1 },
  },
};
/** bal-7（rules-0.9.1 起，docs/balance/2026-12-14-s6-wakeup.md）：起身保护让起身无敌必杀成为主要的起身对策，
 *  V5 从“前摇 − 4”放宽到“前摇 − 1”，其余同 bal-6。只影响新作品：旧角色的补正仍以 bal-6 为准 */
export const BAL_7: BalanceParams = {
  ...BAL_6, version: 'bal-7',
  limits: { ...BAL_6.limits, specialInvuln: { startupMinus: 1, max: 12 } },
};
export const BALANCES: Record<string, BalanceParams> = { 'bal-0': BAL_0, 'bal-2': BAL_2, 'bal-3': BAL_3, 'bal-4': BAL_4, 'bal-5': BAL_5, 'bal-6': BAL_6, 'bal-7': BAL_7 };
/** 平衡版本从旧到新；比较“哪个更新”时用下标 */
export const BALANCE_ORDER = ['bal-0', 'bal-2', 'bal-3', 'bal-4', 'bal-5', 'bal-6', 'bal-7'] as const;

export function balanceById(id: string): BalanceParams {
  const b = BALANCES[id];
  if (!b) throw new Error(`未知的平衡版本 "${id}"，可选：${Object.keys(BALANCES).join('、')}`);
  return b;
}

/** 当前生效的平衡版本：校验、构建、记录都用它。bal-7（rules-0.9.1 起）：bal-6 上放宽必杀技无敌帧上限 */
export const ACTIVE_BALANCE: BalanceParams = BAL_7;
export const BALANCE_VERSION = ACTIVE_BALANCE.version;
/** S3 之前冻结的锚点、练习池作品按它们当时的平衡版本校验（2026-12-08 用户决定：原样出场） */
export const FROZEN_BALANCE = 'bal-2';
export const LIMITS: Limits = ACTIVE_BALANCE.limits;

export const slotClass = (s: Slot): 'normal' | 'special' | 'super' => (s === 'super' ? 'super' : isNormal(s) ? 'normal' : 'special');

const pm = (x: number, w: number) => Math.floor((x * w) / 1000);

/** 词条附加帧，单位为千分之一帧 */
function tagMilli(slot: Slot, m: MoveDef, T: TagCoeffs): { s: number; r: number } {
  let s = 0;
  let r = 0;
  const air = slot === 'j.H';
  if (!air && m.guard === 'low') { s += T.lowS; r += T.lowR; }
  if (!air && m.guard === 'high') s += T.highS;
  if (m.knockdown === 'soft') r += T.softR;
  if (m.knockdown === 'hard') { s += T.hardS; r += T.hardR; }
  if (m.knockdown === 'launch') { s += T.launchS; r += T.launchR; }
  if (m.cancel?.includes('special')) s += T.cancelS;
  if (m.invuln) {
    if (m.invuln.kind === 'air') r += T.invAirR;
    else { s += T.invAllS; r += T.invAllR; }
  }
  if (m.block === 'projectile') { s += T.projS; r += T.projR; }
  if (m.block === 'rush') { s += T.rushPerDist * m.rush.distance; r += T.rushPerDist * m.rush.distance; }
  if (m.block === 'anti_air') r += Math.ceil((m.antiAir.rise * T.aaRisePerMille) / 1000);
  if (m.block === 'counter') r += T.counterR;
  if (m.block === 'command_grab') { s += T.cgrabS; r += T.cgrabR; }
  if (m.block === 'teleport') { s += m.teleport.anchor === 'opponent' ? T.tpOppS : T.tpSelfS; r += T.tpR; }
  if (m.block === 'buff') r += T.buffR;
  return { s, r };
}

/** MinStartup = ⌈3 + 0.05·D + 10·(L−0.5) + 附加⌉；MinRecovery = ⌈6 + 0.08·D + 12·(L−0.5) + 附加⌉（bal-0 的系数）；超必杀的 D 按一半 */
export function minFrames(slot: Slot, m: MoveDef, lEff: number, bal: BalanceParams = ACTIVE_BALANCE): { startup: number; recovery: number } {
  const F = bal.frames;
  const sup = slot === 'super';
  const t = tagMilli(slot, m, bal.tags);
  const s = F.startBase + (sup ? F.startPerDmgSuper : F.startPerDmg) * m.damage + F.startPerL * (lEff - F.lRef) + t.s;
  const r = F.recBase + (sup ? F.recPerDmgSuper : F.recPerDmg) * m.damage + F.recPerL * (lEff - F.lRef) + t.r;
  return {
    startup: Math.max(bal.limits.minStartup, Math.ceil(s / 1000)),
    recovery: Math.max(bal.limits.minRecovery, Math.ceil(r / 1000)),
  };
}

/** 飞行道具的基准前摇、收招；不是飞行道具或该平衡版本没有基准时返回 null */
export function projectileBase(slot: Slot, m: MoveDef, b: Pick<BakedMove, 'lEff'>, bal: BalanceParams): { startup: number; recovery: number } | null {
  if (m.block !== 'projectile' || !bal.cost.projBaseR) return null;
  const mn = minFrames(slot, m, b.lEff, bal);
  return { startup: mn.startup + bal.cost.projBaseS, recovery: mn.recovery + bal.cost.projBaseR };
}

/** 招式在第一个生效帧接触后，攻方比对手早几帧恢复行动（负数 = 攻方吃亏） */
export const frameAdvantage = (stun: number, b: { active: number; recovery: number }): number => stun - b.active - b.recovery;

export function tieredDamage(slot: Slot, damage: number, C: CostCoeffs): number {
  const t = C.dmgTier;
  if (!t) return damage;
  const cap = t[slotClass(slot)];
  return damage <= cap ? damage : cap + Math.floor(((damage - cap) * t.pct) / 100);
}

const invulnCost = (inv: NonNullable<MoveDef['invuln']>, C: CostCoeffs): number => {
  const f = inv.kind === 'air' ? C.invAirFrame : C.invAllFrame;
  return f ? f.base + f.per * inv.frames : inv.kind === 'air' ? C.invAir : C.invAll;
};

export function invulnRecoveryFloor(slot: Slot, m: MoveDef, lEff: number, bal: BalanceParams): number | null {
  const r = bal.limits.invulnAllRecovery;
  if (!r || slot === 'super' || m.invuln?.kind !== 'all') return null;
  return Math.max(r.floor, minFrames(slot, m, lEff, bal).recovery + r.plus);
}

function strikeCost(slot: Slot, m: MoveDef, b: BakedMove, bal: BalanceParams): number {
  const C = bal.cost;
  const perHit = tieredDamage(slot, m.damage, C);
  const damage = m.block === 'projectile' && C.projDmgByHits ? perHit * m.projectile.hits : perHit;
  let c = pm(damage, C.dmgW) + pm(b.lEff, C.lEffW) + pm(b.active, C.activeW);
  c += pm(Math.max(0, frameAdvantage(m.blockstun, b) + C.blockAdvOffset), C.blockAdvW);
  const hitAdv = m.knockdown === 'none' ? frameAdvantage(m.hitstun, b) : m.knockdown === 'soft' ? C.softAdv : C.hardAdv;
  c += pm(Math.max(0, hitAdv), C.hitAdvW);
  c += pm(Math.max(0, C.startupRef - b.startup), C.startupW);
  const air = slot === 'j.H';
  if (!air && m.guard === 'low') c += C.low;
  if (!air && m.guard === 'high') c += C.high;
  if (m.cancel?.includes('special')) c += C.cancelSpecial;
  if (m.cancel?.includes('super')) c += C.cancelSuper;
  if (m.invuln) c += invulnCost(m.invuln, C);
  if (m.block === 'projectile') {
    const p = m.projectile;
    c += C.projBase + pm(p.speed, C.projSpeedW) + pm(Math.max(0, p.speed - C.projSpeedFree), C.projSpeedOverW) + pm(p.lifetime, C.projLifeW)
      + C.projHitW * (p.hits - 1) + pm(Math.max(0, p.radius - C.projRadiusFree), C.projRadiusW);
    const base = projectileBase(slot, m, b, bal);
    if (base) c += pm(Math.max(0, base.startup - b.startup), C.projBuyW) + pm(Math.max(0, base.recovery - b.recovery), C.projBuyRW || C.projBuyW);
  }
  if (m.block === 'rush') c += pm(m.rush.distance, C.rushW);
  if (m.block === 'anti_air') {
    c += pm(m.antiAir.rise, C.aaW);
    if (C.aaTopW) {
      let top = 0;
      for (const frame of b.hit) for (const circle of frame) top = Math.max(top, circle.y + circle.r);
      c += pm(Math.max(0, top + m.antiAir.rise - C.aaTopFree), C.aaTopW);
    }
  }
  if (m.block === 'counter') c += C.counterWinW * (m.counter.to - m.counter.from + 1) + C.counterBase;
  return c;
}

export function moveCost(slot: Slot, m: MoveDef, b: BakedMove, bal: BalanceParams = ACTIVE_BALANCE): number {
  const C = bal.cost;
  const early = pm(Math.max(0, C.startupRef - b.startup), C.startupW);
  let c: number;
  if (m.block === 'teleport') {
    c = C.tpBase + pm(Math.abs(m.teleport.offset), C.tpDistW) + (m.teleport.anchor === 'opponent' ? C.tpOpp : 0) + early;
  } else if (m.block === 'buff') {
    c = C.buffBase + C.buffPctW * (m.buff.pct - 100) + pm(m.buff.duration, C.buffDurW);
  } else if (m.block === 'command_grab') {
    c = pm(tieredDamage(slot, m.damage, C), C.dmgW) + pm(b.lEff, C.lEffW) + pm(b.active, C.activeW) + early + C.cgrabBase;
  } else {
    c = strikeCost(slot, m, b, bal);
  }
  if (m.invuln && NON_STRIKING.includes(m.block)) c += invulnCost(m.invuln, C);
  const cls = slotClass(slot);
  const floor = cls === 'normal' ? C.floorNormal : cls === 'special' ? C.floorSpecial : C.floorSuper;
  return Math.max(floor, cls === 'super' ? Math.floor(c / 2) : c);
}
