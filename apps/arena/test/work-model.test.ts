import { describe, it, expect } from 'vitest';
import type { Board, BoardMatch, BoardWork, WorkUsage } from '@arena/eval';
import { makeTestFighter } from '@arena/spec/testing';
import { moveRows, opponents, usageSummary, workHref } from '../src/work-model';

const def = makeTestFighter('t');
const slots = Object.keys(def.moves);
const usage = (s: WorkUsage['slots']): WorkUsage => ({ matches: 4, rounds: 10, slots: s, damageDealt: 3000, damageTaken: 2000, punished: 6 });

describe('moveRows', () => {
  it('没有统计时只给帧数据与成本，统计列为 null，最后一行是投', () => {
    const rows = moveRows(def, { total: 500, budget: 1000, costs: { [slots[0]!]: 70 } }, null);
    expect(rows.map(r => r.slot)).toEqual([...slots, 'throw']);
    const first = rows[0]!;
    expect(first.startup).toBe(def.moves[slots[0] as keyof typeof def.moves]!.startup);
    expect(first.cost).toBe(70);
    expect(first.uses).toBeNull();
    expect(first.flags).toEqual([]);
    expect(rows.at(-1)).toMatchObject({ slot: 'throw', startup: null, cost: null });
  });
  it('比例按使用次数算；伤害占比按全部招式的总伤害算；没用过的标"没用过"、比例为 null', () => {
    const [a, b] = slots as [string, string];
    const rows = moveRows(def, null, usage({ [a]: { uses: 20, hit: 10, block: 2, whiff: 8, damage: 600 }, [b]: { uses: 0, hit: 0, block: 0, whiff: 0, damage: 0 }, throw: { uses: 5, hit: 5, block: 0, whiff: 0, damage: 400 } }));
    const ra = rows.find(r => r.slot === a)!;
    expect(ra).toMatchObject({ uses: 20, hitRate: 0.5, blockRate: 0.1, whiffRate: 0.4, damageShare: 0.6 });
    expect(ra.flags).toEqual(['常挥空', '主要伤害来源']);
    expect(rows.find(r => r.slot === b)).toMatchObject({ uses: 0, hitRate: null, whiffRate: null, flags: ['没用过'] });
    expect(rows.find(r => r.slot === 'throw')).toMatchObject({ uses: 5, hitRate: 1, damageShare: 0.4 });
    const c = rows.find(r => r.slot === slots[2]);
    if (c) expect(c.flags).toEqual(['没用过']);
  });
  it('样本太少（<10 次）时不标"常挥空"', () => {
    const [a] = slots as [string];
    const rows = moveRows(def, null, usage({ [a]: { uses: 2, hit: 0, block: 0, whiff: 2, damage: 0 } }));
    expect(rows.find(r => r.slot === a)!.flags).toEqual([]);
  });
});

describe('usageSummary', () => {
  it('每局伤害、每场被确反；没有对局时为 null', () => {
    expect(usageSummary(usage({}))).toEqual({ matches: 4, rounds: 10, dealtPerRound: 300, takenPerRound: 200, punishedPerMatch: 1.5 });
    expect(usageSummary({ matches: 0, rounds: 0, slots: {}, damageDealt: 0, damageTaken: 0, punished: 0 })).toMatchObject({ dealtPerRound: null, punishedPerMatch: null });
  });
});

describe('opponents', () => {
  const w = (key: string, name: string) => ({ key, name } as BoardWork);
  const m = (index: number, p1: string, p2: string, winner: 0 | 1 | null): BoardMatch => ({ index, p1, p2, winner, reason: 'match', wins: [0, 0], frames: 1, startX: 1500, seed: index });
  const board = {
    works: [w('A', '甲'), w('B', '乙'), w('C', '丙')],
    matches: { own: [m(0, 'A', 'B', 0), m(1, 'B', 'A', 0), m(2, 'A', 'C', null), m(3, 'C', 'A', 1)], generic: null },
  } as unknown as Board;
  it('逐个对手：两边都算的得分率；胜、负、平各给第一场的回放；按得分率从低到高', () => {
    expect(opponents(board, 'own', 'A')).toEqual([
      { key: 'B', name: '乙', played: 2, score: 1, rate: 0.5, win: 0, loss: 1, draw: null },
      { key: 'C', name: '丙', played: 2, score: 1.5, rate: 0.75, win: 3, loss: null, draw: 2 },
    ]);
  });
  it('全胜时没有负局回放', () => {
    const b = { works: [w('A', '甲'), w('B', '乙')], matches: { own: [m(5, 'A', 'B', 0), m(6, 'B', 'A', 1)], generic: null } } as unknown as Board;
    expect(opponents(b, 'own', 'A')).toEqual([{ key: 'B', name: '乙', played: 2, score: 2, rate: 1, win: 5, loss: null, draw: null }]);
  });
  it('该模式没有对局：返回空', () => {
    expect(opponents(board, 'generic', 'A')).toEqual([]);
  });
});

describe('workHref', () => {
  it('钉住版本与作品条目', () => {
    expect(Object.fromEntries(new URLSearchParams(workHref({ name: 'p2-first', v: 2 }, 'A-t-a1').slice(1)))).toEqual({ mode: 'work', campaign: 'p2-first', v: '2', entry: 'A-t-a1' });
    expect(new URLSearchParams(workHref({ name: 'c', v: 1 }, 'e', 'generic').slice(1)).get('set')).toBe('generic');
  });
});
