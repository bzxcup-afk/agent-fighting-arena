// 测试夹具固定用 BAL_0：sim 金样快照依赖这些帧表，切换生效平衡版本时不能跟着变
import { BAL_0, minFrames, type BalanceParams } from './balance';
import { compileMoves } from './compile';
import type { Slot } from './slots';
import { NON_STRIKING, type BakedMove, type Circle, type CompiledFighter, type FramesFile, type MoveDef, type MovesFile, type StrikeData } from './types';

/** 合成几何：攻击圆贴在 reach 处（圆的最远边缘 = reach），高度 y，半径 r */
export interface Geo {
  reach: number;
  y: number;
  r: number;
  active: number;
  extraStartup?: number;
  extraRecovery?: number;
  spawn?: { x: number; y: number };
}
export interface MoveSrc { def: MoveDef; geo: Geo }

/** 不经过 Blender，直接生成满足最小帧数规则的烘焙帧表 */
export function bakeFor(slot: Slot, m: MoveDef, g: Geo, bal: BalanceParams = BAL_0): BakedMove {
  const proj = m.block === 'projectile';
  const util = NON_STRIKING.includes(m.block);
  const lEff = proj && g.spawn ? g.spawn.x + m.projectile.radius
    : m.block === 'command_grab' ? m.grab.range
      : util ? 0 : g.reach;
  const mf = minFrames(slot, m, lEff, bal);
  let startup = mf.startup + (g.extraStartup ?? 0);
  let recovery = mf.recovery + (g.extraRecovery ?? 0);
  if (proj) {
    startup = Math.max(startup, bal.limits.projectile.minStartup);
    recovery = Math.max(recovery, bal.limits.projectile.minRecovery);
  }
  if (m.block === 'anti_air' && m.invuln) recovery = Math.max(recovery, bal.limits.invulnRecovery);
  if (m.block === 'counter') recovery = Math.max(recovery, bal.limits.counter.minRecovery);
  if (m.block === 'command_grab') {
    startup = Math.max(startup, bal.limits.commandGrab.minStartup);
    recovery = Math.max(recovery, bal.limits.commandGrab.minRecovery);
  }
  if (m.block === 'teleport') recovery = Math.max(recovery, bal.limits.teleport.minRecovery);
  const total = startup + g.active + recovery;
  const noCircles = proj || util;
  const c: Circle = { x: g.reach - g.r, y: g.y, r: g.r };
  const ext: Circle = { x: c.x, y: c.y, r: Math.floor((c.r * 6) / 5) };
  const baked: BakedMove = {
    startup,
    active: g.active,
    recovery,
    hit: Array.from({ length: g.active }, () => (noCircles ? [] : [c])),
    parts: Array.from({ length: g.active }, () => (noCircles ? [] : [0])),
    hurtExt: Array.from({ length: total }, (_, i) => (!noCircles && i + 1 >= startup - 3 ? [ext] : [])),
    lEff,
    windup: util ? { angleDeg: 0, travel: 0 } : { angleDeg: 90, travel: 500 },
  };
  if (proj) baked.spawn = { frame: startup + 1, x: g.spawn!.x, y: g.spawn!.y };
  return baked;
}

const part = (from: string, to: string, radius: number) => [{ from, to, radius }];

/** 标准测试角色：均衡型，8 个槽位全部填满，预算约 940 */
export const DUMMY_MOVES: Record<Slot, MoveSrc> = {
  '5L': {
    def: { block: 'strike', attackParts: part('foreArm_R', 'hand_R', 100), damage: 40, hitstun: 16, blockstun: 12, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1, cancel: ['special'] },
    geo: { reach: 700, y: 1300, r: 100, active: 3 },
  },
  '5H': {
    def: { block: 'strike', attackParts: part('foreArm_R', 'hand_R', 120), damage: 100, hitstun: 22, blockstun: 16, guard: 'mid', knockdown: 'none', pushback: 450, juggle: 1, cancel: ['special'] },
    geo: { reach: 1000, y: 1250, r: 120, active: 4 },
  },
  '2L': {
    def: { block: 'strike', attackParts: part('shin_R', 'foot_R', 100), damage: 30, hitstun: 15, blockstun: 11, guard: 'low', knockdown: 'none', pushback: 300, juggle: 1 },
    geo: { reach: 750, y: 150, r: 100, active: 3 },
  },
  'j.H': {
    def: { block: 'strike', attackParts: part('thigh_R', 'foot_R', 130), damage: 80, hitstun: 18, blockstun: 14, guard: 'high', knockdown: 'none', pushback: 300, juggle: 1 },
    geo: { reach: 800, y: 300, r: 130, active: 6 },
  },
  '5SP': {
    def: { block: 'projectile', attackParts: [], damage: 60, hitstun: 18, blockstun: 14, guard: 'mid', knockdown: 'none', pushback: 400, juggle: 1, projectile: { speed: 60, radius: 150, lifetime: 90, hits: 1 } },
    geo: { reach: 0, y: 0, r: 0, active: 2, spawn: { x: 600, y: 1200 } },
  },
  '6SP': {
    def: { block: 'rush', attackParts: part('upperArm_R', 'hand_R', 130), damage: 90, hitstun: 20, blockstun: 14, guard: 'mid', knockdown: 'soft', pushback: 500, juggle: 1, rush: { distance: 1500, fromFrame: 4, toFrame: 16 } },
    geo: { reach: 800, y: 1200, r: 130, active: 4 },
  },
  '2SP': {
    def: { block: 'anti_air', attackParts: part('foreArm_R', 'hand_R', 150), damage: 110, hitstun: 20, blockstun: 12, guard: 'mid', knockdown: 'hard', pushback: 300, juggle: 2, invuln: { kind: 'air', frames: 8 }, antiAir: { rise: 800 } },
    geo: { reach: 600, y: 1700, r: 150, active: 6 },
  },
  super: {
    def: { block: 'rush', attackParts: part('upperArm_R', 'hand_R', 160), damage: 250, hitstun: 30, blockstun: 20, guard: 'mid', knockdown: 'hard', pushback: 600, juggle: 2, invuln: { kind: 'all', frames: 10 }, rush: { distance: 2000, fromFrame: 6, toFrame: 24 } },
    geo: { reach: 1000, y: 1200, r: 160, active: 5 },
  },
};

/**
 * 角色包测试夹具的默认招式：在 DUMMY_MOVES 基础上把 2SP 对空上升降到 500、5SP 飞行道具放到 bal-5 基准帧（前摇 +8 / 收招 +18；
 * bal-5 最小前摇比 bal-0 多 4 帧，基准再加 4），让当前生效平衡版本下总成本在 1000 点预算内。
 * 模拟器测试仍用 DUMMY_MOVES（makeTestFighter），金样回放不受影响
 */
export const PACK_MOVES: Record<Slot, MoveSrc> = {
  ...DUMMY_MOVES,
  '5SP': { ...DUMMY_MOVES['5SP'], geo: { ...DUMMY_MOVES['5SP'].geo, extraStartup: 8, extraRecovery: 18 } },
  '2SP': { ...DUMMY_MOVES['2SP'], def: { ...DUMMY_MOVES['2SP'].def, antiAir: { rise: 500 } } as MoveDef },
};

/** 非打击积木的固定打击字段（与 Schema 默认值一致） */
const UTIL: Omit<StrikeData, 'damage'> = { attackParts: [], hitstun: 1, blockstun: 1, guard: 'mid', knockdown: 'none', pushback: 0, juggle: 0 };
const NO_GEO: Geo = { reach: 0, y: 0, r: 0, active: 1 };

/** P1 积木的测试招式，用法：makeTestFighter('a', { '5SP': EXTRA_MOVES.counter }) */
export const EXTRA_MOVES = {
  counter: {
    def: { block: 'counter', attackParts: part('foreArm_R', 'hand_R', 130), damage: 100, hitstun: 20, blockstun: 14, guard: 'mid', knockdown: 'soft', pushback: 400, juggle: 1, counter: { from: 2, to: 10 } },
    geo: { reach: 800, y: 1200, r: 130, active: 4 },
  },
  cgrab: { def: { block: 'command_grab', ...UTIL, damage: 150, grab: { range: 900 } }, geo: { ...NO_GEO, active: 3 } },
  teleportBehind: { def: { block: 'teleport', ...UTIL, damage: 0, teleport: { anchor: 'opponent', offset: 900 } }, geo: NO_GEO },
  teleportBack: { def: { block: 'teleport', ...UTIL, damage: 0, teleport: { anchor: 'self', offset: -1500 } }, geo: NO_GEO },
  buff: { def: { block: 'buff', ...UTIL, damage: 0, buff: { kind: 'damage', pct: 120, duration: 120 } }, geo: NO_GEO },
} satisfies Record<string, MoveSrc>;

export function makeTestPack(overrides: Partial<Record<Slot, MoveSrc | null>> = {}, bal: BalanceParams = BAL_0, base: Record<Slot, MoveSrc> = PACK_MOVES): { moves: MovesFile; frames: FramesFile } {
  const src: Partial<Record<Slot, MoveSrc | null>> = { ...base, ...overrides };
  const moves: MovesFile = { specVersion: '0.3', moves: {} };
  const frames: FramesFile = { specVersion: '0.3', glbHash: 'test', moves: {} };
  for (const [s, v] of Object.entries(src) as [Slot, MoveSrc | null][]) {
    if (!v) continue;
    moves.moves[s] = structuredClone(v.def);
    frames.moves[s] = bakeFor(s, v.def, v.geo, bal);
  }
  return { moves, frames };
}

export function makeTestFighter(id = 'dummy', overrides: Partial<Record<Slot, MoveSrc | null>> = {}, bal: BalanceParams = BAL_0): CompiledFighter {
  const { moves, frames } = makeTestPack(overrides, bal, DUMMY_MOVES);
  return { id, moves: compileMoves(moves.moves, frames.moves) };
}
