import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPool, type AttemptResult, type LoadedPool, type PoolKind } from '@arena/agent-kit';
import { ensureAnchorsBuilt } from './anchors';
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
  cfg: CampaignConfig,
  rows: { status: string; workspace: string }[],
  o: { practiceRoot?: string; anchors?: { id: string; dir: string }[] } = {},
): Promise<LoadedPool | null> {
  const id = practiceId(cfg);
  if (!id) return null;
  const dir = join(o.practiceRoot ?? PRACTICE_DIR, id);
  if (!existsSync(join(dir, 'pool.json'))) throw new Error(`战役 ${cfg.name} 要用练习池 ${id}，但 ${dir} 不存在`);
  const pool = loadPool(dir);
  const want: PoolKind = isAiCampaign(cfg) ? 'brain' : 'fighter';
  if (pool.manifest.kind !== want) throw new Error(`战役 ${cfg.name} 是${want === 'brain' ? '只写 AI' : '造角色'}题，练习池 ${id} 却是 ${pool.manifest.kind} 池`);
  const forbidden: Forbidden[] = [];
  if (want === 'fighter') forbidden.push(forbiddenFromDirs('fighter', '赛季锚点', (o.anchors ?? await ensureAnchorsBuilt()).map(a => a.dir)));
  const mine = submittedDirs(rows);
  if (mine.length) forbidden.push(forbiddenFromDirs(want, '本战役已有的参赛作品', mine));
  assertDisjoint(pool, forbidden);
  return pool;
}
