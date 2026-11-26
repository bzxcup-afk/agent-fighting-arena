import { basename } from 'node:path';
import { pairMatrix, planBatch, runJobs, type PairScore } from '@arena/harness';

export interface DelayRow { delay: number; maxDev: number; matrix: PairScore[]; matches: number; errors: number }

export const maxDeviation = (m: PairScore[]): number =>
  Math.max(0, ...m.map(p => Math.abs(p.scoreA / p.games - 0.5)));

export function chooseDelay(rows: DelayRow[]): number {
  const min = Math.min(...rows.map(r => r.maxDev));
  const near = rows.filter(r => r.maxDev - min < 0.02).map(r => r.delay);
  return near.includes(10) ? 10 : Math.min(...near);
}

export async function delayStudy(o: { fighters: string[]; delays: number[]; startXs: number[]; repeats: number; seed: number; workers: number }): Promise<DelayRow[]> {
  const entrants = o.fighters.map(d => ({ key: basename(d), dir: d }));
  const rows: DelayRow[] = [];
  for (const delay of o.delays) {
    const jobs = planBatch({ entrants, startXs: o.startXs, repeats: o.repeats, seed: o.seed, delay });
    const results = await runJobs(jobs, { workers: o.workers });
    const matrix = pairMatrix(results);
    rows.push({ delay, maxDev: maxDeviation(matrix), matrix, matches: results.length, errors: results.filter(r => r.error).length });
  }
  return rows;
}
