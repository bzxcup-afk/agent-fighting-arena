import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPool, type AttemptResult, type LoadedPool, type PoolKind } from '@arena/agent-kit';
import { ensureAnchorsBuilt } from './anchors';
import { listCustom } from './custom/registry';
import { isAiCampaign, practiceId, type CampaignConfig } from './campaign-config';
import { assertDisjoint, forbiddenFromDirs, PRACTICE_DIR, type Forbidden } from './practice';

/** 战役里已报名作品的目录（供不相交检查）：`<工作区>/.arena/submission/<id>`。rows 是 planCampaign 的结果 */
export function submittedDirs(rows: { status: string; workspace: string }[]): string[] {
  const dirs: string[] = [];
  for (const r of rows) {
    if (r.status !== 'submitted') continue;
    const a = JSON.parse(readFileSync(join(r.workspace, '.arena', 'attempt.json'), 'utf8')) as AttemptResult;
    if (a.submission) dirs.push(join(r.workspace, '.arena', 'submission', a.submission.id));
  }
  return dirs;
}

/**
 * 开跑前：池存在、条目没被改、类型与题型相符、与锚点和已报名作品不相交。没配池返回 null。
 * （放在单独文件里，且 rows 由调用方传入，避免 practice ↔ campaign 的循环导入）
 */
export async function assertPracticeReady(
  cfg: Pick<CampaignConfig, 'name' | 'practice' | 'tasks'>,
  rows: { status: string; workspace: string }[],
  o: { practiceRoot?: string; anchors?: { id: string; dir: string }[]; /** 定制作品根目录（测试注入；缺省 custom/） */ customRoot?: string } = {},
): Promise<LoadedPool | null> {
  const id = practiceId(cfg);
  const pool0 = id ? loadPool(join(o.practiceRoot ?? PRACTICE_DIR, id), { verify: false }).hash : null;
  // 续跑：已有尝试记录的池必须与现在的一致（含"一边有一边没有"），否则发布时才发现就已经花了钱
  for (const r of rows) {
    const f = join(r.workspace, '.arena', 'attempt.json');
    if (!existsSync(f)) continue;
    const had = (JSON.parse(readFileSync(f, 'utf8')) as AttemptResult).practice ?? null;
    if ((had?.id ?? null) !== id || (had?.hash ?? null) !== pool0) throw new Error(`战役 ${cfg.name} 已有尝试（${r.workspace}）用的练习池是 ${had ? `${had.id}（${had.hash.slice(0, 12)}）` : '无'}，现在配置的是 ${id ? `${id}（${pool0!.slice(0, 12)}）` : '无'}：同一个战役里条件必须相同`);
  }
  if (!id) return null;
  const dir = join(o.practiceRoot ?? PRACTICE_DIR, id);
  if (!existsSync(join(dir, 'pool.json'))) throw new Error(`战役 ${cfg.name} 要用练习池 ${id}，但 ${dir} 不存在`);
  const pool = loadPool(dir);
  const want: PoolKind = isAiCampaign(cfg) ? 'brain' : 'fighter';
  if (pool.manifest.kind !== want) throw new Error(`战役 ${cfg.name} 是${want === 'brain' ? '只写 AI' : '造角色'}题，练习池 ${id} 却是 ${pool.manifest.kind} 池`);
  const forbidden: Forbidden[] = [];
  if (want === 'fighter') forbidden.push(forbiddenFromDirs('fighter', '赛季锚点', (o.anchors ?? await ensureAnchorsBuilt()).map(a => a.dir)));
  const customs = listCustom(o.customRoot).map(c => c.dir);
  if (want === 'fighter' && customs.length) forbidden.push(forbiddenFromDirs('fighter', '定制作品', customs));
  const mine = submittedDirs(rows);
  if (mine.length) forbidden.push(forbiddenFromDirs(want, '本战役已有的参赛作品', mine));
  assertDisjoint(pool, forbidden);
  return pool;
}
