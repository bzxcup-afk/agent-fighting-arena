import { isStandardBody, STANDARD_BODY, type Body } from '@arena/spec';
import { mixSeed } from '@arena/ai-runtime';
import {
  compileMoves, isNormal, SPECIAL_SLOTS, validateFighter,
  type BalanceParams, type CompiledFighter, type FramesFile, type MovesFile, type Slot, type ValidationReport,
} from '@arena/spec';
import { bakeFor, type MoveSrc } from '@arena/spec/testing';
import { antiAir, buff, cgrab, counter, normals, projectile, rush, strike, teleport } from './templates';

export type Genome = Partial<Record<Slot, MoveSrc>>;
export type KnobGroup = 'strikeDamage' | 'reach' | 'advantage' | 'projectile' | 'rush' | 'invuln' | 'counter' | 'grab' | 'teleport' | 'buff' | 'low';

export function packOf(g: Genome, bal: BalanceParams): { moves: MovesFile; frames: FramesFile } {
  const moves: MovesFile = { specVersion: '0.3', moves: {} };
  const frames: FramesFile = { specVersion: '0.3', glbHash: 'synth', moves: {} };
  for (const [s, src] of Object.entries(g) as [Slot, MoveSrc][]) {
    moves.moves[s] = structuredClone(src.def);
    frames.moves[s] = bakeFor(s, src.def, src.geo, bal);
  }
  return { moves, frames };
}

export function evaluate(g: Genome, bal: BalanceParams, body: Body = STANDARD_BODY): { moves: MovesFile; frames: FramesFile; report: ValidationReport } {
  const p = packOf(g, bal);
  const frames = isStandardBody(body) ? p.frames : { ...p.frames, body };
  return { moves: p.moves, frames, report: validateFighter(p.moves, frames, bal) };
}

/** 只有预算超标时，逐步把最贵、伤害 > 10 的招式伤害降 10% */
export function fitBudget(g: Genome, bal: BalanceParams, body: Body = STANDARD_BODY): Genome | null {
  const cur = structuredClone(g);
  for (let i = 0; i < 300; i++) {
    const { report } = evaluate(cur, bal, body);
    if (report.ok) return cur;
    if (!report.errors.every(e => e.path === 'budget')) return null;
    const costly = (Object.entries(report.costs) as [Slot, number][])
      .filter(([s]) => cur[s]!.def.damage > 10)
      .sort((a, b) => b[1] - a[1])[0];
    if (!costly) return null;
    const d = cur[costly[0]]!.def;
    d.damage = Math.max(10, Math.floor(d.damage * 0.9));
  }
  return null;
}

export function fighterOf(id: string, g: Genome, bal: BalanceParams): CompiledFighter {
  const { moves, frames } = packOf(g, bal);
  return { id, moves: compileMoves(moves.moves, frames.moves) };
}

function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => { s = mixSeed(s, 0x9e37); return s / 2 ** 32; };
  return { next, int: (n: number) => Math.floor(next() * n), range: (a: number, b: number) => Math.round(a + next() * (b - a)) };
}

export function randomGenome(seed: number, bal: BalanceParams): Genome {
  const r = rng(seed);
  const g: Genome = normals({ dmg: r.range(25, 70), reach: r.range(500, 1300), cancel: r.next() < 0.5 });
  if (r.next() < 0.3) g['5L'] = strike({ damage: r.range(25, 70), reach: r.range(500, 1300), guard: 'low', active: r.range(2, 5) });
  const specials = [
    () => strike({ damage: r.range(60, 200), reach: r.range(600, 1500), knockdown: (['none', 'soft', 'hard', 'launch'] as const)[r.int(4)], active: r.range(2, 8) }),
    () => projectile({ damage: r.range(40, 150), speed: r.range(30, 150), lifetime: r.range(40, 120), hits: r.range(1, 3), radius: r.range(80, 300) }),
    () => rush({ damage: r.range(60, 180), distance: r.range(600, 3000) }),
    () => antiAir({ damage: r.range(60, 180), invulnKind: r.next() < 0.5 ? 'air' : 'all', rise: r.range(400, 1500) }, bal),
    () => counter({ damage: r.range(60, 180), to: r.range(4, 12) }, bal),
    () => cgrab({ damage: r.range(80, 220), range: r.range(500, 1200) }),
    () => teleport({ anchor: r.next() < 0.5 ? 'self' : 'opponent', offset: r.next() < 0.5 ? r.range(600, 2000) : -r.range(600, 2000) }),
    () => buff({ kind: r.next() < 0.5 ? 'damage' : 'defense', pct: r.range(101, 120), duration: r.range(60, 300) }),
  ];
  for (const s of SPECIAL_SLOTS) if (r.next() < 0.75) g[s] = specials[r.int(specials.length)]!();
  if (r.next() < 0.8) {
    const sup = specials[r.int(3)]!();
    sup.def.damage = Math.min(350, Math.round(sup.def.damage * 1.8));
    g.super = sup;
  }
  return g;
}

const BLOCK_GROUP: Record<string, KnobGroup> = {
  projectile: 'projectile', rush: 'rush', anti_air: 'invuln', counter: 'counter',
  command_grab: 'grab', teleport: 'teleport', buff: 'buff', strike: 'strikeDamage',
};

/** 归因：最贵的非普通技招式的积木；全是普通技时，比较伤害、射程、帧数优势相对模板基线的超出比例 */
export function attribute(g: Genome, bal: BalanceParams): KnobGroup {
  const { report } = evaluate(g, bal);
  const special = (Object.entries(report.costs) as [Slot, number][])
    .filter(([s]) => !isNormal(s))
    .sort((a, b) => b[1] - a[1])[0];
  if (special) return BLOCK_GROUP[g[special[0]]!.def.block] ?? 'strikeDamage';
  const base = normals();
  const n = (['5L', '5H', '2L', 'j.H'] as const).map(s => ({ cur: g[s]!, ref: base[s] }));
  const ratio = (f: (m: MoveSrc) => number) => Math.max(...n.map(x => f(x.cur) / Math.max(1, f(x.ref))));
  const lows = n.filter(x => x.cur.def.guard === 'low').length;
  const scores: [KnobGroup, number][] = [
    ['strikeDamage', ratio(m => m.def.damage)],
    ['reach', ratio(m => m.geo.reach)],
    ['advantage', ratio(m => m.def.blockstun + m.def.hitstun)],
    ['low', lows >= 3 ? 2 : 0],
  ];
  return scores.sort((a, b) => b[1] - a[1])[0]![0];
}
