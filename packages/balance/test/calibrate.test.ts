import { describe, it, expect } from 'vitest';
import { BAL_0 } from '@arena/spec';
import { calibrate } from '../src/calibrate';
import { scaleGroup } from '../src/knobs';
import type { Outlier, PairResult, ProbeReport } from '../src/probe';

const dom = (group: PairResult['group'], winRate: number): PairResult =>
  ({ candidate: `c-${group}`, group, sparring: 'spar-x', style: 'zoner', games: 24, score: winRate * 24, winRate });
const out = (group: PairResult['group'], mean: number): Outlier =>
  ({ candidate: `o-${group}`, group, style: 'zoner', cost: 600, mean, rates: [] });
const report = (dominant: PairResult[], outliers: Outlier[] = []): ProbeReport =>
  ({ balance: 'x', threshold: 0.8, candidates: [], best: dominant, dominant, maxWinRate: Math.max(0, ...dominant.map(d => d.winRate)), matches: 0, errors: 0, mode: 'single', averages: [], maxAverage: 0, outlierThreshold: 0.85, outliers, maxMean: Math.max(0, ...outliers.map(x => x.mean)) });

describe('scaleGroup', () => {
  it('只改该组系数，×1.15 取整且至少 +1；不改原对象', () => {
    const b = scaleGroup(BAL_0, 'projectile', 1.15, 'bal-x');
    expect(b.version).toBe('bal-x');
    expect(b.tags.projS).toBe(6900);
    expect(b.cost.projBase).toBe(46);
    expect(b.limits.projectile.minRecovery).toBe(23);
    expect(b.cost.rushW).toBe(BAL_0.cost.rushW);
    expect(BAL_0.tags.projS).toBe(6000);
    expect(scaleGroup(BAL_0, 'rush').tags.rushPerDist).toBe(3); // 2 × 1.15 = 2.3 → 至少 +1
  });
});

describe('calibrate（桩函数）', () => {
  it('第一轮发现飞行道具支配，调整后第二轮通过', async () => {
    let n = 0;
    const r = await calibrate({ criterion: 'dominant',
      start: BAL_0, version: 'bal-1', maxIter: 6,
      probe: async b => (n++ === 0 ? report([dom('projectile', 0.9)]) : report([])),
      invalid: () => [],
    });
    expect(r.passed).toBe(true);
    expect(r.params.version).toBe('bal-1');
    expect(r.params.cost.projBase).toBe(46);
    expect(r.history.map(h => h.applied)).toEqual([['projectile'], []]);
  });
  it('调整会让真实角色失效时，该组受阻；所有组都受阻就停止并要求人工裁定', async () => {
    const r = await calibrate({ criterion: 'dominant',
      start: BAL_0, version: 'bal-1', maxIter: 6,
      probe: async () => report([dom('projectile', 0.95)]),
      invalid: b => (b.cost.projBase !== BAL_0.cost.projBase ? ['spar-zoner'] : []),
    });
    expect(r.passed).toBe(false);
    expect(r.reason).toMatch(/需要人工裁定/);
    expect(r.reason).toMatch(/projectile/);
    expect(r.history[0]!.blocked).toEqual(['projectile']);
    expect(r.params.cost.projBase).toBe(BAL_0.cost.projBase);
  });
  it('达到迭代上限', async () => {
    const r = await calibrate({ criterion: 'dominant', start: BAL_0, version: 'bal-1', maxIter: 2, probe: async () => report([dom('rush', 0.85)]), invalid: () => [] });
    expect(r.passed).toBe(false);
    expect(r.reason).toBe('达到迭代上限');
    expect(r.history).toHaveLength(2);
  });
});

describe('calibrate 默认只调成本', () => {
  it('飞行道具支配时只改 cost.*，最小帧数系数不变', async () => {
    let n = 0;
    const r = await calibrate({ criterion: 'dominant',
      start: BAL_0, version: 'bal-x', maxIter: 3,
      probe: async () => (n++ === 0 ? report([dom('projectile', 0.9)]) : report([])),
      invalid: () => [],
    });
    expect(r.passed).toBe(true);
    expect(r.params.tags).toEqual(BAL_0.tags);
    expect(r.params.limits).toEqual(BAL_0.limits);
    expect(r.params.cost.projBase).toBe(46);
  });
});

describe('calibrate 缺省按离群判据', () => {
  it('有支配组合但没有离群候选：第一轮通过，参数不变', async () => {
    const r = await calibrate({ start: BAL_0, version: 'bal-1', maxIter: 3, probe: async () => report([dom('reach', 1)], []), invalid: () => [] });
    expect(r.passed).toBe(true);
    expect(r.reason).toBe('没有离群候选');
    expect(r.params.cost).toEqual(BAL_0.cost);
    expect(r.history).toHaveLength(1);
  });
  it('飞行道具离群：只上调飞行道具成本，下一轮无离群即通过', async () => {
    let n = 0;
    const r = await calibrate({
      start: BAL_0, version: 'bal-1', maxIter: 3,
      probe: async () => (n++ === 0 ? report([dom('reach', 1)], [out('projectile', 0.97)]) : report([dom('reach', 1)], [])),
      invalid: () => [],
    });
    expect(r.passed).toBe(true);
    expect(r.params.cost.projBase).toBe(46);
    expect(r.params.cost.lEffW).toBe(BAL_0.cost.lEffW);
    expect(r.history[0]!.outliers.map(x => x.group)).toEqual(['projectile']);
    expect(r.history.map(h => h.applied)).toEqual([['projectile'], []]);
  });
  it('离群一直存在：达到迭代上限', async () => {
    const r = await calibrate({ start: BAL_0, version: 'bal-1', maxIter: 3, probe: async () => report([], [out('projectile', 0.97)]), invalid: () => [] });
    expect(r.passed).toBe(false);
    expect(r.reason).toBe('达到迭代上限');
  });
});
