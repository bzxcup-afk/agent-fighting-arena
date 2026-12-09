import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { chooseBrain, mixSeed, REACTION_DELAY, type BrainStats } from '@arena/ai-runtime';
import { readGenericBrain } from '@arena/ai-runtime/node';
import type { RulesId } from '@arena/sim';
import type { CompiledFighter } from '@arena/spec';
import { runBrainMatch, type MatchReason } from './match';
import { loadPack, resolveBrain, type FighterPack } from './pack';

/** balance：这件作品按哪个平衡版本校验（冻结对手用冻结时的版本），缺省用对局的 balance */
/** legacy：来源不明的旧作品（命令行直接给目录），按 loadPack 的 legacy 方式加载，不套对局的 balance */
export interface BatchEntrant { key: string; dir: string; brain?: string; balance?: string; legacy?: boolean; inline?: { fighter: CompiledFighter } }
export interface BatchPlan { entrants: BatchEntrant[]; startXs: number[]; repeats: number; seed: number; delay?: number; balance?: string; rules?: RulesId }
export interface MatchJob { index: number; p1: BatchEntrant; p2: BatchEntrant; seed: number; startX: number; delay: number; balance?: string; rules?: RulesId }
export interface MatchSummary {
  index: number; p1: string; p2: string;
  winner: 0 | 1 | null; reason: MatchReason | 'error'; wins: [number, number]; frames: number;
  stats: [BrainStats, BrainStats] | null; error: string | null; replayFile: string | null;
}
export interface Standing { key: string; played: number; wins: number; draws: number; losses: number; errors: number; winRate: number }

export function planBatch(plan: BatchPlan): MatchJob[] {
  const jobs: MatchJob[] = [];
  for (const a of plan.entrants) for (const b of plan.entrants) {
    if (a === b) continue;
    for (const startX of plan.startXs) for (let r = 0; r < plan.repeats; r++) {
      const index = jobs.length;
      jobs.push({ index, p1: a, p2: b, seed: mixSeed(plan.seed, index), startX, delay: plan.delay ?? REACTION_DELAY, balance: plan.balance, rules: plan.rules });
    }
  }
  return jobs;
}

export function planPairs(
  pairs: [BatchEntrant, BatchEntrant][],
  o: { startXs: number[]; repeats: number; seed: number; delay?: number; balance?: string; rules?: RulesId; indexBase?: number },
): MatchJob[] {
  const jobs: MatchJob[] = [];
  let index = o.indexBase ?? 0;
  for (const [x, y] of pairs) for (const [p1, p2] of [[x, y], [y, x]] as const) {
    for (const startX of o.startXs) for (let r = 0; r < o.repeats; r++) {
      jobs.push({ index, p1, p2, seed: mixSeed(o.seed, index), startX, delay: o.delay ?? REACTION_DELAY, balance: o.balance, rules: o.rules });
      index++;
    }
  }
  return jobs;
}

export interface PairScore { a: string; b: string; games: number; scoreA: number }

/** 按无序对聚合（a < b）；scoreA = a 的胜场 + 平局 × 0.5；出错的场次不计 */
export function pairMatrix(results: MatchSummary[]): PairScore[] {
  const m = new Map<string, PairScore>();
  for (const r of results) {
    if (r.error) continue;
    const [a, b] = r.p1 < r.p2 ? [r.p1, r.p2] : [r.p2, r.p1];
    const e = m.get(`${a}|${b}`) ?? { a, b, games: 0, scoreA: 0 };
    e.games++;
    const aSide = r.p1 === a ? 0 : 1;
    e.scoreA += r.winner === null ? 0.5 : r.winner === aSide ? 1 : 0;
    m.set(`${a}|${b}`, e);
  }
  return [...m.values()].sort((x, y) => x.a.localeCompare(y.a) || x.b.localeCompare(y.b));
}

export async function runJob(job: MatchJob, opts: { outDir?: string; cache?: Map<string, FighterPack> } = {}): Promise<MatchSummary> {
  const base = { index: job.index, p1: job.p1.key, p2: job.p2.key };
  try {
    const packOf = (e: BatchEntrant): FighterPack => {
      if (e.inline) {
        const c = chooseBrain(e.brain ?? 'generic', { source: null, strategy: {} }, readGenericBrain());
        return {
          id: e.key, dir: '', fighter: e.inline.fighter, manifest: null, packHash: 'inline',
          brain: { ...c, hash: createHash('sha256').update(c.source).digest('hex') },
        };
      }
      const bal = e.balance ?? job.balance;
      const k = `${e.legacy ? 'legacy:' + (e.balance ?? '') : bal ?? ''}|${e.dir}`;
      const hit = opts.cache?.get(k);
      if (hit) return hit;
      const p = loadPack(e.dir, e.legacy ? { legacy: true, balance: e.balance } : { balance: bal });
      opts.cache?.set(k, p);
      return p;
    };
    const a = packOf(job.p1);
    const b = packOf(job.p2);
    const brainOf = (e: BatchEntrant, p: FighterPack) => (e.inline ? p.brain : resolveBrain(p, e.brain));
    const rec = await runBrainMatch({
      p1: { pack: a, brain: brainOf(job.p1, a) },
      p2: { pack: b, brain: brainOf(job.p2, b) },
      seed: job.seed, startX: job.startX, delay: job.delay, rules: job.rules, balance: job.balance,
    });
    let replayFile: string | null = null;
    if (opts.outDir) {
      mkdirSync(join(opts.outDir, 'matches'), { recursive: true });
      replayFile = join(opts.outDir, 'matches', `${job.index}.json`);
      writeFileSync(replayFile, JSON.stringify({ job, record: rec }));
    }
    return { ...base, winner: rec.result.winner, reason: rec.result.reason, wins: rec.result.wins, frames: rec.result.frames, stats: rec.stats, error: null, replayFile };
  } catch (e) {
    return { ...base, winner: null, reason: 'error', wins: [0, 0], frames: 0, stats: null, error: (e as Error).message, replayFile: null };
  }
}

export function standings(entrants: BatchEntrant[], results: MatchSummary[]): Standing[] {
  const t = new Map(entrants.map(e => [e.key, { key: e.key, played: 0, wins: 0, draws: 0, losses: 0, errors: 0, winRate: 0 }]));
  for (const r of results) {
    const sides = [t.get(r.p1)!, t.get(r.p2)!];
    if (r.error) { for (const s of sides) s.errors++; continue; }
    sides.forEach((s, i) => {
      s.played++;
      if (r.winner === null) s.draws++;
      else if (r.winner === i) s.wins++;
      else s.losses++;
    });
  }
  for (const s of t.values()) s.winRate = s.played ? (s.wins + s.draws / 2) / s.played : 0;
  return [...t.values()].sort((a, b) => b.winRate - a.winRate || a.key.localeCompare(b.key));
}

export async function runJobs(
  jobs: MatchJob[],
  opts: { workers?: number; outDir?: string; onProgress?: (done: number, total: number) => void; /** 测试用：替换 worker 入口 */ workerUrl?: URL } = {},
): Promise<MatchSummary[]> {
  const results: MatchSummary[] = [];
  const done = (r: MatchSummary) => { results.push(r); opts.onProgress?.(results.length, jobs.length); };
  const workers = Math.min(opts.workers ?? 0, jobs.length);
  if (workers <= 0) {
    const cache = new Map<string, FighterPack>();
    for (const j of jobs) done(await runJob(j, { outDir: opts.outDir, cache }));
  } else {
    await runPool(jobs, workers, opts.workerUrl ?? new URL('./worker.ts', import.meta.url), opts.outDir ?? null, done);
  }
  return results.sort((a, b) => a.index - b.index);
}

export async function runBatch(
  plan: BatchPlan,
  opts: Parameters<typeof runJobs>[1] = {},
): Promise<{ results: MatchSummary[]; standings: Standing[] }> {
  const results = await runJobs(planBatch(plan), opts);
  return { results, standings: standings(plan.entrants, results) };
}

const errorSummary = (job: MatchJob, error: string): MatchSummary => ({
  index: job.index, p1: job.p1.key, p2: job.p2.key, winner: null, reason: 'error', wins: [0, 0], frames: 0, stats: null, error, replayFile: null,
});

/**
 * worker 线程池。某个 worker 崩溃（未捕获异常）或意外退出时，它手上那一场记为错误，并补一个新 worker 继续跑。
 * 每次死亡都会消耗掉一场，所以即使 worker 每次都起不来，批量也一定能结束。
 */
function runPool(jobs: MatchJob[], size: number, url: URL, outDir: string | null, done: (r: MatchSummary) => void): Promise<void> {
  return new Promise(resolveAll => {
    let next = 0;
    let finished = 0;
    let alive = 0;
    const settle = () => { if (finished === jobs.length && alive === 0) resolveAll(); };
    const spawn = () => {
      if (next >= jobs.length) return;
      alive++;
      const w = new Worker(url, { execArgv: ['--import', 'tsx'], workerData: { outDir } });
      let current: MatchJob | null = null;
      let dead = false;
      const feed = () => {
        if (next < jobs.length) { current = jobs[next++]!; w.postMessage(current); }
        else { current = null; void w.terminate(); }
      };
      const die = (why: string) => {
        if (dead) return;
        dead = true;
        alive--;
        if (current) { done(errorSummary(current, why)); finished++; current = null; }
        spawn();
        settle();
      };
      w.on('message', (r: MatchSummary) => { done(r); finished++; feed(); });
      w.on('error', e => die(`worker 崩溃：${e.message}`));
      w.on('exit', code => die(`worker 意外退出（退出码 ${code}）`));
      feed();
    };
    for (let k = 0; k < size; k++) spawn();
  });
}
