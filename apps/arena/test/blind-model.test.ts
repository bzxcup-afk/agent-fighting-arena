import { describe, it, expect } from 'vitest';
import type { Vote } from '@arena/eval';
import { allPairs, chainAt, chainPlan, exportVotes, importVotes, loadGate, loadVotes, nextPair, pairCount, progress, QUESTIONS, saveVotes, smartNextPair } from '../src/blind-model';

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
  it('smartNextPair：优先挑选人工票数最少且估算分最接近的同梯队对子', () => {
    const hint = {
      rating: new Map([['p', 1200], ['q', 800], ['r', 1180]]),
      humanVotes: new Map([['p', 10], ['q', 10], ['r', 0]]),
    };
    // r 是 0 票新模型，且 r(1180) 与 p(1200) 分差 20 远小于 r 与 q(800) 的 380
    const pick = smartNextPair(ids, [], hint, () => 0)!;
    expect([pick.a, pick.b].sort()).toEqual(['p', 'r']);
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
    expect(JSON.parse(text)).toMatchObject({ version: 2, campaign: 'c1' });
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

describe('投票格式 v2（四题）', () => {
  const at = '2026-12-05T00:00:00Z';
  it('导出写 version 2；四题的票能存能读', () => {
    const vote: Vote = { a: 'p', b: 'q', at, looks: 'a', read: 'b', appeal: 'tie', smooth: 'a' };
    expect(JSON.parse(exportVotes('c', [vote]))).toEqual({ version: 2, campaign: 'c', votes: [vote] });
    expect(importVotes('c', exportVotes('c', [vote]), [])).toEqual([vote]);
  });
  it('旧的 version 1 文件照常导入', () => {
    const old = JSON.stringify({ version: 1, campaign: 'c', votes: [v('p', 'q')] });
    expect(importVotes('c', old, [])).toHaveLength(1);
  });
  it('一题没答、多了不认识的字段、答案不对：拒绝', () => {
    for (const bad of [{ a: 'p', b: 'q', at }, { a: 'p', b: 'q', at, looks: 'a', color: 'a' }, { a: 'p', b: 'q', at, smooth: 'left' }]) {
      expect(() => importVotes('c', JSON.stringify({ version: 2, campaign: 'c', votes: [bad] }), [])).toThrow(/投票文件格式不对/);
    }
  });
  it('题目顺序与 eval 的 CRITERIA 一致', () => {
    expect(QUESTIONS.map(q => q.key)).toEqual(['looks', 'read', 'appeal', 'smooth']);
  });
});

describe('连播', () => {
  const lengths = { idle: 10, walk_f: 40, dash_f: 18, move_5L: 20, move_super: 50, knockdown: 30, win: 60, block_stand: 8 };
  it('按 待机 → 移动 → 招式（按槽位顺序）→ 倒地 → 胜利 → 待机 串起来；没有的动作跳过；待机至少放 30 帧', () => {
    const plan = chainPlan(lengths, ['5L', '5H', 'super']);
    expect(plan.map(p => p.group)).toEqual(['idle', 'walk_f', 'dash_f', 'move_5L', 'move_super', 'knockdown', 'win', 'idle']);
    expect(plan[0]!.len).toBe(30);
    expect(plan[3]!.len).toBe(20);
  });
  it('chainAt：落在第几段第几帧，播完循环', () => {
    const plan = [{ group: 'idle', len: 30 }, { group: 'move_5L', len: 20 }];
    expect(chainAt(plan, 0)).toEqual({ group: 'idle', frame: 0, step: 0 });
    expect(chainAt(plan, 35)).toEqual({ group: 'move_5L', frame: 5, step: 1 });
    expect(chainAt(plan, 50)).toEqual({ group: 'idle', frame: 0, step: 0 });
    expect(chainAt([], 3)).toBeNull();
  });
});
