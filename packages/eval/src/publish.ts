import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { MatchSummary } from '@arena/harness';
import { ANCHORS_DIR, loadAnchors } from './anchors';
import type { CampaignConfig } from './campaign-config';
import { campaignDir, planCampaign } from './campaign';
import { modelScores, subScores, workScores, type ModelScore, type Pricing, type SubScore, type WorkScore } from './score';
import { collectWorks, type Work } from './tournament';

/** 作品键 → 前端条目 id（URL 与文件名安全）。不用角色 id：不同作品的角色 id 可能相同 */
export const entryId = (key: string) => key.replace(/[^A-Za-z0-9.-]+/g, '-');

export interface BoardWork {
  key: string; entryId: string; kind: 'entry' | 'anchor';
  contestant: string | null; attempt: number | null; fighterId: string;
  name: string; author: { model: string; host: string } | null; hash: string | null;
  own: WorkScore; generic: WorkScore | null;
}
export interface BoardMatch {
  index: number; p1: string; p2: string; winner: 0 | 1 | null; reason: string;
  wins: [number, number]; frames: number; startX: number; seed: number;
}
export type BoardMode = 'own' | 'generic';
export interface Board {
  version: 1; name: string;
  contestants: { id: string; host: string; model: string; effort?: string }[];
  works: BoardWork[];
  models: { own: ModelScore[]; generic: ModelScore[] | null };
  sub: SubScore[];
  matches: { own: BoardMatch[]; generic: BoardMatch[] | null };
  pricingSource: string | null;
}
export interface PublishOpts { publicDir: string; anchorsDir?: string; pricing?: Pricing; pricingSource?: string | null; iterations: number; seed: number }

interface Summary { works: Work[]; results: MatchSummary[] }
const RENDER_FILES = ['fighter.glb', 'frames.json', 'anim.json'];
const OPTIONAL_FILES = ['manifest.json', 'fx.json', 'brain.js'];
const readJson = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;

function readSummary(dir: string, mode: BoardMode): Summary | null {
  const f = join(dir, `tournament-${mode}`, 'summary.json');
  if (!existsSync(f)) return null;
  const s = readJson<Summary>(f);
  const bad = s.results.filter(r => r.error !== null).length;
  if (bad) throw new Error(`${mode} 循环赛里有 ${bad} 场出错（STOP-B），不发布`);
  return s;
}

function sameKeys(a: Work[], b: Work[]): boolean {
  const x = a.map(w => w.key).sort();
  const y = b.map(w => w.key).sort();
  return x.length === y.length && x.every((k, i) => k === y[i]);
}

/** 作品的报名哈希：参赛作品读 attempt.json，锚点读 anchors.json */
function workHash(w: Work, anchorsDir: string): string | null {
  if (w.kind === 'anchor') return loadAnchors(anchorsDir).find(a => `anchor/${a.id}` === w.key)?.hash ?? null;
  const f = join(dirname(dirname(w.dir)), 'attempt.json');
  return existsSync(f) ? (readJson<{ submission?: { hash?: string } }>(f).submission?.hash ?? null) : null;
}

function matchesOf(dir: string, mode: BoardMode, s: Summary, outDir: string): BoardMatch[] {
  mkdirSync(outDir, { recursive: true });
  return s.results.map(r => {
    const src = join(dir, `tournament-${mode}`, 'matches', `${r.index}.json`);
    if (!existsSync(src)) throw new Error(`缺少回放文件：${src}`);
    const { job } = readJson<{ job: { startX: number; seed: number } }>(src);
    copyFileSync(src, join(outDir, `${r.index}.json`));
    return { index: r.index, p1: r.p1, p2: r.p2, winner: r.winner, reason: r.reason, wins: r.wins, frames: r.frames, startX: job.startX, seed: job.seed };
  }).sort((a, b) => a.index - b.index);
}

/** 把已跑完循环赛的战役导出成排名页用的静态数据（见 docs/plans/2026-11-29-p2d3-leaderboard.md 的磁盘布局） */
export async function publishCampaign(cfg: CampaignConfig, o: PublishOpts): Promise<Board> {
  const dir = campaignDir(cfg);
  const own = readSummary(dir, 'own');
  if (!own) throw new Error('还没有自带 AI 循环赛结果，先运行 pnpm eval tournament');
  const generic = readSummary(dir, 'generic');
  const anchorsDir = o.anchorsDir ?? ANCHORS_DIR;
  const works = await collectWorks(cfg, { anchorsDir });
  for (const [mode, s] of [['own', own], ['generic', generic]] as const) {
    if (s && !sameKeys(s.works, works)) throw new Error(`${mode} 循环赛的作品与当前战役不一致：先重跑循环赛再发布`);
  }
  const ids = works.map(w => entryId(w.key));
  if (new Set(ids).size !== ids.length) throw new Error(`作品键转成条目 id 后重复：${ids.join('、')}`);

  const pub = join(o.publicDir, 'campaigns', cfg.name);
  rmSync(pub, { recursive: true, force: true });
  mkdirSync(join(pub, 'fighters'), { recursive: true });

  const ownScores = workScores(own.works, own.results);
  const genericScores = generic ? workScores(generic.works, generic.results) : null;
  const index: { id: string; files: string[]; base: string }[] = [];
  const boardWorks: BoardWork[] = works.map(w => {
    const id = entryId(w.key);
    const dst = join(pub, 'fighters', id);
    mkdirSync(dst, { recursive: true });
    for (const f of RENDER_FILES) copyFileSync(join(w.dir, 'out', f), join(dst, f));
    copyFileSync(join(w.dir, 'moves.json'), join(dst, 'moves.json'));
    const files = OPTIONAL_FILES.filter(f => existsSync(join(w.dir, f)));
    for (const f of files) copyFileSync(join(w.dir, f), join(dst, f));
    index.push({ id, files, base: `/campaigns/${cfg.name}/fighters/${id}/` });
    const manifest = files.includes('manifest.json') ? readJson<{ name?: string; author?: { model: string; host: string } }>(join(w.dir, 'manifest.json')) : {};
    return {
      key: w.key, entryId: id, kind: w.kind, contestant: w.contestant, attempt: w.attempt, fighterId: w.fighterId,
      name: manifest.name ?? w.fighterId, author: manifest.author ?? null, hash: workHash(w, anchorsDir),
      own: ownScores.find(s => s.key === w.key)!,
      generic: genericScores?.find(s => s.key === w.key) ?? null,
    };
  });
  writeFileSync(join(pub, 'fighters.json'), JSON.stringify(index));

  const contestants = cfg.contestants.map(c => c.id);
  const board: Board = {
    version: 1,
    name: cfg.name,
    contestants: cfg.contestants.map(c => ({ id: c.id, host: c.host, model: c.model, ...(c.effort ? { effort: c.effort } : {}) })),
    works: boardWorks,
    models: {
      own: modelScores(own.works, own.results, { iterations: o.iterations, seed: o.seed, contestants }),
      generic: generic ? modelScores(generic.works, generic.results, { iterations: o.iterations, seed: o.seed, contestants }) : null,
    },
    sub: subScores(planCampaign(cfg), cfg, { pricing: o.pricing }),
    matches: {
      own: matchesOf(dir, 'own', own, join(pub, 'own')),
      generic: generic ? matchesOf(dir, 'generic', generic, join(pub, 'generic')) : null,
    },
    pricingSource: o.pricingSource ?? null,
  };
  writeFileSync(join(pub, 'board.json'), JSON.stringify(board));

  const listFile = join(o.publicDir, 'campaigns', 'index.json');
  const list = existsSync(listFile) ? readJson<string[]>(listFile) : [];
  writeFileSync(listFile, JSON.stringify([...new Set([...list, cfg.name])].sort()));
  return board;
}
