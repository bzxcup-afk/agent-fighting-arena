import { describe, it, expect } from 'vitest';
import { BAL_0 } from '@arena/spec';
import { makeTestFighter } from '@arena/spec/testing';
import type { MatchSummary } from '@arena/harness';
import { candidates, outliersOf, probe, scoreFor, type Candidate, type PairResult } from '../src/probe';

const s = (index: number, p1: string, p2: string, winner: 0 | 1 | null, error: string | null = null): MatchSummary =>
  ({ index, p1, p2, winner, reason: error ? 'error' : 'match', wins: [0, 0], frames: 0, stats: null, error, replayFile: null });

describe('scoreFor', () => {
  it('候选在 P1 或 P2 赢都算它的；平局半场；出错不计', () => {
    const r = [s(0, 'c@zoner', 'spar', 0), s(1, 'spar', 'c@zoner', 1), s(2, 'spar', 'c@zoner', 0), s(3, 'c@zoner', 'spar', null), s(4, 'c@zoner', 'spar', 0, '坏了')];
    expect(scoreFor(r, 'c@zoner', 'spar')).toEqual({ games: 4, score: 2.5 });
  });
});

describe('candidates', () => {
  it('原型 + 随机，全部合法、在预算内、确定', () => {
    const a = candidates(BAL_0, { randomCount: 4, seed: 1, archetypes: ['zoner', 'grappler'] });
    expect(a.filter(c => c.id.startsWith('arch-'))).toHaveLength(2);
    expect(a.length).toBeGreaterThanOrEqual(5);
    for (const c of a) expect(c.cost).toBeLessThanOrEqual(1000);
    expect(candidates(BAL_0, { randomCount: 4, seed: 1, archetypes: ['zoner', 'grappler'] }).map(c => c.id)).toEqual(a.map(c => c.id));
  });
});

describe('probe（小规模）', () => {
  it('跑完粗筛与复核，报告结构完整', async () => {
    const spar = { key: 'spar-dummy', dir: '', brain: 'generic:counter', inline: { fighter: makeTestFighter('spar-dummy') } };
    const r = await probe({
      bal: BAL_0, sparring: [spar], styles: ['pressure'], startXs: [1500], screenRepeats: 1, confirmRepeats: 1,
      threshold: 0.8, confirmAbove: -1, randomCount: 1, seed: 3, workers: 0, archetypes: ['long-reach'], // confirmAbove = −1：全部复核
    });
    expect(r.balance).toBe('bal-0');
    expect(r.errors).toBe(0);
    expect(r.best).toHaveLength(r.candidates.length);
    for (const b of r.best) {
      expect(b.sparring).toBe('spar-dummy');
      expect(b.games).toBe(4); // 粗筛 2 + 复核 2
      expect(b.winRate).toBe(b.score / b.games);
    }
    expect(r.dominant.every(d => d.winRate > 0.8)).toBe(true);
  }, 180_000);
});

describe('probe：逐对口径', () => {
  it('平均胜率表的风格标为"逐对"，不用第一个陪练的风格', async () => {
    const mk = (key: string, style: string) => ({ key, dir: '', brain: `generic:${style}`, inline: { fighter: makeTestFighter(key) } });
    const r = await probe({
      bal: BAL_0, sparring: [mk('spar-a', 'counter'), mk('spar-b', 'zoner')], styles: ['pressure', 'zoner'], startXs: [1500],
      screenRepeats: 1, confirmRepeats: 1, threshold: 0.8, confirmAbove: -1, randomCount: 1, seed: 5, workers: 0, archetypes: ['long-reach'], mode: 'per-pair',
    });
    expect(r.mode).toBe('per-pair');
    expect(r.averages.length).toBeGreaterThan(0);
    for (const a of r.averages) expect(a.style).toBe('逐对');
  }, 180_000);
});

describe('probe：单风格口径', () => {
  it('同一个候选对所有陪练用同一种风格；报告带平均胜率', async () => {
    const mk = (key: string, style: string) => ({ key, dir: '', brain: `generic:${style}`, inline: { fighter: makeTestFighter(key) } });
    const r = await probe({
      bal: BAL_0, sparring: [mk('spar-a', 'counter'), mk('spar-b', 'zoner')], styles: ['pressure', 'zoner'], startXs: [1500],
      screenRepeats: 1, confirmRepeats: 1, threshold: 0.8, confirmAbove: -1, randomCount: 1, seed: 5, workers: 0, archetypes: ['long-reach'],
    });
    expect(r.mode).toBe('single');
    for (const c of r.candidates) {
      const styles = new Set(r.best.filter(b => b.candidate === c.id).map(b => b.style));
      expect(styles.size, c.id).toBe(1);
      const a = r.averages.find(x => x.candidate === c.id)!;
      const rows = r.best.filter(b => b.candidate === c.id);
      expect(a.style).toBe(rows[0]!.style);
      expect(a.average).toBeCloseTo(rows.reduce((s, b) => s + b.score, 0) / rows.reduce((s, b) => s + b.games, 0), 10);
    }
    expect(r.maxAverage).toBe(Math.max(...r.averages.map(a => a.average)));
    expect(r.outlierThreshold).toBe(0.85);
    expect(Array.isArray(r.outliers)).toBe(true);
    expect(r.maxMean).toBeGreaterThanOrEqual(0);
    for (const x of r.outliers) expect(x.mean).toBeGreaterThan(0.85);
  }, 240_000);
});

describe('离群判据', () => {
  const cand = (id: string): Candidate => ({ id, group: 'projectile', genome: {} as Candidate['genome'], cost: 600 });
  const row = (candidate: string, sparring: string, style: string, winRate: number, games = 24): PairResult =>
    ({ candidate, group: 'projectile', sparring, style, games, score: winRate * games, winRate });

  it('对全部陪练等权平均 > 阈值才算离群；单个陪练 100% 不算', () => {
    const best = [
      row('a', 's1', 'zoner', 1), row('a', 's2', 'zoner', 0.9), row('a', 's3', 'zoner', 0.8),
      row('b', 's1', 'counter', 1), row('b', 's2', 'counter', 0.3), row('b', 's3', 'counter', 0.2),
    ];
    const o = outliersOf(best, [cand('a'), cand('b')], 0.85, 'single');
    expect(o.map(x => x.candidate)).toEqual(['a']);
    expect(o[0]!.mean).toBeCloseTo(0.9, 10);
    expect(o[0]!.style).toBe('zoner');
    expect(o[0]!.cost).toBe(600);
    expect(o[0]!.rates).toHaveLength(3);
  });

  it('平均恰好等于阈值不算离群', () => {
    const best = [row('a', 's1', 'zoner', 0.85), row('a', 's2', 'zoner', 0.85), row('a', 's3', 'zoner', 0.85)];
    expect(outliersOf(best, [cand('a')], 0.85, 'single')).toEqual([]);
  });

  it('某个陪练场次为 0 时按 0 计入，不出现 NaN', () => {
    const best = [row('a', 's1', 'zoner', 1), row('a', 's2', 'zoner', 1), row('a', 's3', 'zoner', 0, 0)];
    const o = outliersOf(best, [cand('a')], 0.5, 'single');
    expect(o).toHaveLength(1);
    expect(Number.isNaN(o[0]!.mean)).toBe(false);
    expect(o[0]!.mean).toBeCloseTo(2 / 3, 10);
  });

  it('逐对口径下风格标为"逐对"', () => {
    const best = [row('a', 's1', 'zoner', 1), row('a', 's2', 'counter', 1), row('a', 's3', 'pressure', 1)];
    expect(outliersOf(best, [cand('a')], 0.85, 'per-pair')[0]!.style).toBe('逐对');
  });
});
