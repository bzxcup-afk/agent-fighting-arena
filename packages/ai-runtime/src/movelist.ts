import { RULES } from '@arena/sim';
import { frameAdvantage, type CompiledFighter, type CompiledMove, type Slot } from '@arena/spec';
import type { ButtonName, FighterInfo, GameInfo, MoveInfo } from './types';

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

export function moveInfo(m: CompiledMove): MoveInfo {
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
    projectile: m.block === 'projectile' ? { speed: m.projectile.speed, radius: m.projectile.radius, lifetime: m.projectile.lifetime } : null,
    counterWindow: m.block === 'counter' ? [m.counter.from, m.counter.to] : null,
    grabRange: m.block === 'command_grab' ? m.grab.range : 0,
    teleport: m.block === 'teleport' ? { ...m.teleport } : null,
    buff: m.block === 'buff' ? { ...m.buff } : null,
    input: { dir: SLOT_INPUT[m.slot].dir, buttons: [...SLOT_INPUT[m.slot].buttons] },
  };
}

export function fighterInfo(f: CompiledFighter): FighterInfo {
  const moves: FighterInfo['moves'] = {};
  for (const [slot, m] of Object.entries(f.moves) as [Slot, CompiledMove][]) moves[slot] = moveInfo(m);
  return { id: f.id, moves };
}

export const gameInfo = (self: CompiledFighter, opponent: CompiledFighter, side: 0 | 1, delay: number): GameInfo => ({
  side, delay, self: fighterInfo(self), opponent: fighterInfo(opponent),
  rules: JSON.parse(JSON.stringify(RULES)) as Record<string, unknown>,
});
