import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { mixSeed, REACTION_DELAY, type BrainStats } from '@arena/ai-runtime';
import { runBrainMatch, type MatchReason } from './match';
import { loadPack, resolveBrain, type FighterPack } from './pack';

export interface BatchEntrant { key: string; dir: string; brain?: string }
export interface BatchPlan { entrants: BatchEntrant[]; startXs: number[]; repeats: number; seed: number; delay?: number; balance?: string }
export interface MatchJob { index: number; p1: BatchEntrant; p2: BatchEntrant; seed: number; startX: number; delay: number; balance?: string }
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
      jobs.push({ index, p1: a, p2: b, seed: mixSeed(plan.seed, index), startX, delay: plan.delay ?? REACTION_DELAY, balance: plan.balance });
    }
  }
  return jobs;
}

export async function runJob(job: MatchJob, opts: { outDir?: string; cache?: Map<string, FighterPack> } = {}): Promise<MatchSummary> {
  const base = { index: job.index, p1: job.p1.key, p2: job.p2.key };
  try {
    const pack = (dir: string) => {
      const k = `${job.balance ?? ''}|${dir}`;
      const hit = opts.cache?.get(k);
      if (hit) return hit;
      const p = loadPack(dir, { balance: job.balance });
      opts.cache?.set(k, p);
      return p;
    };
    const a = pack(job.p1.dir);
    const b = pack(job.p2.dir);
    const rec = await runBrainMatch({
      p1: { pack: a, brain: resolveBrain(a, job.p1.brain) },
      p2: { pack: b, brain: resolveBrain(b, job.p2.brain) },
      seed: job.seed, startX: job.startX, delay: job.delay,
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

export async function runBatch(
  plan: BatchPlan,
  opts: { workers?: number; outDir?: string; onProgress?: (done: number, total: number) => void; /** 测试用：替换 worker 入口 */ workerUrl?: URL } = {},
): Promise<{ results: MatchSummary[]; standings: Standing[] }> {
  const jobs = planBatch(plan);
  const results: MatchSummary[] = [];
  const done = (r: MatchSummary) => { results.push(r); opts.onProgress?.(results.length, jobs.length); };
  const workers = Math.min(opts.workers ?? 0, jobs.length);
  if (workers <= 0) {
    const cache = new Map<string, FighterPack>();
    for (const j of jobs) done(await runJob(j, { outDir: opts.outDir, cache }));
  } else {
    await runPool(jobs, workers, opts.workerUrl ?? new URL('./worker.ts', import.meta.url), opts.outDir ?? null, done);
  }
  results.sort((a, b) => a.index - b.index);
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
