import { describe, it, expect } from 'vitest';
import { BAL_0 } from '@arena/spec';
import { calibrationMarkdown, probeMarkdown } from '../src/report';
import type { ProbeReport } from '../src/probe';

const base: ProbeReport = {
  balance: 'bal-0', threshold: 0.8, candidates: [{ id: 'arch-zoner', group: 'projectile', genome: {} as ProbeReport['candidates'][number]['genome'], cost: 642 }],
  best: [], dominant: [], maxWinRate: 1, matches: 0, errors: 0, mode: 'single', averages: [], maxAverage: 0,
  outlierThreshold: 0.85, maxMean: 0.97,
  outliers: [{ candidate: 'arch-zoner', group: 'projectile', style: 'zoner', cost: 642, mean: 0.972, rates: [{ sparring: 'spar-counter', winRate: 1, games: 24 }, { sparring: 'spar-pressure', winRate: 0.958, games: 24 }, { sparring: 'spar-zoner', winRate: 0.958, games: 24 }] }],
};

describe('probeMarkdown', () => {
  it('写出离群判据、离群候选数和离群表', () => {
    const md = probeMarkdown(base);
    expect(md).toContain('离群判据：同一份 AI 对全部陪练的平均胜率 > 85.0%');
    expect(md).toContain('离群候选 1 个');
    expect(md).toContain('| arch-zoner | projectile | 642 | zoner | **97.2%** | spar-counter 100.0%，spar-pressure 95.8%，spar-zoner 95.8% |');
  });
  it('没有离群候选时写"无"', () => {
    expect(probeMarkdown({ ...base, outliers: [] })).toContain('离群候选：无');
  });
});

describe('calibrationMarkdown', () => {
  it('每轮写出离群候选数', () => {
    const md = calibrationMarkdown({ passed: true, reason: '没有离群候选', params: { ...BAL_0, version: 'bal-1' }, history: [{ iteration: 1, maxWinRate: 1, dominant: [], outliers: [], applied: [], blocked: [] }] }, BAL_0);
    expect(md).toContain('| 轮次 | 最高胜率 | 支配组合 | 离群候选 | 应用 | 受阻 |');
    expect(md).toContain('| 1 | 100.0% | 0 | 0 | — | — |');
  });
});
