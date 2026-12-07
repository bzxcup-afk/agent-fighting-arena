import { describe, expect, it } from 'vitest';
import { artScores, CRITERIA, type Criterion, type Vote } from '../src/art';
import { checkScoring, combine, DEFAULT_SCORING, overallScores, ratingToPct } from '../src/overall';

const works = [
  { key: 'm1/a1', name: 'A', kind: 'entry' as const, contestant: 'm1' },
  { key: 'm2/a1', name: 'B', kind: 'entry' as const, contestant: 'm2' },
  { key: 'anchor/x', name: 'X', kind: 'anchor' as const, contestant: null },
];
// m1 两胜、m2 一胜两负、锚点一胜一负
const matches = [
  { p1: 'm1/a1', p2: 'm2/a1', winner: 0 as const, reason: 'ko' },
  { p1: 'm1/a1', p2: 'anchor/x', winner: 0 as const, reason: 'ko' },
  { p1: 'm2/a1', p2: 'anchor/x', winner: 0 as const, reason: 'ko' },
  { p1: 'm2/a1', p2: 'anchor/x', winner: 1 as const, reason: 'ko' },
  { p1: 'm1/a1', p2: 'm2/a1', winner: null, reason: 'error' },
];
const contestants = [{ id: 'm1', name: 'M1' }, { id: 'm2', name: 'M2' }];

function run(votes: Vote[]) {
  const blind = [{ alias: 'aa', key: 'm1/a1', name: 'A', contestant: 'm1' }, { alias: 'bb', key: 'm2/a1', name: 'B', contestant: 'm2' }];
  const samples = Object.fromEntries(CRITERIA.map(c => [c, [] as Map<string, number>[]])) as Record<Criterion, Map<string, number>[]>;
  const criteria = artScores(blind, votes, { iterations: 50, seed: 1, onSample: (c, k, r) => { samples[c][k] = r; } });
  return overallScores({ works, matches, contestants, art: { criteria, samples, aliasOf: new Map([['m1/a1', 'aa'], ['m2/a1', 'bb']]) }, scoring: DEFAULT_SCORING, iterations: 50, seed: 1 });
}

describe('overall', () => {
  it('评分换算：1000 → 50，越高越接近 100', () => {
    expect(ratingToPct(1000)).toBeCloseTo(50);
    expect(ratingToPct(1200)).toBeCloseTo(75.97, 1);
    expect(ratingToPct(800)).toBeCloseTo(24.03, 1);
  });
  it('权重要非负、和为 1', () => {
    expect(() => checkScoring(DEFAULT_SCORING)).not.toThrow();
    expect(() => checkScoring({ ...DEFAULT_SCORING, weights: { battle: 0.6, looks: 0.2, action: 0.3 } })).toThrow(/之和/);
    expect(() => checkScoring({ ...DEFAULT_SCORING, action: { read: 1.2, appeal: -0.2, smooth: 0 } })).toThrow(/负/);
  });
  it('合成：动作 = 0.4 好读 + 0.35 好看 + 0.25 流畅，总分 = 0.5 战斗 + 0.2 外形 + 0.3 动作；缺一项就是 null', () => {
    const s = combine({ battle: 80, looks: 60, read: 50, appeal: 40, smooth: 70 }, DEFAULT_SCORING);
    expect(s.action).toBeCloseTo(0.4 * 50 + 0.35 * 40 + 0.25 * 70);
    expect(s.total).toBeCloseTo(0.5 * 80 + 0.2 * 60 + 0.3 * s.action!);
    expect(combine({ battle: 80, looks: 60, read: 50, appeal: null, smooth: 70 }, DEFAULT_SCORING)).toMatchObject({ action: null, total: null });
  });
  it('没有投票：只有战斗分（出错场不计），总分暂缺，锚点不进模型排名', () => {
    const o = run([]);
    expect(o.models.map(m => m.id)).toEqual(['m1', 'm2']);
    expect(o.models[0]!.scores).toMatchObject({ battle: 100, looks: null, total: null });
    expect(o.models[1]!.scores.battle).toBeCloseTo(100 / 3);
    expect(o.anchorMean!.battle).toBeCloseTo(100 / 3);
    expect(o.anchorMean!.looks).toBeNull();
    expect(o.works.find(w => w.id === 'anchor/x')!.kind).toBe('anchor');
  });
  it('四题都有票：算出总分和区间，按总分排名', () => {
    const v = (a: string, b: string, r: 'a' | 'b'): Vote => ({ a, b, at: 't', looks: r, read: r, appeal: r, smooth: r });
    const o = run([v('bb', 'aa', 'a'), v('bb', 'aa', 'a'), v('aa', 'bb', 'b')]);
    const m2 = o.models.find(m => m.id === 'm2')!;
    expect(m2.scores.looks!).toBeGreaterThan(50);
    expect(m2.scores.total).not.toBeNull();
    expect(m2.ci.total![0]).toBeLessThanOrEqual(m2.scores.total!);
    expect(m2.ci.total![1]).toBeGreaterThanOrEqual(m2.scores.total!);
    // 同输入结果可复现
    expect(run([v('bb', 'aa', 'a'), v('bb', 'aa', 'a'), v('aa', 'bb', 'b')])).toEqual(o);
  });
  it('动作默认分：只有外形票（如 AI 外形初评）时，动作取默认 50 分并算出总分；人工补投动作后自动覆盖', () => {
    const blind = [{ alias: 'aa', key: 'm1/a1', name: 'A', contestant: 'm1' }, { alias: 'bb', key: 'm2/a1', name: 'B', contestant: 'm2' }];
    const runWithDefault = (votes: Vote[]) => {
      const samples = Object.fromEntries(CRITERIA.map(c => [c, [] as Map<string, number>[]])) as Record<Criterion, Map<string, number>[]>;
      const criteria = artScores(blind, votes, { iterations: 50, seed: 1, onSample: (c, k, r) => { samples[c][k] = r; } });
      return overallScores({
        works, matches, contestants,
        art: { criteria, samples, aliasOf: new Map([['m1/a1', 'aa'], ['m2/a1', 'bb']]) },
        scoring: DEFAULT_SCORING, iterations: 50, seed: 1, defaultActionScore: 50,
      });
    };
    // 只有 AI 外形票
    const o1 = runWithDefault([{ a: 'aa', b: 'bb', at: 't', looks: 'a', source: 'ai' }]);
    const m1 = o1.models.find(m => m.id === 'm1')!;
    expect(m1.scores.action).toBeCloseTo(50);
    expect(m1.scores.total).not.toBeNull();
    expect(m1.ci.action).toBeUndefined();
    expect(m1.meta).toMatchObject({ aiLooks: 1, humanLooks: 0, humanAction: 0, defaulted: ['read', 'appeal', 'smooth'] });
    // 锚点不套用动作默认分
    expect(o1.anchorMean!.action).toBeNull();

    // 人工补投动作后，动作分不再是默认 50
    const o2 = runWithDefault([
      { a: 'aa', b: 'bb', at: 't', looks: 'a', source: 'ai' },
      { a: 'aa', b: 'bb', at: 't', read: 'a', appeal: 'a', smooth: 'a', source: 'human' },
    ]);
    const m1After = o2.models.find(m => m.id === 'm1')!;
    expect(m1After.scores.action!).toBeGreaterThan(50);
    expect(m1After.meta!.defaulted).toEqual([]);
    expect(m1After.meta!.humanAction).toBe(3);
  });
});
