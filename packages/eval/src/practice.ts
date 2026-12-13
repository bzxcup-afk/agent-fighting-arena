import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { entryHash, poolEntryDir, poolHash, type LoadedPool, type PoolEntry, type PoolKind, type PoolManifest } from '@arena/agent-kit';
import { loadPack, packHashOf } from '@arena/harness';
import { FROZEN_BALANCE } from '@arena/spec';
import { REPO_ROOT } from './anchors';
import type { Board } from './publish';

export const PRACTICE_DIR = join(REPO_ROOT, 'eval', 'practice');
export const POOL_SEED = 20261202;
export type Tier = 'strong' | 'mid' | 'weak';

const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');
const readJson = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;

export const tierOf = (rate: number): Tier => (rate >= 0.6 ? 'strong' : rate < 0.35 ? 'weak' : 'mid');
/**
 * 每个候选的档位：优先用绝对阈值（tierOf）；阈值分不出强中弱三档（例如只写 AI 的候选得分率都在 0.46–0.96，没有弱档）时，
 * 改按候选集合内的得分率排名三分位（前 1/3 强、后 1/3 弱）
 */
export function assignTiers(cands: Candidate[]): Map<Candidate, Tier> {
  const abs = new Map(cands.map(c => [c, tierOf(c.rate)] as const));
  if (new Set(abs.values()).size === 3) return abs;
  const ranked = [...cands].sort((a, b) => b.rate - a.rate || a.entryId.localeCompare(b.entryId));
  const n = ranked.length;
  return new Map(ranked.map((c, i) => [c, i < Math.ceil(n / 3) ? 'strong' : i >= n - Math.ceil(n / 3) ? 'weak' : 'mid'] as const));
}

export function quotas(size: number): Record<Tier, number> {
  const strong = Math.round(size * 0.375);
  const weak = Math.round(size * 0.25);
  return { strong, mid: size - strong - weak, weak };
}

/** balance：来源战役比赛时的平衡版本（榜单快照里记的；更早的榜没有记，按 FROZEN_BALANCE） */
export interface Candidate { campaign: string; v: number; entryId: string; rate: number; rules: string; balance: string; name: string; cost: { total: number; budget: number } | null; dir: string }

/** 已发布战役最新版本的参赛作品（不含锚点 / 基线）；dir 是发布目录里的平铺文件夹 */
export function readCandidates(campaign: string, publicDir: string): Candidate[] {
  const root = join(publicDir, 'campaigns', campaign);
  const versions = readJson<{ v: number }[]>(join(root, 'versions.json'));
  const v = Math.max(...versions.map(e => e.v));
  const board = readJson<Board>(join(root, `v${v}`, 'board.json'));
  return board.works.filter(w => w.kind === 'entry').map(w => ({
    campaign, v, entryId: w.entryId, rate: w.own.rate, rules: board.snapshot.tournament.own.rules, balance: board.snapshot.tournament.own.balance ?? FROZEN_BALANCE, name: w.name,
    cost: w.cost ? { total: w.cost.total, budget: w.cost.budget } : null, dir: join(root, `v${v}`, 'fighters', w.entryId),
  }));
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled<T>(xs: readonly T[], rnd: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}

/** 按档位名额选条目；同档内先洗牌，再在各战役之间轮流取，让来源分散。同样的输入和种子 → 同样的选择 */
export function selectEntries(cands: Candidate[], size: number, seed: number): (Candidate & { tier: Tier })[] {
  if (size < 3) throw new Error('池至少 3 个条目（强中弱各 1）');
  if (cands.length < size) throw new Error(`候选只有 ${cands.length} 个，凑不够 ${size} 个`);
  const rnd = mulberry32(seed);
  const by: Record<Tier, Candidate[]> = { strong: [], mid: [], weak: [] };
  const tiers = assignTiers(cands);
  for (const c of shuffled(cands, rnd)) by[tiers.get(c)!].push(c);
  for (const t of ['strong', 'mid', 'weak'] as const) if (!by[t].length) throw new Error(`候选太少，凑不出强中弱各有的池（缺${{ strong: '强', mid: '中', weak: '弱' }[t]}档）`);
  const interleave = (xs: Candidate[]) => {
    const groups = new Map<string, Candidate[]>();
    for (const x of xs) (groups.get(x.campaign) ?? groups.set(x.campaign, []).get(x.campaign)!).push(x);
    const out: Candidate[] = [];
    while (out.length < xs.length) for (const g of groups.values()) { const x = g.shift(); if (x) out.push(x); }
    return out;
  };
  const q = quotas(size);
  const ordered = { strong: interleave(by.strong), mid: interleave(by.mid), weak: interleave(by.weak) };
  const picked: (Candidate & { tier: Tier })[] = [];
  const left: (Candidate & { tier: Tier })[] = [];
  for (const t of ['strong', 'mid', 'weak'] as const) {
    ordered[t].forEach((c, i) => (i < q[t] ? picked : left).push({ ...c, tier: t }));
  }
  // 某档名额没填满：按 中 → 强 → 弱 的顺序从剩下的里补
  for (const t of ['mid', 'strong', 'weak'] as const) for (const c of left.filter(x => x.tier === t)) if (picked.length < size) picked.push(c);
  return picked;
}

/** 平铺的发布目录 → 池条目目录（fighter：根目录放源文件，out/ 放帧表和渲染文件；brain：只放 brain.js 与 manifest.json）。manifest 去掉 author */
function freezeEntry(kind: PoolKind, src: string, dst: string): void {
  mkdirSync(dst, { recursive: true });
  const copy = (name: string, to = name) => { if (existsSync(join(src, name))) { mkdirSync(join(dst, to, '..'), { recursive: true }); copyFileSync(join(src, name), join(dst, to)); } };
  const files = kind === 'fighter' ? ['moves.json', 'fx.json', 'brain.js'] : ['brain.js'];
  for (const f of files) copy(f);
  if (existsSync(join(src, 'manifest.json'))) {
    const { author: _a, ...m } = readJson<Record<string, unknown>>(join(src, 'manifest.json'));
    writeFileSync(join(dst, 'manifest.json'), JSON.stringify(m, null, 2));
  }
  if (kind === 'fighter') for (const f of ['frames.json', 'fighter.glb', 'anim.json']) copy(f, join('out', f));
}

export interface Forbidden { what: string; ids: Set<string> }
/** 条目的"同一性"：造角色池比帧表+招式（packHash），只写 AI 池比 brain.js 的哈希 */
export function dirIdentity(kind: PoolKind, dir: string): string {
  return kind === 'fighter' ? packHashOf(dir) : sha(readFileSync(join(dir, 'brain.js')));
}
export const forbiddenFromDirs = (kind: PoolKind, what: string, dirs: string[]): Forbidden => ({ what, ids: new Set(dirs.map(d => dirIdentity(kind, d))) });

export function assertDisjoint(pool: LoadedPool, forbidden: Forbidden[]): void {
  for (const e of pool.manifest.entries) {
    const id = dirIdentity(pool.manifest.kind, poolEntryDir(pool, e.id));
    for (const f of forbidden) if (f.ids.has(id)) throw new Error(`练习池 ${pool.manifest.id} 的 ${e.id}（来自 ${e.origin.campaign} 的 ${e.origin.entryId}）与${f.what}是同一件作品：练习池不能含有考试用的对手`);
  }
}

export interface BuildPoolOpts {
  campaigns: string[]; kind: PoolKind; size: number; seed: number; publicDir: string; outDir: string;
  /** 锚点、当前战役参赛作品等不许进池的同一性集合 */
  forbidden: Forbidden[];
  now?: () => Date;
}

export interface PoolPick {
  campaign: string; v: number; entryId: string; rate: number; rules: string; balance: string;
  name: string; cost: { total: number; budget: number } | null; dir: string; tier?: Tier;
}

export interface BuildPoolFromPicksOpts {
  picks: PoolPick[]; kind: PoolKind; seed: number; outDir: string; forbidden: Forbidden[]; now?: () => Date;
}

function writePoolStage(
  o: { outDir: string; kind: PoolKind; seed: number; forbidden: Forbidden[]; now?: () => Date; balance?: string },
  chosen: { campaign: string; v: number; entryId: string; rate: number; rules: string; balance: string; cost: { total: number; budget: number } | null; dir: string; tier: Tier; writeEntryBalance: boolean }[],
): PoolManifest {
  const poolId = basename(o.outDir);
  if (!/^[a-z0-9][a-z0-9.@_-]*$/.test(poolId)) throw new Error(`池 id（输出目录名）"${poolId}" 不合法：只能用小写字母、数字和 . @ _ -，且以字母或数字开头`);
  if (existsSync(o.outDir) && readdirSync(o.outDir).length) throw new Error(`输出目录已存在且非空：${o.outDir}（池内容变动必须换新池 id）`);
  // 先写到临时目录，通过不相交检查后再整体拷到输出目录：检查失败不留下半成品
  const stage = join(mkdtempSync(join(tmpdir(), 'pool-')), poolId);
  mkdirSync(stage, { recursive: true });
  try {
    const entries: PoolEntry[] = chosen.map((c, i) => {
      const id = `practice-${String(i + 1).padStart(2, '0')}`;
      const dst = join(stage, id);
      freezeEntry(o.kind, c.dir, dst);
      if (o.kind === 'fighter') {
        try { loadPack(dst, { balance: c.balance }); } catch (e) { throw new Error(`${c.campaign} 的 ${c.entryId} 按 ${c.balance} 加载失败：${(e as Error).message}`); }
      }
      return {
        id, hash: entryHash(o.kind, dst), tier: c.tier, cost: o.kind === 'fighter' ? c.cost : null,
        origin: { campaign: c.campaign, v: c.v, entryId: c.entryId, rate: c.rate, rules: c.rules },
        ...(c.writeEntryBalance ? { balance: c.balance } : {}),
      };
    });
    const manifest: PoolManifest = {
      v: 1, id: poolId, kind: o.kind, frozenAt: (o.now ?? (() => new Date()))().toISOString(),
      ...(o.balance !== undefined ? { balance: o.balance } : {}),
      seed: o.seed, entries,
    };
    assertDisjoint({ dir: stage, manifest, hash: poolHash(manifest) }, o.forbidden);
    writeFileSync(join(stage, 'pool.json'), JSON.stringify(manifest, null, 2) + '\n');
    mkdirSync(o.outDir, { recursive: true });
    cpSync(stage, o.outDir, { recursive: true });
    return manifest;
  } finally {
    rmSync(dirname(stage), { recursive: true, force: true });
  }
}

export function buildPool(o: BuildPoolOpts): PoolManifest {
  const poolId = basename(o.outDir);
  if (!/^[a-z0-9][a-z0-9.@_-]*$/.test(poolId)) throw new Error(`池 id（输出目录名）"${poolId}" 不合法：只能用小写字母、数字和 . @ _ -，且以字母或数字开头`);
  if (existsSync(o.outDir) && readdirSync(o.outDir).length) throw new Error(`输出目录已存在且非空：${o.outDir}（池内容变动必须换新池 id）`);
  const cands = o.campaigns.flatMap(c => readCandidates(c, o.publicDir));
  const chosen = shuffled(selectEntries(cands, o.size, o.seed), mulberry32(o.seed ^ 0x9e3779b9));
  // 冻结的对手按原平衡版本出场：池只记一个版本，所以选中的条目必须来自同一平衡版本
  const balances = [...new Set(chosen.map(c => c.balance))];
  if (balances.length !== 1) throw new Error(`选中的条目来自不同平衡版本（${balances.join('、')}）：一个池只能有一个平衡版本，换一组来源战役`);
  const balance = balances[0]!;
  return writePoolStage({ ...o, balance }, chosen.map(c => ({ ...c, writeEntryBalance: false })));
}

/** 按指定名单冻结练习池，允许混合平衡版本（条目级记 balance，混合时省略清单级 balance） */
export function buildPoolFromPicks(o: BuildPoolFromPicksOpts): PoolManifest {
  if (!o.picks.length) throw new Error('picks 不能为空');
  const ranked = [...o.picks].sort((a, b) => b.rate - a.rate || a.entryId.localeCompare(b.entryId));
  const n = ranked.length;
  const fallbackTier = new Map(ranked.map((c, i) => [c, i < Math.ceil(n / 3) ? 'strong' : i >= n - Math.ceil(n / 3) ? 'weak' : 'mid'] as const));
  const chosen = shuffled(o.picks, mulberry32(o.seed ^ 0x9e3779b9));
  const balances = [...new Set(chosen.map(c => c.balance))];
  const balance = balances.length === 1 ? balances[0]! : undefined;
  return writePoolStage(
    { ...o, balance },
    chosen.map(c => ({ ...c, tier: c.tier ?? fallbackTier.get(c)!, writeEntryBalance: true })),
  );
}
