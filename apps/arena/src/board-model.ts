import { t, withLanguage } from './i18n';
import type { Board, BoardMatch, BoardMode, BoardWork, EngineState, VersionEntry } from '@arena/eval';

/** 一个战役的一个已发布版本 */
export interface CampaignRef { name: string; v: number }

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

const refQuery = (r: CampaignRef) => ({ campaign: r.name, v: String(r.v) });
export const boardHref = (r: CampaignRef, set?: BoardMode) =>
  withLanguage(`?${new URLSearchParams({ mode: 'board', ...refQuery(r), ...(set ? { set } : {}) })}`);
export const replayHref = (r: CampaignRef, mode: BoardMode, index: number) =>
  withLanguage(`?${new URLSearchParams({ mode: 'replay', ...refQuery(r), set: mode, match: String(index) })}`);
export const previewHref = (r: CampaignRef, entry: string) =>
  withLanguage(`?${new URLSearchParams({ mode: 'preview', ...refQuery(r), p1: entry, view: 'side' })}`);

export const engineLabel = (e: EngineState | null) => (e ? `${e.commit.slice(0, 7)}${e.dirty ? t("（有未提交改动）") : ''}` : t("未记录"));

/** 版本下拉框：新版本在前 */
export function versionOptions(versions: VersionEntry[], cur: number): { v: number; label: string; selected: boolean }[] {
  const latest = Math.max(...versions.map(e => e.v));
  return [...versions].sort((a, b) => b.v - a.v).map(e => ({
    v: e.v, label: `v${e.v} · ${e.publishedAt.slice(0, 10)}${e.v === latest ? " " + t("· 最新") : ''}`, selected: e.v === cur,
  }));
}

interface RawReplay { job?: { p1?: { key?: string }; p2?: { key?: string } }; record?: { p1?: { id?: string }; p2?: { id?: string } }; p1?: { id?: string }; p2?: { id?: string } }

/**
 * 回放 → 两边的角色条目。
 * 战役回放：按 job 里的作品键找（不同作品的角色 id 可能相同）；普通回放：按记录里的角色 id 找。
 */
export function entriesForReplay<E extends { id: string }>(raw: unknown, index: E[], board: Board | null): [E, E] {
  const r = (raw ?? {}) as RawReplay;
  const find = (id: string, what: string) => {
    const e = index.find(x => x.id === id);
    if (!e) throw new Error(t("回放里的{0} \"{1}\" 不在当前角色列表里", what, id));
    return e;
  };
  if (board) {
    const keys = [r.job?.p1?.key, r.job?.p2?.key];
    if (!keys[0] || !keys[1]) throw new Error(t("战役回放缺少作品键（job.p1.key / job.p2.key），无法区分同名角色"));
    return keys.map(k => {
      const w = board.works.find(x => x.key === k);
      if (!w) throw new Error(t("回放里的作品 \"{0}\" 不在战役 {1} 的榜上", k, board.name));
      return find(w.entryId, t("作品"));
    }) as [E, E];
  }
  const rec = r.record ?? r;
  return [find(rec.p1?.id ?? '', t("角色")), find(rec.p2?.id ?? '', t("角色"))];
}

interface RawSides { job?: { balance?: string; p1?: { balance?: string }; p2?: { balance?: string } }; record?: RawRecordSides; balance?: string; p1?: { balance?: string | null }; p2?: { balance?: string | null } }
type RawRecordSides = Pick<RawSides, 'balance' | 'p1' | 'p2'>;

/**
 * 回放每一方该按哪个平衡版本加载（同 @arena/harness 的 sideBalance）：优先记录里这一方的 balance（null = 来源不明），
 * 旧记录退回循环赛任务里的作品版本、任务版本、对局版本。rules-0.7 下决定是否补飞行道具帧。
 */
export function replaySideBalances(raw: unknown): [string | undefined, string | undefined] {
  const r = (raw ?? {}) as RawSides;
  const rec: RawRecordSides = r.record ?? r;
  const one = (i: 0 | 1): string | undefined => {
    const side = i === 0 ? rec.p1 : rec.p2;
    if (side && side.balance !== undefined) return side.balance ?? undefined;
    return (i === 0 ? r.job?.p1 : r.job?.p2)?.balance ?? r.job?.balance ?? rec.balance;
  };
  return [one(0), one(1)];
}

export const artLabel = (rating: number, ci: [number, number] | null) =>
  `${Math.round(rating)}${t("（{0}）", ci ? `${Math.round(ci[0])}–${Math.round(ci[1])}` : t("未被比较"))}`;
