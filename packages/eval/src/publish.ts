import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { loadPool, type AttemptResult, type PoolKind } from '@arena/agent-kit';
import { loadPack, resolveBrain, type MatchSummary, type RoundTelemetry, type SlotStats } from '@arena/harness';
import { ANCHORS_DIR, loadAnchors } from './anchors';
import { moveDir } from './blind';
import { practiceId, type CampaignConfig } from './campaign-config';
import { campaignDir, planCampaign } from './campaign';
import { assertDisjoint, forbiddenFromDirs, PRACTICE_DIR } from './practice';
import type { EngineState } from './provenance';
import { modelScores, subScores, workScores, type ModelScore, type Pricing, type SubScore, type WorkScore } from './score';
import { collectWorks, GENERIC_BRAIN, type Work } from './tournament';

/** 作品键 → 前端条目 id（URL 与文件名安全）。不用角色 id：不同作品的角色 id 可能相同 */
export const entryId = (key: string) => key.replace(/[^A-Za-z0-9.-]+/g, '-');

/** 一件作品在一种循环赛里实际怎么打：逐局战报的累计 */
export interface WorkUsage {
  matches: number; rounds: number;
  /** 键是招式槽（5L、super 等）或 throw */
  slots: Record<string, SlotStats>;
  damageDealt: number; damageTaken: number;
  /** 在收招中被打的次数 */
  punished: number;
}
/** 报名时的成本明细 */
export interface WorkCost { total: number; budget: number; costs: Record<string, number> }
/** 作品的溯源字段：对局里实际用到的内容哈希，以及报名时的构建环境 */
export interface WorkProvenance {
  /** moves.json + frames.json 的哈希，与回放记录里的 packHash 同口径 */
  packHash: string;
  /** 自带 AI 循环赛里这件作品用的 AI 源码哈希 */
  brainHash: string;
  builder: 'local' | 'container' | null;
  /** 构建镜像标签；标签可能被重新指向，以 imageId 为准 */
  image: string | null;
  imageId: string | null;
  /** 报名哈希的口径；锚点为 null */
  hashVersion: 1 | 2 | null;
}
export interface BoardWork {
  key: string; entryId: string; kind: 'entry' | 'anchor';
  contestant: string | null; attempt: number | null; fighterId: string;
  name: string; author: { model: string; host: string } | null; hash: string | null;
  prov: WorkProvenance;
/** P3b 起：两种循环赛里的使用统计；更早发布的版本没有 */
usage?: { own: WorkUsage; generic: WorkUsage | null };
/** P3b 起：报名时的成本明细（锚点为 null） */
cost?: WorkCost | null;
/** P3b 起：是否用了默认人偶（锚点为 null） */
defaultBody?: boolean | null;
  own: WorkScore; generic: WorkScore | null;
}
export interface BoardMatch {
  index: number; p1: string; p2: string; winner: 0 | 1 | null; reason: string;
  wins: [number, number]; frames: number; startX: number; seed: number;
}
export type BoardMode = 'own' | 'generic';
export interface TournamentProvenance {
  rules: string; balance: string; delay: number;
  startXs: number[]; repeats: number; seed: number;
  /** 跑循环赛时的引擎提交；P3a 之前跑的循环赛没有记录，为 null */
  engine: EngineState | null;
  matches: number;
  /** 全部回放（去掉本机路径后）按场次顺序拼起来的 sha256 */
  replayDigest: string;
}
export interface Snapshot {
  /** 版本号：同一战役从 1 递增；不进赛果 id */
  v: number;
  /** 赛果 id，见 resultId */
  id: string;
  publishedAt: string;
  /** 发布时的代码版本（不进赛果 id） */
  publisher: EngineState | null;
  bootstrap: { iterations: number; seed: number };
  tournament: { own: TournamentProvenance; generic: TournamentProvenance | null };
  /** 开发期练习池（实验条件的一部分）；没用池时没有这个键，所以旧赛果的 id 不变 */
  practice?: { id: string; hash: string; kind: PoolKind; entries: number };
}
export interface Board {
  version: 2; name: string;
  contestants: { id: string; host: string; model: string; effort?: string }[];
  works: BoardWork[];
  models: { own: ModelScore[]; generic: ModelScore[] | null };
  sub: SubScore[];
  matches: { own: BoardMatch[]; generic: BoardMatch[] | null };
  pricingSource: string | null;
  snapshot: Snapshot;
}
export interface PublishOpts {
  publicDir: string; anchorsDir?: string; pricing?: Pricing; pricingSource?: string | null; iterations: number; seed: number;
  /** 发布时间（测试注入） */
  now?: () => Date;
  /** 发布时的代码版本；CLI 传 engineState(REPO_ROOT) */
  publisher?: EngineState | null;
  /** AI 战役的公共角色所在目录（测试注入；缺省为仓库 fighters/） */
  fightersRoot?: string;
  /** 账本目录（进 git）；CLI 传 eval/results，测试传临时目录 */
  ledgerDir: string;
  /** 练习池所在目录（测试注入；缺省 eval/practice） */
  practiceRoot?: string;
}
/** versions.json 的一条 */
export interface VersionEntry { v: number; id: string; publishedAt: string; publisher: EngineState | null }
/** 账本的一条：足以复核这个版本的全部输入，但不含回放本身 */
export interface LedgerEntry extends VersionEntry {
  bootstrap: Snapshot['bootstrap'];
  tournament: Snapshot['tournament'];
  practice?: Snapshot['practice'];
  works: { key: string; hash: string | null; packHash: string; imageId: string | null }[];
  models: Board['models'];
}
export interface Ledger { name: string; versions: LedgerEntry[] }
export interface PublishResult {
  board: Board; v: number;
  /** new：新版本；regenerated：账本里已有、本机缺文件，按账本重新生成；unchanged：本机已有同一赛果 */
  status: 'new' | 'regenerated' | 'unchanged';
}


interface Summary { works: Work[]; results: MatchSummary[]; startXs: number[]; repeats: number; seed: number; engine?: EngineState | null }
interface ReplaySide { key: string; dir?: string; brain?: string }
interface SideRecord { packHash: string; brainHash: string; brain: string; strategy: Record<string, number> }
interface Replay {
  job: { index: number; p1: ReplaySide; p2: ReplaySide; seed: number; startX: number };
  record: { rules: string; balance: string; delay: number; p1: SideRecord; p2: SideRecord; telemetry: RoundTelemetry[] };
}
interface FighterCopy { id: string; dir: string; files: string[] }
/** 读取、核对完、还没写盘的一次发布 */
export interface BoardPlan { board: Board; fighters: FighterCopy[]; replays: { own: Replay[]; generic: Replay[] | null } }

const RENDER_FILES = ['fighter.glb', 'frames.json', 'anim.json'];
const OPTIONAL_FILES = ['manifest.json', 'fx.json', 'brain.js', 'DESIGN.md'];
const RULE_FIELDS = ['rules', 'balance', 'delay'] as const;
const readJson = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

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

interface SubmissionRecord { hash?: string; hashVersion?: 1 | 2; builder?: 'local' | 'container'; image?: string | null; imageId?: string | null; cost?: WorkCost | null; defaultBody?: boolean }
/** 参赛作品的报名记录（attempt.json）；锚点没有 */
function submissionOf(w: Work): SubmissionRecord | null {
  if (w.kind === 'anchor') return null;
  const f = join(dirname(dirname(w.dir)), 'attempt.json');
  return existsSync(f) ? (readJson<{ submission?: SubmissionRecord }>(f).submission ?? null) : null;
}

/** 作品的报名哈希：参赛作品读 attempt.json，锚点读 anchors.json */
function workHash(w: Work, anchorsDir: string): string | null {
  if (w.kind === 'anchor') return loadAnchors(anchorsDir).find(a => `anchor/${a.id}` === w.key)?.hash ?? null;
  return submissionOf(w)?.hash ?? null;
}

/** 去掉回放里的本机路径（job.p1/p2.dir），其余原样保留 */
function stripReplay(r: Replay): Replay {
  const side = ({ dir: _dir, ...s }: ReplaySide): ReplaySide => s;
  return { ...r, job: { ...r.job, p1: side(r.job.p1), p2: side(r.job.p2) } };
}

function readReplays(dir: string, mode: BoardMode, s: Summary): Replay[] {
  return s.results.map(r => r.index).sort((a, b) => a - b).map(i => {
    const f = join(dir, `tournament-${mode}`, 'matches', `${i}.json`);
    if (!existsSync(f)) throw new Error(`缺少回放文件：${f}`);
    return stripReplay(readJson<Replay>(f));
  });
}

/** 逐场核对：回放里记录的帧表哈希、AI 哈希必须等于当前作品的实际内容 */
function verifyReplays(mode: BoardMode, reps: Replay[], want: Map<string, SideRecord>): void {
  for (const r of reps) {
    for (const side of ['p1', 'p2'] as const) {
      const key = r.job[side].key;
      const w = want.get(key);
      const got = r.record[side];
      if (!w) throw new Error(`${mode} 第 ${r.job.index} 场的作品 ${key} 不在当前战役里：先重跑循环赛再发布`);
      if (got.packHash !== w.packHash) throw new Error(`${mode} 第 ${r.job.index} 场里 ${key} 的帧表内容哈希与当前作品不一致（回放 ${got.packHash.slice(0, 12)}，当前 ${w.packHash.slice(0, 12)}）：先重跑循环赛再发布`);
      if (got.brainHash !== w.brainHash) throw new Error(`${mode} 第 ${r.job.index} 场里 ${key} 的 AI 哈希与当前作品不一致（回放 ${got.brainHash.slice(0, 12)}，当前 ${w.brainHash.slice(0, 12)}）：先重跑循环赛再发布`);
      // 通用 AI 的各风格共用一份源码，只靠名称和策略旋钮区分；manifest 里的旋钮也不在帧表哈希里：两项都要核对
      if (got.brain !== w.brain || JSON.stringify(got.strategy) !== JSON.stringify(w.strategy)) throw new Error(`${mode} 第 ${r.job.index} 场里 ${key} 的 AI（名称或策略旋钮）与当前作品不一致（回放 ${got.brain}，当前 ${w.brain}）：先重跑循环赛再发布`);
    }
  }
}

/** 全部对局（两种模式合在一起）的规则、平衡版本、D 必须一致 */
function sameRules(reps: Replay[]): void {
  const first = reps[0];
  if (!first) throw new Error('循环赛没有任何对局，不发布');
  for (const r of reps) {
    for (const k of RULE_FIELDS) {
      if (r.record[k] !== first.record[k]) throw new Error(`循环赛里各场的 ${k} 不一致（第 ${r.job.index} 场为 ${String(r.record[k])}，第 ${first.job.index} 场为 ${String(first.record[k])}）：不发布`);
    }
  }
}

function tournamentProvenance(s: Summary, reps: Replay[]): TournamentProvenance {
  const { rules, balance, delay } = reps[0]!.record;
  return {
    rules, balance, delay, startXs: s.startXs, repeats: s.repeats, seed: s.seed, engine: s.engine ?? null,
    matches: reps.length, replayDigest: sha(reps.map(r => JSON.stringify(r)).join('\n')),
  };
}

const emptyUsage = (): WorkUsage => ({ matches: 0, rounds: 0, slots: {}, damageDealt: 0, damageTaken: 0, punished: 0 });

/** 从回放的逐局战报汇总每件作品实际怎么打（按作品键，不按角色 id） */
export function usageOf(reps: Replay[]): Map<string, WorkUsage> {
  const out = new Map<string, WorkUsage>();
  for (const r of reps) {
    for (const side of [0, 1] as const) {
      const key = r.job[side === 0 ? 'p1' : 'p2'].key;
      let u = out.get(key);
      if (!u) out.set(key, (u = emptyUsage()));
      u.matches++;
      for (const t of r.record.telemetry) {
        const s = t.sides[side];
        u.rounds++;
        u.damageDealt += s.damageDealt;
        u.damageTaken += s.damageTaken;
        u.punished += s.punished.length;
        for (const [k, v] of Object.entries(s.slots)) {
          if (!v) continue;
          const a = (u.slots[k] ??= { uses: 0, hit: 0, block: 0, whiff: 0, damage: 0 });
          a.uses += v.uses; a.hit += v.hit; a.block += v.block; a.whiff += v.whiff; a.damage += v.damage;
        }
      }
    }
  }
  return out;
}

function boardMatches(s: Summary, reps: Replay[]): BoardMatch[] {
  const job = new Map(reps.map(r => [r.job.index, r.job]));
  return s.results.map(r => ({
    index: r.index, p1: r.p1, p2: r.p2, winner: r.winner, reason: r.reason, wins: r.wins, frames: r.frames,
    startX: job.get(r.index)!.startX, seed: job.get(r.index)!.seed,
  })).sort((a, b) => a.index - b.index);
}

/** 赛果 id：board 去掉发布时间、发布者（和版本号）后的 sha256。同一份赛果在任何机器上重新发布得到同一个 id */
export function resultId(board: Board): string {
  const { snapshot, ...rest } = board;
  const { v: _v, id: _id, publishedAt: _at, publisher: _by, ...stable } = snapshot;
  return sha(JSON.stringify({ ...rest, snapshot: stable }));
}

/**
 * 各次尝试记下的练习池必须一致；都没用池返回 undefined。
 * 有池时核对磁盘上的池（哈希与尝试时一致、与全部参赛作品不相交），返回要记进快照的摘要
 */
function practiceOf(cfg: CampaignConfig, works: Work[], o: PublishOpts): Snapshot['practice'] {
  const seen = new Map<string, AttemptResult['practice'] | null>();
  for (const r of planCampaign(cfg)) {
    const f = join(r.workspace, '.arena', 'attempt.json');
    if (!existsSync(f)) continue;
    const p = readJson<AttemptResult>(f).practice ?? null;
    seen.set(JSON.stringify(p), p);
  }
  if (seen.size > 1) throw new Error(`各次尝试的练习池不一致（${[...seen.keys()].join(' / ')}）：同一个战役里条件必须相同`);
  const p = [...seen.values()][0] ?? null;
  const want = practiceId(cfg);
  if (!p) {
    if (want) throw new Error(`战役配置写了练习池 ${want}，但尝试记录里没有池信息`);
    return undefined;
  }
  if (want !== p.id) throw new Error(`战役配置的练习池（${want ?? '无'}）与尝试记录（${p.id}）不一致`);
  const pool = loadPool(join(o.practiceRoot ?? PRACTICE_DIR, p.id));
  if (pool.hash !== p.hash) throw new Error(`练习池 ${p.id} 的哈希与尝试时记录的不一致（记录 ${p.hash.slice(0, 12)}，现在 ${pool.hash.slice(0, 12)}）：池在尝试之后被改过`);
  assertDisjoint(pool, [forbiddenFromDirs(pool.manifest.kind, '本战役的参赛作品', works.filter(w => w.kind === 'entry').map(w => w.dir))]);
  return { id: p.id, hash: p.hash, kind: pool.manifest.kind, entries: pool.manifest.entries.length };
}

/** 读取并核对一个已跑完循环赛的战役，算出 board；不写任何文件 */
export async function planBoard(cfg: CampaignConfig, o: PublishOpts): Promise<BoardPlan> {
  const dir = campaignDir(cfg);
  const own = readSummary(dir, 'own');
  if (!own) throw new Error('还没有自带 AI 循环赛结果，先运行 pnpm eval tournament');
  const generic = readSummary(dir, 'generic');
  const anchorsDir = o.anchorsDir ?? ANCHORS_DIR;
  const works = await collectWorks(cfg, { anchorsDir, fightersRoot: o.fightersRoot });
  const practice = practiceOf(cfg, works, o);
  for (const [mode, s] of [['own', own], ['generic', generic]] as const) {
    if (s && !sameKeys(s.works, works)) throw new Error(`${mode} 循环赛的作品与当前战役不一致：先重跑循环赛再发布`);
  }
  const ids = works.map(w => entryId(w.key));
  if (new Set(ids).size !== ids.length) throw new Error(`作品键转成条目 id 后重复：${ids.join('、')}`);

  const packs = new Map(works.map(w => [w.key, loadPack(w.dir, { balance: w.balance ?? cfg.balance })]));
  const want = (mode: BoardMode) => new Map(works.map(w => {
    const p = packs.get(w.key)!;
    const b = resolveBrain(p, mode === 'generic' ? GENERIC_BRAIN : w.brain);
    return [w.key, { packHash: p.packHash, brainHash: b.hash, brain: b.name, strategy: b.strategy }];
  }));
  const ownReps = readReplays(dir, 'own', own);
  const genReps = generic ? readReplays(dir, 'generic', generic) : null;
  verifyReplays('own', ownReps, want('own'));
  if (genReps) verifyReplays('generic', genReps, want('generic'));
  sameRules([...ownReps, ...(genReps ?? [])]);

  const ownScores = workScores(own.works, own.results);
  const genericScores = generic ? workScores(generic.works, generic.results) : null;
  const ownWant = want('own');
  const ownUsage = usageOf(ownReps);
  const genUsage = genReps ? usageOf(genReps) : null;
  const fighters: FighterCopy[] = [];
  const boardWorks: BoardWork[] = works.map(w => {
    const id = entryId(w.key);
    const files = OPTIONAL_FILES.filter(f => existsSync(join(w.dir, f)));
    fighters.push({ id, dir: w.dir, files });
    const manifest = files.includes('manifest.json') ? readJson<{ name?: string; author?: { model: string; host: string } }>(join(w.dir, 'manifest.json')) : {};
    const sub = submissionOf(w);
    return {
      key: w.key, entryId: id, kind: w.kind, contestant: w.contestant, attempt: w.attempt, fighterId: w.fighterId,
      name: w.label ?? manifest.name ?? w.fighterId, author: manifest.author ?? null, hash: workHash(w, anchorsDir),
      prov: {
        packHash: ownWant.get(w.key)!.packHash, brainHash: ownWant.get(w.key)!.brainHash,
        builder: sub?.builder ?? null, image: sub?.image ?? null, imageId: sub?.imageId ?? null,
        hashVersion: sub ? (sub.hashVersion ?? 1) : null,
      },
      usage: { own: ownUsage.get(w.key) ?? emptyUsage(), generic: genUsage ? (genUsage.get(w.key) ?? emptyUsage()) : null },
      cost: sub?.cost ?? null,
      defaultBody: sub ? (sub.defaultBody ?? null) : null,
      own: ownScores.find(s => s.key === w.key)!,
      generic: genericScores?.find(s => s.key === w.key) ?? null,
    };
  });

  const contestants = cfg.contestants.map(c => c.id);
  const board: Board = {
    version: 2,
    name: cfg.name,
    contestants: cfg.contestants.map(c => ({ id: c.id, host: c.host, model: c.model, ...(c.effort ? { effort: c.effort } : {}) })),
    works: boardWorks,
    models: {
      own: modelScores(own.works, own.results, { iterations: o.iterations, seed: o.seed, contestants }),
      generic: generic ? modelScores(generic.works, generic.results, { iterations: o.iterations, seed: o.seed, contestants }) : null,
    },
    sub: subScores(planCampaign(cfg), cfg, { pricing: o.pricing }),
    matches: { own: boardMatches(own, ownReps), generic: generic && genReps ? boardMatches(generic, genReps) : null },
    pricingSource: o.pricingSource ?? null,
    snapshot: {
      v: 0,
      id: '',
      publishedAt: (o.now ?? (() => new Date()))().toISOString(),
      publisher: o.publisher ?? null,
      bootstrap: { iterations: o.iterations, seed: o.seed },
      tournament: { own: tournamentProvenance(own, ownReps), generic: generic && genReps ? tournamentProvenance(generic, genReps) : null },
      ...(practice ? { practice } : {}),
    },
  };
  board.snapshot.id = resultId(board);
  return { board, fighters, replays: { own: ownReps, generic: genReps } };
}

/** 把一次发布写进目录 dst；base 是该目录对应的 URL 前缀（以 / 结尾） */
export function writeVersion(dst: string, base: string, plan: BoardPlan): void {
  mkdirSync(join(dst, 'fighters'), { recursive: true });
  const index = plan.fighters.map(f => {
    const out = join(dst, 'fighters', f.id);
    mkdirSync(out, { recursive: true });
    for (const n of RENDER_FILES) copyFileSync(join(f.dir, 'out', n), join(out, n));
    copyFileSync(join(f.dir, 'moves.json'), join(out, 'moves.json'));
    for (const n of f.files) copyFileSync(join(f.dir, n), join(out, n));
    return { id: f.id, files: f.files, base: `${base}fighters/${f.id}/` };
  });
  writeFileSync(join(dst, 'fighters.json'), JSON.stringify(index));
  for (const mode of ['own', 'generic'] as const) {
    const reps = plan.replays[mode];
    if (!reps) continue;
    mkdirSync(join(dst, mode), { recursive: true });
    for (const r of reps) writeFileSync(join(dst, mode, `${r.job.index}.json`), JSON.stringify(r));
  }
  writeFileSync(join(dst, 'board.json'), JSON.stringify(plan.board));
}

/** 先写临时文件再改名：读者要么看到旧内容，要么看到完整的新内容 */
function writeAtomic(f: string, data: string): void {
  const t = `${f}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
  writeFileSync(t, data);
  try { renameSync(t, f); } catch (e) {
    // Windows：开发服务器监视 public/，占住目标文件时改名报 EPERM / EBUSY / EACCES，退回直接覆盖
    if (!['EPERM', 'EBUSY', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e;
    writeFileSync(f, data);
    rmSync(t, { force: true });
  }
}

/** P2d-3 的扁平布局（没有版本目录）与上次崩溃留下的临时目录 */
function cleanStale(root: string): void {
  if (existsSync(join(root, 'board.json'))) {
    for (const f of ['board.json', 'fighters.json', 'fighters', 'own', 'generic']) rmSync(join(root, f), { recursive: true, force: true });
  }
  for (const f of readdirSync(root)) if (f.startsWith('.tmp-')) rmSync(join(root, f), { recursive: true, force: true });
}

const ledgerEntry = (b: Board): LedgerEntry => ({
  v: b.snapshot.v, id: b.snapshot.id, publishedAt: b.snapshot.publishedAt, publisher: b.snapshot.publisher,
  bootstrap: b.snapshot.bootstrap, tournament: b.snapshot.tournament,
  ...(b.snapshot.practice ? { practice: b.snapshot.practice } : {}),
  works: b.works.map(w => ({ key: w.key, hash: w.hash, packHash: w.prov.packHash, imageId: w.prov.imageId })),
  models: b.models,
});

/**
 * 把已跑完循环赛的战役发布成一个不可变的版本 public/campaigns/<名>/v<N>/（布局见 docs/plans/2026-11-29-p3a-versioned-results.md）。
 * 同一赛果 id 已发布过就不生成新版本；账本里有、本机没有时按账本的版本号重新生成。
 */
export async function publishCampaign(cfg: CampaignConfig, o: PublishOpts): Promise<PublishResult> {
  if (cfg.name.endsWith('.json')) throw new Error(`战役名不能以 .json 结尾（会与 campaigns/index.json 冲突）：${cfg.name}`);
  const plan = await planBoard(cfg, o);
  const id = plan.board.snapshot.id;
  const root = join(o.publicDir, 'campaigns', cfg.name);
  mkdirSync(root, { recursive: true });
  cleanStale(root);

  const ledgerFile = join(o.ledgerDir, `${cfg.name}.json`);
  const ledger: Ledger = existsSync(ledgerFile) ? readJson<Ledger>(ledgerFile) : { name: cfg.name, versions: [] };
  const versionsFile = join(root, 'versions.json');
  const versions: VersionEntry[] = existsSync(versionsFile) ? readJson<VersionEntry[]>(versionsFile) : [];

  // 同一版本号在账本、versions.json、本机版本目录三处记的赛果 id 必须一致，否则不猜哪个对
  const onDisk = readdirSync(root).filter(f => /^v\d+$/.test(f) && existsSync(join(root, f, 'board.json'))).map(f => Number(f.slice(1)));
  const diskBoard = (n: number) => readJson<Board>(join(root, `v${n}`, 'board.json'));
  const known = new Map<number, { id: string; from: string }>();
  const note = (n: number, vid: string, from: string) => {
    const k = known.get(n);
    if (k && k.id !== vid) throw new Error(`版本 v${n} 的赛果 id 不一致：${k.from}记为 ${k.id.slice(0, 12)}，${from}记为 ${vid.slice(0, 12)}。先核对账本 eval/results/${cfg.name}.json，删掉或修正不对的一方再发布`);
    if (!k) known.set(n, { id: vid, from });
  };
  for (const e of ledger.versions) note(e.v, e.id, '账本');
  for (const e of versions) note(e.v, e.id, 'versions.json ');
  for (const n of onDisk) note(n, diskBoard(n).snapshot.id, '本机版本目录 ');

  const listFile = join(o.publicDir, 'campaigns', 'index.json');
  /** 补齐 versions.json、战役列表与账本里缺的这一版（发布中途中断后再跑也能补上） */
  const record = (b: Board) => {
    const s = b.snapshot;
    if (!versions.some(e => e.v === s.v)) {
      const entry: VersionEntry = { v: s.v, id: s.id, publishedAt: s.publishedAt, publisher: s.publisher };
      writeAtomic(versionsFile, JSON.stringify([...versions, entry].sort((x, y) => x.v - y.v)));
    }
    const list = existsSync(listFile) ? readJson<string[]>(listFile) : [];
    if (!list.includes(cfg.name)) writeAtomic(listFile, JSON.stringify([...list, cfg.name].sort()));
    if (!ledger.versions.some(e => e.id === s.id)) {
      mkdirSync(o.ledgerDir, { recursive: true });
      writeAtomic(ledgerFile, JSON.stringify({ ...ledger, versions: [...ledger.versions, ledgerEntry(b)].sort((x, y) => x.v - y.v) }, null, 2) + '\n');
    }
  };

  const same = [...known].find(([, k]) => k.id === id)?.[0];
  if (same !== undefined && onDisk.includes(same)) {
    const board = diskBoard(same);
    record(board);
    return { board, v: same, status: 'unchanged' };
  }
  const prev = same === undefined ? undefined : (ledger.versions.find(e => e.v === same) ?? versions.find(e => e.v === same));
  const v = same ?? Math.max(0, ...known.keys()) + 1;
  plan.board.snapshot = { ...plan.board.snapshot, v, ...(prev ? { publishedAt: prev.publishedAt, publisher: prev.publisher } : {}) };

  const tmp = join(root, `.tmp-${process.pid}-${randomUUID().slice(0, 8)}`);
  try {
    writeVersion(tmp, `/campaigns/${cfg.name}/v${v}/`, plan);
    moveDir(tmp, join(root, `v${v}`));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  record(plan.board);
  return { board: plan.board, v, status: same !== undefined ? 'regenerated' : 'new' };
}
