import { describe, it, expect } from 'vitest';
import { artScores, bradleyTerry, parseVotes, type Vote } from '../src/art';

const v = (a: string, b: string, looks: Vote['looks'], read: Vote['read'] = 'tie'): Vote => ({ a, b, looks, read, at: '2026-11-29T00:00:00Z' });
const W = [
  { alias: 'x1', key: 'A/t/a1', name: '甲', contestant: 'A' },
  { alias: 'x2', key: 'A/t/a2', name: '乙', contestant: 'A' },
  { alias: 'y1', key: 'B/t/a1', name: '丙', contestant: 'B' },
  { alias: 'z', key: 'anchor/z', name: '锚', contestant: null },
];
const O = { iterations: 200, seed: 7 };

describe('bradleyTerry', () => {
  it('没有比较：全部 1000', () => {
    expect([...bradleyTerry(['a', 'b'], []).values()]).toEqual([1000, 1000]);
  });
  it('互有胜负或只有平局：相等', () => {
    const r = bradleyTerry(['a', 'b'], [{ a: 'a', b: 'b', result: 'a' }, { a: 'b', b: 'a', result: 'a' }]);
    expect(r.get('a')).toBeCloseTo(r.get('b')!, 6);
    const t = bradleyTerry(['a', 'b'], [{ a: 'a', b: 'b', result: 'tie' }]);
    expect(t.get('a')).toBeCloseTo(1000, 6);
  });
  it('一边倒：有限，胜者 > 1000 > 负者，且关于 1000 对称', () => {
    const r = bradleyTerry(['a', 'b'], [1, 2, 3].map(() => ({ a: 'a', b: 'b', result: 'a' as const })));
    expect(Number.isFinite(r.get('a')!)).toBe(true);
    expect(r.get('a')!).toBeGreaterThan(1000);
    expect(r.get('b')!).toBeLessThan(1000);
    expect(r.get('a')! - 1000).toBeCloseTo(1000 - r.get('b')!, 6);
  });
  it('传递：a > b > c', () => {
    const r = bradleyTerry(['a', 'b', 'c'], [{ a: 'a', b: 'b', result: 'a' }, { a: 'b', b: 'c', result: 'a' }, { a: 'a', b: 'c', result: 'a' }]);
    expect(r.get('a')!).toBeGreaterThan(r.get('b')!);
    expect(r.get('b')!).toBeGreaterThan(r.get('c')!);
  });
});

describe('artScores', () => {
  const votes = [v('x1', 'y1', 'a', 'b'), v('y1', 'x2', 'b', 'a'), v('x1', 'x2', 'a', 'tie')];
  it('两项分别出分；胜负平按左右换算到每件作品；没被比较的作品 1000、区间 null', () => {
    const r = artScores(W, votes, O);
    const x1 = r.looks.works.find(w => w.alias === 'x1')!;
    expect(x1).toMatchObject({ key: 'A/t/a1', wins: 2, losses: 0, ties: 0 });
    // 好读：x1 vs y1 选 b（y1 胜），y1 vs x2 选 a（y1 胜），x1 vs x2 平
    expect(r.read.works.find(w => w.alias === 'y1')).toMatchObject({ wins: 2, losses: 0, ties: 0 });
    expect(r.read.works.find(w => w.alias === 'x2')).toMatchObject({ wins: 0, losses: 1, ties: 1 });
    const z = r.looks.works.find(w => w.alias === 'z')!;
    expect(z).toMatchObject({ rating: 1000, ci: null, wins: 0, losses: 0, ties: 0 });
    expect(r.looks.works.map(w => w.rating)).toEqual([...r.looks.works.map(w => w.rating)].sort((a, b) => b - a));
  });
  it('按模型聚合：只算参赛作品（锚点不计）', () => {
    const r = artScores(W, votes, O);
    expect(r.looks.models.map(m => m.contestant).sort()).toEqual(['A', 'B']);
    const a = r.looks.models.find(m => m.contestant === 'A')!;
    const ws = r.looks.works.filter(w => w.contestant === 'A');
    expect(a.works).toBe(2);
    expect(a.mean).toBeCloseTo((ws[0]!.rating + ws[1]!.rating) / 2, 6);
  });
  it('模型的作品一件都没被比较：模型区间为 null，而不是 [1000, 1000]', () => {
    const r = artScores(W, [v('y1', 'z', 'a')], O);
    expect(r.looks.models.find(m => m.contestant === 'A')).toMatchObject({ mean: 1000, ci: null });
    expect(r.looks.models.find(m => m.contestant === 'B')!.ci).not.toBeNull();
  });
  it('同一种子结果相同；区间包含点估计', () => {
    const r1 = artScores(W, votes, O);
    expect(artScores(W, votes, O)).toEqual(r1);
    for (const w of r1.looks.works) if (w.ci) expect(w.ci[0] <= w.rating + 1e-9 && w.rating <= w.ci[1] + 1e-9).toBe(true);
  });
  it('投票里有不认识的作品：报错并提示盲评集可能重新生成过', () => {
    expect(() => artScores(W, [v('x1', 'gone', 'a')], O)).toThrow(/不认识.*gone.*重新生成/);
  });
  it('自己比自己：报错', () => {
    expect(() => artScores(W, [v('x1', 'x1', 'a')], O)).toThrow(/同一件作品/);
  });
});

describe('parseVotes', () => {
  it('合法文件通过；缺字段或选项不对时报中文错误', () => {
    expect(parseVotes({ version: 1, campaign: 'c', votes: [v('a', 'b', 'a')] }).votes).toHaveLength(1);
    expect(() => parseVotes({ version: 1, campaign: 'c', votes: [{ a: 'a', b: 'b', looks: 'left', read: 'a', at: '' }] })).toThrow(/投票文件格式不对/);
    expect(() => parseVotes({ votes: [] })).toThrow(/投票文件格式不对/);
  });
});

describe('投票格式 v2：四题、可只答部分题', () => {
  const at = '2026-12-05T00:00:00Z';
  it('v1 文件读成 v2：looks / read 保留，appeal / smooth 未答', () => {
    const f = parseVotes({ version: 1, campaign: 'c', votes: [v('a', 'b', 'a', 'b')] });
    expect(f.version).toBe(2);
    expect(f.votes[0]).toMatchObject({ looks: 'a', read: 'b' });
    expect(f.votes[0]!.appeal).toBeUndefined();
  });
  it('v2 四题齐全、只答部分题都合法；一题都没答报错', () => {
    expect(parseVotes({ version: 2, campaign: 'c', votes: [{ a: 'a', b: 'b', at, looks: 'a', read: 'tie', appeal: 'b', smooth: 'a' }] }).votes).toHaveLength(1);
    expect(parseVotes({ version: 2, campaign: 'c', votes: [{ a: 'a', b: 'b', at, smooth: 'b' }] }).votes).toHaveLength(1);
    expect(() => parseVotes({ version: 2, campaign: 'c', votes: [{ a: 'a', b: 'b', at }] })).toThrow(/至少要答一题/);
    expect(() => parseVotes({ version: 2, campaign: 'c', votes: [{ a: 'a', b: 'b', at, smooth: 'left' }] })).toThrow(/投票文件格式不对/);
  });
  it('每题只用答了这一题的票：旧票不影响好看 / 流畅', () => {
    const votes: Vote[] = [v('x1', 'y1', 'a', 'a'), v('x1', 'y1', 'a', 'a'), { a: 'x1', b: 'y1', at, appeal: 'b', smooth: 'b' }];
    const r = artScores(W, votes, O);
    expect(r.looks.works.find(w => w.alias === 'x1')).toMatchObject({ wins: 2, losses: 0 });
    expect(r.appeal.works.find(w => w.alias === 'x1')).toMatchObject({ wins: 0, losses: 1 });
    expect(r.smooth.works.find(w => w.alias === 'y1')).toMatchObject({ wins: 1, losses: 0 });
    expect(r.appeal.works.find(w => w.alias === 'x2')!.ci).toBeNull();
  });
});

describe('加权 Bradley–Terry 与 AI/人工混合投票', () => {
  const at = '2026-12-07T00:00:00Z';
  it('高权重人工票能压过低权重 AI 票', () => {
    // AI 投 2 票给 x1（每票权重 0.25，共 0.5）；人工投 1 票给 y1（权重 1.0）
    const votes: Vote[] = [
      { a: 'x1', b: 'y1', at, looks: 'a', source: 'ai', rater: 'ai:test' },
      { a: 'x1', b: 'y1', at, looks: 'a', source: 'ai', rater: 'ai:test' },
      { a: 'x1', b: 'y1', at, looks: 'b', source: 'human', rater: 'author' },
    ];
    const r = artScores(W, votes, { ...O, aiWeight: 0.25 });
    const x1 = r.looks.works.find(w => w.alias === 'x1')!;
    const y1 = r.looks.works.find(w => w.alias === 'y1')!;
    expect(y1.rating).toBeGreaterThan(x1.rating);
    expect(x1).toMatchObject({ humanVotes: 1, aiVotes: 2 });
  });
  it('文件级 source / rater / weight 自动继承到每条票', () => {
    const f = parseVotes({
      version: 2, campaign: 'c', source: 'ai', rater: 'ai:gemini', weight: 0.3,
      votes: [{ a: 'x1', b: 'y1', at, looks: 'a' }],
    });
    expect(f.votes[0]).toMatchObject({ source: 'ai', rater: 'ai:gemini', weight: 0.3 });
  });
});
