import { withLanguage } from './i18n';
import { moveInfo } from '@arena/ai-runtime';
import type { Board, BoardMode, WorkCost, WorkUsage } from '@arena/eval';
import type { CompiledFighter, CompiledMove } from '@arena/spec';
import { ALL_SLOTS } from '@arena/spec';
import type { CampaignRef } from './board-model';

export interface MoveRow {
  slot: string; block: string;
  startup: number | null; active: number | null; recovery: number | null;
  damage: number | null; onHit: number | null; onBlock: number | null; reach: number | null;
  cost: number | null;
  uses: number | null; hitRate: number | null; blockRate: number | null; whiffRate: number | null; damageShare: number | null;
  flags: string[];
}

/** 挥空提示需要的最少使用次数 */
const MIN_SAMPLE = 10;
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

/** 招式表：帧数据（moveInfo 同口径）+ 报名成本 + 实际使用统计；最后一行是公共的投 */
export function moveRows(def: CompiledFighter, cost: WorkCost | null | undefined, usage: WorkUsage | null | undefined): MoveRow[] {
  const total = usage ? Object.values(usage.slots).reduce((a, s) => a + s.damage, 0) : 0;
  const stats = (key: string) => {
    if (!usage) return { uses: null, hitRate: null, blockRate: null, whiffRate: null, damageShare: null, flags: [] as string[] };
    const s = usage.slots[key] ?? { uses: 0, hit: 0, block: 0, whiff: 0, damage: 0 };
    const whiffRate = ratio(s.whiff, s.uses);
    const damageShare = ratio(s.damage, total);
    const flags: string[] = [];
    if (s.uses === 0) flags.push('没用过');
    if (whiffRate !== null && s.uses >= MIN_SAMPLE && whiffRate >= 0.4) flags.push('常挥空');
    if (damageShare !== null && damageShare >= 0.4) flags.push('主要伤害来源');
    return { uses: s.uses, hitRate: ratio(s.hit, s.uses), blockRate: ratio(s.block, s.uses), whiffRate, damageShare, flags };
  };
  const rows: MoveRow[] = ALL_SLOTS.filter(s => def.moves[s]).map(s => {
    const i = moveInfo(def.moves[s] as CompiledMove);
    return {
      slot: s, block: i.block, startup: i.startup, active: i.active, recovery: i.recovery,
      damage: i.damage, onHit: i.onHit, onBlock: i.onBlock, reach: i.reach,
      cost: cost?.costs[s] ?? null, ...stats(s),
    };
  });
  rows.push({ slot: 'throw', block: 'throw', startup: null, active: null, recovery: null, damage: null, onHit: null, onBlock: null, reach: null, cost: null, ...stats('throw') });
  return rows;
}

export function usageSummary(u: WorkUsage) {
  return {
    matches: u.matches, rounds: u.rounds,
    dealtPerRound: ratio(u.damageDealt, u.rounds), takenPerRound: ratio(u.damageTaken, u.rounds),
    punishedPerMatch: ratio(u.punished, u.matches),
  };
}

/** win / loss / draw：该结果下编号最小的一场，用作样例回放；没有这种结果为 null */
export interface OpponentRow { key: string; name: string; played: number; score: number; rate: number | null; win: number | null; loss: number | null; draw: number | null }

/** 逐个对手的战绩（两边都算，胜 1、平 0.5）；胜、负、平各给一场样例回放；按得分率从低到高 */
export function opponents(board: Board, mode: BoardMode, key: string): OpponentRow[] {
  const ms = (mode === 'own' ? board.matches.own : board.matches.generic) ?? [];
  const by = new Map<string, { played: number; score: number; win: number | null; loss: number | null; draw: number | null }>();
  for (const m of [...ms].sort((a, b) => a.index - b.index)) {
    const side = m.p1 === key ? 0 : m.p2 === key ? 1 : -1;
    if (side < 0) continue;
    const opp = side === 0 ? m.p2 : m.p1;
    const r = by.get(opp) ?? { played: 0, score: 0, win: null, loss: null, draw: null };
    r.played++;
    if (m.winner === null) { r.score += 0.5; r.draw ??= m.index; }
    else if (m.winner === side) { r.score += 1; r.win ??= m.index; }
    else r.loss ??= m.index;
    by.set(opp, r);
  }
  return [...by].map(([k, r]) => ({
    key: k, name: board.works.find(w => w.key === k)?.name ?? k,
    played: r.played, score: r.score, rate: ratio(r.score, r.played), win: r.win, loss: r.loss, draw: r.draw,
  })).sort((a, b) => (a.rate ?? 0) - (b.rate ?? 0) || a.key.localeCompare(b.key));
}

export const workHref = (r: CampaignRef, entry: string, set?: BoardMode) =>
  withLanguage(`?${new URLSearchParams({ mode: 'work', campaign: r.name, v: String(r.v), entry, ...(set ? { set } : {}) })}`);
