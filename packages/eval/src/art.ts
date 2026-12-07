import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Overall } from './overall';
import { seededRandom } from './score';

export type Choice = 'a' | 'b' | 'tie';
export type VoteSource = 'human' | 'ai';
/** 默认 AI 单票权重（相对人工 1.0）：足以给未人评作品提供稳定基线，又容易被少量人工盲评修正 */
export const DEFAULT_AI_VOTE_WEIGHT = 0.25;
/** 盲评四题：外形、招式好读、招式好看（表现力）、动作流畅。规格见 docs/specs/2026-12-05-season-overall-score-design.md */
export type Criterion = 'looks' | 'read' | 'appeal' | 'smooth';
export const CRITERIA: readonly Criterion[] = ['looks', 'read', 'appeal', 'smooth'];
export const CRITERION_LABEL: Record<Criterion, string> = { looks: '外形', read: '好读', appeal: '好看', smooth: '流畅' };

const choice = z.enum(['a', 'b', 'tie']);
const sourceSchema = z.enum(['human', 'ai']);
const positiveWeight = z.number().finite().positive();
const voteV1 = z.object({ a: z.string().min(1), b: z.string().min(1), looks: choice, read: choice, at: z.string() }).strict();
/** v2：四题都可选，每票至少答一题；没答的题不计入该项。可选携带 source / rater / weight 支持 AI 基线与多人修正 */
const voteV2 = z.object({
  a: z.string().min(1), b: z.string().min(1), at: z.string(),
  looks: choice.optional(), read: choice.optional(), appeal: choice.optional(), smooth: choice.optional(),
  source: sourceSchema.optional(), rater: z.string().min(1).optional(), weight: positiveWeight.optional(),
}).strict()
  .refine(v => CRITERIA.some(c => v[c] !== undefined), { message: '每票至少要答一题' });
const fileSchema = z.union([
  z.object({ version: z.literal(1), campaign: z.string().min(1), votes: z.array(voteV1) }).strict(),
  z.object({
    version: z.literal(2), campaign: z.string().min(1),
    source: sourceSchema.optional(), rater: z.string().min(1).optional(), weight: positiveWeight.optional(),
    votes: z.array(voteV2),
  }).strict(),
]);
export type Vote = z.infer<typeof voteV2>;
/** 读进来的投票文件一律按 v2 表示：v1 的 looks / read 原样保留，appeal / smooth 视为未答 */
export interface VotesFile { version: 2; campaign: string; source?: VoteSource; rater?: string; weight?: number; votes: Vote[] }

export function voteWeight(v: Pick<Vote, 'source' | 'weight'>, aiWeight = DEFAULT_AI_VOTE_WEIGHT): number {
  if (v.weight !== undefined) return v.weight;
  return v.source === 'ai' ? aiWeight : 1;
}

export function parseVotes(raw: unknown): VotesFile {
  const r = fileSchema.safeParse(raw);
  if (!r.success) throw new Error(`投票文件格式不对：${r.error.issues.map(i => `${i.path.join('.') || '（根）'} ${i.message}`).join('；')}`);
  if (r.data.version === 1) return { version: 2, campaign: r.data.campaign, votes: r.data.votes };
  const { campaign, source, rater, weight } = r.data;
  const votes = r.data.votes.map(v => ({
    ...v,
    ...(source && !v.source ? { source } : {}),
    ...(rater && !v.rater ? { rater } : {}),
    ...(weight !== undefined && v.weight === undefined ? { weight } : {}),
  }));
  return { version: 2, campaign, ...(source ? { source } : {}), ...(rater ? { rater } : {}), ...(weight !== undefined ? { weight } : {}), votes };
}

/**
 * 读取战役的所有投票文件：兼容单文件 `eval/art/<campaign>.json`（人工票），
 * 并自动合并 `eval/art/<campaign>/*.json`（如 ai-looks.json、community-*.json）。
 */
export function loadCampaignVotes(artDir: string, campaign: string, explicitFile?: string): { votes: Vote[]; files: string[] } {
  const files: string[] = [];
  if (explicitFile) {
    if (existsSync(explicitFile)) files.push(explicitFile);
  } else {
    const single = join(artDir, `${campaign}.json`);
    if (existsSync(single)) files.push(single);
    const sub = join(artDir, campaign);
    if (existsSync(sub)) {
      for (const name of readdirSync(sub).filter(f => f.endsWith('.json')).sort()) {
        files.push(join(sub, name));
      }
    }
  }
  const votes: Vote[] = [];
  for (const f of files) {
    const parsed = parseVotes(JSON.parse(readFileSync(f, 'utf8')));
    if (parsed.campaign !== campaign) throw new Error(`投票文件 ${f} 属于战役 ${parsed.campaign}，不是 ${campaign}`);
    votes.push(...parsed.votes);
  }
  return { votes, files };
}

/**
 * 加权 Bradley–Terry 评分（MM 迭代）。平局各记半胜；每件作品与一个强度固定为 1 的虚拟对手各记一场平局，
 * 这样全胜 / 全负也有有限解，且评分以虚拟对手为 1000 分。评分 = 1000 + 400·log10(强度)。
 */
export function bradleyTerry(ids: string[], cmp: { a: string; b: string; result: Choice; weight?: number }[], iterations = 500): Map<string, number> {
  const idx = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length;
  const wins = new Array<number>(n).fill(0.5);
  const games = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (const c of cmp) {
    const i = idx.get(c.a)!;
    const j = idx.get(c.b)!;
    const w = c.weight ?? 1;
    games[i]![j]! += w;
    games[j]![i]! += w;
    if (c.result === 'a') wins[i]! += w;
    else if (c.result === 'b') wins[j]! += w;
    else { wins[i]! += 0.5 * w; wins[j]! += 0.5 * w; }
  }
  let p = new Array<number>(n).fill(1);
  for (let it = 0; it < iterations; it++) {
    p = p.map((pi, i) => {
      let d = 1 / (pi + 1);
      for (let j = 0; j < n; j++) if (games[i]![j]) d += games[i]![j]! / (pi + p[j]!);
      return wins[i]! / d;
    });
  }
  return new Map(ids.map((id, i) => [id, 1000 + 400 * Math.log10(p[i]!)]));
}

export interface ArtWork {
  alias: string; key: string; name: string; contestant: string | null;
  rating: number; ci: [number, number] | null; wins: number; losses: number; ties: number;
  humanVotes?: number; aiVotes?: number;
}
export interface ArtModel { contestant: string; works: number; mean: number; ci: [number, number] | null }
export interface ArtCriterion { works: ArtWork[]; models: ArtModel[] }
export interface ArtSources {
  humanVotes: number; aiVotes: number; aiWeight: number; raters: string[]; defaultActionScore: number | null;
}
export interface ArtResult {
  /** 2：四题都有；旧的 1 只有 looks / read（网页照常读，只显示这两题） */
  version: 1 | 2; campaign: string; boardVersion: number; votes: number; rater: 'single' | 'hybrid' | 'ai' | 'multi';
  criteria: Record<'looks' | 'read', ArtCriterion> & Partial<Record<'appeal' | 'smooth', ArtCriterion>>;
  excluded: { key: string; reason: string }[];
  /** 赛季总评（2026-12-05 起）；旧结果没有 */
  overall?: Overall;
  /** 多来源统计（2026-12-07 起：AI 外形先验 + 人工盲评修正 + 动作默认分） */
  sources?: ArtSources;
  /** 可选分视角总评（综合 / 仅人工 / 仅 AI） */
  overallViews?: { combined: Overall; human?: Overall; ai?: Overall };
}

const pctl = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]!;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** 各题分别出分（只用答了这一题的票）；区间按票重抽（自助法）；模型分 = 该模型参赛作品评分的平均（锚点不计） */
export function artScores(
  works: { alias: string; key: string; name: string; contestant: string | null }[],
  votes: Vote[],
  o: { iterations: number; seed: number; aiWeight?: number; onSample?: (crit: Criterion, k: number, ratings: Map<string, number>) => void },
): Record<Criterion, ArtCriterion> {
  const ids = works.map(w => w.alias);
  const known = new Set(ids);
  for (const x of votes) {
    for (const id of [x.a, x.b]) if (!known.has(id)) throw new Error(`投票里有不认识的作品 ${id}：盲评集可能重新生成过（作品集合变了），旧投票需要重新评`);
    if (x.a === x.b) throw new Error(`投票里同一件作品自己比自己：${x.a}`);
  }
  const aiWeight = o.aiWeight ?? DEFAULT_AI_VOTE_WEIGHT;
  const contestants = [...new Set(works.map(w => w.contestant).filter((c): c is string => c !== null))].sort();
  const out = {} as Record<Criterion, ArtCriterion>;
  for (const crit of CRITERIA) {
    const cmp = votes.flatMap(x => (x[crit] ? [{ a: x.a, b: x.b, result: x[crit], weight: voteWeight(x, aiWeight), source: x.source ?? 'human' as VoteSource }] : []));
    const point = bradleyTerry(ids, cmp);
    const rnd = seededRandom(o.seed);
    const samples = new Map(ids.map(id => [id, [] as number[]]));
    const modelSamples = new Map(contestants.map(c => [c, [] as number[]]));
    if (cmp.length) {
      for (let k = 0; k < o.iterations; k++) {
        const re = cmp.map(() => cmp[Math.floor(rnd() * cmp.length)]!);
        const r = bradleyTerry(ids, re);
        o.onSample?.(crit, k, r);
        for (const id of ids) samples.get(id)!.push(r.get(id)!);
        for (const c of contestants) modelSamples.get(c)!.push(mean(works.filter(w => w.contestant === c).map(w => r.get(w.alias)!)));
      }
    }
    const tally = (id: string) => {
      let wins = 0, losses = 0, ties = 0, humanVotes = 0, aiVotes = 0;
      for (const c of cmp) {
        if (c.a !== id && c.b !== id) continue;
        if (c.source === 'ai') aiVotes++;
        else humanVotes++;
        if (c.result === 'tie') ties++;
        else if ((c.result === 'a') === (c.a === id)) wins++;
        else losses++;
      }
      return { wins, losses, ties, humanVotes, aiVotes };
    };
    const ws: ArtWork[] = works.map(w => {
      const t = tally(w.alias);
      const played = t.wins + t.losses + t.ties > 0;
      const s = samples.get(w.alias)!;
      return {
        alias: w.alias, key: w.key, name: w.name, contestant: w.contestant,
        rating: point.get(w.alias)!,
        ci: played && s.length ? [pctl(s, 0.025), pctl(s, 0.975)] as [number, number] : null,
        wins: t.wins, losses: t.losses, ties: t.ties,
        ...(t.humanVotes || t.aiVotes ? { humanVotes: t.humanVotes, aiVotes: t.aiVotes } : {}),
      };
    }).sort((a, b) => b.rating - a.rating || a.key.localeCompare(b.key));
    const models: ArtModel[] = contestants.map(c => {
      const mine = ws.filter(w => w.contestant === c);
      const s = modelSamples.get(c)!;
      return { contestant: c, works: mine.length, mean: mean(mine.map(w => w.rating)), ci: s.length && mine.some(w => w.ci !== null) ? [pctl(s, 0.025), pctl(s, 0.975)] as [number, number] : null };
    });
    out[crit] = { works: ws, models };
  }
  return out;
}
