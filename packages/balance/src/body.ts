// packages/balance/src/body.ts
import { mixSeed } from '@arena/ai-runtime';
import { planPairs, runJobs, type BatchEntrant } from '@arena/harness';
import { compileMoves, slotClass, toBody, type BalanceParams, type Body, type CompiledFighter, type Slot, bodyStats } from '@arena/spec';
import { evaluate, packOf, randomGenome, type Genome } from './genome';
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
/** 合成几何按体型缩放（与 bake 的缩放骨架一致）：低位招（y < 600，腿脚）按腿长；高位招按手臂，且随腿长抬高上身 */
export function scaleGenome(g: Genome, b: Body): Genome {
  const out = structuredClone(g);
  const lift = Math.trunc((850 * (b.leg - 1000)) / 1000);
  const hiY = (y: number) => t(y + lift, b.height);
  for (const src of Object.values(out)) {
    if (!src) continue;
    const low = src.geo.y < 600;
    const k = t(b.height, low ? b.leg : b.arm);
    src.geo.reach = t(src.geo.reach, k);
    src.geo.y = low ? t(t(src.geo.y, b.leg), b.height) : hiY(src.geo.y);
    if (src.geo.spawn) src.geo.spawn = { x: t(src.geo.spawn.x, k), y: hiY(src.geo.spawn.y) };
  }
  return out;
}

const CAP = (bal: BalanceParams, s: string) => bal.limits.maxDamage[slotClass(s as Slot)];
const withDamage = (g: Genome, base: Genome, k: number, bal: BalanceParams): Genome => {
  const out = structuredClone(g);
  for (const [s, src] of Object.entries(out)) if (src && base[s as Slot]!.def.damage > 0) src.def.damage = Math.min(CAP(bal, s), Math.max(10, Math.round((base[s as Slot]!.def.damage * k) / 1000)));
  return out;
};

/**
 * 把招式伤害按同一比例放大或缩小，直到刚好不超预算（参赛模型都会把预算用满）。
 * 这样体型的扣点 / 返点才会变成实打实的伤害差；否则随机角色大多用不满预算，体型成本根本不起作用。
 * 比例 k（千分）二分查找；k 越大伤害越高、成本越高（最小帧数也随伤害增长）。
 */
export function fillToBudget(g: Genome, bal: BalanceParams, body: Body): Genome | null {
  const ok = (k: number) => evaluate(withDamage(g, g, k, bal), bal, body).report.ok;
  let lo = 100, hi = 40000; // 低伤害招（最低 10）要放大很多倍才碰到上限
  if (!ok(lo)) return null;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ok(mid)) lo = mid; else hi = mid; }
  return withDamage(g, g, lo, bal);
}

/** 先按体型放大几何，再把伤害压满预算（含体型扣点 / 返点） */
function fighterWith(id: string, g: Genome, body: Body, bal: BalanceParams): CompiledFighter | null {
  const fit = fillToBudget(g, bal, body);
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
