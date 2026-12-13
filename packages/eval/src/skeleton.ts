import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type SkeletonId = 'arena-humanoid-1' | 'arena-humanoid-2';
export const SKELETON_IDS = ['arena-humanoid-1', 'arena-humanoid-2'] as const satisfies readonly SkeletonId[];
const V1: SkeletonId = 'arena-humanoid-1';

/**
 * 按战役配置设定本进程的 ARENA_SKELETON（之后 writeAcceptanceFiles 会把它写进 .mcp.json，宿主再传给 MCP 服务）。
 * 配置没写时按 v1，且要求环境里也没设 v2，避免旧战役被误按 v2 跑。
 */
export function applySkeleton(cfg: { name: string; skeleton?: SkeletonId }, env: NodeJS.ProcessEnv = process.env): SkeletonId {
  const have = env.ARENA_SKELETON;
  const want = cfg.skeleton;
  if (!want) {
    if (have && have !== V1) throw new Error(`战役 ${cfg.name} 的配置没有指定骨架（按 ${V1}），但环境变量 ARENA_SKELETON=${have}：请在配置里写 "skeleton"，或清掉环境变量`);
    return V1;
  }
  if (have && have !== want) throw new Error(`战役 ${cfg.name} 的配置要求骨架 ${want}，但环境变量 ARENA_SKELETON=${have}：两者必须一致`);
  env.ARENA_SKELETON = want;
  return want;
}

/** 续跑：已有尝试用的骨架必须和现在的配置一致（旧记录没有 skeleton 字段按 v1） */
export function assertSkeletonConsistent(cfg: { name: string; skeleton?: SkeletonId }, rows: { status: string; workspace: string }[]): void {
  const want = cfg.skeleton ?? V1;
  for (const r of rows) {
    const f = join(r.workspace, '.arena', 'attempt.json');
    if (!existsSync(f)) continue;
    const had = (JSON.parse(readFileSync(f, 'utf8')) as { skeleton?: SkeletonId }).skeleton ?? V1;
    if (had !== want) throw new Error(`战役 ${cfg.name} 已有尝试（${r.workspace}）用的骨架是 ${had}，现在配置的是 ${want}：同一个战役里条件必须相同`);
  }
}
