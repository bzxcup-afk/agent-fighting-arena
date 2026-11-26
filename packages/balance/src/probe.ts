import { mixSeed } from '@arena/ai-runtime';
import { planPairs, runJobs, type BatchEntrant, type MatchSummary } from '@arena/harness';
import { BALANCES, type BalanceParams } from '@arena/spec';
import { ARCHETYPES, maxOut } from './archetypes';
import { attribute, evaluate, fighterOf, fitBudget, randomGenome, type Genome, type KnobGroup } from './genome';

export interface Candidate { id: string; group: KnobGroup; genome: Genome; cost: number; level?: number }
export interface PairResult { candidate: string; group: KnobGroup; sparring: string; style: string; games: number; score: number; winRate: number }
/** 一个候选（只交一份 AI）对全部陪练的胜率汇总；mean 为各陪练胜率的等权平均 */
export interface Outlier { candidate: string; group: KnobGroup; style: string; cost: number; mean: number; rates: { sparring: string; winRate: number; games: number }[] }
export interface ProbeReport {
  balance: string; threshold: number; candidates: Candidate[]; best: PairResult[]; dominant: PairResult[];
  maxWinRate: number; matches: number; errors: number;
  mode: 'single' | 'per-pair';
  averages: { candidate: string; style: string; games: number; average: number }[];
  maxAverage: number;
  /** 离群阈值：同一份 AI 对全部陪练的平均胜率超过它即为离群（发布门槛） */
  outlierThreshold: number;
  outliers: Outlier[];
  maxMean: number;
}

export function candidates(bal: BalanceParams, o: { randomCount: number; seed: number; archetypes?: string[] }): Candidate[] {
  const out: Candidate[] = [];
  for (const a of ARCHETYPES) {
    if (o.archetypes && !o.archetypes.includes(a.name)) continue;
    const r = maxOut(a, bal);
    if (r) out.push({ id: `arch-${a.name}`, group: a.group, genome: r.genome, cost: evaluate(r.genome, bal).report.total, level: r.level });
  }
  for (let i = 0; i < o.randomCount; i++) {
    const g = fitBudget(randomGenome(mixSeed(o.seed, 1000 + i), bal), bal);
    if (g) out.push({ id: `rand-${i}`, group: attribute(g, bal), genome: g, cost: evaluate(g, bal).report.total });
  }
  return out;
}

export function scoreFor(results: MatchSummary[], key: string, opponent: string): { games: number; score: number } {
  let games = 0;
  let score = 0;
  for (const r of results) {
    if (r.error) continue;
    const side = r.p1 === key && r.p2 === opponent ? 0 : r.p2 === key && r.p1 === opponent ? 1 : -1;
    if (side < 0) continue;
    games++;
    score += r.winner === null ? 0.5 : r.winner === side ? 1 : 0;
  }
  return { games, score };
}

/** 每个候选对全部陪练的等权平均胜率，按平均降序（场次为 0 的陪练按 0 计入） */
export function candidateMeans(best: PairResult[], cands: Candidate[], mode: 'single' | 'per-pair'): Outlier[] {
  const out: Outlier[] = [];
  for (const c of cands) {
    const rs = best.filter(b => b.candidate === c.id);
    if (!rs.length) continue;
    out.push({
      candidate: c.id, group: c.group, cost: c.cost,
      style: mode === 'single' ? rs[0]!.style : '逐对',
      mean: rs.reduce((a, r) => a + r.winRate, 0) / rs.length,
      rates: rs.map(r => ({ sparring: r.sparring, winRate: r.winRate, games: r.games })),
    });
  }
  return out.sort((x, y) => y.mean - x.mean);
}

/** 离群候选：平均胜率严格大于阈值 */
export function outliersOf(best: PairResult[], cands: Candidate[], threshold: number, mode: 'single' | 'per-pair'): Outlier[] {
  return candidateMeans(best, cands, mode).filter(m => m.mean > threshold);
}

export async function probe(o: {
  bal: BalanceParams; sparring: BatchEntrant[]; styles: string[]; startXs: number[];
  screenRepeats: number; confirmRepeats: number; threshold: number; confirmAbove: number;
  randomCount: number; seed: number; workers: number; archetypes?: string[]; outDir?: string;
  mode?: 'single' | 'per-pair';
  outlierThreshold?: number;
}): Promise<ProbeReport> {
  const cands = candidates(o.bal, { randomCount: o.randomCount, seed: o.seed, archetypes: o.archetypes });
  const entrant = (c: Candidate, style: string): BatchEntrant =>
    ({ key: `${c.id}@${style}`, dir: '', brain: `generic:${style}`, inline: { fighter: fighterOf(c.id, c.genome, o.bal) } });

  // 粗筛
  const screenPairs: [BatchEntrant, BatchEntrant][] = [];
  for (const c of cands) for (const st of o.styles) for (const sp of o.sparring) screenPairs.push([entrant(c, st), sp]);
  // 已注册的版本按该版本加载陪练；校准中的临时参数（未注册）按当前生效版本加载
  const balance = o.bal.version in BALANCES ? o.bal.version : undefined;
  const screenJobs = planPairs(screenPairs, { startXs: o.startXs, repeats: o.screenRepeats, seed: o.seed, balance });
  const screen = await runJobs(screenJobs, { workers: o.workers });

  const mode = o.mode ?? 'single';
  const rowsFor = (c: Candidate, st: string): PairResult[] => o.sparring.map(sp => {
    const { games, score } = scoreFor(screen, `${c.id}@${st}`, sp.key);
    return { candidate: c.id, group: c.group, sparring: sp.key, style: st, games, score, winRate: games ? score / games : 0 };
  });
  const rate = (rs: PairResult[]) => rs.reduce((a, r) => a + r.score, 0) / Math.max(1, rs.reduce((a, r) => a + r.games, 0));
  const best: PairResult[] = [];
  for (const c of cands) {
    if (mode === 'per-pair') {
      // 逐对挑风格（旧口径，只作对比）
      for (const sp of o.sparring) {
        let pick: PairResult | null = null;
        for (const st of o.styles) {
          const r = rowsFor(c, st).find(x => x.sparring === sp.key)!;
          if (!pick || r.winRate > pick.winRate) pick = r;
        }
        best.push(pick!);
      }
    } else {
      // 参赛者只交一份 AI：挑对全部陪练合计得分率最高的一种风格（并列取 styles 里靠前的）
      let pick: PairResult[] | null = null;
      for (const st of o.styles) {
        const rs = rowsFor(c, st);
        if (!pick || rate(rs) > rate(pick)) pick = rs;
      }
      best.push(...pick!);
    }
  }

  // 复核
  const toConfirm = best.filter(b => b.winRate > o.confirmAbove);
  const confirmPairs = toConfirm.map(b => [entrant(cands.find(c => c.id === b.candidate)!, b.style), o.sparring.find(s => s.key === b.sparring)!] as [BatchEntrant, BatchEntrant]);
  const confirmJobs = planPairs(confirmPairs, { startXs: o.startXs, repeats: o.confirmRepeats, seed: mixSeed(o.seed, 77), indexBase: screenJobs.length, balance });
  const confirm = confirmJobs.length ? await runJobs(confirmJobs, { workers: o.workers }) : [];
  for (const b of toConfirm) {
    const extra = scoreFor(confirm, `${b.candidate}@${b.style}`, b.sparring);
    b.games += extra.games;
    b.score += extra.score;
    b.winRate = b.games ? b.score / b.games : 0;
  }

  const all = [...screen, ...confirm];
  const dominant = best.filter(b => b.winRate > o.threshold).sort((x, y) => y.winRate - x.winRate);
  const averages = cands.map(c => {
    const rs = best.filter(b => b.candidate === c.id);
    const games = rs.reduce((a, r) => a + r.games, 0);
    return { candidate: c.id, style: rs[0]!.style, games, average: games ? rs.reduce((a, r) => a + r.score, 0) / games : 0 };
  });
  const outlierThreshold = o.outlierThreshold ?? 0.85;
  const means = candidateMeans(best, cands, mode);
  return {
    outlierThreshold, outliers: means.filter(m => m.mean > outlierThreshold), maxMean: means[0]?.mean ?? 0,
    mode, averages, maxAverage: Math.max(0, ...averages.map(a => a.average)),
    balance: o.bal.version, threshold: o.threshold, candidates: cands, best, dominant,
    maxWinRate: Math.max(0, ...best.map(b => b.winRate)), matches: all.length, errors: all.filter(r => r.error).length,
  };
}
