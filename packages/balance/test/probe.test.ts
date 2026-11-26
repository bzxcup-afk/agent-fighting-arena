import { describe, it, expect } from 'vitest';
import { BAL_0 } from '@arena/spec';
import { makeTestFighter } from '@arena/spec/testing';
import type { MatchSummary } from '@arena/harness';
import { candidates, probe, scoreFor } from '../src/probe';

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
  }, 240_000);
});
