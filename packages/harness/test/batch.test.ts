import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it, expect } from 'vitest';
import { REACTION_DELAY } from '@arena/ai-runtime';
import { planBatch, runBatch, standings, type BatchEntrant, type MatchSummary } from '../src/batch';
import { PASSIVE, TEST_BALANCE, writePack } from './fixtures';

const root = mkdtempSync(join(tmpdir(), 'arena-batch-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const genDir = writePack(root, 'gen');
const pasDir = writePack(root, 'pas', { brain: PASSIVE });
const E: BatchEntrant[] = [
  { key: 'gen@pressure', dir: genDir, brain: 'generic:pressure' },
  { key: 'pas', dir: pasDir },
];

describe('planBatch', () => {
  it('有序对 × 起始距离 × 重复次数，种子各不相同且确定', () => {
    const three = [...E, { key: 'gen@zoner', dir: genDir, brain: 'generic:zoner' }];
    const jobs = planBatch({ entrants: three, startXs: [1500, 2500], repeats: 2, seed: 1, balance: TEST_BALANCE });
    expect(jobs).toHaveLength(3 * 2 * 2 * 2);
    expect(new Set(jobs.map(j => j.seed)).size).toBe(jobs.length);
    expect(planBatch({ entrants: three, startXs: [1500, 2500], repeats: 2, seed: 1, balance: TEST_BALANCE })).toEqual(jobs);
    expect(jobs.filter(j => j.p1.key === 'pas' && j.p2.key === 'gen@pressure')).toHaveLength(4);
    expect(jobs.every(j => j.delay === REACTION_DELAY)).toBe(true);
  });
});

describe('standings', () => {
  it('胜 1、平 0.5；出错的场次不计入', () => {
    const s = (p1: string, p2: string, winner: 0 | 1 | null, error: string | null = null): MatchSummary =>
      ({ index: 0, p1, p2, winner, reason: error ? 'error' : 'match', wins: [0, 0], frames: 0, stats: null, error, replayFile: null });
    const table = standings(E, [s('gen@pressure', 'pas', 0), s('pas', 'gen@pressure', null), s('pas', 'gen@pressure', null, '坏了')]);
    expect(table[0]).toMatchObject({ key: 'gen@pressure', played: 2, wins: 1, draws: 1, losses: 0, errors: 1, winRate: 0.75 });
    expect(table[1]).toMatchObject({ key: 'pas', played: 2, wins: 0, draws: 1, losses: 1, winRate: 0.25 });
  });
});

describe('runBatch', () => {
  it('在当前线程跑完，写出每场记录，结果确定', async () => {
    const plan = { entrants: E, startXs: [1500], repeats: 1, seed: 3, balance: TEST_BALANCE };
    const out = join(root, 'run1');
    const a = await runBatch(plan, { outDir: out });
    expect(a.results.map(r => r.error)).toEqual([null, null]);
    expect(a.standings[0]!.key).toBe('gen@pressure');
    expect(existsSync(join(out, 'matches', '0.json'))).toBe(true);
    const b = await runBatch(plan);
    expect(b.results.map(r => [r.winner, r.frames])).toEqual(a.results.map(r => [r.winner, r.frames]));
  }, 60_000);

  it('某一场出错（角色缺产物）：记为错误，其余照常', async () => {
    const broken = writePack(root, 'broken', { noFrames: true });
    const r = await runBatch({ entrants: [...E, { key: 'broken', dir: broken }], startXs: [1500], repeats: 1, seed: 4, balance: TEST_BALANCE });
    const bad = r.results.filter(x => x.error);
    expect(bad).toHaveLength(4);
    expect(bad[0]!.error).toMatch(/pnpm fg build/);
    expect(r.results.filter(x => !x.error)).toHaveLength(2);
    expect(r.standings.find(s => s.key === 'broken')).toMatchObject({ played: 0, errors: 4 });
  }, 60_000);

  it('worker 线程并行，结果与单线程一致', async () => {
    const plan = { entrants: E, startXs: [1500, 2500], repeats: 1, seed: 5, balance: TEST_BALANCE };
    const seq = await runBatch(plan);
    const par = await runBatch(plan, { workers: 2 });
    expect(par.results.map(r => [r.index, r.winner, r.frames, r.error])).toEqual(seq.results.map(r => [r.index, r.winner, r.frames, r.error]));
  }, 120_000);

  it('worker 中途退出或崩溃：那一场记为错误，其余场次照常跑完，不会卡住', async () => {
    const plan = { entrants: E, startXs: [1500, 2500], repeats: 1, seed: 6, balance: TEST_BALANCE };
    const r = await runBatch(plan, { workers: 2, workerUrl: new URL('./crash-worker.ts', import.meta.url) });
    expect(r.results.map(x => x.index)).toEqual([0, 1, 2, 3]);
    expect(r.results[1]!.error).toMatch(/退出/);
    expect(r.results[2]!.error).toMatch(/worker 崩了/);
    expect(r.results.filter(x => !x.error)).toHaveLength(2);
  }, 120_000);

  it('worker 根本起不来（入口文件不存在）：每场都记为错误，批量照样结束', async () => {
    const plan = { entrants: E, startXs: [1500, 2500], repeats: 1, seed: 7, balance: TEST_BALANCE };
    const r = await runBatch(plan, { workers: 2, workerUrl: new URL('./no-such-worker.ts', import.meta.url) });
    expect(r.results).toHaveLength(4);
    expect(r.results.every(x => x.error)).toBe(true);
  }, 120_000);
});

import { makeTestFighter } from '@arena/spec/testing';
import { pairMatrix, planPairs, runJobs } from '../src/batch';

describe('内联角色与自定义对阵', () => {
  const inl = (key: string, brain?: string): BatchEntrant => ({ key, dir: '', brain, inline: { fighter: makeTestFighter(key) } });
  it('planPairs：每对两个顺序 × 起始距离 × 重复，下标连续', () => {
    const jobs = planPairs([[inl('x'), inl('y')]], { startXs: [1500, 2500], repeats: 2, seed: 1, indexBase: 10 });
    expect(jobs).toHaveLength(8);
    expect(jobs.map(j => j.index)).toEqual([10, 11, 12, 13, 14, 15, 16, 17]);
    expect(jobs.filter(j => j.p1.key === 'y')).toHaveLength(4);
  });
  it('内联角色可以直接上场，worker 里也行', async () => {
    const jobs = planPairs([[inl('x', 'generic:pressure'), { key: 'pas', dir: pasDir }]], { startXs: [1500], repeats: 1, seed: 2, balance: TEST_BALANCE });
    const a = await runJobs(jobs);
    expect(a.map(r => r.error)).toEqual([null, null]);
    const b = await runJobs(jobs, { workers: 2 });
    expect(b.map(r => [r.winner, r.frames])).toEqual(a.map(r => [r.winner, r.frames]));
  }, 120_000);
  it('pairMatrix：按无序对聚合，候选在 P2 一侧的胜场也算它的', () => {
    const s = (index: number, p1: string, p2: string, winner: 0 | 1 | null): MatchSummary =>
      ({ index, p1, p2, winner, reason: 'match', wins: [0, 0], frames: 0, stats: null, error: null, replayFile: null });
    const m = pairMatrix([s(0, 'x', 'y', 0), s(1, 'y', 'x', 1), s(2, 'y', 'x', null), s(3, 'x', 'y', 1)]);
    expect(m).toEqual([{ a: 'x', b: 'y', games: 4, scoreA: 2.5 }]);
  });
});
