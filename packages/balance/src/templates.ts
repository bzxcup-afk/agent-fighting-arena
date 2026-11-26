import { minFrames, type BalanceParams, type Guard, type Knockdown, type MoveDef, type StrikeData } from '@arena/spec';
import type { MoveSrc } from '@arena/spec/testing';

const PART = [{ from: 'foreArm_R', to: 'hand_R', radius: 110 }];
const UTIL: Omit<StrikeData, 'damage'> = { attackParts: [], hitstun: 1, blockstun: 1, guard: 'mid', knockdown: 'none', pushback: 0, juggle: 0 };
const yOf = (g: Guard) => (g === 'low' ? 150 : 1250);

export interface StrikeOpts {
  damage?: number; reach?: number; guard?: Guard; active?: number; hitstun?: number; blockstun?: number;
  knockdown?: Knockdown; cancel?: ('special' | 'super')[]; juggle?: number;
}

export function strike(o: StrikeOpts = {}): MoveSrc {
  const guard = o.guard ?? 'mid';
  return {
    def: {
      block: 'strike', attackParts: PART, damage: o.damage ?? 60, hitstun: o.hitstun ?? 18, blockstun: o.blockstun ?? 12,
      guard, knockdown: o.knockdown ?? 'none', pushback: 350, juggle: o.juggle ?? 1, ...(o.cancel ? { cancel: o.cancel } : {}),
    },
    geo: { reach: o.reach ?? 800, y: yOf(guard), r: 110, active: o.active ?? 3 },
  };
}

/** 4 个普通技：dmg 是 5L 的伤害，其余按比例；reach 是 5L 的射程 */
export function normals(o: { dmg?: number; reach?: number; blockstun?: number; hitstun?: number; allLow?: boolean; cancel?: boolean } = {}): Record<'5L' | '5H' | '2L' | 'j.H', MoveSrc> {
  const dmg = o.dmg ?? 40;
  const reach = o.reach ?? 700;
  const c = o.cancel ? (['special'] as ('special')[]) : undefined;
  const common = { hitstun: o.hitstun, blockstun: o.blockstun, cancel: c };
  return {
    '5L': strike({ ...common, damage: dmg, reach, guard: o.allLow ? 'low' : 'mid', active: 3 }),
    '5H': strike({ ...common, damage: Math.min(150, dmg * 2), reach: reach + 250, guard: o.allLow ? 'low' : 'mid', active: 4 }),
    '2L': strike({ ...common, damage: Math.round(dmg * 0.8), reach: reach + 50, guard: 'low', active: 3, cancel: undefined }),
    'j.H': strike({ damage: Math.min(150, Math.round(dmg * 1.8)), reach: reach + 100, guard: 'high', active: 5 }),
  };
}

export function projectile(o: { damage?: number; speed?: number; lifetime?: number; radius?: number; hits?: number } = {}): MoveSrc {
  const def: MoveDef = {
    block: 'projectile', attackParts: [], damage: o.damage ?? 60, hitstun: 18, blockstun: 14, guard: 'mid', knockdown: 'none', pushback: 400, juggle: 1,
    projectile: { speed: o.speed ?? 60, radius: o.radius ?? 150, lifetime: o.lifetime ?? 90, hits: o.hits ?? 1 },
  };
  return { def, geo: { reach: 0, y: 0, r: 0, active: 2, spawn: { x: 600, y: 1200 } } };
}

export function rush(o: { damage?: number; distance?: number; invuln?: { kind: 'air' | 'all'; frames: number } } = {}): MoveSrc {
  const distance = o.distance ?? 1500;
  const def: MoveDef = {
    block: 'rush', attackParts: PART, damage: o.damage ?? 90, hitstun: 20, blockstun: 14, guard: 'mid', knockdown: 'soft', pushback: 500, juggle: 1,
    rush: { distance, fromFrame: 1, toFrame: Math.ceil(distance / 400) }, ...(o.invuln ? { invuln: o.invuln } : {}),
  };
  return { def, geo: { reach: 800, y: 1200, r: 130, active: 4 } };
}

/** 对空技；无敌帧数自动压到"前摇 + 2"以内（超必杀压到前摇以内） */
export function antiAir(o: { damage?: number; invulnKind?: 'air' | 'all'; invulnFrames?: number; rise?: number; slot?: '2SP' | 'super' } = {}, bal: BalanceParams): MoveSrc {
  const base: MoveDef = {
    block: 'anti_air', attackParts: PART, damage: o.damage ?? 110, hitstun: 20, blockstun: 12, guard: 'mid', knockdown: 'hard', pushback: 300, juggle: 2,
    antiAir: { rise: o.rise ?? 800 }, invuln: { kind: o.invulnKind ?? 'air', frames: 1 },
  };
  const s = minFrames(o.slot ?? '2SP', base, 600, bal).startup;
  const cap = (o.slot ?? '2SP') === 'super' ? s : s + 2;
  const def = { ...base, invuln: { kind: o.invulnKind ?? 'air', frames: Math.min(o.invulnFrames ?? 8, cap) } } as MoveDef;
  return { def, geo: { reach: 600, y: 1700, r: 150, active: 6 } };
}

/** 当身：窗口 2..to；前摇不够长时用 extraStartup 拉长 */
export function counter(o: { damage?: number; to?: number } = {}, bal: BalanceParams): MoveSrc {
  const to = Math.max(2, Math.min(o.to ?? 8, 13));
  const def: MoveDef = {
    block: 'counter', attackParts: PART, damage: o.damage ?? 100, hitstun: 20, blockstun: 14, guard: 'mid', knockdown: 'soft', pushback: 400, juggle: 1,
    counter: { from: 2, to },
  };
  const s = minFrames('5SP', def, 800, bal).startup;
  return { def, geo: { reach: 800, y: 1200, r: 130, active: 4, extraStartup: Math.max(0, to - s) } };
}

export const cgrab = (o: { damage?: number; range?: number } = {}): MoveSrc => ({
  def: { block: 'command_grab', ...UTIL, damage: o.damage ?? 150, grab: { range: o.range ?? 900 } },
  geo: { reach: 0, y: 0, r: 0, active: 3 },
});

export const teleport = (o: { anchor?: 'self' | 'opponent'; offset?: number } = {}): MoveSrc => ({
  def: { block: 'teleport', ...UTIL, damage: 0, teleport: { anchor: o.anchor ?? 'opponent', offset: o.offset ?? 900 } },
  geo: { reach: 0, y: 0, r: 0, active: 1 },
});

export const buff = (o: { kind?: 'damage' | 'defense'; pct?: number; duration?: number } = {}): MoveSrc => ({
  def: { block: 'buff', ...UTIL, damage: 0, buff: { kind: o.kind ?? 'damage', pct: o.pct ?? 115, duration: o.duration ?? 240 } },
  geo: { reach: 0, y: 0, r: 0, active: 1 },
});
