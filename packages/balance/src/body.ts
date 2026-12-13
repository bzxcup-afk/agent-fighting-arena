// packages/balance/src/body.ts
import { mixSeed, type GenericStyle } from '@arena/ai-runtime';
import { planPairs, runJobs, type BatchEntrant } from '@arena/harness';
import type { RulesId } from '@arena/sim';
import { BODY_PRODUCT, BODY_RANGE, BODY_STEP, compileMoves, slotClass, STANDARD_BODY, toBody, type BalanceParams, type Body, type CompiledFighter, type Slot, bodyStats } from '@arena/spec';
import { evaluate, packOf, randomGenome, type Genome } from './genome';
import { scoreFor } from './probe';

export interface BodyCase { id: string; body: Body; kind: 'single' | 'corner'; band: readonly [number, number] }
const SINGLE_BAND = [0.45, 0.55] as const;
const CORNER_BAND = [0.4, 0.6] as const;
/**
 * 标定用体型：6 个单旋钮极端，加上乘积限制（BODY_PRODUCT）允许区域内的角——
 * 身高取 0.85 / 1.00 / 1.20，手臂、腿各取该身高下允许的最短和最长，去掉与单旋钮重复的。
 */
export const BODY_CASES: BodyCase[] = (() => {
  const id = (b: Body) => `h${b.height}-a${b.arm}-l${b.leg}`;
  const singles: Body[] = [
    ...(['height', 'arm', 'leg'] as const).flatMap(k => BODY_RANGE[k].map(v => toBody({ [k]: v / 1000 }))),
  ];
  const out: BodyCase[] = singles.map(body => ({ id: id(body), body, kind: 'single', band: SINGLE_BAND }));
  const seen = new Set([...out.map(c => c.id), id(STANDARD_BODY)]);
  const limbRange = (h: number, [lo, hi]: readonly [number, number]): [number, number] => [
    Math.max(lo, Math.ceil((BODY_PRODUCT[0] * 1000) / h / BODY_STEP) * BODY_STEP),
    Math.min(hi, Math.floor((BODY_PRODUCT[1] * 1000) / h / BODY_STEP) * BODY_STEP),
  ];
  for (const h of [BODY_RANGE.height[0], 1000, BODY_RANGE.height[1]]) {
    const ar = limbRange(h, BODY_RANGE.arm), lr = limbRange(h, BODY_RANGE.leg);
    for (const a of ar) for (const l of lr) {
      const body: Body = { height: h, arm: a, leg: l, wings: false, tail: false };
      if (seen.has(id(body))) continue;
      seen.add(id(body));
      out.push({ id: id(body), body, kind: 'corner', band: CORNER_BAND });
    }
  }
  return out;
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

/** 打击招的硬直（命中 / 被防）按比例放大，上限与 Schema 一致；非打击积木的硬直固定为 1，不动 */
const STUN_CAP = { hitstun: 60, blockstun: 40 } as const;
const withStun = (g: Genome, k: number): Genome => {
  const out = structuredClone(g);
  for (const src of Object.values(out)) {
    if (!src) continue;
    for (const f of ['hitstun', 'blockstun'] as const) if (src.def[f] > 1) src.def[f] = Math.min(STUN_CAP[f], Math.max(1, Math.round((src.def[f] * k) / 1000)));
  }
  return out;
};

/** 在 [lo, hi) 里找使 ok 成立的最大 k（假定单调）；lo 本身不成立时返回 null */
function maxK(ok: (k: number) => boolean, lo: number, hi: number): number | null {
  if (!ok(lo)) return null;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ok(mid)) lo = mid; else hi = mid; }
  return lo;
}

/**
 * 把预算用满（参赛模型都会这样做：p2-first 的锚点用到预算的 79%–96%，伤害没有一个到顶）。
 * 不用满时体型的扣点 / 返点根本不起作用。分两步：
 * 1. 所有招式伤害按同一比例放大或缩小（k 千分，二分查找）；
 * 2. 伤害到顶后预算还有剩：再按同一比例放大打击招的硬直（帧优势），直到刚好不超预算。
 */
export function fillToBudget(g: Genome, bal: BalanceParams, body: Body): Genome | null {
  const k1 = maxK(k => evaluate(withDamage(g, g, k, bal), bal, body).report.ok, 100, 40000); // 低伤害招（最低 10）要放大很多倍才碰到上限
  if (k1 === null) return null;
  const dmg = withDamage(g, g, k1, bal);
  const k2 = maxK(k => evaluate(withStun(dmg, k), bal, body).report.ok, 1000, 20000);
  return k2 === null ? dmg : withStun(dmg, k2);
}

/** 先按体型放大几何，再把伤害压满预算（含体型扣点 / 返点） */
function fighterWith(id: string, g: Genome, body: Body, bal: BalanceParams): CompiledFighter | null {
  const fit = fillToBudget(g, bal, body);
  if (!fit) return null;
  const { moves, frames } = packOf(fit, bal);
  return { id, moves: compileMoves(moves.moves, frames.moves), body, stats: bodyStats(body) };
}

/** 字符串的 FNV-1a 32 位哈希（只用来派生稳定的种子） */
const strHash = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h; };

type BodyPlanOpts = { bal: BalanceParams; count: number; seed: number; startXs: number[]; repeats: number; cases?: BodyCase[]; rules?: RulesId; style?: GenericStyle };
/**
 * 规划成对对局。每对孪生的对局种子只由（基因序号、体型 id）决定：
 * 加减别的体型不会改变这一档的随机性（否则同样的系数换一组体型就会得到不同结果）。
 */
export function planBodyJobs(o: BodyPlanOpts) {
  const cases = o.cases ?? BODY_CASES;
  const jobs: ReturnType<typeof planPairs> = [];
  const meta: { caseId: string; a: string; b: string }[] = [];
  const e = (f: CompiledFighter): BatchEntrant => ({ key: f.id, dir: '', brain: `generic:${o.style ?? 'balanced'}`, inline: { fighter: f } });
  for (let i = 0; i < o.count; i++) {
    const g = randomGenome(mixSeed(o.seed, 2000 + i), o.bal);
    const std = fighterWith(`g${i}-std`, g, toBody(undefined), o.bal);
    if (!std) continue;
    for (const c of cases) {
      const big = fighterWith(`g${i}-${c.id}`, scaleGenome(g, c.body), c.body, o.bal);
      if (!big) continue;
      // planPairs 把序号混进每场的种子：先从 0 开始规划（种子只看这对孪生），再改写全局序号
      const base = jobs.length;
      jobs.push(...planPairs([[e(big), e(std)]], {
        startXs: o.startXs, repeats: o.repeats, seed: mixSeed(o.seed, strHash(`${i}:${c.id}`)), balance: o.bal.version,
        ...(o.rules ? { rules: o.rules } : {}),
      }).map(j => ({ ...j, index: base + j.index })));
      meta.push({ caseId: c.id, a: big.id, b: std.id });
    }
  }
  return { cases, jobs, meta };
}

export async function bodyProbe(o: BodyPlanOpts & { workers: number; onProgress?: (done: number, total: number) => void }) {
  const { cases, jobs, meta } = planBodyJobs(o);
  const res = await runJobs(jobs, { workers: o.workers, ...(o.onProgress ? { onProgress: o.onProgress } : {}) });
  return cases.map(c => {
    const eligible = meta.filter(m => m.caseId === c.id);
    const ms = eligible.map(m => scoreFor(res, m.a, m.b)).filter(s => s.games > 0);
    return { id: c.id, body: c.body, kind: c.kind, band: c.band, eligible: eligible.length, planned: eligible.length * o.startXs.length * o.repeats * 2, games: ms.reduce((a, s) => a + s.games, 0), mean: ms.reduce((a, s) => a + s.score / s.games, 0) / Math.max(1, ms.length) };
  });
}
