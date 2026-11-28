import { describe, it, expect } from 'vitest';
import type { Board, BoardMatch, BoardWork } from '@arena/eval';
import { entriesForReplay, pairCell, pairGames, pct, previewHref, ranked, replayHref } from '../src/board-model';

const ws = (key: string, fighterId: string, rate: number, grate: number | null): BoardWork => ({
  key, entryId: key.replace(/[^A-Za-z0-9.-]+/g, '-'), kind: key.startsWith('anchor/') ? 'anchor' : 'entry',
  contestant: key.startsWith('anchor/') ? null : key.split('/')[0]!, attempt: 1, fighterId, name: fighterId, author: null, hash: null,
  own: { key, played: 4, score: rate * 4, rate, vsCrossModel: { played: 0, rate: 0 } },
  generic: grate === null ? null : { key, played: 4, score: grate * 4, rate: grate, vsCrossModel: { played: 0, rate: 0 } },
});
const m = (index: number, p1: string, p2: string, winner: 0 | 1 | null, startX = 1500, seed = index): BoardMatch =>
  ({ index, p1, p2, winner, reason: 'match', wins: [0, 0], frames: 100, startX, seed });

const board: Board = {
  version: 1, name: 'c1', contestants: [],
  works: [ws('G/t/a3', 'silk-fox', 0.4, 0.7), ws('anchor/silk-fox', 'silk-fox', 0.6, 0.3)],
  models: { own: [], generic: null }, sub: [], pricingSource: null,
  matches: {
    own: [m(0, 'G/t/a3', 'anchor/silk-fox', 0, 2500), m(1, 'G/t/a3', 'anchor/silk-fox', null, 1500), m(2, 'anchor/silk-fox', 'G/t/a3', 0), m(3, 'anchor/silk-fox', 'G/t/a3', 1)],
    generic: null,
  },
};

describe('排名与对阵', () => {
  it('ranked：按该模式得分率从高到低；通用 AI 未运行时返回空', () => {
    expect(ranked(board, 'own').map(w => w.key)).toEqual(['anchor/silk-fox', 'G/t/a3']);
    expect(ranked({ ...board, works: board.works.map(w => ({ ...w, generic: null })) }, 'generic')).toEqual([]);
  });
  it('pairCell：a 对 b 的得分（两边都算，平局 0.5）', () => {
    // G 当 P1：赢 1、平 1 → 1.5；G 当 P2：输 1（index 2）、赢 1（index 3）→ 1
    expect(pairCell(board, 'own', 'G/t/a3', 'anchor/silk-fox')).toEqual({ score: 2.5, played: 4 });
    expect(pairCell(board, 'own', 'anchor/silk-fox', 'G/t/a3')).toEqual({ score: 1.5, played: 4 });
    expect(pairCell(board, 'generic', 'G/t/a3', 'anchor/silk-fox')).toEqual({ score: 0, played: 0 });
  });
  it('pairGames：分成 a 当 P1 / b 当 P1 两组，按起始距离、种子排序', () => {
    const g = pairGames(board, 'own', 'G/t/a3', 'anchor/silk-fox');
    expect(g.aAsP1.map(x => x.index)).toEqual([1, 0]);
    expect(g.bAsP1.map(x => x.index)).toEqual([2, 3]);
  });
  it('链接', () => {
    expect(replayHref('p2 first', 'own', 12)).toBe('?mode=replay&campaign=p2+first&set=own&match=12');
    expect(previewHref('c1', 'G-t-a3')).toBe('?mode=preview&campaign=c1&p1=G-t-a3&view=side');
    expect(pct(0.4123)).toBe('41.2%');
    expect(pct(null)).toBe('—');
  });
});

describe('entriesForReplay', () => {
  const index = [{ id: 'G-t-a3' }, { id: 'anchor-silk-fox' }, { id: 'silk-fox' }];
  const rec = (p1: string, p2: string) => ({ p1: { id: p1 }, p2: { id: p2 } });
  it('同名角色按作品键区分（战役回放带 job）', () => {
    const raw = { job: { p1: { key: 'anchor/silk-fox' }, p2: { key: 'G/t/a3' } }, record: rec('silk-fox', 'silk-fox') };
    expect(entriesForReplay(raw, index, board).map(e => e.id)).toEqual(['anchor-silk-fox', 'G-t-a3']);
  });
  it('没有战役：沿用角色 id', () => {
    expect(entriesForReplay({ record: rec('silk-fox', 'silk-fox') }, index, null).map(e => e.id)).toEqual(['silk-fox', 'silk-fox']);
    expect(entriesForReplay(rec('silk-fox', 'silk-fox'), index, null).map(e => e.id)).toEqual(['silk-fox', 'silk-fox']);
  });
  it('战役回放缺 job 或作品不在榜上：报错说明原因', () => {
    expect(() => entriesForReplay({ record: rec('silk-fox', 'silk-fox') }, index, board)).toThrow(/作品键/);
    const raw = { job: { p1: { key: 'X/t/a1' }, p2: { key: 'G/t/a3' } }, record: rec('a', 'b') };
    expect(() => entriesForReplay(raw, index, board)).toThrow(/X\/t\/a1/);
  });
  it('角色 id 不在列表：报错', () => {
    expect(() => entriesForReplay(rec('nope', 'silk-fox'), index, null)).toThrow(/nope/);
  });
});
