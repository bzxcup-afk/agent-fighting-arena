// packages/balance/src/body.ts
import { mixSeed } from '@arena/ai-runtime';
import { planPairs, runJobs, type BatchEntrant } from '@arena/harness';
import { compileMoves, toBody, type BalanceParams, type Body, type CompiledFighter, bodyStats } from '@arena/spec';
import { fitBudget, packOf, randomGenome, type Genome } from './genome';
import { scoreFor } from './probe';

const K = [850, 1200] as const;
export const BODY_CASES: { id: string; body: Body }[] = (() => {
  const id = (b: Body) => `h${b.height}-a${b.arm}-l${b.leg}`;
  const out: Body[] = [
    toBody({ height: 0.85 }), toBody({ height: 1.2 }), toBody({ arm: 0.85 }), toBody({ arm: 1.15 }), toBody({ leg: 0.85 }), toBody({ leg: 1.15 }),
  ];
  for (const h of K) for (const a of [850, 1150]) for (const l of [850, 1150]) out.push({ height: h, arm: a, leg: l, wings: false, tail: false });
  return out.map(body => ({ id: id(body), body }));
})();

const t = (v: number, k: number) => Math.trunc((v * k) / 1000);
export function scaleGenome(g: Genome, b: Body): Genome {
  const out = structuredClone(g);
  for (const src of Object.values(out)) {
    if (!src) continue;
    const limb = src.geo.y < 600 ? b.leg : b.arm;
    const k = t(b.height, limb);
    src.geo.reach = t(src.geo.reach, k);
    src.geo.y = t(src.geo.y, b.height);
    if (src.geo.spawn) src.geo.spawn = { x: t(src.geo.spawn.x, k), y: t(src.geo.spawn.y, b.height) };
  }
  return out;
}

/** 先按体型放大几何，再在 bal 下（含体型成本）压进预算 */
function fighterWith(id: string, g: Genome, body: Body, bal: BalanceParams): CompiledFighter | null {
  const fit = fitBudget(g, bal, body);
  if (!fit) return null;
  const { moves, frames } = packOf(fit, bal);
  return { id, moves: compileMoves(moves.moves, frames.moves), body, stats: bodyStats(body) };
}

export async function bodyProbe(o: { bal: BalanceParams; count: number; seed: number; workers: number; startXs: number[]; repeats: number; cases?: typeof BODY_CASES; onProgress?: (done: number, total: number) => void }) {
  const cases = o.cases ?? BODY_CASES;
  const pairs: [BatchEntrant, BatchEntrant][] = [];
  const meta: { caseId: string; a: string; b: string }[] = [];
  for (let i = 0; i < o.count; i++) {
    const g = randomGenome(mixSeed(o.seed, 2000 + i), o.bal);
    const std = fighterWith(`g${i}-std`, g, toBody(undefined), o.bal);
    if (!std) continue;
    for (const c of cases) {
      const big = fighterWith(`g${i}-${c.id}`, scaleGenome(g, c.body), c.body, o.bal);
      if (!big) continue;
      const e = (f: CompiledFighter): BatchEntrant => ({ key: f.id, dir: '', brain: 'generic:balanced', inline: { fighter: f } });
      pairs.push([e(big), e(std)]);
      meta.push({ caseId: c.id, a: big.id, b: std.id });
    }
  }
  const jobs = planPairs(pairs, { startXs: o.startXs, repeats: o.repeats, seed: o.seed, balance: o.bal.version });
  const res = await runJobs(jobs, { workers: o.workers, ...(o.onProgress ? { onProgress: o.onProgress } : {}) });
  return cases.map(c => {
    const eligible = meta.filter(m => m.caseId === c.id);
    const ms = eligible.map(m => scoreFor(res, m.a, m.b)).filter(s => s.games > 0);
    return { id: c.id, body: c.body, eligible: eligible.length, planned: eligible.length * o.startXs.length * o.repeats * 2, games: ms.reduce((a, s) => a + s.games, 0), mean: ms.reduce((a, s) => a + s.score / s.games, 0) / Math.max(1, ms.length) };
  });
}
