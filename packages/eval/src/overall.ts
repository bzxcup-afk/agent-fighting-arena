import type { ArtCriterion, Criterion } from './art';
import { CRITERIA } from './art';
import type { BoardMatch, BoardWork } from './publish';
import { seededRandom } from './score';

/** 赛季总评：战斗、外形、动作（好读 / 好看 / 流畅）合成总分。规格见 docs/specs/2026-12-05-season-overall-score-design.md */
export interface Scoring {
  weights: { battle: number; looks: number; action: number };
  action: { read: number; appeal: number; smooth: number };
}
export const DEFAULT_SCORING: Scoring = {
  weights: { battle: 0.5, looks: 0.2, action: 0.3 },
  action: { read: 0.4, appeal: 0.35, smooth: 0.25 },
};

export const SCORE_KEYS = ['battle', 'looks', 'read', 'appeal', 'smooth', 'action', 'total'] as const;
export type ScoreKey = (typeof SCORE_KEYS)[number];
export type Scores = Record<ScoreKey, number | null>;
export type ActionKey = 'read' | 'appeal' | 'smooth';
export const ACTION_KEYS: readonly ActionKey[] = ['read', 'appeal', 'smooth'];
export interface OverallRowMeta {
  /** 外形收到的人工票数 / AI 票数 */
  humanLooks: number; aiLooks: number;
  /** 动作三题合计收到的人工票数 */
  humanAction: number;
  /** 使用了默认分的动作子项 */
  defaulted: ActionKey[];
}
export interface OverallRow {
  id: string; name: string; kind: 'model' | 'work' | 'anchor'; contestant: string | null;
  works: number; scores: Scores; ci: Partial<Record<ScoreKey, [number, number]>>;
  meta?: OverallRowMeta;
}
export interface Overall {
  weights: Scoring['weights']; actionWeights: Scoring['action'];
  defaultActionScore?: number | null;
  works: OverallRow[]; models: OverallRow[]; anchorMean: Scores | null;
}

/** Bradley–Terry 评分换算成 0–100：对上平均水平（1000 分）的对手有多大把握胜出 */
export const ratingToPct = (r: number) => 100 / (1 + 10 ** ((1000 - r) / 400));

/** 两组权重各自非负、和为 1 */
export function checkScoring(s: Scoring): void {
  for (const [name, w] of [['weights', s.weights], ['action', s.action]] as const) {
    const vs = Object.values(w);
    if (vs.some(v => !(v >= 0))) throw new Error(`scoring.${name} 的权重不能为负`);
    if (Math.abs(vs.reduce((a, b) => a + b, 0) - 1) > 1e-9) throw new Error(`scoring.${name} 的权重之和必须为 1`);
  }
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
};

/** 由五项算出动作分和总分；缺任何一项就是 null（不拿半截分数排名） */
export function combine(s: Pick<Scores, 'battle' | 'looks' | 'read' | 'appeal' | 'smooth'>, w: Scoring): Scores {
  const action = s.read === null || s.appeal === null || s.smooth === null ? null : w.action.read * s.read + w.action.appeal * s.appeal + w.action.smooth * s.smooth;
  const total = s.battle === null || s.looks === null || action === null ? null : w.weights.battle * s.battle + w.weights.looks * s.looks + w.weights.action * action;
  return { ...s, action, total };
}

export interface OverallInput {
  works: Pick<BoardWork, 'key' | 'name' | 'kind' | 'contestant'>[];
  matches: Pick<BoardMatch, 'p1' | 'p2' | 'winner' | 'reason'>[];
  /** 参赛配置 id 与显示名，按配置顺序 */
  contestants: { id: string; name: string }[];
  /** 盲评结果（没有投票时为 null）；aliasOf：作品 key → 盲评别名 */
  art: { criteria: Record<Criterion, ArtCriterion>; samples: Record<Criterion, Map<string, number>[]>; aliasOf: Map<string, string> } | null;
  scoring: Scoring; iterations: number; seed: number;
  /** 动作（好读 / 好看 / 流畅）尚未人工盲评时的默认分（0–100，如 50）；不设则缺项记 null */
  defaultActionScore?: number;
}

/**
 * 作品分与模型分。战斗分 = 自带 AI 循环赛得分率 ×100，区间用两层自助法（重抽作品、再重抽对局）；
 * 盲评四项 = 评分换算的 0–100，区间取盲评按票重抽的样本。两路样本按序号配对合成动作分和总分的区间。
 * 指定 defaultActionScore 时，非锚点作品在某动作项无盲评票时按默认分计入（一旦有人工票即自动覆盖）。
 */
export function overallScores(o: OverallInput): Overall {
  checkScoring(o.scoring);
  const games = new Map(o.works.map(w => [w.key, [] as number[]]));
  for (const m of o.matches) {
    if (m.reason === 'error') continue;
    games.get(m.p1)?.push(m.winner === null ? 0.5 : m.winner === 0 ? 1 : 0);
    games.get(m.p2)?.push(m.winner === null ? 0.5 : m.winner === 1 ? 1 : 0);
  }
  const artWorkOf = (crit: Criterion, key: string) => {
    const alias = o.art?.aliasOf.get(key);
    return alias ? o.art!.criteria[crit].works.find(x => x.alias === alias) : undefined;
  };
  // 盲评：某题里被比较过的作品才有分
  const artOf = (crit: Criterion, key: string): number | null => {
    const w = artWorkOf(crit, key);
    return w && w.wins + w.losses + w.ties > 0 ? w.rating : null;
  };

  const row = (id: string, name: string, kind: OverallRow['kind'], contestant: string | null, keys: string[]): OverallRow => {
    const played = keys.filter(k => games.get(k)!.length > 0);
    const base: Pick<Scores, 'battle' | 'looks' | 'read' | 'appeal' | 'smooth'> = {
      battle: played.length ? 100 * mean(played.map(k => mean(games.get(k)!))) : null, looks: null, read: null, appeal: null, smooth: null,
    };
    const artKeys = {} as Record<Criterion, string[]>;
    const defaulted: ActionKey[] = [];
    const allowDefault = kind !== 'anchor' && o.defaultActionScore !== undefined;
    for (const c of CRITERIA) {
      artKeys[c] = keys.filter(k => artOf(c, k) !== null);
      if (artKeys[c].length) {
        base[c] = mean(artKeys[c].map(k => ratingToPct(artOf(c, k)!)));
      } else if (allowDefault && c !== 'looks') {
        base[c] = o.defaultActionScore!;
        defaulted.push(c);
      }
    }
    // 统计来源票数（便于前端区分 AI 初评 / 人工修正 / 动作默认分）
    let humanLooks = 0, aiLooks = 0, humanAction = 0;
    for (const k of keys) {
      const lw = artWorkOf('looks', k);
      if (lw) {
        humanLooks += lw.humanVotes ?? (lw.wins + lw.losses + lw.ties);
        aiLooks += lw.aiVotes ?? 0;
      }
      for (const c of ACTION_KEYS) {
        const aw = artWorkOf(c, k);
        if (aw) humanAction += aw.humanVotes ?? (aw.wins + aw.losses + aw.ties);
      }
    }
    // 自助样本：第 i 个战斗样本与第 i 个盲评样本配对
    const rnd = seededRandom(o.seed);
    const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!;
    const samples = Object.fromEntries(SCORE_KEYS.map(k => [k, [] as number[]])) as Record<ScoreKey, number[]>;
    for (let i = 0; i < o.iterations; i++) {
      const s: Pick<Scores, 'battle' | 'looks' | 'read' | 'appeal' | 'smooth'> = { battle: null, looks: null, read: null, appeal: null, smooth: null };
      if (played.length) {
        let sum = 0;
        for (let j = 0; j < played.length; j++) {
          const g = games.get(pick(played))!;
          let t = 0;
          for (let k = 0; k < g.length; k++) t += pick(g);
          sum += t / g.length;
        }
        s.battle = (100 * sum) / played.length;
      }
      for (const c of CRITERIA) {
        const r = o.art?.samples[c][i];
        if (artKeys[c].length && r) s[c] = mean(artKeys[c].map(k => ratingToPct(r.get(o.art!.aliasOf.get(k)!)!)));
        else if (allowDefault && c !== 'looks') s[c] = o.defaultActionScore!;
      }
      const all = combine(s, o.scoring);
      for (const k of SCORE_KEYS) if (all[k] !== null) samples[k].push(all[k]!);
    }
    const ci: OverallRow['ci'] = {};
    for (const k of SCORE_KEYS) {
      // 全默认动作项不输出伪零宽区间
      if (k !== 'total' && k !== 'battle' && k !== 'looks' && ((k === 'action' && defaulted.length === ACTION_KEYS.length) || defaulted.includes(k as ActionKey))) continue;
      if (samples[k].length === o.iterations) ci[k] = [quantile(samples[k], 0.025), quantile(samples[k], 0.975)];
    }
    const meta: OverallRowMeta | undefined = kind === 'anchor' ? undefined : { humanLooks, aiLooks, humanAction, defaulted };
    return { id, name, kind, contestant, works: keys.length, scores: combine(base, o.scoring), ci, ...(meta ? { meta } : {}) };
  };

  const works = o.works.map(w => row(w.key, w.name, w.kind === 'anchor' ? 'anchor' : 'work', w.contestant, [w.key]));
  const models = o.contestants
    .map(c => ({ c, keys: o.works.filter(w => w.kind !== 'anchor' && w.contestant === c.id).map(w => w.key) }))
    .filter(x => x.keys.length)
    .map(x => row(x.c.id, x.c.name, 'model', x.c.id, x.keys));
  // 排名：先按是否齐全，再按总分，再按战斗分
  const by = (k: ScoreKey) => (r: OverallRow) => r.scores[k] ?? -1;
  models.sort((a, b) => by('total')(b) - by('total')(a) || by('battle')(b) - by('battle')(a) || a.id.localeCompare(b.id));
  const anchors = works.filter(w => w.kind === 'anchor');
  const avg = (k: ScoreKey) => {
    const xs = anchors.map(a => a.scores[k]).filter((x): x is number => x !== null);
    return xs.length ? mean(xs) : null;
  };
  return {
    weights: o.scoring.weights, actionWeights: o.scoring.action,
    ...(o.defaultActionScore !== undefined ? { defaultActionScore: o.defaultActionScore } : {}),
    works, models,
    anchorMean: anchors.length ? (Object.fromEntries(SCORE_KEYS.map(k => [k, avg(k)])) as Scores) : null,
  };
}
