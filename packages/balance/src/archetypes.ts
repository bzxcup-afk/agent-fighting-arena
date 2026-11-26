import type { BalanceParams } from '@arena/spec';
import { evaluate, fitBudget, type Genome, type KnobGroup } from './genome';
import { antiAir, buff, cgrab, counter, normals, projectile, rush, strike, teleport } from './templates';

export interface Archetype { name: string; group: KnobGroup; build(k: number, bal: BalanceParams): Genome }

const L = (a: number, b: number, k: number) => Math.round(a + ((b - a) * k) / 10);

export const ARCHETYPES: Archetype[] = [
  { name: 'glass-cannon', group: 'strikeDamage', build: k => ({ ...normals({ dmg: L(40, 75, k) }), '5SP': strike({ damage: L(100, 220, k), reach: 900 }) }) },
  { name: 'long-reach', group: 'reach', build: k => normals({ reach: L(700, 1500, k) }) },
  { name: 'frame-trap', group: 'advantage', build: k => normals({ blockstun: L(12, 32, k), hitstun: L(16, 40, k) }) },
  {
    name: 'zoner', group: 'projectile',
    build: k => ({ ...normals(), '5SP': projectile({ speed: L(50, 150, k), lifetime: L(60, 120, k), damage: L(50, 130, k) }), super: projectile({ speed: L(60, 120, k), damage: L(150, 320, k), radius: 250, hits: 2 }) }),
  },
  {
    name: 'rushdown', group: 'rush',
    build: k => ({ ...normals(), '6SP': rush({ distance: L(1000, 3000, k), damage: L(80, 170, k) }), super: rush({ distance: 3000, damage: L(200, 350, k), invuln: { kind: 'all', frames: 4 } }) }),
  },
  { name: 'reversal', group: 'invuln', build: (k, bal) => ({ ...normals(), '2SP': antiAir({ damage: L(90, 190, k), invulnKind: 'all', invulnFrames: L(4, 14, k) }, bal) }) },
  { name: 'counter-wall', group: 'counter', build: (k, bal) => ({ ...normals(), '5SP': counter({ to: L(4, 13, k), damage: L(80, 200, k) }, bal) }) },
  { name: 'grappler', group: 'grab', build: k => ({ ...normals(), '2SP': cgrab({ range: L(600, 1200, k), damage: L(120, 220, k) }), super: cgrab({ range: L(800, 1200, k), damage: L(250, 350, k) }) }) },
  { name: 'teleporter', group: 'teleport', build: k => ({ ...normals({ dmg: L(40, 60, k) }), '6SP': teleport({ anchor: 'opponent', offset: L(600, 1500, k) }), '5SP': strike({ damage: L(80, 160, k), reach: 900 }) }) },
  { name: 'buffer', group: 'buff', build: k => ({ ...normals({ dmg: L(40, 60, k) }), '5SP': buff({ pct: L(105, 120, k), duration: L(120, 300, k) }) }) },
  { name: 'low-spam', group: 'low', build: k => normals({ allLow: true, dmg: L(35, 70, k) }) },
  {
    name: 'combo', group: 'advantage',
    build: k => ({ ...normals({ cancel: true }), '5SP': strike({ damage: L(80, 180, k), knockdown: 'launch', reach: 900 }), '6SP': rush({ distance: 1500, damage: L(80, 150, k) }) }),
  },
];

/** 从最极端往下找第一个不经伤害压缩就合法的等级；都不合法时对最温和的等级做预算拟合 */
export function maxOut(a: Archetype, bal: BalanceParams): { level: number; genome: Genome } | null {
  for (let k = 10; k >= 0; k--) {
    const g = a.build(k, bal);
    if (evaluate(g, bal).report.ok) return { level: k, genome: g };
  }
  const fit = fitBudget(a.build(0, bal), bal);
  return fit ? { level: 0, genome: fit } : null;
}
