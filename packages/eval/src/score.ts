import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MatchSummary } from '@arena/harness';
import type { AttemptRow } from './campaign';
import type { CampaignConfig } from './campaign-config';
import type { Work } from './tournament';

/** mulberry32：与 ai-runtime 沙箱里的随机数算法相同，保证置信区间可复现 */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 一场对局里某个作品的得分：胜 1、平 0.5、负 0 */
const pointsFor = (r: MatchSummary, key: string): number => (r.winner === null ? 0.5 : (r.winner === 0 ? r.p1 : r.p2) === key ? 1 : 0);
const rateOf = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** 每个作品的逐场得分（出错场不计） */
function pointsByWork(works: Work[], results: MatchSummary[]): Map<string, { all: number[]; cross: number[] }> {
  const byKey = new Map(works.map(w => [w.key, w]));
  const m = new Map(works.map(w => [w.key, { all: [] as number[], cross: [] as number[] }]));
  for (const r of results) {
    if (r.error !== null) continue;
    for (const [self, opp] of [[r.p1, r.p2], [r.p2, r.p1]] as const) {
      const e = m.get(self);
      if (!e) continue;
      const p = pointsFor(r, self);
      e.all.push(p);
      const a = byKey.get(self)!, b = byKey.get(opp);
      if (a.contestant && b?.contestant && a.contestant !== b.contestant) e.cross.push(p);
    }
  }
  return m;
}

export interface WorkScore { key: string; played: number; score: number; rate: number; vsCrossModel: { played: number; rate: number } }

export function workScores(works: Work[], results: MatchSummary[]): WorkScore[] {
  const m = pointsByWork(works, results);
  return works.map(w => {
    const { all, cross } = m.get(w.key)!;
    return { key: w.key, played: all.length, score: all.reduce((a, b) => a + b, 0), rate: rateOf(all), vsCrossModel: { played: cross.length, rate: rateOf(cross) } };
  });
}

export interface ModelScore { contestant: string; works: number; mean: number | null; ci: [number, number] | null; crossModelMean: number | null }

const quantile = (sorted: number[], q: number) => {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
};

/**
 * 按参赛配置聚合：主分 = 它的（有对局的）作品得分率的平均。
 * 95% 区间用以作品为单位的两层自助法：每次重抽该模型的作品，再对每个抽到的作品重抽它的对局；
 * 对局不当独立样本，所以多打重复场次不会把区间算窄（spec §8.3"同一输入的重复回放不算新样本"）。
 * `contestants` 给出时按它列出（包括一件作品都没报上的参赛配置），否则按作品里出现的顺序。
 */
export function modelScores(works: Work[], results: MatchSummary[], o: { iterations: number; seed: number; contestants?: string[] }): ModelScore[] {
  const m = pointsByWork(works, results);
  const ids = o.contestants ?? [...new Set(works.flatMap(w => (w.contestant ? [w.contestant] : [])))];
  const rnd = seededRandom(o.seed);
  const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!;
  return ids.map(contestant => {
    const mine = works.filter(w => w.contestant === contestant).map(w => m.get(w.key)!).filter(p => p.all.length > 0);
    if (!mine.length) return { contestant, works: 0, mean: null, ci: null, crossModelMean: null };
    const mean = rateOf(mine.map(p => rateOf(p.all)));
    const samples: number[] = [];
    for (let i = 0; i < o.iterations; i++) {
      let sum = 0;
      for (let j = 0; j < mine.length; j++) {
        const games = pick(mine).all;
        let s = 0;
        for (let k = 0; k < games.length; k++) s += pick(games);
        sum += s / games.length;
      }
      samples.push(sum / mine.length);
    }
    samples.sort((a, b) => a - b);
    const cross = mine.filter(p => p.cross.length > 0);
    return { contestant, works: mine.length, mean, ci: [quantile(samples, 0.025), quantile(samples, 0.975)], crossModelMean: cross.length ? rateOf(cross.map(p => rateOf(p.cross))) : null };
  });
}

/** 用户填写的价目表：按模型给出每百万输入 / 输出 token 的美元价 */
export type Pricing = Record<string, { inputPerM: number; outputPerM: number }>;

export interface SubScore {
  contestant: string; attempts: number; submitted: number; validRate: number; outcomes: Record<string, number>;
  defaultBodyRate: number | null; failedBuilds: number; tokens: { input: number; output: number }; costUsd: number | null; tuningGain: number | null;
}

const readJson = <T>(f: string): T | null => (existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as T) : null);

function failedBuildsIn(ws: string): number {
  const f = join(ws, '.arena', 'log.jsonl');
  if (!existsSync(f)) return 0;
  return readFileSync(f, 'utf8').split('\n').filter(Boolean)
    .map(l => JSON.parse(l) as { tool?: string; result?: string })
    .filter(e => e.tool === 'arena_build' && e.result === 'fail').length;
}

/** 对练记录按编号（即时间）排序，前 5 场与后 5 场的胜率之差；不足 10 场为 null */
function tuningGainIn(ws: string): number | null {
  const dir = join(ws, 'runs');
  if (!existsSync(dir)) return null;
  const games = readdirSync(dir).filter(f => /^spar-\d+-.+\.json$/.test(f)).sort().map(f => {
    const index = Number(f.slice(5, 8)) - 1;
    const rec = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { result: { winner: 0 | 1 | null } };
    return rec.result.winner === index % 2 ? 1 : 0;
  });
  if (games.length < 10) return null;
  return rateOf(games.slice(-5)) - rateOf(games.slice(0, 5));
}

/** 分项分：有效报名率、结局分布、默认人偶比例、失败构建、token、成本（只按价目表）、调参增益 */
export function subScores(rows: AttemptRow[], cfg: Pick<CampaignConfig, 'contestants'>, o: { pricing?: Pricing } = {}): SubScore[] {
  return cfg.contestants.map(c => {
    const mine = rows.filter(r => r.contestant === c.id);
    const outcomes: Record<string, number> = {};
    let input = 0, output = 0, failedBuilds = 0, defaultBodies = 0;
    const gains: number[] = [];
    for (const r of mine) {
      outcomes[r.status] = (outcomes[r.status] ?? 0) + 1;
      const a = readJson<{ usage?: { inputTokens: number | null; outputTokens: number | null }; submission?: { defaultBody?: boolean } | null }>(join(r.workspace, '.arena', 'attempt.json'));
      input += a?.usage?.inputTokens ?? 0;
      output += a?.usage?.outputTokens ?? 0;
      if (r.status === 'submitted' && a?.submission?.defaultBody) defaultBodies++;
      failedBuilds += failedBuildsIn(r.workspace);
      const g = tuningGainIn(r.workspace);
      if (g !== null) gains.push(g);
    }
    const submitted = outcomes.submitted ?? 0;
    const price = o.pricing?.[c.model];
    return {
      contestant: c.id, attempts: mine.length, submitted, validRate: mine.length ? submitted / mine.length : 0, outcomes,
      defaultBodyRate: submitted ? defaultBodies / submitted : null, failedBuilds, tokens: { input, output },
      costUsd: price ? (input * price.inputPerM + output * price.outputPerM) / 1e6 : null,
      tuningGain: gains.length ? rateOf(gains) : null,
    };
  });
}
