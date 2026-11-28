import type { Board, BoardMatch, BoardMode, BoardWork } from '@arena/eval';

export interface Cell { score: number; played: number }

export const pct = (x: number | null | undefined) => (x === null || x === undefined ? '—' : `${(x * 100).toFixed(1)}%`);

const scoreOf = (w: BoardWork, mode: BoardMode) => (mode === 'own' ? w.own : w.generic);

/** 该模式下有成绩的作品，按得分率从高到低（同分按键） */
export function ranked(board: Board, mode: BoardMode): BoardWork[] {
  return board.works
    .filter(w => scoreOf(w, mode))
    .sort((a, b) => scoreOf(b, mode)!.rate - scoreOf(a, mode)!.rate || a.key.localeCompare(b.key));
}

const matchesOf = (board: Board, mode: BoardMode) => (mode === 'own' ? board.matches.own : board.matches.generic) ?? [];

/** a 对 b 的总得分：a 当 P1 和当 P2 的场次都算，胜 1、平 0.5 */
export function pairCell(board: Board, mode: BoardMode, a: string, b: string): Cell {
  let score = 0, played = 0;
  for (const m of matchesOf(board, mode)) {
    const side = m.p1 === a && m.p2 === b ? 0 : m.p1 === b && m.p2 === a ? 1 : -1;
    if (side < 0) continue;
    played++;
    score += m.winner === null ? 0.5 : m.winner === side ? 1 : 0;
  }
  return { score, played };
}

const byStart = (x: BoardMatch, y: BoardMatch) => x.startX - y.startX || x.seed - y.seed;

/** 换边对局：a 当 P1 的一组、b 当 P1 的一组 */
export function pairGames(board: Board, mode: BoardMode, a: string, b: string): { aAsP1: BoardMatch[]; bAsP1: BoardMatch[] } {
  const all = matchesOf(board, mode);
  return {
    aAsP1: all.filter(m => m.p1 === a && m.p2 === b).sort(byStart),
    bAsP1: all.filter(m => m.p1 === b && m.p2 === a).sort(byStart),
  };
}

export const replayHref = (campaign: string, mode: BoardMode, index: number) =>
  `?${new URLSearchParams({ mode: 'replay', campaign, set: mode, match: String(index) })}`;
export const previewHref = (campaign: string, entry: string) =>
  `?${new URLSearchParams({ mode: 'preview', campaign, p1: entry, view: 'side' })}`;

interface RawReplay { job?: { p1?: { key?: string }; p2?: { key?: string } }; record?: { p1?: { id?: string }; p2?: { id?: string } }; p1?: { id?: string }; p2?: { id?: string } }

/**
 * 回放 → 两边的角色条目。
 * 战役回放：按 job 里的作品键找（不同作品的角色 id 可能相同）；普通回放：按记录里的角色 id 找。
 */
export function entriesForReplay<E extends { id: string }>(raw: unknown, index: E[], board: Board | null): [E, E] {
  const r = (raw ?? {}) as RawReplay;
  const find = (id: string, what: string) => {
    const e = index.find(x => x.id === id);
    if (!e) throw new Error(`回放里的${what} "${id}" 不在当前角色列表里`);
    return e;
  };
  if (board) {
    const keys = [r.job?.p1?.key, r.job?.p2?.key];
    if (!keys[0] || !keys[1]) throw new Error('战役回放缺少作品键（job.p1.key / job.p2.key），无法区分同名角色');
    return keys.map(k => {
      const w = board.works.find(x => x.key === k);
      if (!w) throw new Error(`回放里的作品 "${k}" 不在战役 ${board.name} 的榜上`);
      return find(w.entryId, '作品');
    }) as [E, E];
  }
  const rec = r.record ?? r;
  return [find(rec.p1?.id ?? '', '角色'), find(rec.p2?.id ?? '', '角色')];
}
