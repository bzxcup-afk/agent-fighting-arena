import { describe, it, expect } from 'vitest';
import type { Board, BoardMatch, BoardWork } from '@arena/eval';
import { artLabel, boardHref, engineLabel, entriesForReplay, pairCell, pairGames, pct, previewHref, ranked, replayHref, replaySideBalances, versionOptions } from '../src/board-model';

const ws = (key: string, fighterId: string, rate: number, grate: number | null): BoardWork => ({
  key, entryId: key.replace(/[^A-Za-z0-9.-]+/g, '-'), kind: key.startsWith('anchor/') ? 'anchor' : 'entry',
  contestant: key.startsWith('anchor/') ? null : key.split('/')[0]!, attempt: 1, fighterId, name: fighterId, author: null, hash: null,
  prov: { packHash: 'p'.repeat(64), brainHash: 'b'.repeat(64), builder: null, image: null, imageId: null, hashVersion: null },
  own: { key, played: 4, score: rate * 4, rate, vsCrossModel: { played: 0, rate: 0 } },
  generic: grate === null ? null : { key, played: 4, score: grate * 4, rate: grate, vsCrossModel: { played: 0, rate: 0 } },
});
const m = (index: number, p1: string, p2: string, winner: 0 | 1 | null, startX = 1500, seed = index): BoardMatch =>
  ({ index, p1, p2, winner, reason: 'match', wins: [0, 0], frames: 100, startX, seed });

const board: Board = {
  version: 2, name: 'c1', contestants: [],
  works: [ws('G/t/a3', 'silk-fox', 0.4, 0.7), ws('anchor/silk-fox', 'silk-fox', 0.6, 0.3)],
  models: { own: [], generic: null }, sub: [], pricingSource: null,
  matches: {
    own: [m(0, 'G/t/a3', 'anchor/silk-fox', 0, 2500), m(1, 'G/t/a3', 'anchor/silk-fox', null, 1500), m(2, 'anchor/silk-fox', 'G/t/a3', 0), m(3, 'anchor/silk-fox', 'G/t/a3', 1)],
    generic: null,
  },
  snapshot: {
    v: 1, id: 'i'.repeat(64), publishedAt: '2026-11-29T00:00:00.000Z', publisher: null, bootstrap: { iterations: 1, seed: 1 },
    tournament: { own: { rules: 'rules-0.3', balance: 'bal-0', delay: 10, startXs: [1500], repeats: 1, seed: 1, engine: null, matches: 4, replayDigest: 'd'.repeat(64) }, generic: null },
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
  it('百分比', () => {
    expect(pct(0.4123)).toBe('41.2%');
    expect(pct(null)).toBe('—');
  });
});

describe('链接都带上版本号', () => {
  const ref = { name: 'p2 first', v: 2 };
  const q = (href: string) => Object.fromEntries(new URLSearchParams(href.slice(1)));
  it('回放、预览、排名页链接都钉住当前版本', () => {
    expect(q(replayHref(ref, 'own', 12))).toEqual({ mode: 'replay', campaign: 'p2 first', v: '2', set: 'own', match: '12' });
    expect(q(previewHref(ref, 'G-t-a3'))).toEqual({ mode: 'preview', campaign: 'p2 first', v: '2', p1: 'G-t-a3', view: 'side' });
    expect(q(boardHref(ref))).toEqual({ mode: 'board', campaign: 'p2 first', v: '2' });
    expect(q(boardHref(ref, 'generic'))).toEqual({ mode: 'board', campaign: 'p2 first', v: '2', set: 'generic' });
  });
});

describe('版本显示', () => {
  it('engineLabel：短提交号；有未提交改动时注明；没有记录时写"未记录"', () => {
    expect(engineLabel({ commit: 'abcdef1234', dirty: false })).toBe('abcdef1');
    expect(engineLabel({ commit: 'abcdef1234', dirty: true })).toBe('abcdef1（有未提交改动）');
    expect(engineLabel(null)).toBe('未记录');
  });
  it('versionOptions：新版本在前，标出最新与当前', () => {
    const vs = [
      { v: 1, id: 'a', publishedAt: '2026-11-29T01:00:00.000Z', publisher: null },
      { v: 2, id: 'b', publishedAt: '2026-12-01T01:00:00.000Z', publisher: null },
    ];
    expect(versionOptions(vs, 1)).toEqual([
      { v: 2, label: 'v2 · 2026-12-01 · 最新', selected: false },
      { v: 1, label: 'v1 · 2026-11-29', selected: true },
    ]);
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

describe('artLabel', () => {
  it('评分取整，附区间；没被比较时写"未被比较"', () => {
    expect(artLabel(1043.6, [990.2, 1101.9])).toBe('1044（990–1102）');
    expect(artLabel(1000, null)).toBe('1000（未被比较）');
  });
});

describe('回放每一方的平衡版本', () => {
  it('优先记录里这一方的版本，null 为来源不明；旧记录退回任务和对局版本', () => {
    expect(replaySideBalances({ record: { balance: 'bal-4', p1: { balance: 'bal-3' }, p2: { balance: null } } })).toEqual(['bal-3', undefined]);
    expect(replaySideBalances({ job: { balance: 'bal-3', p2: { balance: 'bal-2' } }, record: { balance: 'bal-4', p1: {}, p2: {} } })).toEqual(['bal-3', 'bal-2']);
    expect(replaySideBalances({ balance: 'bal-2', p1: {}, p2: {} })).toEqual(['bal-2', 'bal-2']);
  });
});
