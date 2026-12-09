import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROSTER_BALANCE, submissionHash, type AttemptResult } from '@arena/agent-kit';
import { packHashOf, runBatch, type BatchEntrant, type MatchSummary } from '@arena/harness';
import { DEFAULT_RULES, type RulesId } from '@arena/sim';
import { BALANCE_VERSION, FROZEN_BALANCE } from '@arena/spec';
import { ANCHORS_DIR, ensureAnchorsBuilt, loadAnchors, REPO_ROOT, sourceFiles } from './anchors';
import { isAiCampaign, type CampaignConfig } from './campaign-config';
import { planCampaign } from './campaign';
import { assertNotCustom } from './custom/registry';
import type { EngineState } from './provenance';

/** 循环赛里的一件作品。键不用角色 id——不同尝试的角色 id 可能相同 */
export interface Work {
  key: string;
  kind: 'entry' | 'anchor';
  contestant: string | null;
  task: string | null;
  attempt: number | null;
  /** 报名时的干净重建目录（`.arena/submission/<id>`）或锚点目录 */
  dir: string;
  fighterId: string;
  /** 自带 AI 循环赛里用的 AI（BatchEntrant.brain 的写法）；缺省 = 作品自带的 brain.js */
  brain?: string;
  /** 显示名（基线用；参赛作品用 manifest 的名字） */
  label?: string;
  /** 按哪个平衡版本校验这件作品：锚点用冻结时的版本，缺省用战役的平衡版本 */
  balance?: string;
}

export const workKey = (contestant: string, task: string, attempt: number) => `${contestant}/${task}/a${attempt}`;

/** 收集战役里全部报名作品（校验哈希）+ 锚点；与某个参赛作品完全相同的锚点不再出场 */
export async function collectWorks(cfg: CampaignConfig, o: { anchorsDir?: string; fightersRoot?: string; /** 定制作品根目录（测试注入；缺省 custom/） */ customRoot?: string } = {}): Promise<Work[]> {
  const entries: (Work & { v2: string })[] = [];
  const fighter = isAiCampaign(cfg);
  for (const r of planCampaign(cfg)) {
    if (r.status !== 'submitted') continue;
    const a = JSON.parse(readFileSync(join(r.workspace, '.arena', 'attempt.json'), 'utf8')) as AttemptResult;
    const sub = a.submission;
    const key = workKey(r.contestant, r.task, r.attempt);
    if (!sub) throw new Error(`${key} 状态为已报名，但 attempt.json 里没有报名记录`);
    if (fighter && sub.kind !== 'ai') throw new Error(`${key} 不是 AI 题的报名（kind=${sub.kind ?? '造角色'}）：AI 战役只收只写 AI 的报名`);
    const dir = join(r.workspace, '.arena', 'submission', sub.id);
    if (!existsSync(join(dir, 'out', 'frames.json'))) throw new Error(`${key} 的报名目录缺少构建产物：${dir}`);
    const files = sub.files?.length ? sub.files : sourceFiles(dir);
    const v = sub.hashVersion ?? 1;
    if (submissionHash(files, dir, v) !== sub.hash) throw new Error(`${key} 的报名目录与报名哈希不一致（v${v}）：${dir}`);
    entries.push({ key, kind: 'entry', contestant: r.contestant, task: r.task, attempt: r.attempt, dir, fighterId: sub.id, v2: submissionHash(files, dir, 2) });
  }
  if (fighter) {
    const dir = join(o.fightersRoot ?? join(REPO_ROOT, 'fighters'), fighter);
    if (!existsSync(join(dir, 'out', 'frames.json'))) throw new Error(`公共角色 ${fighter} 没有构建产物：${dir}`);
    // 镜像战：每件报名驾驶的角色必须与基线用的公共角色完全相同（帧表哈希一致），否则不是镜像对局
    const pub = packHashOf(dir);
    for (const e of entries) {
      if (packHashOf(e.dir) !== pub) throw new Error(`${e.key} 驾驶的角色与公共角色 ${fighter} 不是同一个角色（帧表哈希不同）：公共角色可能在报名之后改过或重建过，不跑非镜像的对局`);
    }
    assertNotCustom(entries.map(e => ({ label: e.key, dir: e.dir })), o.customRoot);
    // 公共角色（纸鹤等）按 bal-3 构建，和练习时（spar.ts）一样按 ROSTER_BALANCE 加载：rules-0.7 下补飞行道具帧，不按战役 balance 计价
    const baselines: Work[] = GENERIC_STYLES.map(s => ({ key: `baseline/${s}`, kind: 'anchor', contestant: null, task: null, attempt: null, dir, fighterId: fighter, brain: `generic:${s}`, label: `通用 AI（${s}）`, balance: ROSTER_BALANCE }));
    return [...entries.map(({ v2: _v2, ...w }) => ({ ...w, balance: ROSTER_BALANCE })), ...baselines];
  }
  const anchorsDir = o.anchorsDir ?? ANCHORS_DIR;
  const built = await ensureAnchorsBuilt(anchorsDir);
  const taken = new Set(entries.map(e => e.v2));
  const anchors: Work[] = loadAnchors(anchorsDir)
    .filter(a => !taken.has(a.hash))
    .map(a => ({ key: `anchor/${a.id}`, kind: 'anchor', contestant: null, task: null, attempt: null, dir: built.find(b => b.id === a.id)!.dir, fighterId: a.id, balance: a.balance ?? FROZEN_BALANCE }));
  assertNotCustom([...entries, ...anchors].map(e => ({ label: e.key, dir: e.dir })), o.customRoot);
  return [...entries.map(({ v2: _v2, ...w }) => w), ...anchors];
}

/** 通用 AI 循环赛统一使用的 AI */
export const GENERIC_BRAIN = 'generic:balanced';

/** AI 战役的基线：通用 AI 的四种风格驾驶公共角色 */
export const GENERIC_STYLES = ['balanced', 'pressure', 'zoner', 'counter'] as const;

/** AI 战役（镜像战）里所有作品驾驶同一个角色，通用 AI 循环赛没有意义 */
export function assertTournamentMode(cfg: Pick<CampaignConfig, 'tasks'>, mode: 'own' | 'generic'): void {
  if (mode === 'generic' && isAiCampaign(cfg)) throw new Error('这是 AI 战役（镜像战）：所有作品驾驶同一个角色，通用 AI 循环赛里大家用同一个通用 AI，没有意义；只跑 --mode own');
}

export interface TournamentOpts { mode: 'own' | 'generic'; repeats: number; startXs: number[]; seed: number; workers: number; outDir: string; rules?: RulesId; /** 参赛作品的平衡版本（缺省为当前生效版本；锚点用各自冻结时的版本） */ balance?: string; /** 跑循环赛时的引擎状态，写进 summary.json */ engine?: EngineState | null }

/** 全员对全员（有序对，两边都打）× 每个起始距离 × repeats 个种子；有出错场次就抛错（STOP-B） */
export async function runTournament(works: Work[], o: TournamentOpts): Promise<{ results: MatchSummary[]; entrants: BatchEntrant[] }> {
  const entrants: BatchEntrant[] = works.map(w => ({ key: w.key, dir: w.dir, ...(w.balance ? { balance: w.balance } : {}), ...(o.mode === 'generic' ? { brain: GENERIC_BRAIN } : w.brain ? { brain: w.brain } : {}) }));
  mkdirSync(o.outDir, { recursive: true });
  const rules = o.rules ?? DEFAULT_RULES;
  const balance = o.balance ?? BALANCE_VERSION;
  const { results, standings } = await runBatch({ entrants, startXs: o.startXs, repeats: o.repeats, seed: o.seed, rules, balance }, { workers: o.workers, outDir: o.outDir });
  writeFileSync(join(o.outDir, 'summary.json'), JSON.stringify({ mode: o.mode, rules, balance, startXs: o.startXs, repeats: o.repeats, seed: o.seed, engine: o.engine ?? null, works, results, standings }, null, 2) + '\n');
  const bad = results.filter(r => r.error !== null);
  if (bad.length) throw new Error(`循环赛有 ${bad.length} 场出错（STOP-B，停下汇报，不要剔除后出分）：第 ${bad[0]!.index} 场 ${bad[0]!.p1} vs ${bad[0]!.p2}：${bad[0]!.error}`);
  return { results, entrants };
}
