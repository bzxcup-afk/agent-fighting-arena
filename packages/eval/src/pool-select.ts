import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { loadPool, poolEntryDir } from '@arena/agent-kit';
import { ensureAnchorsBuilt, REPO_ROOT } from './anchors';
import { listCustom } from './custom/registry';
import type { LadderEntry, LadderState } from './ladder';
import { buildPoolFromPicks, forbiddenFromDirs, POOL_SEED, type PoolPick, type Tier } from './practice';
import { BUILTIN_BENCHMARKS, mixSeed, PROFILE_STARTS, type CandidateSpec, type PoolWorkerTask, type ProfiledCandidate } from './pool-worker';
import { packHashOf } from '@arena/harness';

export const CATEGORIES = ['投技', '控距飞行道具', '防反升龙', '连段', '压制突进', '均衡'] as const;
export type PoolCategory = (typeof CATEGORIES)[number];

export interface FilterResult {
  passed: ProfiledCandidate[];
  rejected: { candidate: ProfiledCandidate; reasons: string[] }[];
  anchorMinRank: number;
  top5RateCutoff: number | null;
}

export interface PicksFile {
  seed: number;
  rules: 'rules-0.9';
  picks: (PoolPick & { key: string; category: PoolCategory; backupFrom?: PoolCategory; note?: string })[];
  backups: Record<PoolCategory, (PoolPick & { key: string })[]>;
}

export interface SelectionResult {
  filter: FilterResult;
  classified: Map<PoolCategory, (ProfiledCandidate & { tier: Tier })[]>;
  picks: (ProfiledCandidate & { tier: Tier; category: PoolCategory; backupFrom?: PoolCategory; note?: string })[];
  backups: Record<PoolCategory, (ProfiledCandidate & { tier: Tier })[]>;
  notes: string[];
  reportMarkdown: string;
  picksFile: PicksFile;
}

const BUILTIN_SET = new Set<string>(BUILTIN_BENCHMARKS);
const CAMP_RE = /^\/campaigns\/([^/]+)\/v(\d+)\/fighters\/([^/]+)\/$/;

export function loadPoolCandidates(state: LadderState): { candidates: CandidateSpec[]; anchorMinRank: number } {
  const anchorRanks = state.entries.filter(e => e.key.startsWith('anchor:')).map(e => e.rank);
  const anchorMinRank = anchorRanks.length ? Math.min(...anchorRanks) : Infinity;

  const isExcluded = (e: LadderEntry): boolean => {
    if (!e.available || !e.resource.balance) return true;
    if (e.key.startsWith('anchor:') || e.key.startsWith('baseline:') || e.key.startsWith('custom:') || e.key.startsWith('spar-')) return true;
    if (BUILTIN_SET.has(e.key)) return true;
    return !CAMP_RE.test(e.resource.base);
  };

  const candidates: CandidateSpec[] = [];
  for (const e of state.entries) {
    if (isExcluded(e)) continue;
    const m = CAMP_RE.exec(e.resource.base)!;
    candidates.push({
      key: e.key,
      name: e.name,
      rank: e.rank,
      model: e.model,
      season: e.season,
      campaign: decodeURIComponent(m[1]!),
      v: Number(m[2]!),
      entryId: decodeURIComponent(m[3]!),
      base: e.resource.base,
      balance: e.resource.balance!,
      brain: e.resource.brain,
      packHash: e.resource.packHash,
    });
  }
  return { candidates, anchorMinRank };
}

export function modelFamily(model: string | null): string {
  if (!model) return 'unknown';
  return model.trim().toLowerCase().split(/[\s\-_]+/)[0] || 'unknown';
}

export const normBody = (b: { height: number; arm: number; leg: number }) => ({
  height: b.height > 10 ? b.height / 1000 : b.height,
  arm: b.arm > 10 ? b.arm / 1000 : b.arm,
  leg: b.leg > 10 ? b.leg / 1000 : b.leg,
});
export const isTallShortArm = (b: { height: number; arm: number; leg: number }): boolean => {
  const n = normBody(b);
  return n.height >= 1.15 && n.arm <= 0.95;
};
export const isStandardBody = (b: { height: number; arm: number; leg: number }): boolean => {
  const n = normBody(b);
  return n.height === 1 && n.arm === 1 && n.leg === 1;
};
export const isOtherNonStdBody = (b: { height: number; arm: number; leg: number }): boolean => !isStandardBody(b) && !isTallShortArm(b);

export function percentile(sortedAsc: number[], p: number): number {
  if (!sortedAsc.length) return 0;
  const pos = Math.max(0, Math.min(1, p)) * (sortedAsc.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const frac = pos - lo;
  return sortedAsc[lo]! + frac * (sortedAsc[hi]! - sortedAsc[lo]!);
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
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

const pctStr = (x: number) => `${(x * 100).toFixed(1)}%`;

/** §5 排除太不平衡的作品 */
export function filterCandidates(
  profiles: readonly ProfiledCandidate[],
  opts: { anchorMinRank?: number; forbiddenHashes?: ReadonlySet<string> } = {},
): FilterResult {
  const anchorMinRank = opts.anchorMinRank ?? Infinity;
  const byRate = [...profiles].sort((a, b) => b.rate - a.rate || a.key.localeCompare(b.key));
  const topN = profiles.length ? Math.max(1, Math.floor(profiles.length * 0.05)) : 0;
  const top5Keys = new Set(byRate.slice(0, topN).map(c => c.key));
  const top5RateCutoff = topN > 0 ? byRate[topN - 1]!.rate : null;

  const passed: ProfiledCandidate[] = [];
  const rejected: { candidate: ProfiledCandidate; reasons: string[] }[] = [];

  for (const c of profiles) {
    const reasons: string[] = [];
    if (opts.forbiddenHashes?.has(c.packHash)) reasons.push('与锚点/定制作品同一');
    if (c.correction.k < 0.80) reasons.push(`补正很重(k=${c.correction.k.toFixed(2)}<0.80)`);
    if (c.correction.unpaid > 0) reasons.push(`未补齐点数(unpaid=${c.correction.unpaid})`);
    if (c.oppActionInvHitRate > 0.85) reasons.push(`出招升龙命中=${pctStr(c.oppActionInvHitRate)}>85%`);
    if (c.maxComboDmg > 600) reasons.push(`单套伤=${c.maxComboDmg}>600`);
    if (c.timeoutRate > 0.30) reasons.push(`判时率=${pctStr(c.timeoutRate)}>30%`);
    if (c.quietPct > 0.40) reasons.push(`僵持=${pctStr(c.quietPct)}>40%`);
    if (top5Keys.has(c.key)) reasons.push(`量尺前5%(${pctStr(c.rate)})`);
    if (c.rank <= 5) reasons.push(`天梯前5(#${c.rank})`);
    if (c.rate < 0.35) reasons.push(`量尺过低(${pctStr(c.rate)}<35%)`);
    if (c.rank > anchorMinRank) reasons.push(`低于锚点(#${c.rank}>#${anchorMinRank})`);
    if (c.aiIssues > 0) reasons.push(`AI报错/超时(${c.aiIssues})`);

    if (reasons.length) rejected.push({ candidate: c, reasons });
    else passed.push(c);
  }
  return { passed, rejected, anchorMinRank, top5RateCutoff };
}

/** §6 按固定顺序分类，百分位在通过筛选的集合内计算 */
export function classifyCandidates(passed: readonly ProfiledCandidate[]): Map<ProfiledCandidate, PoolCategory> {
  const dists = passed.map(c => c.avgDist).sort((a, b) => a - b);
  const fwds = passed.map(c => c.fwdPct).sort((a, b) => a - b);
  const hits = passed.map(c => c.avgComboHits).sort((a, b) => a - b);

  const p60Dist = percentile(dists, 0.60);
  const p40Dist = percentile(dists, 0.40);
  const p50Fwd = percentile(fwds, 0.50);
  const p65Fwd = percentile(fwds, 0.65);
  const p75Hits = percentile(hits, 0.75);

  const out = new Map<ProfiledCandidate, PoolCategory>();
  for (const c of passed) {
    let cat: PoolCategory = '均衡';
    if (c.throwDmgPct >= 0.20) cat = '投技';
    else if (c.projDmgPct >= 0.30 && c.avgDist >= p60Dist) cat = '控距飞行道具';
    else if (c.invDmgPct >= 0.15 && c.fwdPct <= p50Fwd) cat = '防反升龙';
    else if (c.avgComboHits >= p75Hits) cat = '连段';
    else if (c.fwdPct >= p65Fwd && c.avgDist <= p40Dist) cat = '压制突进';
    out.set(c, cat);
  }
  return out;
}

export function assignPassedTiers(passed: readonly ProfiledCandidate[]): Map<ProfiledCandidate, Tier> {
  const ranked = [...passed].sort((a, b) => b.rate - a.rate || a.key.localeCompare(b.key));
  const n = ranked.length;
  const edge = Math.ceil(n / 3);
  return new Map(ranked.map((c, i) => [c, i < edge ? 'strong' : i >= n - edge ? 'weak' : 'mid'] as const));
}

function toPoolPick(c: ProfiledCandidate, tier: Tier): PoolPick & { key: string } {
  return {
    key: c.key,
    campaign: c.campaign,
    v: c.v,
    entryId: c.entryId,
    rate: Number(c.rate.toFixed(4)),
    rules: 'rules-0.9',
    balance: c.balance,
    name: c.name,
    cost: c.cost,
    dir: c.dir,
    tier,
  };
}

/** §7 选出 12 人并附每类备选与报告 */
export function selectPoolCandidates(
  profiles: readonly ProfiledCandidate[],
  opts: { seed?: number; anchorMinRank?: number; forbiddenHashes?: ReadonlySet<string> } = {},
): SelectionResult {
  const seed = opts.seed ?? POOL_SEED;
  const rnd = mulberry32(seed);
  const filter = filterCandidates(profiles, opts);
  const catMap = classifyCandidates(filter.passed);
  const tierMap = assignPassedTiers(filter.passed);

  const classified = new Map<PoolCategory, (ProfiledCandidate & { tier: Tier })[]>();
  for (const cat of CATEGORIES) classified.set(cat, []);
  for (const c of filter.passed) {
    classified.get(catMap.get(c)!)!.push({ ...c, tier: tierMap.get(c)! });
  }

  // 每 (cat, tier) 内按固定种子打乱，保证同等条件下可复现
  const buckets = new Map<string, (ProfiledCandidate & { tier: Tier })[]>();
  for (const cat of CATEGORIES) {
    for (const tier of ['strong', 'mid', 'weak'] as const) {
      buckets.set(`${cat}:${tier}`, shuffled(classified.get(cat)!.filter(x => x.tier === tier), rnd));
    }
  }
  const get = (cat: PoolCategory, tier: Tier) => buckets.get(`${cat}:${tier}`)!;

  interface SlotSpec { targetCat: PoolCategory; targetTier: Tier; candidates: { item: ProfiledCandidate & { tier: Tier }; backupFrom?: PoolCategory; note?: string }[] }
  const slots: SlotSpec[] = [];
  const otherTiers = (t: Tier): Tier[] => (t === 'strong' ? ['mid', 'weak'] : t === 'mid' ? ['strong', 'weak'] : ['mid', 'strong']);

  for (const cat of CATEGORIES) {
    for (const targetTier of ['strong', 'mid'] as const) {
      const list: SlotSpec['candidates'] = [];
      for (const item of get(cat, targetTier)) list.push({ item });
      for (const ot of otherTiers(targetTier)) {
        for (const item of get(cat, ot)) list.push({ item, note: `同类跨档(${ot === 'strong' ? '上' : ot === 'mid' ? '中' : '下'}1/3)` });
      }
      for (const bf of ['均衡', '压制突进'] as const) {
        if (bf === cat) continue;
        for (const t of [targetTier, ...otherTiers(targetTier)]) {
          for (const item of get(bf, t)) list.push({ item, backupFrom: bf, note: `从${bf}补位` });
        }
      }
      slots.push({ targetCat: cat, targetTier, candidates: list });
    }
  }

  // 回溯搜索第一个满足全部全局约束的 12 人组合（优先满足每槽靠前的候选）
  const usedKeys = new Set<string>();
  const famCount = new Map<string, number>();
  const seasonCount = new Map<number, number>();
  let tallShortCount = 0;
  let otherNonStdCount = 0;
  const chosen: (ProfiledCandidate & { tier: Tier; category: PoolCategory; backupFrom?: PoolCategory; note?: string })[] = [];

  const search = (idx: number): boolean => {
    if (idx === slots.length) return otherNonStdCount >= 2;
    const rem = slots.length - idx;
    if (otherNonStdCount + rem < 2) return false;
    const slot = slots[idx]!;
    for (const opt of slot.candidates) {
      const c = opt.item;
      if (usedKeys.has(c.key)) continue;
      const fam = modelFamily(c.model);
      if ((famCount.get(fam) ?? 0) >= 2) continue;
      if (c.season !== null && (seasonCount.get(c.season) ?? 0) >= 3) continue;
      const ts = isTallShortArm(c.body);
      if (ts && tallShortCount >= 3) continue;
      const ons = isOtherNonStdBody(c.body);

      usedKeys.add(c.key);
      famCount.set(fam, (famCount.get(fam) ?? 0) + 1);
      if (c.season !== null) seasonCount.set(c.season, (seasonCount.get(c.season) ?? 0) + 1);
      if (ts) tallShortCount++;
      if (ons) otherNonStdCount++;
      chosen.push({
        ...c,
        category: slot.targetCat,
        ...(opt.backupFrom ? { backupFrom: opt.backupFrom } : {}),
        ...(opt.note ? { note: opt.note } : {}),
      });

      if (search(idx + 1)) return true;

      chosen.pop();
      usedKeys.delete(c.key);
      famCount.set(fam, famCount.get(fam)! - 1);
      if (c.season !== null) seasonCount.set(c.season, seasonCount.get(c.season)! - 1);
      if (ts) tallShortCount--;
      if (ons) otherNonStdCount--;
    }
    return false;
  };

  if (!search(0)) {
    throw new Error(`无法在约束下凑齐 12 名选手：通过筛选 ${filter.passed.length} 人，各类型分布：${CATEGORIES.map(c => `${c}=${classified.get(c)!.length}`).join('、')}`);
  }

  // 每类最多 2 个备选（优先同类中未被选入、且位于上/中 1/3 的）
  const backups = {} as Record<PoolCategory, (ProfiledCandidate & { tier: Tier })[]>;
  for (const cat of CATEGORIES) {
    const pool = [...get(cat, 'strong'), ...get(cat, 'mid'), ...get(cat, 'weak')].filter(c => !usedKeys.has(c.key));
    backups[cat] = pool.slice(0, 2);
  }

  const notes: string[] = [];
  for (const p of chosen) {
    if (p.note) notes.push(`${p.category} 槽位使用了 ${p.name}（${p.key}）：${p.note}`);
  }

  // 生成候选池分布与被筛掉原因统计（方便筛空或排查）
  const emptyCats = CATEGORIES.filter(c => classified.get(c)!.length === 0);
  if (emptyCats.length) notes.push(`以下类别筛选后为空：${emptyCats.join('、')}（见排除统计，未自动放宽阈值）`);

  const reportMarkdown = formatSelectionReport({ profiles, filter, classified, chosen, backups, emptyCats, notes, seed });
  const picksFile: PicksFile = {
    seed,
    rules: 'rules-0.9',
    picks: chosen.map(p => ({
      ...toPoolPick(p, p.tier),
      category: p.category,
      ...(p.backupFrom ? { backupFrom: p.backupFrom } : {}),
      ...(p.note ? { note: p.note } : {}),
    })),
    backups: Object.fromEntries(CATEGORIES.map(cat => [cat, backups[cat].map(b => toPoolPick(b, b.tier))])) as PicksFile['backups'],
  };

  return { filter, classified, picks: chosen, backups, notes, reportMarkdown, picksFile };
}

function bodyStr(b: { height: number; arm: number; leg: number }) {
  const n = normBody(b);
  return `${n.height.toFixed(2)}/${n.arm.toFixed(2)}/${n.leg.toFixed(2)}`;
}

function formatSelectionReport(ctx: {
  profiles: readonly ProfiledCandidate[];
  filter: FilterResult;
  classified: Map<PoolCategory, (ProfiledCandidate & { tier: Tier })[]>;
  chosen: SelectionResult['picks'];
  backups: SelectionResult['backups'];
  emptyCats: PoolCategory[];
  notes: string[];
  seed: number;
}): string {
  const { profiles, filter, classified, chosen, backups, notes, seed } = ctx;
  const lines: string[] = [];
  lines.push('# 陪练池 v4（fighter-pool-4）选人报告');
  lines.push('');
  lines.push(`- 种子：\`${seed}\` · 规则：\`rules-0.9\`（带旧角色补正） · 量尺：5 个内置角色 × 换边 × 1500/2000 = 20 场 BO3`);
  lines.push(`- 天梯候选：**${profiles.length}** 个 → 筛选通过：**${filter.passed.length}** 个，排除：**${filter.rejected.length}** 个（量尺前 5% 线 ${filter.top5RateCutoff === null ? '—' : pctStr(filter.top5RateCutoff)}，锚点最高名次 #${filter.anchorMinRank}）`);
  lines.push('');
  lines.push('## 1. 各类候选数量');
  lines.push('');
  lines.push('| 类别 | 通过数 | 上 1/3 | 中 1/3 | 下 1/3 |');
  lines.push('|---|---|---|---|---|');
  for (const cat of CATEGORIES) {
    const xs = classified.get(cat)!;
    lines.push(`| ${cat} | ${xs.length} | ${xs.filter(x => x.tier === 'strong').length} | ${xs.filter(x => x.tier === 'mid').length} | ${xs.filter(x => x.tier === 'weak').length} |`);
  }

  if (notes.length) {
    lines.push('');
    lines.push('## 2. 补位与异常说明');
    lines.push('');
    for (const n of notes) lines.push(`- ${n}`);
  }

  lines.push('');
  lines.push('## 3. 入选名单（12 名）');
  lines.push('');
  lines.push('| 槽位类别 | 档位 | 角色（键） | 模型 | 来源 | 版本 | 量尺得分率 | 天梯 | 体型(高/臂/腿) | 投/弹/升龙伤比 | 均连段 | 均距 | 前进 | 补正说明 |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const p of chosen) {
    const tierLabel = p.tier === 'strong' ? '强' : p.tier === 'mid' ? '中' : '弱';
    const corr = p.correction.changes.length ? p.correction.changes.join('，') : '无';
    const slotLabel = p.note ? `${p.category}（${p.note}）` : p.category;
    lines.push(`| ${slotLabel} | ${tierLabel} | ${p.name} (\`${p.key}\`) | ${p.model ?? '—'} | ${p.campaign} v${p.v} | ${p.balance} | ${pctStr(p.rate)} | #${p.rank} | ${bodyStr(p.body)} | ${pctStr(p.throwDmgPct)}/${pctStr(p.projDmgPct)}/${pctStr(p.invDmgPct)} | ${p.avgComboHits.toFixed(2)} | ${Math.round(p.avgDist)} | ${pctStr(p.fwdPct)} | ${corr} |`);
  }

  const fams = new Map<string, number>();
  const seasons = new Map<number, number>();
  for (const p of chosen) {
    const f = modelFamily(p.model);
    fams.set(f, (fams.get(f) ?? 0) + 1);
    if (p.season !== null) seasons.set(p.season, (seasons.get(p.season) ?? 0) + 1);
  }
  const tsCount = chosen.filter(p => isTallShortArm(p.body)).length;
  const onsCount = chosen.filter(p => isOtherNonStdBody(p.body)).length;
  lines.push('');
  lines.push(`**约束核对**：模型家族最大 ${Math.max(...fams.values())}（${[...fams.entries()].map(([k, v]) => `${k}:${v}`).join('，')}）；赛季分布 ${[...seasons.entries()].sort((a, b) => a[0] - b[0]).map(([s, v]) => `S${s}:${v}`).join('，')}；高个短臂 ${tsCount}/3；其他非标体型 ${onsCount}（要求 ≥2）。`);

  lines.push('');
  lines.push('## 4. 每类备选（最多 2 名）');
  lines.push('');
  for (const cat of CATEGORIES) {
    const bs = backups[cat];
    if (!bs.length) { lines.push(`- **${cat}**：无可用备选`); continue; }
    lines.push(`- **${cat}**：${bs.map(b => `${b.name} (\`${b.key}\`, ${b.model ?? '—'}, ${b.balance}, 量尺 ${pctStr(b.rate)}, 体型 ${bodyStr(b.body)}, 补正 ${b.correction.changes.join('，') || '无'})`).join('；')}`);
  }

  lines.push('');
  lines.push('## 5. 被排除候选（共 ' + filter.rejected.length + ' 名）');
  lines.push('');
  lines.push('| # | 角色（键） | 版本 | 量尺得分率 | k | 投/弹/升龙伤比 | 判时/僵持 | 排除原因 |');
  lines.push('|---|---|---|---|---|---|---|---|');
  for (const { candidate: c, reasons } of filter.rejected) {
    lines.push(`| #${c.rank} | ${c.name} (\`${c.key}\`) | ${c.balance} | ${pctStr(c.rate)} | ${c.correction.k.toFixed(2)} | ${pctStr(c.throwDmgPct)}/${pctStr(c.projDmgPct)}/${pctStr(c.invDmgPct)} | ${pctStr(c.timeoutRate)}/${pctStr(c.quietPct)} | ${reasons.join('；')} |`);
  }

  return lines.join('\n') + '\n';
}

async function runOnWorkers<T>(tasks: PoolWorkerTask[], workers: number, onDone?: (done: number, total: number, result: T) => void): Promise<T[]> {
  if (!tasks.length) return [];
  const url = new URL('./pool-worker.ts', import.meta.url);
  const count = Math.max(1, Math.min(workers, tasks.length));
  const results: T[] = [];
  let next = 0;
  let finished = 0;
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const workersList: Worker[] = [];
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      for (const w of workersList) void w.terminate();
      reject(err);
    };
    const spawn = () => {
      const w = new Worker(url, { execArgv: ['--import', 'tsx'] });
      workersList.push(w);
      let stopping = false;
      const sendNext = () => {
        if (next < tasks.length) w.postMessage(tasks[next++]!);
        else { stopping = true; void w.terminate(); }
      };
      w.on('message', (msg: { ok: boolean; result?: T; error?: string }) => {
        if (!msg.ok) { fail(new Error(msg.error ?? 'worker error')); return; }
        results.push(msg.result!);
        finished++;
        onDone?.(finished, tasks.length, msg.result!);
        if (finished === tasks.length) {
          settled = true;
          for (const wk of workersList) void wk.terminate();
          resolve();
        } else {
          sendNext();
        }
      });
      w.on('error', err => fail(err instanceof Error ? err : new Error(String(err))));
      w.on('exit', code => {
        if (!settled && !stopping && code !== 0 && finished < tasks.length) fail(new Error(`pool-worker 异常退出：code=${code}`));
      });
      sendNext();
    };
    for (let i = 0; i < count; i++) spawn();
  });
  return results;
}

export async function runPoolProfile(opts: {
  statePath?: string;
  publicDir?: string;
  cachePath?: string;
  workers?: number;
  limit?: number;
} = {}): Promise<Record<string, ProfiledCandidate>> {
  const statePath = opts.statePath ?? join(REPO_ROOT, 'eval', 'ladder', 'state.json');
  const publicDir = opts.publicDir ?? join(REPO_ROOT, 'apps', 'arena', 'public');
  const cachePath = opts.cachePath ?? join(REPO_ROOT, 'eval', 'practice', '.profile-cache.json');
  const workers = opts.workers ?? 6;

  const state = JSON.parse(readFileSync(statePath, 'utf8')) as LadderState;
  const { candidates } = loadPoolCandidates(state);
  const cache: Record<string, ProfiledCandidate> = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, 'utf8')) : {};
  const todo = candidates.filter(c => cache[c.key]?.packHash !== c.packHash).slice(0, opts.limit ?? Infinity);

  if (todo.length) {
    mkdirSync(dirname(cachePath), { recursive: true });
    const t0 = Date.now();
    const tasks: PoolWorkerTask[] = todo.map(candidate => ({ type: 'profile', candidate, publicDir }));
    await runOnWorkers<ProfiledCandidate>(tasks, workers, (done, total, res) => {
      cache[res.key] = res;
      writeFileSync(cachePath, JSON.stringify(cache));
      if (done % 5 === 0 || done === total) {
        console.log(`[pool profile] ${done}/${total}（${res.name}：量尺 ${(res.rate * 100).toFixed(1)}%，k=${res.correction.k.toFixed(2)}，${((Date.now() - t0) / 1000).toFixed(0)}s）`);
      }
    });
  }
  return cache;
}

export async function selectFromCache(opts: {
  statePath?: string;
  cachePath?: string;
  outReport: string;
  outPicks: string;
  seed?: number;
}): Promise<SelectionResult> {
  const statePath = opts.statePath ?? join(REPO_ROOT, 'eval', 'ladder', 'state.json');
  const cachePath = opts.cachePath ?? join(REPO_ROOT, 'eval', 'practice', '.profile-cache.json');
  if (!existsSync(cachePath)) throw new Error(`找不到画像缓存 ${cachePath}：先运行 pnpm eval pool profile`);

  const state = JSON.parse(readFileSync(statePath, 'utf8')) as LadderState;
  const { candidates, anchorMinRank } = loadPoolCandidates(state);
  const cache = JSON.parse(readFileSync(cachePath, 'utf8')) as Record<string, ProfiledCandidate>;
  const profiles: ProfiledCandidate[] = [];
  for (const c of candidates) {
    const p = cache[c.key];
    if (!p) throw new Error(`候选 ${c.key} 尚未完成画像：重新运行 pnpm eval pool profile`);
    profiles.push({ ...p, rank: c.rank });
  }

  const anchors = await ensureAnchorsBuilt();
  const customs = listCustom();
  const forbiddenHashes = new Set<string>([
    ...anchors.map(a => packHashOf(a.dir)),
    ...customs.map(c => c.meta.packHash),
  ]);

  const res = selectPoolCandidates(profiles, { seed: opts.seed ?? POOL_SEED, anchorMinRank, forbiddenHashes });
  mkdirSync(dirname(opts.outReport), { recursive: true });
  writeFileSync(opts.outReport, res.reportMarkdown);
  mkdirSync(dirname(opts.outPicks), { recursive: true });
  writeFileSync(opts.outPicks, JSON.stringify(res.picksFile, null, 2) + '\n');
  return res;
}

export async function buildPoolCommand(opts: { picksPath: string; outDir: string }): Promise<void> {
  const file = JSON.parse(readFileSync(opts.picksPath, 'utf8')) as PicksFile;
  const anchors = await ensureAnchorsBuilt();
  const customs = listCustom();
  const forbidden = [
    forbiddenFromDirs('fighter', '赛季锚点', anchors.map(a => a.dir)),
    ...(customs.length ? [{ what: '定制作品', ids: new Set(customs.map(c => c.meta.packHash)) }] : []),
  ];
  const m = buildPoolFromPicks({ picks: file.picks, kind: 'fighter', seed: file.seed, outDir: opts.outDir, forbidden });
  console.log(`已构建练习池 ${m.id}（${m.entries.length} 个条目），写入 ${opts.outDir}`);
}

export interface PoolCheckResult {
  ok: boolean;
  games: number;
  aiIssues: number;
  fighters: { id: string; category: string; wins: number; losses: number; draws: number; rate: number }[];
  matrix: Record<string, Record<string, { games: number; score: number; rate: number }>>;
  violations: string[];
}

export async function runPoolCheck(opts: {
  poolDir: string;
  picksPath?: string;
  workers?: number;
}): Promise<PoolCheckResult> {
  const pool = loadPool(opts.poolDir);
  const picksByOrigin = new Map<string, string>();
  if (opts.picksPath && existsSync(opts.picksPath)) {
    const pf = JSON.parse(readFileSync(opts.picksPath, 'utf8')) as PicksFile;
    for (const p of pf.picks) picksByOrigin.set(`${p.campaign}/${p.entryId}`, p.category);
  }
  const entries = pool.manifest.entries.map(e => ({
    id: e.id,
    dir: poolEntryDir(pool, e.id),
    balance: e.balance ?? pool.manifest.balance ?? 'bal-2',
    category: picksByOrigin.get(`${e.origin.campaign}/${e.origin.entryId}`) ?? '未分类',
  }));

  const seeds = [20261214, 20261215];
  const tasks: PoolWorkerTask[] = [];
  let index = 0;
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      for (const flip of [false, true]) {
        const a = flip ? entries[j]! : entries[i]!;
        const b = flip ? entries[i]! : entries[j]!;
        for (const startX of PROFILE_STARTS) {
          for (const seedBase of seeds) {
            tasks.push({
              type: 'checkMatch',
              index,
              aKey: a.id,
              aDir: a.dir,
              aBal: a.balance,
              bKey: b.id,
              bDir: b.dir,
              bBal: b.balance,
              startX,
              seed: mixSeed(seedBase, index),
            });
            index++;
          }
        }
      }
    }
  }

  const t0 = Date.now();
  type MatchRes = { index: number; aKey: string; bKey: string; winner: 0 | 1 | null; wins: [number, number]; reason: string; aiIssues: number };
  const results = await runOnWorkers<MatchRes>(tasks, opts.workers ?? 6, (done, total) => {
    if (done % 66 === 0 || done === total) console.log(`[pool check] ${done}/${total}（${((Date.now() - t0) / 1000).toFixed(0)}s）`);
  });

  const catOf = new Map(entries.map(e => [e.id, e.category]));
  const stats = new Map(entries.map(e => [e.id, { id: e.id, category: e.category, wins: 0, losses: 0, draws: 0, score: 0, games: 0 }]));
  const matrix: Record<string, Record<string, { games: number; score: number; rate: number }>> = {};
  let aiIssues = 0;

  for (const r of results) {
    aiIssues += r.aiIssues;
    const sa = stats.get(r.aKey)!;
    const sb = stats.get(r.bKey)!;
    sa.games++;
    sb.games++;
    if (r.winner === 0) { sa.wins++; sb.losses++; sa.score += 1; }
    else if (r.winner === 1) { sb.wins++; sa.losses++; sb.score += 1; }
    else { sa.draws++; sb.draws++; sa.score += 0.5; sb.score += 0.5; }

    const ca = catOf.get(r.aKey)!;
    const cb = catOf.get(r.bKey)!;
    if (ca !== cb) {
      const ma = (matrix[ca] ??= {})[cb] ??= { games: 0, score: 0, rate: 0 };
      const mb = (matrix[cb] ??= {})[ca] ??= { games: 0, score: 0, rate: 0 };
      ma.games++;
      mb.games++;
      if (r.winner === 0) ma.score += 1;
      else if (r.winner === 1) mb.score += 1;
      else { ma.score += 0.5; mb.score += 0.5; }
    }
  }

  const violations: string[] = [];
  const fighters = [...stats.values()].map(s => {
    const rate = s.games ? s.score / s.games : 0;
    if (rate < 0.20 || rate > 0.75) violations.push(`${s.id} (${s.category}) 池内得分率 ${pctStr(rate)} 超出 20%–75%`);
    return { id: s.id, category: s.category, wins: s.wins, losses: s.losses, draws: s.draws, rate };
  }).sort((a, b) => b.rate - a.rate || a.id.localeCompare(b.id));

  for (const [ca, row] of Object.entries(matrix)) {
    for (const [cb, cell] of Object.entries(row)) {
      cell.rate = cell.games ? cell.score / cell.games : 0;
      if (cell.rate > 0.80) violations.push(`类别对局 ${ca} vs ${cb} 得分率 ${pctStr(cell.rate)} 超过 80%`);
    }
  }
  if (aiIssues > 0) violations.push(`池内对局存在 ${aiIssues} 次 AI 异常`);

  return { ok: violations.length === 0, games: results.length, aiIssues, fighters, matrix, violations };
}
