import { DEFAULT_RULES, fighterForRules, isV6, isV9, isV91, physicsOf, R06, R091, RULES, tuningOf, type Physics, type RulesId } from '@arena/sim';
import { bodyStats, frameAdvantage, STANDARD_BODY, type BodyStats, type CompiledFighter, type CompiledMove, type Slot } from '@arena/spec';
import type { ButtonName, FighterInfo, GameInfo, JumpArc, MoveInfo, ProjectileEvade, ZoneFrame } from './types';

export const SLOT_INPUT: Record<Slot, { dir: number; buttons: ButtonName[] }> = {
  '5L': { dir: 5, buttons: ['L'] },
  '5H': { dir: 5, buttons: ['H'] },
  '2L': { dir: 2, buttons: ['L'] },
  'j.H': { dir: 5, buttons: ['H'] },
  '5SP': { dir: 5, buttons: ['SP'] },
  '6SP': { dir: 6, buttons: ['SP'] },
  '2SP': { dir: 2, buttons: ['SP'] },
  super: { dir: 5, buttons: ['SP', 'H'] },
};

/** 同模拟器逐帧积分，落地一帧不计入离地轨迹。 */
export function jumpArc(vy: number, hurt: JumpArc['hurt'], P: Pick<Physics, 'gravity' | 'jumpVx'> = physicsOf(DEFAULT_RULES)): JumpArc {
  const air: JumpArc['air'] = [];
  let y = 0;
  let dx = 0;
  let peak = 0;
  while (y + vy > 0) {
    y += vy;
    vy -= P.gravity;
    dx += P.jumpVx;
    air.push({ dx, y });
    peak = Math.max(peak, y);
  }
  return { prejump: RULES.prejump, air, peak, hurt: { ...hurt } };
}

/** 模拟器的 share 分段累加后，等于位移总量乘已到达的份数再取整，判定前含当帧。 */
const moved = (total: number, n: number, done: number): number =>
  Math.trunc(total * Math.min(n, Math.max(0, done)) / n);

export function zoneOf(m: CompiledMove): ZoneFrame[] {
  if (m.block === 'projectile' || !m.hit.some(cs => cs.length)) return [];
  return m.hit.map((cs, k) => {
    const frame = m.startup + 1 + k;
    const rise = m.block === 'anti_air' ? moved(m.antiAir.rise, m.active, k + 1) : 0;
    const dx = m.block === 'rush' ? moved(m.rush.distance, m.rush.toFrame - m.rush.fromFrame + 1, frame - m.rush.fromFrame + 1) : 0;
    return { frame, circles: cs.map(c => ({ x: c.x + dx, y: c.y + rise, r: c.r })) };
  });
}

interface JumpPeaks { hop: number | null; jump: number }

export function evadeOf(m: CompiledMove, vs: BodyStats, peaks: JumpPeaks): ProjectileEvade | null {
  if (m.block !== 'projectile' || !m.spawn) return null;
  const bottom = m.spawn.y - m.projectile.radius;
  const top = m.spawn.y + m.projectile.radius;
  // 圆和受击框仅相切时也算命中。
  return {
    hitsStanding: top >= 0 && bottom <= vs.hurt.stand.h,
    crouch: top < 0 || bottom > vs.hurt.crouch.h,
    hop: peaks.hop !== null && peaks.hop > top,
    jump: peaks.jump > top,
  };
}

interface Vs { stats: BodyStats; peaks: JumpPeaks }

export function moveInfo(m: CompiledMove, vs?: Vs): MoveInfo {
  const circles = m.hit.flat();
  let reachY: [number, number] | null = circles.length
    ? [Math.min(...circles.map(c => c.y - c.r)), Math.max(...circles.map(c => c.y + c.r))]
    : null;
  if (m.block === 'projectile' && m.spawn) reachY = [m.spawn.y - m.projectile.radius, m.spawn.y + m.projectile.radius];
  return {
    slot: m.slot, block: m.block,
    startup: m.startup, active: m.active, recovery: m.recovery, total: m.startup + m.active + m.recovery,
    damage: m.damage, guard: m.guard, knockdown: m.knockdown,
    reach: m.lEff, reachY,
    onHit: frameAdvantage(m.hitstun, m),
    onBlock: frameAdvantage(m.blockstun, m),
    meterCost: m.slot === 'super' ? RULES.meter.max : 0,
    invuln: m.invuln ? { ...m.invuln } : null,
    cancel: [...(m.cancel ?? [])],
    travel: m.block === 'rush' ? m.rush.distance : 0,
    rise: m.block === 'anti_air' ? m.antiAir.rise : 0,
    projectile: m.block === 'projectile'
      ? { speed: m.projectile.speed, radius: m.projectile.radius, lifetime: m.projectile.lifetime, y: m.spawn?.y ?? 0, frame: m.spawn?.frame ?? null, evade: vs ? evadeOf(m, vs.stats, vs.peaks) : null }
      : null,
    zone: zoneOf(m),
    counterWindow: m.block === 'counter' ? [m.counter.from, m.counter.to] : null,
    grabRange: m.block === 'command_grab' ? m.grab.range : 0,
    teleport: m.block === 'teleport' ? { ...m.teleport } : null,
    buff: m.block === 'buff' ? { ...m.buff } : null,
    input: { dir: SLOT_INPUT[m.slot].dir, buttons: [...SLOT_INPUT[m.slot].buttons] },
  };
}

export function fighterInfo(f: CompiledFighter, vs?: Vs): FighterInfo {
  const moves: FighterInfo['moves'] = {};
  for (const [slot, m] of Object.entries(f.moves) as [Slot, CompiledMove][]) moves[slot] = moveInfo(m, vs);
  return { id: f.id, moves };
}

const statsFor = (f: CompiledFighter): BodyStats => f.stats ?? bodyStats(f.body ?? STANDARD_BODY);

export function gameInfo(selfIn: CompiledFighter, opponentIn: CompiledFighter, side: 0 | 1, delay: number, rules: RulesId = DEFAULT_RULES): GameInfo {
  const self = fighterForRules(selfIn, rules);
  const opponent = fighterForRules(opponentIn, rules);
  const P = physicsOf(rules);
  const v6 = isV6({ rules });
  const selfStats = statsFor(self);
  const hurt = selfStats.hurt.air;
  const jump = jumpArc(P.jumpVy, hurt, P);
  const hop = v6 ? jumpArc(P.hopVy, hurt, P) : null;
  // 体型影响受击框，跳跃速度和脚底最高点两边相同。
  const peaks = { hop: hop?.peak ?? null, jump: jump.peak };
  const T = tuningOf(rules);
  const R = JSON.parse(JSON.stringify(RULES)) as Record<string, unknown> & { counter: Record<string, number> };
  R.chipPct = T.chip.specialPct;
  R.counter.damagePct = T.counterPct;
  return {
    side, delay,
    self: fighterInfo(self, { stats: statsFor(opponent), peaks }),
    opponent: fighterInfo(opponent, { stats: selfStats, peaks }),
    rules: {
      ...R, gravity: P.gravity, jumpVy: P.jumpVy, jumpVx: P.jumpVx, launchVy: P.launchVy, juggleVy: P.juggleVy,
      ...(isV9({ rules }) ? { tuning: JSON.parse(JSON.stringify(T)) as unknown } : {}),
    },
    rulesVersion: rules,
    jumps: { jump, hop },
    defense: v6
      ? { knockdown: { ...R06.knockdown }, rise: R06.rise, roll: { ...R06.roll }, pushblock: { ...T.pushblock }, throwSlide: { ...R06.throwSlide }, buffer: RULES.buffer, ...(isV91({ rules }) ? { wakeGuard: R091.wakeGuard } : {}) }
      : null,
  };
}
