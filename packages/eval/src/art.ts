import { z } from 'zod';
import { seededRandom } from './score';

export type Choice = 'a' | 'b' | 'tie';
export type Criterion = 'looks' | 'read';
export const CRITERIA: readonly Criterion[] = ['looks', 'read'];

const choice = z.enum(['a', 'b', 'tie']);
const voteSchema = z.object({ a: z.string().min(1), b: z.string().min(1), looks: choice, read: choice, at: z.string() }).strict();
const fileSchema = z.object({ version: z.literal(1), campaign: z.string().min(1), votes: z.array(voteSchema) }).strict();
export type Vote = z.infer<typeof voteSchema>;
export type VotesFile = z.infer<typeof fileSchema>;

export function parseVotes(raw: unknown): VotesFile {
  const r = fileSchema.safeParse(raw);
  if (!r.success) throw new Error(`投票文件格式不对：${r.error.issues.map(i => `${i.path.join('.') || '（根）'} ${i.message}`).join('；')}`);
  return r.data;
}

/**
 * Bradley–Terry 评分（MM 迭代）。平局各记半胜；每件作品与一个强度固定为 1 的虚拟对手各记一场平局，
 * 这样全胜 / 全负也有有限解，且评分以虚拟对手为 1000 分。评分 = 1000 + 400·log10(强度)。
 */
export function bradleyTerry(ids: string[], cmp: { a: string; b: string; result: Choice }[], iterations = 500): Map<string, number> {
  const idx = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length;
  const wins = new Array<number>(n).fill(0.5);
  const games = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (const c of cmp) {
    const i = idx.get(c.a)!;
    const j = idx.get(c.b)!;
    games[i]![j]!++;
    games[j]![i]!++;
    if (c.result === 'a') wins[i]! += 1;
    else if (c.result === 'b') wins[j]! += 1;
    else { wins[i]! += 0.5; wins[j]! += 0.5; }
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

export interface ArtWork { alias: string; key: string; name: string; contestant: string | null; rating: number; ci: [number, number] | null; wins: number; losses: number; ties: number }
export interface ArtModel { contestant: string; works: number; mean: number; ci: [number, number] | null }
export interface ArtCriterion { works: ArtWork[]; models: ArtModel[] }
export interface ArtResult {
  version: 1; campaign: string; boardVersion: number; votes: number; rater: 'single';
  criteria: Record<Criterion, ArtCriterion>;
  excluded: { key: string; reason: string }[];
}

const pctl = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]!;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** 两项分别出分；区间按票重抽（自助法）；模型分 = 该模型参赛作品评分的平均（锚点不计） */
export function artScores(works: { alias: string; key: string; name: string; contestant: string | null }[], votes: Vote[], o: { iterations: number; seed: number }): Record<Criterion, ArtCriterion> {
  const ids = works.map(w => w.alias);
  const known = new Set(ids);
  for (const x of votes) {
    for (const id of [x.a, x.b]) if (!known.has(id)) throw new Error(`投票里有不认识的作品 ${id}：盲评集可能重新生成过（作品集合变了），旧投票需要重新评`);
    if (x.a === x.b) throw new Error(`投票里同一件作品自己比自己：${x.a}`);
  }
  const contestants = [...new Set(works.map(w => w.contestant).filter((c): c is string => c !== null))].sort();
  const out = {} as Record<Criterion, ArtCriterion>;
  for (const crit of CRITERIA) {
    const cmp = votes.map(x => ({ a: x.a, b: x.b, result: x[crit] }));
    const point = bradleyTerry(ids, cmp);
    const rnd = seededRandom(o.seed);
    const samples = new Map(ids.map(id => [id, [] as number[]]));
    const modelSamples = new Map(contestants.map(c => [c, [] as number[]]));
    if (cmp.length) {
      for (let k = 0; k < o.iterations; k++) {
        const re = cmp.map(() => cmp[Math.floor(rnd() * cmp.length)]!);
        const r = bradleyTerry(ids, re);
        for (const id of ids) samples.get(id)!.push(r.get(id)!);
        for (const c of contestants) modelSamples.get(c)!.push(mean(works.filter(w => w.contestant === c).map(w => r.get(w.alias)!)));
      }
    }
    const tally = (id: string) => {
      let wins = 0, losses = 0, ties = 0;
      for (const c of cmp) {
        if (c.a !== id && c.b !== id) continue;
        if (c.result === 'tie') ties++;
        else if ((c.result === 'a') === (c.a === id)) wins++;
        else losses++;
      }
      return { wins, losses, ties };
    };
    const ws: ArtWork[] = works.map(w => {
      const t = tally(w.alias);
      const played = t.wins + t.losses + t.ties > 0;
      const s = samples.get(w.alias)!;
      return { alias: w.alias, key: w.key, name: w.name, contestant: w.contestant, rating: point.get(w.alias)!, ci: played && s.length ? [pctl(s, 0.025), pctl(s, 0.975)] as [number, number] : null, ...t };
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
