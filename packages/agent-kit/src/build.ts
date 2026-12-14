import { buildFighter, type BuildReport } from '@arena/bake';
import type { Cost, Issue } from './check';
import { KitError } from './errors';
import type { Workspace } from './workspace';

export type Builder = (dir: string, opts?: { outDir?: string; balance?: string }) => Promise<BuildReport>;
export interface BuildSummary { id: string; ok: boolean; errors: Issue[]; cost: Cost | null; defaultBody: boolean; defaults: string[]; qualityHints: string[]; remainingBuilds: number }

export async function build(ws: Workspace, id: string, builder: Builder = buildFighter): Promise<BuildSummary> {
  const dir = ws.fighterDir(id, { mustExist: true });
  ws.charge('build', 1);
  let r: BuildReport;
  try { r = await builder(dir, { balance: ws.balance().version }); }
  catch (e) { ws.refund('build', 1); throw new KitError('env', `构建环境出错（已退回本次次数）：${(e as Error).message}`); }
  const v = r.validation;
  return {
    id, ok: r.ok, errors: r.errors, defaultBody: r.defaultBody, defaults: r.defaults, qualityHints: r.hints ?? [],
    cost: v ? { total: v.total, budget: v.budget, costs: v.costs as Record<string, number> } : null,
    remainingBuilds: ws.status().remaining.build,
  };
}
