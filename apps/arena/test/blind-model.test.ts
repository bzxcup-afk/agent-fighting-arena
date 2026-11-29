import { describe, it, expect } from 'vitest';
import type { Vote } from '@arena/eval';
import { allPairs, exportVotes, importVotes, loadGate, loadVotes, nextPair, pairCount, progress, saveVotes } from '../src/blind-model';

const v = (a: string, b: string, at = '2026-11-29T00:00:00Z'): Vote => ({ a, b, looks: 'a', read: 'tie', at });
const ids = ['p', 'q', 'r'];

describe('选对', () => {
  it('allPairs：无序、不重复', () => {
    expect(allPairs(ids)).toEqual([['p', 'q'], ['p', 'r'], ['q', 'r']]);
  });
  it('pairCount：不分左右', () => {
    expect(pairCount([v('p', 'q'), v('q', 'p')], 'p', 'q')).toBe(2);
  });
  it('nextPair：总挑被比较次数最少的一对；左右由随机数决定', () => {
    const votes = [v('p', 'q'), v('p', 'r')];
    const n = nextPair(ids, votes, () => 0)!;
    expect([n.a, n.b].sort()).toEqual(['q', 'r']);
    const flipped = nextPair(ids, votes, () => 0.99)!;
    expect([flipped.a, flipped.b].sort()).toEqual(['q', 'r']);
    expect(flipped.a).not.toBe(n.a);
  });
  it('nextPair：少于两件作品返回 null', () => {
    expect(nextPair(['p'], [])).toBeNull();
  });
  it('progress：比较过的对数、总对数、票数', () => {
    expect(progress(ids, [v('p', 'q'), v('q', 'p')])).toEqual({ pairs: 1, total: 3, votes: 2 });
  });
});

describe('存取与导入导出', () => {
  const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, x: string) => void m.set(k, x), m }; };
  it('按战役分开存；读不到或坏数据时返回空', () => {
    const s = mem();
    saveVotes(s, 'c1', [v('p', 'q')]);
    expect(loadVotes(s, 'c1')).toHaveLength(1);
    expect(loadVotes(s, 'c2')).toEqual([]);
    s.setItem('arena-blind-c3', '{bad');
    expect(loadVotes(s, 'c3')).toEqual([]);
  });
  it('导出再导入：合并且去重（同一对、同一时刻的票只算一次）', () => {
    const text = exportVotes('c1', [v('p', 'q', 't1'), v('q', 'r', 't2')]);
    expect(JSON.parse(text)).toMatchObject({ version: 1, campaign: 'c1' });
    const merged = importVotes('c1', text, [v('p', 'q', 't1')]);
    expect(merged).toHaveLength(2);
    expect(importVotes('c1', text, merged)).toHaveLength(2);
  });
  it('导入别的战役或坏文件：报错，不改现有投票', () => {
    const cur = [v('p', 'q')];
    expect(() => importVotes('c1', exportVotes('c2', []), cur)).toThrow(/属于战役 c2/);
    expect(() => importVotes('c1', '{bad', cur)).toThrow(/不是合法的 JSON/);
    expect(() => importVotes('c1', '{"version":1,"campaign":"c1","votes":[{"a":"p"}]}', cur)).toThrow(/格式不对/);
    expect(cur).toHaveLength(1);
  });
});

describe('loadGate', () => {
  it('只有最近一次开始的加载算数：先开始的加载完成时已过期', () => {
    const g = loadGate();
    const t1 = g.start();
    const t2 = g.start();
    expect(g.current(t1)).toBe(false);
    expect(g.current(t2)).toBe(true);
  });
});

describe('存储里有坏票', () => {
  it('只丢掉坏的那条，其余投票保留', () => {
    const m = new Map<string, string>();
    m.set('arena-blind-c1', JSON.stringify([v('p', 'q'), { a: 'p' }, v('q', 'r', 't2')]));
    expect(loadVotes({ getItem: (k: string) => m.get(k) ?? null }, 'c1')).toHaveLength(2);
  });
});
