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
